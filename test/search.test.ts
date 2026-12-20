import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SEARCH_OPTIONS,
  escapeRegExp,
  findMatches,
  replaceMatches,
  type SearchOptions,
} from '../src/renderer/src/lib/search';

const opts = (patch: Partial<SearchOptions> = {}): SearchOptions => ({
  ...DEFAULT_SEARCH_OPTIONS,
  ...patch,
});

describe('findMatches 普通文本', () => {
  it('默认忽略大小写，返回全部匹配位置', () => {
    expect(findMatches('Hello hello HELLO', 'hello', opts())).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
      { start: 12, end: 17 },
    ]);
  });

  it('区分大小写时只匹配原样', () => {
    expect(findMatches('Hello hello', 'hello', opts({ caseSensitive: true }))).toEqual([
      { start: 6, end: 11 },
    ]);
  });

  it('普通模式把正则元字符当字面量', () => {
    const text = 'a.b a+b axb';
    expect(findMatches(text, 'a.b', opts())).toEqual([{ start: 0, end: 3 }]);
    expect(findMatches(text, 'a+b', opts())).toEqual([{ start: 4, end: 7 }]);
  });

  it('支持跨行文本与中文', () => {
    const text = '第一行 关键词\n第二行 关键词';
    const m = findMatches(text, '关键词', opts());
    expect(m).toHaveLength(2);
    expect(text.slice(m[1].start, m[1].end)).toBe('关键词');
  });

  it('空查询或无内容返回空数组', () => {
    expect(findMatches('abc', '', opts())).toEqual([]);
    expect(findMatches('', 'abc', opts())).toEqual([]);
  });
});

describe('全词匹配', () => {
  it('不匹配单词内部片段，英文边界正确', () => {
    const text = 'cat category cat_x cat.';
    const m = findMatches(text, 'cat', opts({ wholeWord: true }));
    expect(m.map((x) => text.slice(x.start, x.end))).toEqual(['cat', 'cat']);
    expect(m.map((x) => x.start)).toEqual([0, 19]);
  });

  it('中文连续文本视为一个词，标点处断开', () => {
    const text = '这是词，词。';
    const m = findMatches(text, '词', opts({ wholeWord: true }));
    expect(m).toHaveLength(1);
    expect(m[0].start).toBe(4);
  });
});

describe('正则模式', () => {
  it('支持捕获组与标志', () => {
    const text = 'v1.2 and v3.4';
    const m = findMatches(text, 'v\\d\\.\\d', opts({ regex: true }));
    expect(m.map((x) => text.slice(x.start, x.end))).toEqual(['v1.2', 'v3.4']);
  });

  it('语法错误抛出 SyntaxError', () => {
    expect(() => findMatches('abc', '(', opts({ regex: true }))).toThrow(SyntaxError);
  });

  it('零宽匹配不会死循环', () => {
    const m = findMatches('abc', '^|$', opts({ regex: true }));
    expect(m).toEqual([]);
    const m2 = findMatches('aaa', 'a*', opts({ regex: true }));
    expect(m2.map((x) => x.end - x.start)).toEqual([3]);
  });

  it('正则与全词组合可用', () => {
    const text = 'foo123 bar foo xfoo';
    const m = findMatches(text, 'foo\\d*', opts({ regex: true, wholeWord: true }));
    expect(m).toEqual([
      { start: 0, end: 6 },
      { start: 11, end: 14 },
    ]);
  });
});

describe('replaceMatches / escapeRegExp', () => {
  it('按匹配替换，替换文本里的 $ 不展开', () => {
    const text = 'a X b X c';
    const m = findMatches(text, 'X', opts());
    expect(replaceMatches(text, m, '$1$&')).toBe('a $1$& b $1$& c');
  });

  it('无匹配时原样返回', () => {
    expect(replaceMatches('abc', [], 'x')).toBe('abc');
  });

  it('escapeRegExp 转义全部元字符', () => {
    const raw = '.*+?^${}()|[]\\';
    expect(new RegExp(`^${escapeRegExp(raw)}$`).test(raw)).toBe(true);
  });
});
