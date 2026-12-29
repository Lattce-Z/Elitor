import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  EXPORT_CSS,
  buildExportHtml,
  escapeHtmlText,
  inlineLocalImages,
  katexInlineCss,
  type ReadAsset,
} from '../src/html-export';

let tmpDir = '';
// 1x1 PNG，只是为了验证「读文件 -> base64 -> data URL」这条链路
const PNG_BYTES = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

beforeAll(async () => {
  tmpDir = await mkdtemp(path.join(os.tmpdir(), 'elitor-unit-'));
  await writeFile(path.join(tmpDir, '图 1.png'), PNG_BYTES);
  await writeFile(path.join(tmpDir, 'plain.png'), PNG_BYTES);
  await writeFile(path.join(tmpDir, 'vector.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
});

afterAll(async () => {
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

/** 假 readAsset：按 parts 拼 key 命中内存里的资源，并记录调用顺序 */
function fakeAssets(files: Record<string, string | Buffer>): {
  readAsset: ReadAsset;
  calls: string[];
} {
  const calls: string[] = [];
  const readAsset: ReadAsset = async (...parts) => {
    const key = parts.join('/');
    calls.push(key);
    const hit = files[key];
    return hit === undefined ? null : Buffer.from(hit);
  };
  return { readAsset, calls };
}

const url = (name: string): string => pathToFileURL(path.join(tmpDir, name)).href;

describe('escapeHtmlText', () => {
  it('转义 & < > "（文本节点与属性都能用）', () => {
    expect(escapeHtmlText('a & b <c> "d"')).toBe('a &amp; b &lt;c&gt; &quot;d&quot;');
    expect(escapeHtmlText("it's fine")).toBe("it's fine"); // 单引号不需要转义
  });
});

describe('inlineLocalImages', () => {
  it('把 file:// 图片读成 data URL，并保留 MIME', async () => {
    const html = `<p><img src="${url('plain.png')}" alt=""></p>`;
    const { html: out, missing } = await inlineLocalImages(html);
    expect(missing).toBe(0);
    expect(out).toContain(`src="data:image/png;base64,${PNG_BYTES.toString('base64')}"`);
    expect(out).not.toContain('file:');
  });

  it('SVG 用 image/svg+xml，不认作 png', async () => {
    const { html: out } = await inlineLocalImages(`<img src="${url('vector.svg')}">`);
    expect(out).toContain('data:image/svg+xml;base64,');
  });

  it('文件名含空格与中文也能读到', async () => {
    const { html: out, missing } = await inlineLocalImages(`<img src="${url('图 1.png')}">`);
    expect(missing).toBe(0);
    expect(out).toContain('data:image/png;base64,');
  });

  it('单引号属性同样处理', async () => {
    const { html: out } = await inlineLocalImages(`<img alt='x' src='${url('plain.png')}'>`);
    expect(out).toContain("src='data:image/png;base64,");
  });

  it('图片不存在时保留原 src 并计入 missing', async () => {
    const src = url('不存在.png');
    const { html: out, missing } = await inlineLocalImages(`<img src="${src}">`);
    expect(missing).toBe(1);
    expect(out).toBe(`<img src="${src}">`);
  });

  it('同一张图片出现两次只内联一次，结果两处都替换', async () => {
    const src = url('plain.png');
    const { html: out, missing } = await inlineLocalImages(
      `<img src="${src}"><p>间距</p><img src="${src}">`,
    );
    expect(missing).toBe(0);
    expect(out.match(/data:image\/png/g)?.length).toBe(2);
  });

  it('远程地址与 data URL 原样保留', async () => {
    const html = '<img src="https://x/a.png"><img src="data:image/png;base64,AAAA">';
    const { html: out, missing } = await inlineLocalImages(html);
    expect(out).toBe(html);
    expect(missing).toBe(0);
  });

  it('没有本地图片时直接返回原串（不做无谓的 replace）', async () => {
    const html = '<p>纯文字</p>';
    const { html: out } = await inlineLocalImages(html);
    expect(out).toBe(html);
  });
});

describe('katexInlineCss', () => {
  // 真实 katex.min.css 里字体的写法是 url(fonts/X.woff2)，另有 woff/ttf 的兜底分支
  const KATEX_CSS = [
    '@font-face{font-family:KaTeX_Main;src:url(fonts/KaTeX_Main.woff2) format("woff2"),url(fonts/KaTeX_Main.woff) format("woff"),url(fonts/KaTeX_Main.ttf) format("truetype")}',
    '@font-face{font-family:KaTeX_Math;src:url(fonts/KaTeX_Math.woff2) format("woff2")}',
  ].join('\n');

  it('保留 woff2 并内联成 data URL，剔掉 woff/ttf 分支', async () => {
    const { readAsset } = fakeAssets({
      'js/katex/katex.min.css': KATEX_CSS,
      'js/katex/fonts/KaTeX_Main.woff2': 'MAIN',
      'js/katex/fonts/KaTeX_Math.woff2': 'MATH',
    });
    const css = await katexInlineCss(readAsset);
    expect(css).toContain('data:font/woff2;base64,' + Buffer.from('MAIN').toString('base64'));
    expect(css).toContain('data:font/woff2;base64,' + Buffer.from('MATH').toString('base64'));
    expect(css).not.toMatch(/\.woff\)|\.ttf\)/);
  });

  it('字体文件缺失时留下原 url，样式表本身仍然可用', async () => {
    const { readAsset } = fakeAssets({ 'js/katex/katex.min.css': KATEX_CSS });
    const css = await katexInlineCss(readAsset);
    expect(css).toContain('url(fonts/KaTeX_Main.woff2)');
  });

  it('没有 katex.min.css 时返回空串（调用方据此跳过整个 style 块）', async () => {
    const { readAsset } = fakeAssets({});
    expect(await katexInlineCss(readAsset)).toBe('');
  });
});

describe('buildExportHtml', () => {
  const VDITOR_CSS = '.vditor-reset{color:#000}';
  const HLJS_CSS = '.hljs{background:#fff}';
  const KATEX_CSS =
    '@font-face{font-family:KaTeX_Main;src:url(fonts/KaTeX_Main.woff2) format("woff2")}\n' +
    '.katex{font-family:KaTeX_Main}';

  const baseFiles = {
    'index.css': VDITOR_CSS,
    'js/highlight.js/styles/github.min.css': HLJS_CSS,
    'js/katex/katex.min.css': KATEX_CSS,
  };

  it('组装出自包含文档：DOCTYPE、中文 lang、vditor 样式、hljs 样式、导出样式', async () => {
    const { readAsset } = fakeAssets(baseFiles);
    const { doc } = await buildExportHtml({ html: '<p>正文</p>', title: 'a.md', readAsset });
    expect(doc.startsWith('<!DOCTYPE html>')).toBe(true);
    expect(doc).toContain('<html lang="zh-CN">');
    expect(doc).toContain('<meta charset="utf-8">');
    expect(doc).toContain(VDITOR_CSS);
    expect(doc).toContain(HLJS_CSS);
    expect(doc).toContain(EXPORT_CSS.trim().slice(0, 40));
    expect(doc).toContain('<div class="vditor-reset export-content">');
    expect(doc).toContain('<p>正文</p>');
  });

  it('title 去掉扩展名并转义', async () => {
    const { readAsset } = fakeAssets(baseFiles);
    const { doc } = await buildExportHtml({
      html: '',
      title: '数据结构_实验4.md',
      readAsset,
    });
    expect(doc).toContain('<title>数据结构_实验4</title>');

    const { doc: escaped } = await buildExportHtml({
      html: '',
      title: 'a & b <c>.md',
      readAsset,
    });
    expect(escaped).toContain('<title>a &amp; b &lt;c&gt;</title>');
  });

  it('清掉代码块的复制按钮容器（隐藏 textarea 在静态页里没意义）', async () => {
    const { readAsset } = fakeAssets(baseFiles);
    const html =
      '<pre><div class="vditor-copy"><textarea>代码</textarea><span class="x">' +
      '<svg><use xlink:href="#vditor-icon-copy"></use></svg></span></div>' +
      '<code class="language-js hljs">const a = 1</code></pre>';
    const { doc } = await buildExportHtml({ html, title: 'a.md', readAsset });
    expect(doc).not.toContain('vditor-copy');
    expect(doc).not.toContain('<textarea>');
    expect(doc).toContain('const a = 1');
  });

  it('正文里的本地图片被内联', async () => {
    const { readAsset } = fakeAssets(baseFiles);
    const { doc, missing } = await buildExportHtml({
      html: `<img src="${url('plain.png')}">`,
      title: 'a.md',
      readAsset,
    });
    expect(missing).toBe(0);
    expect(doc).toContain('data:image/png;base64,');
  });

  it('有公式才背 KaTeX 样式；纯文字不读字体', async () => {
    const plain = fakeAssets(baseFiles);
    await buildExportHtml({ html: '<p>纯文字</p>', title: 'a.md', readAsset: plain.readAsset });
    expect(plain.calls).not.toContain('js/katex/katex.min.css');

    const math = fakeAssets({
      ...baseFiles,
      'js/katex/fonts/KaTeX_Main.woff2': 'MAIN',
    });
    const { doc } = await buildExportHtml({
      html: '<span class="katex">E=mc^2</span>',
      title: 'a.md',
      readAsset: math.readAsset,
    });
    expect(math.calls).toContain('js/katex/katex.min.css');
    expect(math.calls).toContain('js/katex/fonts/KaTeX_Main.woff2');
    expect(doc).toContain('.katex{font-family:KaTeX_Main}');
    expect(doc).toContain('data:font/woff2;base64,');
    expect(doc).not.toContain('url(fonts/');
  });

  it('hljs 主题缺失时不影响组装', async () => {
    const { readAsset } = fakeAssets({ 'index.css': VDITOR_CSS });
    const { doc } = await buildExportHtml({ html: '<p>x</p>', title: 'a.md', readAsset });
    expect(doc).toContain(VDITOR_CSS);
    expect(doc).not.toContain(HLJS_CSS);
  });
});

describe('EXPORT_CSS', () => {
  // 回归：mermaid 输出的 SVG 宽度是 100%，不约束会把正文顶出可视区
  it('约束 svg 宽度，并包含窄屏与打印两套媒体查询', () => {
    expect(EXPORT_CSS).toContain('.export-content svg { max-width: 100%; height: auto; }');
    expect(EXPORT_CSS).toContain('@media (max-width: 680px)');
    expect(EXPORT_CSS).toContain('@media print');
  });

  // 回归：Vditor 的 reset 不给 a 上色，导出的 HTML/PDF 里链接曾和正文同色
  it('链接有独立颜色和下划线', () => {
    expect(EXPORT_CSS).toContain('.export-content a');
    expect(EXPORT_CSS).toMatch(/\.export-content a \{[^}]*color: #0284c7/);
    expect(EXPORT_CSS).toMatch(/\.export-content a \{[^}]*text-decoration: underline/);
  });
});
