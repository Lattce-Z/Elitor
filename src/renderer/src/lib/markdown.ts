// 渲染进程：Markdown 渲染、图片路径处理、Word 导入（导出 docx 在主进程 word-export.ts）
import Vditor from 'vditor';
import * as mammoth from 'mammoth/mammoth.browser.js';
import TurndownService from 'turndown';
import { fileUrl, linkBaseFor, relativeToDoc, resolveLocalPath } from './paths';

export { linkBaseFor };

/* ------------------------------------------------------------------ */
/* Markdown -> HTML（PDF 导出用）                                       */
/* ------------------------------------------------------------------ */

// 把相对 / 绝对图片路径修正为 file:// 绝对路径（分栏预览、所见即所得编辑区、
// PDF 导出的 HTML 共用）。路径语义统一交给 lib/paths.ts，避免在这里硬编码 Windows 分隔符。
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

/**
 * 把 Markdown 里图片地址中的 `file://<文档目录>/...` 还原成文档相对路径。
 *
 * 为什么要这一步：所见即所得（IR）模式下 DOM 就是文档本体，每次输入都会把 DOM 串回
 * Markdown。而为了让浏览器能直接加载本地图片，DOM 里的 src 被 `fixImages` 改成了
 * `file:///D:/...` 绝对地址；不还原的话，md 里就会被写进带盘符的绝对路径（换机器即失效），
 * 甚至退化成 base64 字节流。
 */
export function restoreLocalImageSrcs(md: string, baseDir: string | null): string {
  if (!baseDir || !md.includes('file://')) return md;
  return md.replace(/!\[([^\]]*)\]\(([^)]*)\)/g, (whole, alt: string, dest: string) => {
    const trimmed = dest.trim();
    const wrapped = trimmed.startsWith('<') && trimmed.endsWith('>');
    const target = (wrapped ? trimmed.slice(1, -1) : trimmed).trim();
    if (!/^file:/i.test(target)) return whole;
    let abs: string;
    try {
      abs = window.elitor.path.fileURLToPath(target);
    } catch {
      return whole;
    }
    const rel = relativeToDoc(abs, baseDir);
    if (!rel) return whole; // 文档目录外的图片保持原样，不强行改成 ..
    // 相对路径含空格时必须用 <> 包住，否则按 CommonMark 根本不算链接
    return `![${alt}](${/\s/.test(rel) ? `<${rel}>` : rel})`;
  });
}

// Vditor 的图表、公式、代码高亮都是**异步**的：`Vditor.preview()` 的 promise 约 20ms 就
// resolve，而此时 mermaid.min.js / katex.min.js / highlight.js 还在加载。静态导出（PDF、
// HTML）要的是最终形态，所以必须等到它们各自落地，否则 PDF 里只剩代码块文本、公式是
// 原始 TeX、代码块没有高亮。
// 三种渲染的「完成」标记各不相同：
//   mermaid    -> 代码块带 data-processed="true"（语法错误时也会带，能兜住失败情形）
//   KaTeX      -> .language-math 的 innerHTML 被换成公式，并写入 data-math（class 不移除）
//   highlight  -> 代码块被加上 hljs class；Vditor 对预览区只高亮前 6 个块，后面的永远
//                 没有 hljs，所以只检查前 6 个，否则会白等到超时
const CHART_LANGS = new Set([
  'mermaid',
  'flowchart',
  'echarts',
  'mindmap',
  'plantuml',
  'markmap',
  'graphviz',
  'abc',
  'smiles',
]);

// 导出给单测：这两个是「什么时候算渲染完成」的唯一判据，最容易随 Vditor 升级悄悄失效。
export function pendingRender(root: HTMLElement): Element | null {
  const chart = root.querySelector('.language-mermaid:not([data-processed="true"])');
  if (chart) return chart;
  const math = root.querySelector('.language-math:not([data-math])');
  if (math) return math;
  const codes = Array.from(root.querySelectorAll('code[class*="language-"]')).slice(0, 6);
  for (const code of codes) {
    const lang = Array.from(code.classList)
      .find((c) => c.startsWith('language-'))
      ?.slice('language-'.length);
    if (lang && CHART_LANGS.has(lang)) continue;
    if (!code.classList.contains('hljs')) return code;
  }
  return null;
}

// 实测首次（含加载 3.5MB mermaid.min.js）约 3.7s，脚本缓存后约 0.2s；
// 超时值留足余量，只作兜底，不影响正常路径的返回时机。
export function waitForRender(root: HTMLElement, timeoutMs = 8000): Promise<boolean> {
  return new Promise((resolve) => {
    const deadline = performance.now() + timeoutMs;
    const tick = () => {
      // 超时也放行（返回 true 表示没等全）：宁可导出成半成品，也不能让「导出」卡死
      if (!pendingRender(root)) return resolve(false);
      if (performance.now() > deadline) return resolve(true);
      setTimeout(tick, 150);
    };
    tick();
  });
}

export interface RenderResult {
  html: string;
  /** 为 true 表示超时放行：图表 / 公式 / 代码高亮没有全部渲染完成，导出物可能是半成品 */
  incomplete: boolean;
}

export function renderMarkdownToHtml(md: string, baseDir: string | null): Promise<RenderResult> {
  return new Promise((resolve) => {
    const div = document.createElement('div');
    let settled = false;
    const finish = (incomplete: boolean) => {
      if (settled) return; // then(done, done) 的失败分支会二次进入，只认第一次
      settled = true;
      fixImages(div, baseDir);
      resolve({ html: div.innerHTML, incomplete });
    };
    const done = () => {
      if (!pendingRender(div)) return finish(false);
      waitForRender(div).then((timedOut) => finish(timedOut), () => finish(true));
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
      // 渲染本身抛错：拿到的 HTML 一定不完整，如实上报
      finish(true);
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
