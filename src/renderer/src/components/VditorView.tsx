import { useEffect, useRef } from 'react';
import Vditor from 'vditor';
import { fixImages, linkBaseFor } from '../lib/markdown';

export type VditorMode = 'wysiwyg' | 'sv';

interface Props {
  mode: VditorMode;
  value: string;
  baseDir: string | null;
  onValueChange: (md: string) => void;
  /** 上抛内容根（同时是滚动容器），供目录面板扫描标题；仅 wysiwyg 模式下给出 */
  onContentRoot?: (el: HTMLElement | null) => void;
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

// 图片一律以 base64 内嵌：单文件绿色便携、无路径解析问题、各模式渲染一致。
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

// wysiwyg 模式下把本地路径图片内嵌为 base64：裸路径（如 D:\a.png、./a.png）浏览器无法加载，
// 转成 data URL 即可显示；Vditor 的 DOM2Md 随后会把 base64 写回 Markdown，符合项目“图片一律 base64 内嵌”策略
async function localImgToBase64(root: HTMLElement, baseDir: string | null): Promise<void> {
  const pending: Promise<void>[] = [];
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!src || /^(https?:|data:|file:|blob:)/i.test(src)) return;
    if (img.dataset.elitorLocalImg === 'busy') return; // 防并发重复读取
    img.dataset.elitorLocalImg = 'busy';
    let abs: string | null = null;
    if (/^[a-zA-Z]:[\\/]/.test(src)) {
      abs = src; // 用户写了 Windows 绝对路径
    } else if (baseDir && (src.startsWith('/') || src.startsWith('\\'))) {
      abs = baseDir + src.replace(/^[\\/]+/, '\\');
    } else if (baseDir) {
      abs = baseDir + '\\' + src;
    }
    if (!abs) {
      // 未保存文档（无 baseDir）时相对路径无从解析，保持原样
      delete img.dataset.elitorLocalImg;
      return;
    }
    pending.push(
      window.elitor
        .readImageAsDataUrl(abs)
        .then((r) => {
          if (r.ok) img.setAttribute('src', r.dataUrl); // 替换后再次触发观察时已被 data: 跳过
          delete img.dataset.elitorLocalImg;
        })
        .catch(() => {
          delete img.dataset.elitorLocalImg;
        }),
    );
  });
  await Promise.all(pending);
}

export function VditorView({ mode, value, baseDir, onValueChange, onContentRoot }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const vdRef = useRef<Vditor | null>(null);

  // 必须走 ref 镜像：App 每次按键都会重渲染并传入新的函数引用，
  // 若把它写进下面的 useEffect 依赖，会导致每次输入都 destroy + new Vditor
  const onRootRef = useRef(onContentRoot);
  onRootRef.current = onContentRoot;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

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
      input: (v) => onValueChange(v),
      after: () => {
        vdRef.current = vd;
        // 目录面板需要的是「能滚动的那个元素」，也就是 wysiwyg 的 <pre class="vditor-reset">
        onRootRef.current?.(mode === 'wysiwyg' ? (vd.vditor.wysiwyg?.element ?? null) : null);
        // 分栏模式：预览窗里手动写的相对图片路径 -> 绝对 file:// 显示
        if (mode === 'sv' && baseDir) {
          const observer = new MutationObserver(() => fixImages(host, baseDir));
          observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
          fixImages(host, baseDir);
          (vd as unknown as { __elitorObs?: MutationObserver }).__elitorObs = observer;
        }
        // 所见即所得模式：本地路径图片 -> base64 内嵌显示（不依赖打包版 file:// 页面）
        if (mode === 'wysiwyg') {
          const observer = new MutationObserver(() => {
            void localImgToBase64(host, baseDir);
          });
          observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
          void localImgToBase64(host, baseDir);
          (vd as unknown as { __elitorObs?: MutationObserver }).__elitorObs = observer;
        }
      },
    });

    return () => {
      onRootRef.current?.(null); // 必须在 destroy 之前置空，避免目录面板监听已销毁的 DOM
      try {
        (vd as unknown as { __elitorObs?: MutationObserver }).__elitorObs?.disconnect();
      } catch {
        /* 清理观察器失败不影响销毁 */
      }
      vd.destroy();
      vdRef.current = null;
    };
    // 父组件以 key=view-file 强制重挂载；baseDir 变化即换文件，一并重建
  }, [mode, baseDir]);

  return (
    <div className="editor-pane" data-vditor-mode={mode}>
      <div ref={hostRef} className="vditor-host" style={{ height: '100%' }} />
    </div>
  );
}
