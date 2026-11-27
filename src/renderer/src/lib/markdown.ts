// 渲染进程：Markdown 渲染、图片路径处理、Word 导入（导出 docx 在主进程 word-export.ts）
import Vditor from 'vditor';
import * as mammoth from 'mammoth/mammoth.browser.js';
import TurndownService from 'turndown';
import { fileUrl, linkBaseFor, resolveLocalPath } from './paths';

export { linkBaseFor };

/* ------------------------------------------------------------------ */
/* 预览 / 导出 HTML                                                     */
/* ------------------------------------------------------------------ */

// 把相对 / 绝对图片路径修正为 file:// 绝对路径（仅用于只读预览表面）。
// 路径语义统一交给 lib/paths.ts，避免在这里硬编码 Windows 分隔符。
export function fixImages(root: HTMLElement, baseDir: string | null): void {
  root.querySelectorAll('img').forEach((img) => {
    const src = img.getAttribute('src') || '';
    if (!src) return;
    const abs = resolveLocalPath(src, baseDir);
    if (!abs) return;
    const next = fileUrl(abs);
    // 值相同时绝不能 setAttribute：sv 模式的 MutationObserver 监听 src，
    // 重复写入同一个值会再次触发自身，渲染进程会一直 100% CPU（已实测）。
    if (next !== src) img.setAttribute('src', next);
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
