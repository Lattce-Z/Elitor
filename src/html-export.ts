import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

/**
 * HTML 单文件导出的纯逻辑（不碰 Electron API，便于单独测试）。
 * 主进程负责提供 readAsset：读 Vditor 随包资源（开发/打包两套路径）。
 */
export type ReadAsset = (...parts: string[]) => Promise<Buffer | null>;

// 导出物是要归档或发给别人的单个文件，所以样式、图片、公式字体全部内联：
// 不依赖原文档目录，也不依赖网络。mermaid 等图表在渲染阶段已经变成内联 SVG。
export const EXPORT_CSS = `
  html { background: #f1f5f9; }
  body { margin: 0; padding: 32px 16px; background: #f1f5f9; }
  .export-content {
    box-sizing: border-box; max-width: 830px; margin: 0 auto; padding: 40px 48px;
    background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(15, 23, 42, 0.12);
    font-size: 15px; line-height: 1.75; color: #1f2937;
  }
  .export-content img { max-width: 100%; }
  /* 链接要和正文区分开：导出/打印时没有编辑器主题变量，直接写死强调色 */
  .export-content a {
    color: #0284c7; text-decoration: underline;
    text-decoration-thickness: 1px; text-underline-offset: 2px;
  }
  /* mermaid 等图表输出的 SVG 宽度是 100%，不约束会顶出正文宽度 */
  .export-content svg { max-width: 100%; height: auto; }
  .export-content pre { background: #f6f8fa; padding: 12px 14px; border-radius: 6px; overflow-x: auto; }
  .export-content code { font-family: Consolas, Menlo, monospace; }
  .export-content table { border-collapse: collapse; }
  .export-content th, .export-content td { border: 1px solid #d1d5db; padding: 6px 10px; }
  @media (max-width: 680px) {
    body { padding: 0; }
    .export-content { padding: 20px; border-radius: 0; box-shadow: none; }
  }
  @media print {
    html, body { background: #fff; }
    body { padding: 0; }
    .export-content { max-width: none; padding: 0; border-radius: 0; box-shadow: none; }
  }
`;

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.ico': 'image/x-icon',
};

export function escapeHtmlText(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}

/** 渲染结果里的本地图片是 file:// 绝对路径，导出后换台机器就裂；统一转成 data URL */
export async function inlineLocalImages(
  html: string,
): Promise<{ html: string; missing: number }> {
  const refs = new Set<string>();
  for (const m of html.matchAll(/<img\b[^>]*?\ssrc=(["'])(file:[^"']+)\1/gi)) refs.add(m[2]);
  const inlined = new Map<string, string>();
  let missing = 0;
  for (const url of refs) {
    try {
      const abs = fileURLToPath(url);
      const buf = await fs.readFile(abs);
      const mime = IMAGE_MIME[path.extname(abs).toLowerCase()] ?? 'application/octet-stream';
      inlined.set(url, `data:${mime};base64,${buf.toString('base64')}`);
    } catch {
      // 图片被删或不可读：保留原 src，至少本机打开还能看到，并回传给界面提示
      missing += 1;
    }
  }
  if (inlined.size === 0) return { html, missing };
  const out = html.replace(
    /(<img\b[^>]*?\ssrc=)(["'])(file:[^"']+)\2/gi,
    (all, head: string, q: string, url: string) => {
      const dataUrl = inlined.get(url);
      return dataUrl ? `${head}${q}${dataUrl}${q}` : all;
    },
  );
  return { html: out, missing };
}

// 公式是 KaTeX 生成的 HTML，靠 katex.min.css 和配套字体还原版式；Vditor 的 index.css 不含它们。
// 单文件导出必须内联，否则在别处打开只剩一堆错位的 span。
// 字体只取 woff2：woff/ttf 会让体积多出一倍多，而现代浏览器全都支持 woff2。
export async function katexInlineCss(readAsset: ReadAsset): Promise<string> {
  const buf = await readAsset('js', 'katex', 'katex.min.css');
  if (!buf) return '';
  let css = buf
    .toString('utf-8')
    .replace(
      /,\s*url\((["']?)fonts\/[^)"']+\.(?:woff|ttf)\1\)\s*format\((["']?)(?:woff|truetype)\2\)/g,
      '',
    );
  const names = new Set<string>();
  for (const m of css.matchAll(/url\((["']?)fonts\/([^)"']+\.woff2)\1\)/g)) names.add(m[2]);
  for (const name of names) {
    const font = await readAsset('js', 'katex', 'fonts', name);
    if (!font) continue;
    const dataUrl = `data:font/woff2;base64,${font.toString('base64')}`;
    css = css.split(`url(fonts/${name})`).join(`url(${dataUrl})`);
  }
  return css;
}

/** 把渲染好的正文 HTML 组装成自包含的完整文档 */
export async function buildExportHtml(payload: {
  html: string;
  title: string;
  readAsset: ReadAsset;
}): Promise<{ doc: string; missing: number }> {
  const { readAsset } = payload;
  // 代码块的复制按钮容器里塞着隐藏 textarea，静态页里没有意义
  const cleaned = payload.html.replace(/<div class="vditor-copy"[^>]*>[\s\S]*?<\/div>/g, '');
  const { html, missing } = await inlineLocalImages(cleaned);
  // 浏览器标签页上显示文档名就够了，不必带 .md
  const docTitle = escapeHtmlText(payload.title.replace(/\.[^.]+$/, ''));

  const vditorCss = await readAsset('index.css');
  const head = [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${docTitle}</title>`,
    '<style>',
    vditorCss ? vditorCss.toString('utf-8') : '',
    '</style>',
  ];

  // 只有真的存在公式时才背上 300KB 左右的字体，纯文字文档的导出物保持轻量
  if (/class=["'][^"']*\bkatex\b/.test(html)) {
    const mathCss = await katexInlineCss(readAsset);
    if (mathCss) head.push('<style>', mathCss, '</style>');
  }

  const hljs = await readAsset('js', 'highlight.js', 'styles', 'github.min.css');
  if (hljs) head.push('<style>', hljs.toString('utf-8'), '</style>');

  head.push('<style>', EXPORT_CSS, '</style>', '</head>');

  const doc = [
    ...head,
    '<body>',
    '<div class="vditor-reset export-content">',
    html,
    '</div>',
    '</body>',
    '</html>',
  ].join('\n');

  return { doc, missing };
}
