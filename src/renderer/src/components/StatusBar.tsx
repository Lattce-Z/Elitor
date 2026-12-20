import { countWords } from '../lib/markdown';
import type { ViewMode } from '../lib/documents';

const VIEW_LABEL: Record<ViewMode, string> = {
  source: '源码',
  wysiwyg: '所见即所得',
  split: '分栏',
};

interface Props {
  fileName: string;
  filePath: string | null;
  content: string;
  modified: boolean;
  view: ViewMode;
  autoSaveNotice?: string | null;
}

export function StatusBar({ fileName, filePath, content, modified, view, autoSaveNotice }: Props) {
  const { chars, words } = countWords(content);
  return (
    <div className="app-statusbar statusbar">
      <div className="flex min-w-0 items-center gap-3">
        {modified && <span className="statusbar-dot" />}
        <span className="max-w-[420px] truncate font-medium text-slate-700">{fileName}</span>
        {filePath && <span className="hidden truncate text-slate-400 lg:inline">{filePath}</span>}
      </div>
      <div className="flex shrink-0 items-center gap-4">
        {autoSaveNotice && (
          <span className="hidden text-emerald-600 md:inline">{autoSaveNotice}</span>
        )}
        <span>{words} 字</span>
        <span>{chars} 字符</span>
        <span>UTF-8</span>
        <span className="rounded bg-slate-200/70 px-1.5 py-0.5 text-[11px] text-slate-600">
          {VIEW_LABEL[view]}
        </span>
      </div>
    </div>
  );
}
