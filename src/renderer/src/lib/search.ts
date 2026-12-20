// 搜索匹配的纯逻辑（不依赖 DOM / Electron，可单测）。
// 三个视图（源码 / 分栏 / 所见即所得）共用同一套查询语义：
// 区分大小写、全词匹配、正则；替换为普通文本（不支持 $1 捕获组）。

export interface SearchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export const DEFAULT_SEARCH_OPTIONS: SearchOptions = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
};

export interface SearchMatch {
  /** 在对应文本坐标系中的起始偏移（含） */
  start: number;
  /** 结束偏移（不含） */
  end: number;
}

/** 全词边界：ASCII 单词字符 + 中日常用汉字（避免 \b 对中文失效） */
const WORD_CLASS = 'A-Za-z0-9_\\u4e00-\\u9fa5';

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * 构建查询正则。空查询返回 null；正则模式下语法错误会抛出 SyntaxError（由调用方展示给用户）。
 */
export function buildSearchRegex(query: string, options: SearchOptions): RegExp | null {
  if (!query) return null;
  const source = options.regex ? query : escapeRegExp(query);
  const wrapped = options.wholeWord
    ? `(?<![${WORD_CLASS}])(?:${source})(?![${WORD_CLASS}])`
    : source;
  return new RegExp(wrapped, options.caseSensitive ? 'g' : 'gi');
}

/**
 * 在文本中查找所有匹配。零宽匹配（如 `^`、`a*`）会被跳过，避免死循环。
 * 正则语法错误会抛出 SyntaxError。
 */
export function findMatches(text: string, query: string, options: SearchOptions): SearchMatch[] {
  const re = buildSearchRegex(query, options);
  if (!re || !text) return [];
  const out: SearchMatch[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (m[0].length === 0) {
      // 零宽匹配没有可替换/高亮的内容，前进一个字符继续
      if (re.lastIndex >= text.length) break;
      re.lastIndex += 1;
      continue;
    }
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/** 把一组不重叠匹配替换为普通文本（替换文本里的 $ 不作特殊处理） */
export function replaceMatches(
  text: string,
  matches: SearchMatch[],
  replacement: string,
): string {
  if (matches.length === 0) return text;
  let out = '';
  let last = 0;
  for (const m of matches) {
    out += text.slice(last, m.start) + replacement;
    last = m.end;
  }
  return out + text.slice(last);
}
