import { useEffect, useRef } from 'react';
import { EditorState } from '@codemirror/state';
import { EditorView, highlightActiveLine, keymap, lineNumbers } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { markdown } from '@codemirror/lang-markdown';
import { defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import {
  createCodeMirrorSearchAdapter,
  searchHighlightField,
  type EditorSearchAdapter,
} from '../lib/search-adapters';

interface Props {
  value: string;
  onValueChange: (md: string) => void;
  /** 切回标签时恢复的滚动位置（仅挂载时读取） */
  initialScrollTop?: number;
  onScrollTopChange?: (top: number) => void;
  /** 编辑器就绪后上抛搜索适配器；卸载时传 null */
  onSearchAdapter?: (adapter: EditorSearchAdapter | null) => void;
}

// 纯源码模式：CodeMirror 6，语法高亮 + 行号 + 历史
export function SourceView({
  value,
  onValueChange,
  initialScrollTop,
  onScrollTopChange,
  onSearchAdapter,
}: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  // 与 VditorView 一致：用 ref 镜像回调，避免进 effect 依赖；父组件以 key=tabId-view 重挂载
  const onValueRef = useRef(onValueChange);
  onValueRef.current = onValueChange;
  const onScrollRef = useRef(onScrollTopChange);
  onScrollRef.current = onScrollTopChange;
  const onSearchAdapterRef = useRef(onSearchAdapter);
  onSearchAdapterRef.current = onSearchAdapter;
  const initialScrollTopRef = useRef(initialScrollTop ?? 0);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: value,
        extensions: [
          lineNumbers(),
          highlightActiveLine(),
          history(),
          markdown(),
          syntaxHighlighting(defaultHighlightStyle, { fallback: true }),
          EditorView.lineWrapping,
          // 自定义搜索高亮 Decoration（不使用 CM 自带查找面板，统一走应用级 SearchBar）
          searchHighlightField,
          keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) onValueRef.current(u.state.doc.toString());
          }),
        ],
      }),
    });

    const scroller = view.scrollDOM;
    const onScroll = () => onScrollRef.current?.(scroller.scrollTop);
    scroller.addEventListener('scroll', onScroll, { passive: true });
    const initial = initialScrollTopRef.current;
    if (initial > 0) scroller.scrollTop = initial;

    onSearchAdapterRef.current?.(createCodeMirrorSearchAdapter(view));

    return () => {
      onSearchAdapterRef.current?.(null);
      scroller.removeEventListener('scroll', onScroll);
      view.destroy();
    };
  }, []);

  return <div ref={hostRef} className="editor-pane" />;
}
