// jsdom 环境里 `node:url` 被解析成 jsdom 自带的那份（只有 URL/URLSearchParams，
// 没有 toFileURL / fileURLToPath），所以测试不能直接 import 它们。
// 生产代码用的是 Electron preload 里的真 node:url，这里按同样的规则手写等价实现：
// 只处理测试用到的形态（普通本地路径、含中文/空格/`#`/`?` 的文件名）。
import nodePath from 'node:path';

export function toFileURL(abs: string): string {
  const forward = abs.replace(/\\/g, '/');
  const withRoot = forward.startsWith('/') ? forward : `/${forward}`;
  // Windows 盘符要写成 file:///D:/…，POSIX 的绝对路径天然是 file:///home/…
  return new URL(`file://${withRoot}`).href;
}

export function fileURLToPath(url: string): string {
  const parsed = new URL(url);
  if (parsed.protocol !== 'file:') throw new TypeError(`not a file URL: ${url}`);
  let p = decodeURIComponent(parsed.pathname);
  if (process.platform === 'win32' || /^\/[A-Za-z]:/.test(p)) {
    p = p.replace(/^\/([A-Za-z]:)/, '$1').replace(/\//g, '\\');
  }
  return p;
}

export type Platform = 'win32' | 'linux';

/** 按目标平台把 `window.elitor` 灌成渲染进程里看到的样子 */
export function stubHost(platform: Platform): void {
  const p = platform === 'win32' ? nodePath.win32 : nodePath.posix;
  const host = {
    platform,
    vditorCdn: '',
    path: {
      toFileURL,
      fileURLToPath: (u: string) => (platform === 'win32' ? fileURLToPath(u) : posixFromUrl(u)),
      relative: p.relative,
      isAbsolute: p.isAbsolute,
      resolve: p.resolve,
    },
  };
  (globalThis as unknown as { window: { elitor: unknown } }).window.elitor = host;
}

/** POSIX 平台的 fileURLToPath：不做盘符转换 */
function posixFromUrl(url: string): string {
  return decodeURIComponent(new URL(url).pathname);
}
