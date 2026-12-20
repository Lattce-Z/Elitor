// 三个视图各自的搜索替换适配器，对上层（App / SearchBar）暴露同一套接口。
// - wysiwyg: 文本节点扫描（v1 仅匹配单个文本节点内）+ CSS Custom Highlight API 高亮 + execCommand 替换
// - 分栏(sv): Vditor 的 textarea.vditor-sv，setRangeText + input 事件
// - 源码: CodeMirror 6，自定义 Decoration 高亮 + 事务替换（保留撤销历史）
import { StateEffect, StateField, type Range as CMRange } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import {
  buildSearchRegex,
  findMatches,
  replaceMatches,
  type SearchMatch,
  type SearchOptions,
} from './search';

export interface EditorSearchAdapter {
  search(query: string, options: SearchOptions): SearchMatch[];
  highlight(matches: SearchMatch[], currentIndex: number, scroll: boolean): void;
  replace(matches: SearchMatch[], currentIndex: number, replacement: string): void;
  replaceAll(matches: SearchMatch[], replacement: string): number;
  clearHighlight(): void;
  getSelectedText(): string;
  focus(): void;
  /**
   * 同步冲刷编辑器里尚未上抛的最新内容（wysiwyg 的 input 回调受 undoDelay 防抖，
   * 关标签/关窗口/失焦自动保存前要先调用，避免丢失最后一小段输入）
   */
  flushValue?(): void;
}

/* ------------------------------------------------------------------ */
/* CSS Custom Highlight API（wysiwyg）                                  */
/* ------------------------------------------------------------------ */
const HL_ALL = 'elitor-search-all';
const HL_CURRENT = 'elitor-search-current';
/** 全部匹配高亮上限，避免超大文档构造过多 Range */
const MAX_HIGHLIGHT = 5000;

interface HighlightRegistryLike {
  set(name: string, highlight: unknown): void;
  delete(name: string): void;
}
type HighlightCtor = new (...ranges: Range[]) => unknown;

function getHighlightRegistry(): HighlightRegistryLike | null {
  if (typeof CSS === 'undefined') return null;
  const reg = (CSS as unknown as { highlights?: HighlightRegistryLike }).highlights;
  const ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  if (!reg || typeof ctor !== 'function' || typeof reg.set !== 'function') return null;
  return reg;
}

function makeHighlight(ranges: Range[]): unknown | null {
  const ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  if (typeof ctor !== 'function') return null;
  try {
    return new ctor(...ranges);
  } catch {
    return null;
  }
}

export function clearDomSearchHighlights(): void {
  const reg = getHighlightRegistry();
  if (!reg) return;
  try {
    reg.delete(HL_ALL);
    reg.delete(HL_CURRENT);
  } catch {
    /* 忽略 */
  }
}

/* ------------------------------------------------------------------ */
/* 所见即所得：文本节点索引                                             */
/* ------------------------------------------------------------------ */
interface Segment {
  node: Text;
  start: number;
  end: number;
}

// Vditor IR 的 DOM 里混着语法标记、隐藏原文、只读代码块预览、复制按钮、KaTeX MathML 等非正文节点，必须排除。
// `.vditor-wysiwyg__preview` 是只读的高亮预览（真正可编辑的是隐藏的 raw pre），
// execCommand 无法替换预览里的节点，所以 wysiwyg 搜索不覆盖代码块（源码/分栏视图可搜）。
const EXCLUDE_SELECTOR = [
  'textarea',
  'script',
  'style',
  '.vditor-copy',
  '.vditor-wysiwyg__pre',
  '.vditor-wysiwyg__preview',
  '.vditor-ir__marker',
  '.vditor-ir__marker--pre',
  '.katex-mathml',
  '.katex',
  'svg',
  '.vditor-panel',
].join(', ');

function collectSegments(root: HTMLElement): Segment[] {
  const segments: Segment[] = [];
  let offset = 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const value = node.nodeValue;
      if (!value) return NodeFilter.FILTER_REJECT;
      const parent = (node as Text).parentElement;
      if (!parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(EXCLUDE_SELECTOR)) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let n: Node | null = walker.nextNode();
  while (n) {
    const t = n as Text;
    const len = (t.nodeValue ?? '').length;
    if (len > 0) {
      segments.push({ node: t, start: offset, end: offset + len });
      offset += len;
    }
    n = walker.nextNode();
  }
  return segments;
}

/** 把全局偏移解析成文本节点内位置；start 端点落在边界时取后一个节点，end 端点取前一个节点 */
function locate(
  segments: Segment[],
  offset: number,
  edge: 'start' | 'end',
): { node: Text; offset: number } | null {
  let lo = 0;
  let hi = segments.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const seg = segments[mid];
    if (edge === 'start') {
      if (offset < seg.start) hi = mid - 1;
      else if (offset >= seg.end) lo = mid + 1;
      else return { node: seg.node, offset: offset - seg.start };
    } else {
      if (offset <= seg.start) hi = mid - 1;
      else if (offset > seg.end) lo = mid + 1;
      else return { node: seg.node, offset: offset - seg.start };
    }
  }
  return null;
}

function rangeForMatch(segments: Segment[], match: SearchMatch): Range | null {
  const s = locate(segments, match.start, 'start');
  const e = locate(segments, match.end, 'end');
  if (!s || !e) return null;
  if (!s.node.isConnected || !e.node.isConnected) return null;
  const range = document.createRange();
  try {
    range.setStart(s.node, s.offset);
    range.setEnd(e.node, e.offset);
  } catch {
    return null;
  }
  return range;
}

function revealRange(root: HTMLElement, range: Range): void {
  const rect = range.getBoundingClientRect();
  const rootRect = root.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return;
  const margin = 48;
  if (rect.top < rootRect.top + margin) {
    root.scrollTop -= rootRect.top + margin - rect.top;
  } else if (rect.bottom > rootRect.bottom - margin) {
    root.scrollTop += rect.bottom - (rootRect.bottom - margin);
  }
}

function replaceRangeInEditable(root: HTMLElement, range: Range, replacement: string): void {
  root.focus();
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(range);
  // execCommand 会触发 input 事件，Vditor 据此把 DOM 串回 Markdown（含 restoreLocalImageSrcs）
  if (replacement.length === 0) {
    document.execCommand('delete', false);
  } else {
    document.execCommand('insertText', false, replacement);
  }
}

export function createWysiwygSearchAdapter(root: HTMLElement): EditorSearchAdapter {
  let segments: Segment[] = [];
  return {
    search(query, options) {
      // 空文档/无文本节点时也先校验正则合法性
      buildSearchRegex(query, options);
      segments = collectSegments(root);
      if (!query) return [];
      const matches: SearchMatch[] = [];
      // v1 只在单个文本节点内匹配：跨加粗/链接等格式边界的词不会命中
      for (const seg of segments) {
        const local = findMatches(seg.node.nodeValue ?? '', query, options);
        for (const m of local) {
          matches.push({ start: seg.start + m.start, end: seg.start + m.end });
        }
      }
      return matches;
    },

    highlight(matches, currentIndex, scroll) {
      const reg = getHighlightRegistry();
      const ranges: Range[] = [];
      for (const m of matches.slice(0, MAX_HIGHLIGHT)) {
        const r = rangeForMatch(segments, m);
        if (r) ranges.push(r);
      }
      const currentMatch = matches[currentIndex];
      const currentRange = currentMatch ? rangeForMatch(segments, currentMatch) : null;
      if (reg) {
        try {
          const all = makeHighlight(ranges);
          if (all) reg.set(HL_ALL, all);
          if (currentRange) {
            const cur = makeHighlight([currentRange]);
            if (cur) reg.set(HL_CURRENT, cur);
            else reg.delete(HL_CURRENT);
          } else {
            reg.delete(HL_CURRENT);
          }
        } catch {
          /* 忽略高亮注册失败 */
        }
      }
      if (scroll && currentRange) revealRange(root, currentRange);
    },

    replace(matches, currentIndex, replacement) {
      const m = matches[currentIndex];
      if (!m) return;
      const range = rangeForMatch(segments, m);
      if (!range) return;
      replaceRangeInEditable(root, range, replacement);
    },

    replaceAll(matches, replacement) {
      if (matches.length === 0) return 0;
      let count = 0;
      // 从后往前替换：前面匹配的偏移不受影响；每轮重新扫描文本节点，
      // 因为 Vditor 的 input 处理可能重排/替换 DOM。
      for (let i = matches.length - 1; i >= 0; i--) {
        const fresh = collectSegments(root);
        const range = rangeForMatch(fresh, matches[i]);
        if (!range) continue;
        replaceRangeInEditable(root, range, replacement);
        count++;
      }
      segments = collectSegments(root);
      return count;
    },

    clearHighlight() {
      clearDomSearchHighlights();
    },

    getSelectedText() {
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0) return '';
      const range = sel.getRangeAt(0);
      if (!root.contains(range.commonAncestorContainer)) return '';
      return sel.toString();
    },

    focus() {
      root.focus();
    },
  };
}

/* ------------------------------------------------------------------ */
/* 分栏(sv)：Vditor 的 textarea.vditor-sv                               */
/* ------------------------------------------------------------------ */
export function createTextareaSearchAdapter(el: HTMLTextAreaElement): EditorSearchAdapter {
  return {
    search(query, options) {
      return findMatches(el.value, query, options);
    },

    highlight(matches, currentIndex, scroll) {
      if (!scroll) return;
      const m = matches[currentIndex];
      if (!m) {
        try {
          el.setSelectionRange(0, 0);
        } catch {
          /* 忽略 */
        }
        return;
      }
      try {
        el.setSelectionRange(m.start, m.end);
      } catch {
        /* 忽略 */
      }
      // textarea 无法给全部匹配上色，滚动到当前匹配所在行
      const line = el.value.slice(0, m.start).split('\n').length - 1;
      const style = window.getComputedStyle(el);
      const lineHeight =
        parseFloat(style.lineHeight) || (parseFloat(style.fontSize) || 14) * 1.5;
      const paddingTop = parseFloat(style.paddingTop) || 0;
      const top = paddingTop + line * lineHeight;
      if (top < el.scrollTop + lineHeight || top + lineHeight > el.scrollTop + el.clientHeight) {
        el.scrollTop = Math.max(0, top - el.clientHeight / 3);
      }
    },

    replace(matches, currentIndex, replacement) {
      const m = matches[currentIndex];
      if (!m) return;
      el.setRangeText(replacement, m.start, m.end, 'select');
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },

    replaceAll(matches, replacement) {
      if (matches.length === 0) return 0;
      el.value = replaceMatches(el.value, matches, replacement);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return matches.length;
    },

    clearHighlight() {
      // textarea 没有可清除的高亮层；保留用户选区
    },

    getSelectedText() {
      return el.value.slice(el.selectionStart, el.selectionEnd);
    },

    focus() {
      el.focus();
    },
  };
}

/* ------------------------------------------------------------------ */
/* 源码模式：CodeMirror 6                                              */
/* ------------------------------------------------------------------ */
interface SearchHighlightEffect {
  ranges: Array<{ from: number; to: number }>;
  current: number;
}

export const setSearchHighlights = StateEffect.define<SearchHighlightEffect>();

const matchMark = Decoration.mark({ class: 'cm-elitor-search-match' });
const currentMark = Decoration.mark({ class: 'cm-elitor-search-current' });

// 不用 @codemirror/search 的内置高亮：它的 searchHighlighter 只在自身面板打开时生效
// （源码里 `if (!panel) return Decoration.none`），而我们统一用应用级 SearchBar。
export const searchHighlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(deco, tr) {
    let next = deco.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setSearchHighlights)) {
        const marks: CMRange<Decoration>[] = [];
        e.value.ranges.forEach((r, i) => {
          if (r.from < r.to) {
            marks.push((i === e.value.current ? currentMark : matchMark).range(r.from, r.to));
          }
        });
        next = Decoration.set(marks, true);
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

export function createCodeMirrorSearchAdapter(view: EditorView): EditorSearchAdapter {
  const applyHighlights = (matches: SearchMatch[], currentIndex: number) => {
    const ranges = matches.map((m) => ({ from: m.start, to: m.end }));
    try {
      view.dispatch({ effects: setSearchHighlights.of({ ranges, current: currentIndex }) });
    } catch {
      /* 视图已销毁则忽略 */
    }
  };

  return {
    search(query, options) {
      return findMatches(view.state.doc.toString(), query, options);
    },

    highlight(matches, currentIndex, scroll) {
      applyHighlights(matches, currentIndex);
      if (!scroll) return;
      const m = matches[currentIndex];
      if (!m) return;
      view.dispatch({
        selection: { anchor: m.start, head: m.end },
        effects: EditorView.scrollIntoView(m.start, { y: 'center' }),
      });
    },

    replace(matches, currentIndex, replacement) {
      const m = matches[currentIndex];
      if (!m) return;
      view.dispatch({
        changes: { from: m.start, to: m.end, insert: replacement },
        selection: { anchor: m.start + replacement.length },
        effects: EditorView.scrollIntoView(m.start, { y: 'center' }),
      });
    },

    replaceAll(matches, replacement) {
      if (matches.length === 0) return 0;
      view.dispatch({
        changes: matches.map((m) => ({ from: m.start, to: m.end, insert: replacement })),
      });
      return matches.length;
    },

    clearHighlight() {
      applyHighlights([], -1);
    },

    getSelectedText() {
      const sel = view.state.selection.main;
      return sel.empty ? '' : view.state.sliceDoc(sel.from, sel.to);
    },

    focus() {
      view.focus();
    },
  };
}
