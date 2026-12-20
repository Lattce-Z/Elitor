import { useEffect, useRef } from 'react';
import { Plus, X } from 'lucide-react';
import { cn } from '../lib/ui';
import { MOD } from '../lib/platform';

export interface TabItem {
  id: number;
  name: string;
  path: string | null;
  modified: boolean;
}

interface Props {
  tabs: TabItem[];
  activeId: number;
  onActivate: (id: number) => void;
  onClose: (id: number) => void;
  onNew: () => void;
}

export function TabBar({ tabs, activeId, onActivate, onClose, onNew }: Props) {
  const listRef = useRef<HTMLDivElement>(null);
  const activeRef = useRef<HTMLDivElement>(null);

  // 活动标签自动滚入可视区（手算 scrollLeft，避免 scrollIntoView 连带滚动祖先）
  useEffect(() => {
    const list = listRef.current;
    const el = activeRef.current;
    if (!list || !el) return;
    const left = el.offsetLeft;
    const right = left + el.offsetWidth;
    const margin = 8;
    if (left - margin < list.scrollLeft) {
      list.scrollLeft = Math.max(0, left - margin);
    } else if (right + margin > list.scrollLeft + list.clientWidth) {
      list.scrollLeft = right + margin - list.clientWidth;
    }
  }, [activeId, tabs.length]);

  return (
    <div className="tab-bar">
      <div className="tab-list" role="tablist" ref={listRef}>
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={0}
              ref={active ? activeRef : undefined}
              title={tab.path ?? tab.name}
              className={cn('tab-item', active && 'tab-item--active')}
              onClick={() => onActivate(tab.id)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onActivate(tab.id);
                }
              }}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(tab.id);
                }
              }}
            >
              {tab.modified && <span className="tab-item__dot" aria-label="未保存" />}
              <span className="tab-item__name">{tab.name}</span>
              <button
                type="button"
                className="tab-item__close"
                aria-label={`关闭 ${tab.name}`}
                title="关闭标签页"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(tab.id);
                }}
              >
                <X size={12} />
              </button>
            </div>
          );
        })}
      </div>
      <button
        type="button"
        className="tab-new"
        onClick={onNew}
        title={`新建标签页 (${MOD}+N)`}
        aria-label="新建标签页"
      >
        <Plus size={15} />
      </button>
    </div>
  );
}
