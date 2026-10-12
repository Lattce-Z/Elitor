import { useEffect, useRef } from 'react';
import Vditor from 'vditor';
import { fixImages, linkBaseFor } from '../lib/markdown';

export type VditorMode = 'wysiwyg' | 'sv';

interface Props {
  mode: VditorMode;
  value: string;
  baseDir: string | null;
  onValueChange: (md: string) => void;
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

// 图片一律以 base64 内嵌：单文件绿色便携、无路径解析问题、各模式渲染一致
async function insertImagesAsBase64(files: File[]): Promise<string> {
  const data: { url: string; name: string }[] = [];
  for (const f of files) {
    try {
      data.push({ url: await fileToDataUrl(f), name: f.name });
    } catch {
      /* 跳过无法读取的文件 */
    }
  }
  return JSON.stringify({ code: 0, msg: '', data });
}

export function VditorView({ mode, value, baseDir, onValueChange }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const vdRef = useRef<Vditor | null>(null);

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
        handler: (files) => insertImagesAsBase64(files),
      },
      input: (v) => onValueChange(v),
      after: () => {
        vdRef.current = vd;
        // 分栏模式：预览窗里手动写的相对图片路径 -> 绝对 file:// 显示
        if (mode === 'sv' && baseDir) {
          const observer = new MutationObserver(() => fixImages(host, baseDir));
          observer.observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ['src'] });
          fixImages(host, baseDir);
          (vd as unknown as { __elitorObs?: MutationObserver }).__elitorObs = observer;
        }
      },
    });

    return () => {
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
