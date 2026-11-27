import { useCallback, useEffect, useRef, useState } from 'react';
import { Toolbar, type RecentItem, type ViewMode } from './components/Toolbar';
import { StatusBar } from './components/StatusBar';
import { VditorView } from './components/VditorView';
import { SourceView } from './components/SourceView';
import { PreviewView } from './components/PreviewView';
import { OutlinePanel } from './components/OutlinePanel';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from './components/ui/dialog';
import { TooltipProvider } from './components/ui/tooltip';
import { renderMarkdownToHtml, wordBufferToMarkdown } from './lib/markdown';
import { MOD } from './lib/platform';

const RECENT_KEY = 'elitor.recent';
const OUTLINE_KEY = 'elitor.outline.open';
const TEXT_EXT = new Set(['md', 'markdown', 'mdown', 'mkd', 'txt', 'text']);

const WELCOME_MD = `# 欢迎使用 Elitor

- 四种视图：所见即所得、源码、分栏、预览
- 导出 PDF / Word，导入 Word
- 目录面板随滚动定位
- 拖入 Markdown 文件或图片即可打开 / 插入

新建 ${MOD}+N　打开 ${MOD}+O　保存 ${MOD}+S`;

interface DocState {
  path: string | null;
  name: string;
}

type Pending = (() => void) | 'quit' | 'close' | null;

export default function App() {
  const [file, setFile] = useState<DocState>({ path: null, name: '未命名.md' });
  const [content, setContent] = useState<string>(WELCOME_MD);
  // 文档身份：仅在新建/打开/导入时自增，用于强制重挂载编辑器。
  // 不能用 file.path 当 key——首次保存未命名文档会把 path 从 null 改成真实路径，
  // 那会连带重建 Vditor、丢失光标和撤销历史（编辑代码块时尤其明显）。
  const [docId, setDocId] = useState(0);
  const [view, setView] = useState<ViewMode>('wysiwyg');
  const [modified, setModified] = useState(false);
  const [recent, setRecent] = useState<RecentItem[]>(() => loadRecent());
  const [unsavedOpen, setUnsavedOpen] = useState(false);
  const [tip, setTip] = useState<string | null>(null);
  // 目录面板默认展开；关闭状态跨会话记住
  const [outlineOpen, setOutlineOpen] = useState(
    () => localStorage.getItem(OUTLINE_KEY) !== '0',
  );
  // 当前视图的内容根（同时是滚动容器），由 VditorView / PreviewView 上抛
  const [contentRoot, setContentRoot] = useState<HTMLElement | null>(null);

  const contentRef = useRef(content);
  const fileRef = useRef(file);
  const pendingRef = useRef<Pending>(null);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 菜单命令的订阅只注册一次，闭包里读不到最新的 view，用 ref 镜像
  const viewRef = useRef(view);
  viewRef.current = view;
  // 同理：主进程的关闭拦截回调只订阅一次，必须用 ref 读取最新 modified
  const modifiedRef = useRef(modified);
  modifiedRef.current = modified;

  const setContentBoth = useCallback((md: string) => {
    contentRef.current = md;
    setContent(md);
  }, []);

  const setFileBoth = useCallback((f: DocState) => {
    fileRef.current = f;
    setFile(f);
  }, []);

  /* ---------------- 提示 ---------------- */
  const showTip = useCallback((msg: string) => {
    if (tipTimer.current) clearTimeout(tipTimer.current);
    setTip(msg);
    tipTimer.current = setTimeout(() => setTip(null), 2400);
  }, []);

  /* ---------------- 最近文件 ---------------- */
  function loadRecent(): RecentItem[] {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const list = raw ? (JSON.parse(raw) as RecentItem[]) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  const pushRecent = useCallback((path: string, name: string) => {
    setRecent((prev) => {
      const next = [{ path, name }, ...prev.filter((r) => r.path !== path)].slice(0, 10);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* 存储不可用则忽略 */
      }
      return next;
    });
  }, []);

  const removeRecent = useCallback((path: string) => {
    setRecent((prev) => {
      const next = prev.filter((r) => r.path !== path);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* 忽略 */
      }
      return next;
    });
  }, []);

  /* ---------------- 未保存守卫 ---------------- */
  const runPending = useCallback(() => {
    const p = pendingRef.current;
    pendingRef.current = null;
    if (p === 'quit') {
      void window.elitor.quit();
    } else if (p === 'close') {
      void window.elitor.closeWindow();
    } else if (p) {
      p();
    }
  }, []);

  const guard = useCallback((action: () => void) => {
    if (modified) {
      pendingRef.current = action;
      setUnsavedOpen(true);
    } else {
      action();
    }
  }, [modified]);

  /* ---------------- 文件命令 ---------------- */
  const openPath = useCallback(async (p: string) => {
    try {
      const text = await window.elitor.readTextFile(p);
      setDocId((n) => n + 1);
      setContentBoth(text);
      setFileBoth({ path: p, name: window.elitor.path.basename(p) });
      setModified(false);
      pushRecent(p, window.elitor.path.basename(p));
      showTip('已打开 ' + window.elitor.path.basename(p));
    } catch {
      removeRecent(p);
      showTip('无法打开该文件');
    }
  }, [pushRecent, removeRecent, setContentBoth, setFileBoth, showTip]);

  // 外部来源（Finder「打开方式」、拖到程序图标、窗口内拖放）打开文件也要过未保存守卫，
  // 否则会静默覆盖当前未保存内容
  const openPathGuarded = useCallback((p: string) => {
    guard(() => {
      void openPath(p);
    });
  }, [guard, openPath]);

  const newFile = useCallback(() => {
    guard(() => {
      setDocId((n) => n + 1);
      setContentBoth(WELCOME_MD);
      setFileBoth({ path: null, name: '未命名.md' });
      setModified(false);
      showTip('已新建文件');
    });
  }, [guard, setContentBoth, setFileBoth, showTip]);

  const open = useCallback(() => {
    guard(async () => {
      const r = await window.elitor.openFile();
      if (!r) return;
      setDocId((n) => n + 1);
      setContentBoth(r.content);
      setFileBoth({ path: r.path, name: r.name });
      setModified(false);
      pushRecent(r.path, r.name);
      showTip('已打开 ' + r.name);
    });
  }, [guard, pushRecent, setContentBoth, setFileBoth, showTip]);

  const saveCurrent = useCallback(async (): Promise<boolean> => {
    const r = await window.elitor.saveFile(fileRef.current.path, contentRef.current);
    if (!r) return false;
    setFileBoth({ path: r.path, name: r.name });
    setModified(false);
    pushRecent(r.path, r.name);
    showTip('已保存 ' + r.name);
    return true;
  }, [pushRecent, setFileBoth, showTip]);

  const save = useCallback(() => {
    void saveCurrent();
  }, [saveCurrent]);

  const saveAs = useCallback(() => {
    void (async () => {
      const r = await window.elitor.saveFileAs(contentRef.current);
      if (!r) return;
      setFileBoth({ path: r.path, name: r.name });
      setModified(false);
      pushRecent(r.path, r.name);
      showTip('已保存 ' + r.name);
    })();
  }, [pushRecent, setFileBoth, showTip]);

  const importWord = useCallback(() => {
    guard(async () => {
      const r = await window.elitor.importWord();
      if (!r) return;
      const md = await wordBufferToMarkdown(r.buffer);
      const name = window.elitor.path.basename(r.path).replace(/\.docx$/i, '.md');
      setDocId((n) => n + 1);
      setContentBoth(md);
      setFileBoth({ path: null, name });
      setModified(true);
      showTip('已导入 Word 文档');
    });
  }, [guard, setContentBoth, setFileBoth, showTip]);

  const exportPdf = useCallback(() => {
    void (async () => {
      const baseDir = fileRef.current.path
        ? window.elitor.path.dirname(fileRef.current.path)
        : null;
      const html = await renderMarkdownToHtml(contentRef.current, baseDir);
      const target = await window.elitor.exportPdf({ html, title: fileRef.current.name });
      showTip(target ? 'PDF 已导出' : '已取消导出');
    })();
  }, [showTip]);

  const exportWord = useCallback(() => {
    void (async () => {
      try {
        // docx 由主进程生成（渲染进程无 Node Buffer 环境）
        const baseDir = fileRef.current.path
          ? window.elitor.path.dirname(fileRef.current.path)
          : null;
        const target = await window.elitor.exportWord({
          markdown: contentRef.current,
          suggestedName: fileRef.current.name,
          baseDir,
        });
        showTip(target ? 'Word 已导出' : '已取消导出');
      } catch (err) {
        console.error('exportWord failed', err);
        showTip('导出 Word 失败，请重试');
      }
    })();
  }, [showTip]);

  const quit = useCallback(() => {
    if (modified) {
      pendingRef.current = 'quit';
      setUnsavedOpen(true);
    } else {
      void window.elitor.quit();
    }
  }, [modified]);

  /* ---------------- 全局事件订阅 ---------------- */
  const commandsRef = useRef({ newFile, open, openPath, openPathGuarded, save, saveAs, importWord, exportPdf, exportWord, quit });
  commandsRef.current = { newFile, open, openPath, openPathGuarded, save, saveAs, importWord, exportPdf, exportWord, quit };

  useEffect(() => {
    window.elitor.onMenuCommand((cmd) => {
      const c = commandsRef.current;
      switch (cmd) {
        case 'new': c.newFile(); break;
        case 'open': c.open(); break;
        case 'save': c.save(); break;
        case 'saveAs': c.saveAs(); break;
        case 'import-word': c.importWord(); break;
        case 'export-pdf': c.exportPdf(); break;
        case 'export-word': c.exportWord(); break;
        case 'view:preview': setView('preview'); break;
        case 'view:source': setView('source'); break;
        case 'view:wysiwyg': setView('wysiwyg'); break;
        case 'view:split': setView('split'); break;
        case 'view:toggle-outline':
          // 目录只覆盖两个视图，其余视图下明确提示而不是静默无响应
          if (viewRef.current !== 'wysiwyg' && viewRef.current !== 'preview') {
            showTip('目录仅在所见即所得 / 预览视图可用');
            break;
          }
          setOutlineOpen((o) => !o);
          break;
        case 'quit': c.quit(); break;
      }
    });
    window.elitor.onFileOpened((p) => commandsRef.current.openPathGuarded(p));
    // 订阅完成后再通知主进程投递启动参数里的文件；避免打开事件早于 listener 丢失
    window.elitor.rendererReady();
    window.elitor.onConfirmClose(({ reason }) => {
      // 主进程拦截到关闭/退出且文档有未保存更改。
      // 用 modifiedRef：这个订阅只注册一次，闭包里的 modified 会是初始值。
      if (!modifiedRef.current) {
        if (reason === 'quit') void window.elitor.quit();
        else void window.elitor.closeWindow();
        return;
      }
      pendingRef.current = reason === 'quit' ? 'quit' : 'close';
      setUnsavedOpen(true);
    });
    // 拖文件到窗口打开
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.vditor')) return; // 编辑器内图片拖入交给 Vditor
      e.preventDefault();
      const f = e.dataTransfer?.files?.[0];
      if (!f) return;
      const p = window.elitor.getPathForFile(f);
      const ext = window.elitor.path.extname(p || '').slice(1).toLowerCase();
      if (p && TEXT_EXT.has(ext)) commandsRef.current.openPathGuarded(p);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // 未保存状态上报主进程（用于关闭拦截）
  useEffect(() => {
    window.elitor.setDocModified(modified);
  }, [modified]);

  // 窗口标题跟随文件名
  useEffect(() => {
    document.title = `${modified ? '● ' : ''}${file.name} — Elitor`;
  }, [file.name, modified]);

  // 目录面板开合状态持久化
  useEffect(() => {
    try {
      localStorage.setItem(OUTLINE_KEY, outlineOpen ? '1' : '0');
    } catch {
      /* 存储不可用则忽略 */
    }
  }, [outlineOpen]);

  /* ---------------- 渲染 ---------------- */
  const baseDir = file.path ? window.elitor.path.dirname(file.path) : null;
  const editorKey = `${view}-${docId}`;
  // 目录依赖「渲染出的标题 DOM」，只在 wysiwyg / preview 两个视图下成立
  const outlineAvailable = view === 'wysiwyg' || view === 'preview';
  // 不额外等 contentRoot：面板先占位，内容根就绪后自然填充，避免布局跳动
  const showOutline = outlineOpen && outlineAvailable;

  return (
    <TooltipProvider>
      <div className="app-root">
        <Toolbar
          view={view}
          onViewChange={setView}
          onNew={newFile}
          onOpen={open}
          onSave={save}
          onSaveAs={saveAs}
          onImportWord={importWord}
          onExportPdf={exportPdf}
          onExportWord={exportWord}
          recent={recent}
          onOpenRecent={(p) => void openPath(p)}
          fileName={file.name}
          modified={modified}
          outlineOpen={outlineOpen}
          outlineAvailable={outlineAvailable}
          onToggleOutline={() => setOutlineOpen((o) => !o)}
        />

        <div className="app-editor">
          {showOutline && (
            <OutlinePanel root={contentRoot} onClose={() => setOutlineOpen(false)} />
          )}

          <div className="app-editor-main">
            {view === 'wysiwyg' && (
              <VditorView
                key={editorKey}
                mode="wysiwyg"
                value={content}
                baseDir={baseDir}
                onContentRoot={setContentRoot}
                onValueChange={(md) => {
                  setContentBoth(md);
                  setModified(true);
                }}
              />
            )}
            {view === 'split' && (
              <VditorView
                key={editorKey}
                mode="sv"
                value={content}
                baseDir={baseDir}
                onValueChange={(md) => {
                  setContentBoth(md);
                  setModified(true);
                }}
              />
            )}
            {view === 'source' && (
              <SourceView
                key={editorKey}
                value={content}
                onValueChange={(md) => {
                  setContentBoth(md);
                  setModified(true);
                }}
              />
            )}
            {view === 'preview' && (
              <PreviewView
                key={`preview-${docId}`}
                value={content}
                baseDir={baseDir}
                onContentRoot={setContentRoot}
              />
            )}
          </div>
        </div>

        <StatusBar
          fileName={file.name}
          filePath={file.path}
          content={content}
          modified={modified}
          view={view}
        />

        {/* 未保存确认 */}
        <Dialog open={unsavedOpen} onOpenChange={(o) => { if (!o) setUnsavedOpen(false); }}>
          <DialogContent>
            <DialogTitle>未保存的更改</DialogTitle>
            <DialogDescription>
              “{file.name}” 有尚未保存的更改，是否先保存？
            </DialogDescription>
            <DialogFooter>
              <Button variant="secondary" onClick={() => setUnsavedOpen(false)}>
                取消
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setUnsavedOpen(false);
                  void (async () => {
                    if (await saveCurrent()) runPending();
                  })();
                }}
              >
                保存
              </Button>
              <Button
                variant="destructive"
                onClick={() => {
                  setUnsavedOpen(false);
                  runPending();
                }}
              >
                不保存
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* 轻提示 */}
        {tip && (
          <div className="pointer-events-none fixed bottom-12 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-2 text-sm text-white shadow-lg">
            {tip}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
