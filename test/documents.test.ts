// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  anyModified,
  createTab,
  dirtyTabIds,
  findTabByPath,
  isPristineWelcome,
  nextActiveAfterClose,
  normalizeForCompare,
  samePath,
  updateTab,
} from '../src/renderer/src/lib/documents';
import { stubHost } from './helpers/host';

const WELCOME = '# 欢迎使用 Elitor\n';

describe('normalizeForCompare', () => {
  it('忽略换行符差异、行尾空白和文末空行', () => {
    expect(normalizeForCompare('# 标题\r\n正文\r\n')).toBe(normalizeForCompare('# 标题\n正文'));
    expect(normalizeForCompare('a   \nb\t')).toBe(normalizeForCompare('a\nb'));
    expect(normalizeForCompare('# 草稿')).toBe(normalizeForCompare('# 草稿\n\n'));
  });

  it('真实内容差异必须保留', () => {
    expect(normalizeForCompare('# 草稿改了没存')).not.toBe('# 磁盘版本');
    expect(normalizeForCompare('a\nb')).not.toBe(normalizeForCompare('a\n\nb'));
  });
});

describe('createTab / updateTab', () => {
  it('默认值正确，id 与 path 相互独立', () => {
    const t = createTab(3, { content: WELCOME });
    expect(t).toEqual({
      id: 3,
      path: null,
      name: '未命名.md',
      content: WELCOME,
      modified: false,
      view: 'wysiwyg',
    });
  });

  it('只更新目标标签，其它标签保持原引用', () => {
    const a = createTab(1, { content: 'a' });
    const b = createTab(2, { content: 'b' });
    const next = updateTab([a, b], 2, { content: 'b2', modified: true });
    expect(next[0]).toBe(a);
    expect(next[1]).toMatchObject({ id: 2, content: 'b2', modified: true });
  });
});

describe('isPristineWelcome', () => {
  const tab = createTab(0, { content: WELCOME });

  it('未改动、无路径、未命名的欢迎页才可被替换', () => {
    expect(isPristineWelcome(tab, WELCOME)).toBe(true);
    expect(isPristineWelcome({ ...tab, modified: true }, WELCOME)).toBe(false);
    expect(isPristineWelcome({ ...tab, path: 'D:\\a.md' }, WELCOME)).toBe(false);
    expect(isPristineWelcome({ ...tab, name: 'a.md' }, WELCOME)).toBe(false);
    expect(isPristineWelcome({ ...tab, content: 'changed' }, WELCOME)).toBe(false);
  });
});

describe('路径比较与查重', () => {
  it('Windows 下忽略盘符与路径大小写，可找到已打开标签', () => {
    stubHost('win32');
    expect(samePath('D:\\Docs\\A.md', 'd:/docs/a.md')).toBe(true);
    const tabs = [
      createTab(1, { content: 'x', path: 'D:\\Docs\\A.md', name: 'A.md' }),
      createTab(2, { content: 'y', path: 'D:\\Docs\\B.md', name: 'B.md' }),
    ];
    expect(findTabByPath(tabs, 'd:/docs/b.md')?.id).toBe(2);
    expect(findTabByPath(tabs, 'D:\\Docs\\C.md')).toBeUndefined();
  });

  it('POSIX 下大小写敏感', () => {
    stubHost('linux');
    expect(samePath('/home/u/A.md', '/home/u/a.md')).toBe(false);
    expect(samePath('/home/u/A.md', '/home/u/./A.md')).toBe(true);
  });

  it('空路径不视为相同', () => {
    stubHost('win32');
    expect(samePath(null, null)).toBe(false);
    expect(samePath(null, 'D:\\a.md')).toBe(false);
  });
});

describe('脏状态与关闭后的活动标签', () => {
  const tabs = [
    createTab(1, { content: 'a', modified: true }),
    createTab(2, { content: 'b' }),
    createTab(3, { content: 'c', modified: true }),
  ];

  it('anyModified / dirtyTabIds 按标签收集', () => {
    expect(anyModified(tabs)).toBe(true);
    expect(anyModified([tabs[1]])).toBe(false);
    expect(dirtyTabIds(tabs)).toEqual([1, 3]);
  });

  it('关闭非活动标签：活动标签不变', () => {
    expect(nextActiveAfterClose(tabs, 1, 2)).toBe(2);
  });

  it('关闭活动标签：优先右邻，没有右邻取左邻', () => {
    expect(nextActiveAfterClose(tabs, 2, 2)).toBe(3);
    expect(nextActiveAfterClose(tabs, 3, 3)).toBe(2);
    expect(nextActiveAfterClose(tabs, 1, 1)).toBe(2);
  });

  it('关闭最后一个标签返回 null', () => {
    expect(nextActiveAfterClose([tabs[0]], 1, 1)).toBeNull();
  });
});
