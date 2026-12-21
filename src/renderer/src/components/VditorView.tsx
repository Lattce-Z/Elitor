import { useEffect, useRef } from 'react';
import Vditor from 'vditor';
import { fixImages, linkBaseFor, restoreLocalImageSrcs } from '../lib/markdown';
import {
  createTextareaSearchAdapter,
  createWysiwygSearchAdapter,
  type EditorSearchAdapter,
} from '../lib/search-adapters';

export type VditorMode = 'wysiwyg' | 'sv';

interface Props {
  mode: VditorMode;
  value: string;
  baseDir: string | null;
  onValueChange: (md: string) => void;
  /** 上抛内容根（同时是滚动容器），供目录面板扫描标题；仅 wysiwyg 模式下给出 */
  onContentRoot?: (el: HTMLElement | null) => void;
  /** 切回标签时恢复的滚动位置（仅挂载时读取） */
  initialScrollTop?: number;
  /** 滚动时回调（写入 ref 映射，不上抛 state，避免每次滚动重渲染） */
  onScrollTopChange?: (top: number) => void;
  /** 编辑器就绪后上抛搜索适配器；卸载时传 null */
  onSearchAdapter?: (adapter: EditorSearchAdapter | null) => void;
}

const TOOLBAR: Array<string | { name: string; tip: string }> = [
  'undo',
  'redo',
  '|',
  'headings',
  'bold',
  'italic',
  'strike',
  '|',
  'list',
  'ordered-list',
  'check',
  '|',
  'inline-code',
  'code',
  '|',
  'link',
  'table',
  'upload',
  '|',
  'fullscreen',
];

function fileToDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('读取图片失败'));
    r.readAsDataURL(f);
  });
}

function imageAltFrom(name: string): string {
  const alt = name.replace(/\.[^.]+$/, '').replace(/[\[\]()!]/g, '_').trim();
  return alt || 'image';
}

// 工具栏插入/拖入的图片以 base64 内嵌：单文件绿色便携、无需落盘。
// （文档里手写的本地路径图片不是这条路径，见下方 after 里的 fixImages。）
// Vditor 4 约定 upload.handler 返回 string 时会被当作“错误信息”直接显示在提示条上（且不会插入任何内容），
// 返回 null 才是成功；插入动作必须由 handler 自己完成（vd.insertMD 插入 Markdown）。
async function insertImagesAsMarkdown(vd: Vditor, files: File[]): Promise<string | null> {
  const lines: string[] = [];
  let failed = 0;
  for (const f of files) {
    try {
      lines.push(`![${imageAltFrom(f.name)}](${await fileToDataUrl(f)})`);
    } catch {
      failed++;
    }
  }
  if (lines.length === 0) return '图片读取失败，请重试';
  vd.insertMD(lines.join('\n'));
  return failed > 0 ? `已插入 ${lines.length} 张，${failed} 张读取失败` : null;
}

// 本地路径图片的显示统一走 lib/markdown.ts 的 fixImages（改成 file:// 直连），
// 不再读字节流转 base64：md 里保留相对路径，图片按需由浏览器加载。

export function VditorView({
  mode,
  value,
  baseDir,
  onValueChange,
  onContentRoot,
  initialScrollTop,
  onScrollTopChange,
  onSearchAdapter,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const vdRef = useRef<Vditor | null>(null);

  // 必须走 ref 镜像：App 每次按键都会重渲染并传入新的函数引用，
  // 若把它写进下面的 useEffect 依赖，会导致每次输入都 destroy + new Vditor
  const onRootRef = useRef(onContentRoot);
  onRootRef.current = onContentRoot;
  const onScrollRef = useRef(onScrollTopChange);
  onScrollRef.current = onScrollTopChange;
  const onSearchAdapterRef = useRef(onSearchAdapter);
  onSearchAdapterRef.current = onSearchAdapter;
  const onValueChangeRef = useRef(onValueChange);
  onValueChangeRef.current = onValueChange;
  // 只取挂载时的初始值：父组件以 key=tabId-view 强制重挂载，重挂载即换标签/视图
  const initialScrollTopRef = useRef(initialScrollTop ?? 0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let scrollEl: HTMLElement | null = null;
    let restoreRaf = 0;
    let searchAdapter: EditorSearchAdapter | null = null;
    // 用户输入后、Vditor 防抖回调 input 之前为 true；避免未编辑的标签在 flushValue 时
    // 被 Vditor 规范化后的文本误判为「有改动」
    let hasPendingInput = false;
    const onInput = () => {
      hasPendingInput = true;
    };
    const onScroll = () => {
      if (scrollEl) onScrollRef.current?.(scrollEl.scrollTop);
    };

    const vd = new Vditor(host, {
      mode,
      value,
      lang: 'zh_CN',
      theme: 'classic',
      icon: 'ant',
      height: '100%',
      minHeight: 240,
      placeholder: '输入 Markdown 内容，或使用工具栏插入表格、图片…',
      cache: { enable: false },
      tab: '  ',
      // Vditor 默认 800ms 防抖才回调 options.input；缩短以降低失焦/关窗时读到旧内容的风险
      undoDelay: 200,
      cdn: window.elitor.vditorCdn,
      counter: { enable: true, type: 'markdown' },
      preview: {
        hljs: { enable: true, lineNumber: false, style: 'github' },
        markdown: {
          toc: true,
          sanitize: true,
          gfmAutoLink: true,
          // 仅分栏模式：预览侧把相对图片/链接解析到文档所在目录（源码不被污染）
          linkBase: mode === 'sv' ? linkBaseFor(baseDir) : '',
        },
        math: { engine: 'KaTeX' },
      },
      toolbar: TOOLBAR,
      upload: {
        accept: 'image/*',
        filename: (name) => name.replace(/[\\/:*?"<>|]/g, '_'),
        // Vditor 4 d.ts 把 handler 返回类型声明为 Promise<string> | Promise<null>，
        // 我们返回 Promise<string | null>（运行时完全一致），此处断言桥接
        handler: (files) =>
          insertImagesAsMarkdown(vd, files) as unknown as Promise<string> | Promise<null>,
      },
      // 回写保护：IR 模式下 DOM 里的图片 src 是 file:// 绝对地址，
      // 直接交给上层会把盘符路径写进 Markdown，这里还原成文档相对路径。
      input: (v) => {
        hasPendingInput = false;
        onValueChangeRef.current(restoreLocalImageSrcs(v, baseDir));
      },
      after: () => {
        vdRef.current = vd;
        // 目录面板需要的是「能滚动的那个元素」，也就是 wysiwyg 的 <pre class="vditor-reset">
        onRootRef.current?.(mode === 'wysiwyg' ? (vd.vditor.wysiwyg?.element ?? null) : null);
        // 本地图片：分栏预览窗与所见即所得编辑区都把相对路径改成绝对 file:// 直连
        //（webSecurity: false 已放开 file:// 加载，不需要读字节流转 base64）
        if (baseDir) {
          const observer = new MutationObserver(() => fixImages(host, baseDir));
          observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
          fixImages(host, baseDir);
          (vd as unknown as { __elitorObs?: MutationObserver }).__elitorObs = observer;
        }
        // 滚动位置记忆：wysiwyg 是 <pre class="vditor-reset">；sv 模式的源码窗是 textarea.vditor-sv
        const sv = (vd.vditor as unknown as { sv?: { element?: HTMLElement } }).sv;
        scrollEl = mode === 'wysiwyg' ? (vd.vditor.wysiwyg?.element ?? null) : (sv?.element ?? null);
        if (scrollEl) {
          scrollEl.addEventListener('scroll', onScroll, { passive: true });
          scrollEl.addEventListener('input', onInput);
          const initial = initialScrollTopRef.current;
          if (initial > 0) {
            restoreRaf = requestAnimationFrame(() => {
              if (scrollEl && scrollEl.isConnected) scrollEl.scrollTop = initial;
            });
          }
        }
        // 搜索适配器：wysiwyg 走文本节点 + CSS Highlight API，sv 走 textarea
        const flushValue = () => {
          if (!hasPendingInput) return;
          hasPendingInput = false;
          try {
            onValueChangeRef.current(restoreLocalImageSrcs(vd.getValue(), baseDir));
          } catch {
            hasPendingInput = true; // 读取失败保留标记，下次再试
          }
        };
        if (mode === 'wysiwyg') {
          const root = vd.vditor.wysiwyg?.element;
          if (root) {
            searchAdapter = { ...createWysiwygSearchAdapter(root), flushValue };
            onSearchAdapterRef.current?.(searchAdapter);
          }
        } else {
          const ta = sv?.element;
          if (ta && ta.tagName === 'TEXTAREA') {
            searchAdapter = { ...createTextareaSearchAdapter(ta as HTMLTextAreaElement), flushValue };
            onSearchAdapterRef.current?.(searchAdapter);
          }
        }
      },
    });

    return () => {
      // 卸载前把防抖中的最新内容同步给上层，避免切标签/切视图/关窗前丢失最后一段输入
      try {
        searchAdapter?.flushValue?.();
      } catch {
        /* 忽略 */
      }
      onRootRef.current?.(null); // 必须在 destroy 之前置空，避免目录面板监听已销毁的 DOM
      onSearchAdapterRef.current?.(null);
      try {
        searchAdapter?.clearHighlight();
      } catch {
        /* 忽略 */
      }
      if (restoreRaf) cancelAnimationFrame(restoreRaf);
      if (scrollEl) {
        scrollEl.removeEventListener('scroll', onScroll);
        scrollEl.removeEventListener('input', onInput);
      }
      try {
        (vd as unknown as { __elitorObs?: MutationObserver }).__elitorObs?.disconnect();
      } catch {
        /* 清理观察器失败不影响销毁 */
      }
      vd.destroy();
      vdRef.current = null;
    };
    // 父组件以 key=tabId-view 强制重挂载；baseDir 变化即换文件，一并重建
  }, [mode, baseDir]);

  return (
    <div className="editor-pane" data-vditor-mode={mode}>
      <div ref={hostRef} className="vditor-host" style={{ height: '100%' }} />
    </div>
  );
}
