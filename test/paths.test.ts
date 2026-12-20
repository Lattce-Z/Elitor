// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  decodePathEscapes,
  fileUrl,
  linkBaseFor,
  relativeToDoc,
  resolveLocalPath,
} from '../src/renderer/src/lib/paths';
import { stubHost, toFileURL } from './helpers/host';

// 渲染进程里的 path 是 preload 暴露的「宿主平台」原语，这里按平台灌入等价实现，
// 好在同一台机器上分别验证 Windows 与 POSIX 两套分支（见 test/helpers/host.ts）。

describe('decodePathEscapes', () => {
  it('还原空格与中文的 %XX 编码', () => {
    expect(decodePathEscapes('%E5%9B%BE%E7%89%87/a%20b.png')).toBe('图片/a b.png');
  });

  it('没有百分号时原样返回（不白跑一次 decodeURIComponent）', () => {
    expect(decodePathEscapes('图片/a.png')).toBe('图片/a.png');
  });

  it('文件名本身带 % 导致解码报错时保持原样', () => {
    expect(decodePathEscapes('100%.png')).toBe('100%.png');
    expect(decodePathEscapes('图片/50%off 券.png')).toBe('图片/50%off 券.png');
  });
});

describe('Windows 平台', () => {
  beforeEach(() => stubHost('win32'));

  it('绝对路径原样返回', () => {
    expect(resolveLocalPath('D:\\doc\\图片\\a.png', 'D:\\doc')).toBe('D:\\doc\\图片\\a.png');
    expect(resolveLocalPath('D:/doc/a.png', null)).toBe('D:/doc/a.png');
  });

  it('UNC 路径按原样返回', () => {
    expect(resolveLocalPath('\\\\server\\share\\a.png', null)).toBe('\\\\server\\share\\a.png');
  });

  it('相对路径基于文档目录解析，并先还原 %XX', () => {
    expect(resolveLocalPath('./%E5%9B%BE%E7%89%87/a%20b.png', 'D:\\doc')).toBe(
      'D:\\doc\\图片\\a b.png',
    );
  });

  it('根相对写法（\\img\\a.png）按文档目录处理，不跳到盘符根', () => {
    expect(resolveLocalPath('\\img\\a.png', 'D:\\doc')).toBe('D:\\doc\\img\\a.png');
  });

  it('没有文档目录时相对路径无法解析', () => {
    expect(resolveLocalPath('./a.png', null)).toBeNull();
  });

  it('file:// 交给 fileURLToPath 解码', () => {
    const url = toFileURL('D:\\doc\\图片\\a b.png');
    expect(url).toBe('file:///D:/doc/%E5%9B%BE%E7%89%87/a%20b.png');
    expect(resolveLocalPath(url, null)).toBe('D:\\doc\\图片\\a b.png');
  });

  it('远程、data、blob 一律跳过', () => {
    for (const src of [
      'https://x/a.png',
      'http://x/a.png',
      'data:image/png;base64,AAAA',
      'blob:http://localhost/uuid',
      '   ',
      '',
    ]) {
      expect(resolveLocalPath(src, 'D:\\doc')).toBeNull();
    }
  });

  it('relativeToDoc 输出正斜杠，跨盘符与上级目录返回 null', () => {
    expect(relativeToDoc('D:\\doc\\图片\\a.png', 'D:\\doc')).toBe('图片/a.png');
    expect(relativeToDoc('D:\\doc\\a.png', 'D:\\doc\\sub')).toBeNull();
    expect(relativeToDoc('E:\\other\\a.png', 'D:\\doc')).toBeNull();
    expect(relativeToDoc('D:\\doc\\a.png', null)).toBeNull();
  });

  it('linkBaseFor 生成带结尾斜杠的目录 URL', () => {
    expect(linkBaseFor(null)).toBe('');
    const href = fileUrl('D:\\doc\\图片');
    expect(href).toBe('file:///D:/doc/%E5%9B%BE%E7%89%87');
    expect(linkBaseFor('D:\\doc\\图片')).toBe(`${href}/`);
  });
});

describe('POSIX 平台', () => {
  beforeEach(() => stubHost('linux'));

  it('POSIX 绝对路径原样返回', () => {
    expect(resolveLocalPath('/home/u/doc/a.png', null)).toBe('/home/u/doc/a.png');
  });

  it('协议相对地址（//cdn/…）不是本地文件', () => {
    expect(resolveLocalPath('//cdn.example.com/a.png', '/home/u/doc')).toBeNull();
  });

  it('别的机器上的 Windows 盘符路径不当作本地文件', () => {
    expect(resolveLocalPath('D:\\doc\\a.png', '/home/u/doc')).toBeNull();
    expect(resolveLocalPath('\\\\server\\share\\a.png', '/home/u/doc')).toBeNull();
  });

  it('反斜杠相对路径按 POSIX 语义解析（Windows 写的文档）', () => {
    expect(resolveLocalPath('图片\\a.png', '/home/u/doc')).toBe('/home/u/doc/图片/a.png');
  });

  it('没有文档目录时相对路径无法解析', () => {
    expect(resolveLocalPath('./a.png', null)).toBeNull();
  });
});
