import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, ListCollapse, ListTree, PanelLeftClose } from 'lucide-react';
import {
  activeKeyFromScroll,
  buildOutline,
  jumpToHeading,
  outlineSignature,
  parentKeys,
  type OutlineNode,
} from '../lib/outline';
import { cn } from '../lib/ui';

interface Props {
  /** 当前视图的内容根，同时就是滚动容器（由 VditorView / PreviewView 上抛）；未就绪时为 null */
  root: HTMLElement | null;
  onClose: () => void;
}

// Vditor 每次输入都会重排编辑区 DOM，重建必须去抖
const REBUILD_DEBOUNCE = 150;

interface Row {
  node: OutlineNode;
  depth: number;
}

// 注意：类名统一用 toc- 前缀，不要用 outline-。
// cn() 里的 tailwind-merge 会把 outline-item / outline-item--active 当成同一组
// Tailwind 的 outline-* 工具类，合并时丢掉前一个，样式会静默失效。
export function OutlinePanel({ root, onClose }: Props) {
  const [tree, setTree] = useState<OutlineNode[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());

  const flatRef = useRef<OutlineNode[]>([]);
  // 每次重建都刷新的「key → 当前标题元素」映射。
  // 渲染用的 tree 会在结构未变时被跳过更新，里面存的元素引用可能已经随
  // Vditor 重排 DOM 而游离，所以跳转必须走这份最新映射，不能用 tree 里的 el。
  const elMapRef = useRef<Map<string, HTMLElement>>(new Map());
  const signatureRef = useRef('');
  const listRef = useRef<HTMLDivElement>(null);

  /* ---------------- 建树 / 监听 ---------------- */
  useEffect(() => {
    if (!root) {
      flatRef.current = [];
      elMapRef.current = new Map();
      signatureRef.current = '';
      setTree([]);
      setActiveKey(null);
      return;
    }

    let timer: ReturnType<typeof setTimeout> | null = null;
    let raf = 0;

    const rebuild = () => {
      if (!root.isConnected) return;
      const { tree: nextTree, flat } = buildOutline(root);
      flatRef.current = flat;
      elMapRef.current = new Map(flat.map((n) => [n.key, n.el]));

      // 标题结构没变就不 setState（打字时避免整棵树重渲染）。
      // 注意：这里跳过的只是「渲染」，元素映射上面已经刷新过了
      const sig = outlineSignature(flat);
      if (sig !== signatureRef.current) {
        signatureRef.current = sig;
        setTree(nextTree);
      }
      setActiveKey(activeKeyFromScroll(root, flat));
    };

    const schedule = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(rebuild, REBUILD_DEBOUNCE);
    };

    const onScroll = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const next = activeKeyFromScroll(root, flatRef.current);
        setActiveKey((prev) => (prev === next ? prev : next));
      });
    };

    rebuild();

    // Vditor 在粘贴 / 撤销重做时会整体替换根元素的 innerHTML，
    // 缓存的标题元素会变成游离节点 —— 所以只缓存 root，标题每次重建都重新收集。
    const observer = new MutationObserver(schedule);
    observer.observe(root, { childList: true, subtree: true, characterData: true });

    // 面板开合 / 窗口缩放都会改变内容宽度，导致标题偏移变化
    const resize = new ResizeObserver(schedule);
    resize.observe(root);

    root.addEventListener('scroll', onScroll, { passive: true });

    return () => {
      if (timer) clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
      observer.disconnect();
      resize.disconnect();
      root.removeEventListener('scroll', onScroll);
    };
  }, [root]);

  /* ---------------- 当前章节自动滚入目录可视区 ---------------- */
  useEffect(() => {
    const list = listRef.current;
    if (!list || !activeKey) return;
    const item = list.querySelector<HTMLElement>(`[data-key="${CSS.escape(activeKey)}"]`);
    if (!item) return;

    // 手动算，不用 scrollIntoView：block:'nearest' 仍会连带滚动可滚动祖先。
    // 留 8px 余量，高亮项不贴边；clamp 到 0，第一项能真正回到顶部
    const margin = 8;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    if (top - margin < list.scrollTop) {
      list.scrollTop = Math.max(0, top - margin);
    } else if (bottom + margin > list.scrollTop + list.clientHeight) {
      list.scrollTop = bottom + margin - list.clientHeight;
    }
  }, [activeKey]);

  /* ---------------- 折叠 ---------------- */
  const toggle = useCallback((key: string) => {
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const walk = (nodes: OutlineNode[], depth: number) => {
      for (const node of nodes) {
        out.push({ node, depth });
        if (!collapsed.has(node.key)) walk(node.children, depth + 1);
      }
    };
    walk(tree, 0);
    return out;
  }, [tree, collapsed]);

  const collapsible = useMemo(() => parentKeys(tree), [tree]);
  const allCollapsed = collapsible.length > 0 && collapsible.every((k) => collapsed.has(k));

  const toggleAll = useCallback(() => {
    setCollapsed(allCollapsed ? new Set() : new Set(parentKeys(tree)));
  }, [allCollapsed, tree]);

  return (
    <aside className="toc-panel">
      <div className="toc-panel__header">
        <ListTree size={13} />
        <span className="toc-panel__title">目录</span>
        <button
          type="button"
          className="toc-panel__btn"
          onClick={toggleAll}
          disabled={collapsible.length === 0}
          title={allCollapsed ? '全部展开' : '全部折叠'}
          aria-label={allCollapsed ? '全部展开' : '全部折叠'}
        >
          <ListCollapse size={13} className={cn(!allCollapsed && 'rotate-180')} />
        </button>
        <button
          type="button"
          className="toc-panel__btn"
          onClick={onClose}
          title="隐藏目录"
          aria-label="隐藏目录"
        >
          <PanelLeftClose size={13} />
        </button>
      </div>

      <div className="toc-panel__list" ref={listRef}>
        {rows.length === 0 ? (
          <div className="toc-panel__empty">
            当前文档没有标题
            <br />
            用 # 开头写一行即为标题
          </div>
        ) : (
          rows.map(({ node, depth }) => {
            const hasKids = node.children.length > 0;
            const isCollapsed = collapsed.has(node.key);
            return (
              <div
                key={node.key}
                data-key={node.key}
                className={cn('toc-item', node.key === activeKey && 'toc-item--active')}
                style={{ paddingLeft: 6 + depth * 14 }}
              >
                {hasKids ? (
                  <button
                    type="button"
                    className="toc-item__caret"
                    aria-expanded={!isCollapsed}
                    aria-label={isCollapsed ? '展开' : '折叠'}
                    onClick={() => toggle(node.key)}
                  >
                    {isCollapsed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  </button>
                ) : (
                  <span className="toc-item__caret" />
                )}
                <button
                  type="button"
                  className={`toc-item__label toc-item__label--h${node.level}`}
                  title={node.text}
                  onClick={() => {
                    const target = elMapRef.current.get(node.key) ?? node.el;
                    if (root && target.isConnected) jumpToHeading(root, target);
                  }}
                >
                  {node.text}
                </button>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
