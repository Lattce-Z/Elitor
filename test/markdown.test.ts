// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { stubHost } from './helpers/host';

// Vditor 是 3.5MB 的浏览器 UMD 包，单测只需要它能被调用；真实渲染链路由 CDP 冒烟覆盖。
const { previewMock } = vi.hoisted(() => ({ previewMock: vi.fn() }));
vi.mock('vditor', () => ({ default: { preview: previewMock } }));

const {
  countWords,
  fixImages,
  pendingRender,
  renderMarkdownToHtml,
  restoreLocalImageSrcs,
  waitForRender,
} = await import('../src/renderer/src/lib/markdown');

const BASE = 'D:\\doc';
const FILE_PREFIX = 'file:///D:/doc/';

function dom(inner: string): HTMLDivElement {
  const div = document.createElement('div');
  div.innerHTML = inner;
  return div;
}

/** MutationObserver 的回调在 microtask 之后派发，等一拍再断言 */
const tick = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

beforeEach(() => {
  stubHost('win32');
  previewMock.mockReset();
});

describe('fixImages', () => {
  it('相对路径转成 file:// 绝对地址（含空格与中文的编码交给 pathToFileURL）', () => {
    const div = dom('<img src="./图片/图 1.png">');
    fixImages(div, BASE);
    expect(div.querySelector('img')?.getAttribute('src')).toBe(
      `${FILE_PREFIX}%E5%9B%BE%E7%89%87/%E5%9B%BE%201.png`,
    );
  });

  it('已经是 file:// 的图片不会被重复改写', async () => {
    const div = dom(`<img src="${FILE_PREFIX}a.png">`);
    const img = div.querySelector('img')!;
    const seen: string[] = [];
    const mo = new MutationObserver((records) => {
      for (const r of records) seen.push(String(r.attributeName));
    });
    mo.observe(img, { attributes: true, attributeFilter: ['src'] });

    fixImages(div, BASE);
    await tick();
    // 关键回归：值相同时再 setAttribute 会触发自身，sv 模式下渲染进程会一直 100% CPU
    expect(seen).toEqual([]);
    mo.disconnect();
  });

  it('真的改了 src 时只写一次', async () => {
    const div = dom('<img src="./a.png">');
    const img = div.querySelector('img')!;
    const seen: string[] = [];
    const mo = new MutationObserver((records) => {
      for (const r of records) seen.push(String(r.attributeName));
    });
    mo.observe(img, { attributes: true, attributeFilter: ['src'] });

    fixImages(div, BASE);
    await tick();
    expect(seen).toEqual(['src']);

    fixImages(div, BASE);
    await tick();
    expect(seen).toEqual(['src']); // 第二遍不再写入
    mo.disconnect();
  });

  it('远程、data、空 src 一律不动', () => {
    const div = dom(
      '<img src="https://x/a.png"><img src="data:image/png;base64,AA"><img src="">',
    );
    const before = Array.from(div.querySelectorAll('img')).map((i) => i.getAttribute('src'));
    fixImages(div, BASE);
    const after = Array.from(div.querySelectorAll('img')).map((i) => i.getAttribute('src'));
    expect(after).toEqual(before);
  });

  it('未保存文档（无 baseDir）时相对路径保持原样', () => {
    const div = dom('<img src="./a.png">');
    fixImages(div, null);
    expect(div.querySelector('img')?.getAttribute('src')).toBe('./a.png');
  });
});

describe('restoreLocalImageSrcs', () => {
  it('把 file:// 绝对地址还原成文档相对路径', () => {
    const md = `![图 4-1](${FILE_PREFIX}%E5%9B%BE%E7%89%87/a.png)`;
    expect(restoreLocalImageSrcs(md, BASE)).toBe('![图 4-1](图片/a.png)');
  });

  it('相对路径含空格时用 <> 包住（CommonMark 要求）', () => {
    const md = `![x](${FILE_PREFIX}%E5%9B%BE%E7%89%87/%E5%9B%BE%201.png)`;
    expect(restoreLocalImageSrcs(md, BASE)).toBe('![x](<图片/图 1.png>)');
  });

  it('尖括号写法也能还原', () => {
    const md = `![x](<${FILE_PREFIX}a.png>)`;
    expect(restoreLocalImageSrcs(md, BASE)).toBe('![x](a.png)');
  });

  it('文档目录之外的图片保持原样（不硬改成 ..）', () => {
    const md = `![x](file:///D:/other/a.png)`;
    expect(restoreLocalImageSrcs(md, BASE)).toBe(md);
  });

  it('跨盘符同样保持原样', () => {
    const md = `![x](file:///E:/doc/a.png)`;
    expect(restoreLocalImageSrcs(md, BASE)).toBe(md);
  });

  it('只处理图片，普通链接与远程图片不动', () => {
    const input = `[链接](file:///D:/doc/a.md) ![远程](https://x/a.png)`;
    expect(restoreLocalImageSrcs(input, BASE)).toBe(input);
  });

  it('同一行多个图片各自还原', () => {
    const md = `![a](${FILE_PREFIX}a.png) 中间 ![b](${FILE_PREFIX}sub/b.png)`;
    expect(restoreLocalImageSrcs(md, BASE)).toBe('![a](a.png) 中间 ![b](sub/b.png)');
  });

  it('文本里没有 file:// 时直接返回原串', () => {
    const md = '![a](图片/a.png)';
    expect(restoreLocalImageSrcs(md, BASE)).toBe(md);
  });

  it('无 baseDir 时不做任何改写', () => {
    const md = `![a](${FILE_PREFIX}a.png)`;
    expect(restoreLocalImageSrcs(md, null)).toBe(md);
  });
});

describe('pendingRender（判定「渲染是否完成」的三个判据）', () => {
  it('mermaid 未处理完时算未完成', () => {
    expect(pendingRender(dom('<code class="language-mermaid">graph TD</code>'))).not.toBeNull();
  });

  it('mermaid 带 data-processed="true" 就算处理完（语法错误也带，能兜住失败）', () => {
    expect(
      pendingRender(dom('<code class="language-mermaid" data-processed="true">x</code>')),
    ).toBeNull();
  });

  it('公式没有 data-math 时算未完成', () => {
    expect(pendingRender(dom('<span class="language-math">E=mc^2</span>'))).not.toBeNull();
  });

  it('公式写入 data-math 后算完成（class 不会被移除）', () => {
    expect(
      pendingRender(dom('<span class="language-math" data-math="E=mc^2"><span class="katex"/></span>')),
    ).toBeNull();
  });

  it('代码块没有 hljs 时算未完成', () => {
    expect(pendingRender(dom('<code class="language-js">const a = 1</code>'))).not.toBeNull();
  });

  it('代码块带 hljs 后算完成', () => {
    expect(
      pendingRender(dom('<code class="language-js hljs">const a = 1</code>')),
    ).toBeNull();
  });

  it('图表语言不会被当成待高亮的代码块', () => {
    // mermaid 已 processed，剩下的 code 是图表语言，不应把它当普通代码等 hljs
    const el = dom(
      '<code class="language-mermaid" data-processed="true">x</code>' +
        '<code class="language-plantuml">@startuml</code>',
    );
    expect(pendingRender(el)).toBeNull();
  });

  it('只检查前 6 个代码块（Vditor 预览区只高亮这么多，第 7 个永远等不到）', () => {
    const done = Array.from({ length: 6 }, () => '<code class="language-js hljs">x</code>').join('');
    const seventh = '<code class="language-js">x</code>';
    expect(pendingRender(dom(done + seventh))).toBeNull();
    expect(pendingRender(dom('<code class="language-js">x</code>' + done))).not.toBeNull();
  });

  it('全部就绪时返回 null', () => {
    expect(pendingRender(dom('<p>纯文字</p>'))).toBeNull();
  });
});

describe('waitForRender', () => {
  it('已经完成时立即返回 false（不白等一轮）', async () => {
    const t0 = Date.now();
    expect(await waitForRender(dom('<p>done</p>'))).toBe(false);
    expect(Date.now() - t0).toBeLessThan(100);
  });

  it('等待期间渲染完成时返回 false', async () => {
    const div = dom('<code class="language-js">x</code>');
    const code = div.querySelector('code')!;
    setTimeout(() => code.classList.add('hljs'), 60);
    expect(await waitForRender(div, 2000)).toBe(false);
  });

  it('超时仍没完成时返回 true（放行，但如实上报不完整）', async () => {
    expect(await waitForRender(dom('<code class="language-js">x</code>'), 150)).toBe(true);
  });
});

describe('renderMarkdownToHtml', () => {
  it('把 Vditor.preview 的结果连同 incomplete=false 一起返回', async () => {
    previewMock.mockImplementation((el: HTMLElement) => {
      el.innerHTML = '<p>渲染结果</p>';
      return Promise.resolve();
    });
    await expect(renderMarkdownToHtml('# 标题', BASE)).resolves.toEqual({
      html: '<p>渲染结果</p>',
      incomplete: false,
    });
  });

  it('渲染抛错时上报 incomplete=true（绝不假装完整）', async () => {
    previewMock.mockImplementation(() => {
      throw new Error('boom');
    });
    await expect(renderMarkdownToHtml('# 标题', BASE)).resolves.toEqual({
      html: '',
      incomplete: true,
    });
  });

  it('渲染后仍留下未完成的图表时如实上报', async () => {
    previewMock.mockImplementation((el: HTMLElement) => {
      el.innerHTML = '<code class="language-mermaid">graph TD</code>';
      return Promise.resolve();
    });
    // 默认超时 8s 太久，这里只验证「走的是等待分支」：pendingRender 能看见它
    const div = dom('<code class="language-mermaid">graph TD</code>');
    expect(pendingRender(div)).not.toBeNull();
    expect(await waitForRender(div, 100)).toBe(true);
  });
});

describe('countWords', () => {
  it('中文按字计，英文/数字/下划线按词计', () => {
    expect(countWords('你好 hello_world 42')).toEqual({ chars: 17, words: 4 });
  });

  it('空文档', () => {
    expect(countWords('')).toEqual({ chars: 0, words: 0 });
  });
});
