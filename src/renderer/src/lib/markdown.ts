// 渲染进程：Markdown 渲染、图片路径处理、Word 导入（导出 docx 在主进程 word-export.ts）
import Vditor from 'vditor';
import * as mammoth from 'mammoth/mammoth.browser.js';
import TurndownService from 'turndown';

/* ------------------------------------------------------------------ */
/* 预览 / 导出 HTML                                                     */
/* ------------------------------------------------------------------ */

function fileUrl(abs: string): string {
  const norm = abs.replace(/\\/g, '/');
  const segs = norm.split('/').filter((s, i) => !(i === 0 && s === ''));
  const encoded = segs
    .map((s, i) => (i === 0 && /^[A-Za-z]:$/.test(s) ? s : encodeURIComponent(s)))
    .join('/');
  return 'file:///' + encoded;
}

export function linkBaseFor(dir: string | null): string {
  return dir ? fileUrl(dir) + '/' : '';
}

// 把相对/Windows 绝对图片路径修正为 file:// 绝对路径（仅用于只读预览表面）
export function fixImages(root: HTMLElement, baseDir: string | null): void {
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!src || /^(https?:|data:|file:|blob:)/i.test(src)) return;
    let abs: string | null = null;
    if (/^[a-zA-Z]:[\\/]/.test(src)) {
      abs = src; // 用户写了 Windows 绝对路径
    } else if (baseDir && (src.startsWith('/') || src.startsWith('\\'))) {
      abs = baseDir + src.replace(/^[\\/]+/, '\\');
    } else if (baseDir) {
      abs = baseDir + '\\' + src;
    }
    if (abs) img.setAttribute('src', fileUrl(abs));
  });
}

export function renderMarkdownToHtml(md: string, baseDir: string | null): Promise<string> {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    const done = () => {
      fixImages(div, baseDir);
      resolve(div.innerHTML);
    };
    try {
      Vditor.preview(div, md, {
        mode: 'light',
        cdn: window.elitor.vditorCdn,
        hljs: { enable: true, lineNumber: false, style: 'github' },
        markdown: { toc: true, sanitize: true, linkBase: linkBaseFor(baseDir), gfmAutoLink: true },
        math: { engine: 'KaTeX' },
      }).then(done, done);
    } catch {
      done();
    }
  });
}

/* ------------------------------------------------------------------ */
/* Word 导入（mammoth -> HTML -> turndown -> Markdown）                 */
/* ------------------------------------------------------------------ */
export async function wordBufferToMarkdown(buffer: Uint8Array): Promise<string> {
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
  const result = await mammoth.convertToHtml({ arrayBuffer: ab });
  const turndown = new TurndownService({
    headingStyle: 'atx',
    codeBlockStyle: 'fenced',
    bulletListMarker: '-',
    emDelimiter: '*',
    strongDelimiter: '**',
  });
  return turndown.turndown(result.value);
}

/* ------------------------------------------------------------------ */
/* 统计                                                                */
/* ------------------------------------------------------------------ */
export function countWords(md: string): { chars: number; words: number } {
  return {
    chars: md.length,
    words: (md.match(/[\u4e00-\u9fa5]|[A-Za-z0-9_]+/g) || []).length,
  };
}
