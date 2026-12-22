import {
  ChevronDown,
  Code2,
  Columns2,
  FileCode,
  FileDown,
  FileInput,
  FileOutput,
  FilePlus2,
  FileText,
  FolderOpen,
  History,
  PanelLeft,
  PenLine,
  Save,
  Settings as SettingsIcon,
} from 'lucide-react';
import { Button } from './ui/button';
import { Tooltip } from './ui/tooltip';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './ui/dropdown-menu';
import { cn } from '../lib/ui';
import { MOD } from '../lib/platform';
import type { ViewMode } from '../lib/documents';

export type { ViewMode };

export const VIEW_OPTIONS: { key: ViewMode; label: string; icon: React.ReactNode }[] = [
  { key: 'wysiwyg', label: '所见即所得', icon: <PenLine size={14} /> },
  { key: 'source', label: '源码', icon: <Code2 size={14} /> },
  { key: 'split', label: '分栏', icon: <Columns2 size={14} /> },
];

export interface RecentItem {
  path: string;
  name: string;
}

interface Props {
  view: ViewMode;
  onViewChange: (v: ViewMode) => void;
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onImportWord: () => void;
  onExportPdf: () => void;
  onExportWord: () => void;
  onExportHtml: () => void;
  recent: RecentItem[];
  onOpenRecent: (path: string) => void;
  onOpenSettings: () => void;
  fileName: string;
  modified: boolean;
  outlineOpen: boolean;
  /** 当前视图是否支持目录（仅所见即所得） */
  outlineAvailable: boolean;
  onToggleOutline: () => void;
}

export function Toolbar({
  view,
  onViewChange,
  onNew,
  onOpen,
  onSave,
  onSaveAs,
  onImportWord,
  onExportPdf,
  onExportWord,
  onExportHtml,
  recent,
  onOpenRecent,
  onOpenSettings,
  fileName,
  modified,
  outlineOpen,
  outlineAvailable,
  onToggleOutline,
}: Props) {
  return (
    <div className="app-toolbar flex h-12 items-center gap-2 border-b border-slate-200 bg-white px-3">
      {/* 品牌 */}
      <div className="flex items-center gap-2 pr-1">
        <div className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-600 text-sm font-black text-white">
          E
        </div>
        <span className="text-sm font-semibold text-slate-900">Elitor</span>
      </div>

      <div className="mx-1 h-6 w-px bg-slate-200" />

      {/* 文件操作 */}
      <Tooltip label={`新建文件 (${MOD}+N)`}>
        <Button variant="ghost" size="icon" onClick={onNew} aria-label="新建">
          <FilePlus2 size={17} />
        </Button>
      </Tooltip>

      <Tooltip label={`打开文件 (${MOD}+O)`}>
        <Button variant="ghost" size="icon" onClick={onOpen} aria-label="打开">
          <FolderOpen size={17} />
        </Button>
      </Tooltip>

      <Tooltip label={`保存 (${MOD}+S)`}>
        <Button variant="ghost" size="icon" onClick={onSave} aria-label="保存">
          <Save size={17} />
        </Button>
      </Tooltip>

      <Tooltip label={`另存为 (${MOD}+Shift+S)`}>
        <Button variant="ghost" size="icon" onClick={onSaveAs} aria-label="另存为">
          <FileDown size={17} />
        </Button>
      </Tooltip>

      {/* 最近文件 */}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon" aria-label="最近文件">
            <History size={17} />
            <ChevronDown size={13} className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <div className="px-2.5 py-1.5 text-xs font-medium text-slate-400">最近打开</div>
          {recent.length === 0 && (
            <div className="px-2.5 py-2 text-sm text-slate-400">暂无记录</div>
          )}
          {recent.map((item) => (
            <DropdownMenuItem key={item.path} onSelect={() => onOpenRecent(item.path)}>
              <FileText size={14} className="text-slate-400" />
              <span className="truncate">{item.name}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="mx-1 h-6 w-px bg-slate-200" />

      {/* 视图切换 */}
      <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
        {VIEW_OPTIONS.map((opt) => (
          <button
            key={opt.key}
            onClick={() => onViewChange(opt.key)}
            className={cn(
              'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors',
              view === opt.key
                ? 'bg-white text-sky-700 shadow-sm'
                : 'text-slate-500 hover:text-slate-800',
            )}
          >
            {opt.icon}
            {opt.label}
          </button>
        ))}
      </div>

      <div className="mx-1 h-6 w-px bg-slate-200" />

      {/* 目录开关：源码 / 分栏视图下不可用（置灰并说明原因，不做静默无响应） */}
      <Tooltip
        label={outlineAvailable ? `目录 (${MOD}+Shift+O)` : '目录仅在所见即所得视图可用'}
      >
        <Button
          variant="ghost"
          size="icon"
          onClick={onToggleOutline}
          disabled={!outlineAvailable}
          aria-label="目录"
          aria-pressed={outlineAvailable && outlineOpen}
          className={cn(outlineAvailable && outlineOpen && 'bg-sky-50 text-sky-700')}
        >
          <PanelLeft size={17} />
        </Button>
      </Tooltip>

      <div className="flex-1" />

      {/* 当前文件名 */}
      <div className="hidden max-w-[260px] items-center gap-1.5 text-sm text-slate-600 md:flex">
        {modified && <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />}
        <span className="truncate">{fileName}</span>
      </div>

      <div className="mx-1 h-6 w-px bg-slate-200" />

      {/* 导入 / 导出 */}
      <Tooltip label="导入 Word 为 Markdown">
        <Button variant="secondary" size="sm" onClick={onImportWord}>
          <FileInput size={14} />
          导入 Word
        </Button>
      </Tooltip>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="secondary" size="sm" aria-label="导出">
            <FileOutput size={14} />
            导出
            <ChevronDown size={12} className="opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <div className="px-2.5 py-1.5 text-xs font-medium text-slate-400">导出为</div>
          <DropdownMenuItem
            icon={<FileOutput size={14} className="text-slate-400" />}
            onSelect={() => onExportPdf()}
          >
            PDF
            <span className="ml-auto pl-6 text-xs text-slate-400">{MOD}+P</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<FileText size={14} className="text-slate-400" />}
            onSelect={() => onExportWord()}
          >
            Word
          </DropdownMenuItem>
          <DropdownMenuItem
            icon={<FileCode size={14} className="text-slate-400" />}
            onSelect={() => onExportHtml()}
          >
            HTML
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <div className="mx-1 h-6 w-px bg-slate-200" />

      <Tooltip label={`设置 (${MOD}+,)`}>
        <Button variant="ghost" size="icon" onClick={onOpenSettings} aria-label="设置">
          <SettingsIcon size={17} />
        </Button>
      </Tooltip>
    </div>
  );
}
