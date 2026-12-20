import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { cn } from '../lib/ui';
import { DEFAULT_SEARCH_OPTIONS, type SearchOptions } from '../lib/search';

export interface SearchInfo {
  current: number;
  total: number;
  error: string | null;
}

interface Props {
  showReplace: boolean;
  initialQuery: string;
  /** 每次打开或再次按 Ctrl+F 递增，用于重新聚焦输入框 */
  focusSignal: number;
  info: SearchInfo;
  onChange: (query: string, options: SearchOptions) => void;
  onNext: () => void;
  onPrev: () => void;
  onReplace: (replacement: string) => void;
  onReplaceAll: (replacement: string) => void;
  onClose: () => void;
}

function OptionButton({
  active,
  onClick,
  title,
  children,
}: {
  active: boolean;
  onClick: () => void;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-pressed={active}
      // 阻止按钮抢走输入框焦点，点完还能继续按 Enter 跳转
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={cn(
        'h-6 rounded px-1.5 text-[11px] font-medium transition-colors',
        active
          ? 'bg-sky-100 text-sky-700'
          : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700',
      )}
    >
      {children}
    </button>
  );
}

export function SearchBar({
  showReplace,
  initialQuery,
  focusSignal,
  info,
  onChange,
  onNext,
  onPrev,
  onReplace,
  onReplaceAll,
  onClose,
}: Props) {
  const [query, setQuery] = useState(initialQuery);
  const [replacement, setReplacement] = useState('');
  const [options, setOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusSignal]);

  // 挂载时用初始查询触发第一次搜索
  useEffect(() => {
    onChange(initialQuery, DEFAULT_SEARCH_OPTIONS);
    // 只在挂载时执行一次；后续查询变化由输入事件驱动
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateQuery = (next: string) => {
    setQuery(next);
    onChange(next, optionsRef.current);
  };

  const toggleOption = (key: keyof SearchOptions) => {
    const next = { ...optionsRef.current, [key]: !optionsRef.current[key] };
    setOptions(next);
    onChange(query, next);
    inputRef.current?.focus();
  };

  const onFindKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (e.shiftKey) onPrev();
      else onNext();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const onReplaceKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      onReplace(replacement);
      // wysiwyg 替换时 execCommand 需要临时聚焦编辑区，替换后把焦点还给查找框
      inputRef.current?.focus();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  const handleReplace = () => {
    onReplace(replacement);
    inputRef.current?.focus();
  };

  const handleReplaceAll = () => {
    onReplaceAll(replacement);
    inputRef.current?.focus();
  };

  const status = info.error
    ? '表达式错误'
    : query
      ? info.total === 0
        ? '无结果'
        : `${info.current}/${info.total}`
      : '';

  return (
    <div
      className="search-panel absolute right-4 top-[46px] z-50 w-[380px] rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
      role="search"
    >
      <div className="flex items-center gap-1">
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => updateQuery(e.target.value)}
          onKeyDown={onFindKeyDown}
          placeholder="查找"
          spellCheck={false}
          aria-label="查找"
          className="h-7 min-w-0 flex-1 rounded border border-slate-200 px-2 text-sm text-slate-800 outline-none focus:border-sky-400"
        />
        <span
          className={cn(
            'min-w-[48px] shrink-0 text-right text-xs',
            info.error ? 'text-red-500' : 'text-slate-400',
          )}
          title={info.error ?? undefined}
        >
          {status}
        </span>
        <button
          type="button"
          title="上一个 (Shift+Enter)"
          aria-label="上一个"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onPrev}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <ChevronUp size={15} />
        </button>
        <button
          type="button"
          title="下一个 (Enter)"
          aria-label="下一个"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onNext}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <ChevronDown size={15} />
        </button>
        <button
          type="button"
          title="关闭 (Esc)"
          aria-label="关闭查找"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onClose}
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          <X size={15} />
        </button>
      </div>

      <div className="mt-1 flex items-center gap-1">
        <OptionButton
          active={options.caseSensitive}
          onClick={() => toggleOption('caseSensitive')}
          title="区分大小写"
        >
          Aa
        </OptionButton>
        <OptionButton
          active={options.wholeWord}
          onClick={() => toggleOption('wholeWord')}
          title="全词匹配"
        >
          全词
        </OptionButton>
        <OptionButton
          active={options.regex}
          onClick={() => toggleOption('regex')}
          title="正则表达式"
        >
          .*
        </OptionButton>
        {info.error && (
          <span className="ml-1 truncate text-[11px] text-red-500" title={info.error}>
            {info.error}
          </span>
        )}
      </div>

      {showReplace && (
        <div className="mt-1 flex items-center gap-1">
          <input
            value={replacement}
            onChange={(e) => setReplacement(e.target.value)}
            onKeyDown={onReplaceKeyDown}
            placeholder="替换为"
            spellCheck={false}
            aria-label="替换为"
            className="h-7 min-w-0 flex-1 rounded border border-slate-200 px-2 text-sm text-slate-800 outline-none focus:border-sky-400"
          />
          <button
            type="button"
            title="替换当前匹配 (Enter)"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleReplace}
            className="h-7 shrink-0 rounded bg-slate-100 px-2 text-xs font-medium text-slate-700 hover:bg-sky-100 hover:text-sky-700"
          >
            替换
          </button>
          <button
            type="button"
            title="替换全部匹配"
            onMouseDown={(e) => e.preventDefault()}
            onClick={handleReplaceAll}
            className="h-7 shrink-0 rounded bg-slate-100 px-2 text-xs font-medium text-slate-700 hover:bg-sky-100 hover:text-sky-700"
          >
            全部替换
          </button>
        </div>
      )}
    </div>
  );
}
