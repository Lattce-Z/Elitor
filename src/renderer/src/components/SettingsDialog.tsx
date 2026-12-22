import { useEffect, useState } from 'react';
import { Info, LayoutTemplate, Link2, RefreshCw, Save, X } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from './ui/dialog';
import { Button } from './ui/button';
import { cn } from '../lib/ui';
import { AUTOSAVE_DELAY_OPTIONS } from '../lib/autosave';
import type { ViewMode } from '../lib/documents';
import type { AppInfo, CheckUpdateResult, FileAssociationReport, UpdateStatus } from '../lib/elitor';
import { isNewer, loadAutoCheck, markChecked, saveAutoCheck } from '../lib/update';

const VIEW_OPTIONS: { key: ViewMode; label: string }[] = [
  { key: 'wysiwyg', label: '所见即所得' },
  { key: 'source', label: '源码' },
  { key: 'split', label: '分栏' },
];

function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={cn(
        'relative h-5 w-9 shrink-0 rounded-full transition-colors',
        checked ? 'bg-sky-600' : 'bg-slate-300',
      )}
    >
      <span
        className={cn(
          'absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-4' : 'translate-x-0',
        )}
      />
    </button>
  );
}

function Section({
  icon,
  title,
  description,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-t border-slate-100 px-5 py-4 first:border-t-0">
      <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
        <span className="text-slate-400">{icon}</span>
        {title}
      </div>
      {description && <p className="mt-1 text-xs leading-relaxed text-slate-500">{description}</p>}
      <div className="mt-3">{children}</div>
    </section>
  );
}

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  autoSaveEnabled: boolean;
  autoSaveDelayMs: number;
  defaultView: ViewMode;
  onAutoSaveChange: (enabled: boolean) => void;
  onAutoSaveDelayChange: (ms: number) => void;
  onDefaultViewChange: (view: ViewMode) => void;
}

export function SettingsDialog({
  open,
  onOpenChange,
  autoSaveEnabled,
  autoSaveDelayMs,
  defaultView,
  onAutoSaveChange,
  onAutoSaveDelayChange,
  onDefaultViewChange,
}: Props) {
  const isWin = window.elitor.platform === 'win32';
  const [info, setInfo] = useState<AppInfo | null>(null);
  const [assoc, setAssoc] = useState<FileAssociationReport | null>(null);
  const [assocBusy, setAssocBusy] = useState(false);
  const [autoCheck, setAutoCheck] = useState(() => loadAutoCheck());
  const [checkBusy, setCheckBusy] = useState(false);
  const [checkResult, setCheckResult] = useState<CheckUpdateResult | null>(null);
  const [autoReason, setAutoReason] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus | null>(null);

  // 每次打开设置都重新读取版本/数据目录（升级后无需重启就正确）
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setAssoc(null);
    void window.elitor
      .getAppInfo()
      .then((next) => {
        if (alive) setInfo(next);
      })
      .catch(() => {
        /* 读不到时“关于”区显示占位，不阻塞设置 */
      });
    return () => {
      alive = false;
    };
  }, [open]);

  // 订阅主进程的自动更新进度（只在设置页打开期间关心）
  useEffect(() => {
    if (!open) return;
    let alive = true;
    const off = window.elitor.onUpdateStatus((payload) => {
      if (alive) setUpdateStatus(payload);
    });
    return () => {
      alive = false;
      off();
    };
  }, [open]);

  const runCheckUpdate = async () => {
    if (checkBusy) return;
    setCheckBusy(true);
    setCheckResult(null);
    setAutoReason(null);
    try {
      const r = await window.elitor.checkUpdate();
      setCheckResult(r);
      if (r.ok) markChecked();
    } catch (err) {
      console.error('check update failed', err);
      setCheckResult({ ok: false, error: '检查更新失败' });
    } finally {
      setCheckBusy(false);
    }
  };

  const runAutoUpdate = async () => {
    if (autoBusy) return;
    setAutoBusy(true);
    setUpdateStatus(null);
    try {
      const r = await window.elitor.autoUpdate();
      if (!r.supported) setAutoReason(r.reason ?? '当前环境不支持自动更新');
    } catch (err) {
      console.error('auto update failed', err);
      setAutoReason('启动自动更新失败');
    } finally {
      setAutoBusy(false);
    }
  };

  const changeAutoCheck = (next: boolean) => {
    setAutoCheck(next);
    saveAutoCheck(next);
  };

  const updateInfo = checkResult?.ok ? checkResult.info : null;
  const updateFailed = checkResult && !checkResult.ok ? checkResult.error : null;

  const runAssociate = async () => {
    if (assocBusy) return;
    setAssocBusy(true);
    try {
      setAssoc(await window.elitor.associateFiles());
    } catch (err) {
      console.error('associate failed', err);
      setAssoc({ ok: false, unsupported: false, exePath: '', extensions: [], becameDefault: [] });
    } finally {
      setAssocBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[600px] max-w-[calc(100vw-32px)] p-0">
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4">
          <div>
            <DialogTitle>设置</DialogTitle>
            <DialogDescription>更改会立即生效并自动保存，无需重启。</DialogDescription>
          </div>
          <DialogClose asChild>
            <Button variant="ghost" size="icon" aria-label="关闭设置">
              <X size={16} />
            </Button>
          </DialogClose>
        </div>

        <div className="max-h-[min(70vh,560px)] overflow-y-auto border-y border-slate-100">
          <Section
            icon={<Save size={15} />}
            title="自动保存"
            description="仅对已经保存到磁盘的文件生效；未命名文档仍需手动保存（Ctrl+S）。"
          >
            <div className="flex items-center justify-between gap-6">
              <span className="text-sm text-slate-700">启用自动保存</span>
              <Switch checked={autoSaveEnabled} onChange={onAutoSaveChange} label="启用自动保存" />
            </div>
            <div
              className={cn(
                'mt-3 flex items-center justify-between gap-6',
                !autoSaveEnabled && 'opacity-50',
              )}
            >
              <label htmlFor="autosave-delay" className="text-sm text-slate-700">
                停止输入后
              </label>
              <select
                id="autosave-delay"
                value={autoSaveDelayMs}
                disabled={!autoSaveEnabled}
                onChange={(e) => onAutoSaveDelayChange(Number(e.target.value))}
                className="h-8 rounded-md border border-slate-200 bg-white px-2 text-sm text-slate-700 outline-none focus:border-sky-400 disabled:cursor-not-allowed"
              >
                {AUTOSAVE_DELAY_OPTIONS.map((ms) => (
                  <option key={ms} value={ms}>
                    {(ms / 1000).toFixed(ms % 1000 === 0 ? 0 : 1)} 秒
                  </option>
                ))}
              </select>
            </div>
          </Section>

          <Section
            icon={<LayoutTemplate size={15} />}
            title="新文档默认视图"
            description="只影响之后新建的标签页；已打开的标签保持各自记住的视图。"
          >
            <div className="flex items-center rounded-lg border border-slate-200 bg-slate-50 p-0.5">
              {VIEW_OPTIONS.map((opt) => (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => onDefaultViewChange(opt.key)}
                  aria-pressed={defaultView === opt.key}
                  className={cn(
                    'h-7 flex-1 rounded-md text-xs font-medium transition-colors',
                    defaultView === opt.key
                      ? 'bg-white text-sky-700 shadow-sm'
                      : 'text-slate-500 hover:text-slate-800',
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </Section>

          <Section
            icon={<Link2 size={15} />}
            title="文件关联"
            description={
              isWin
                ? '把 .md / .markdown / .mdown / .mkd 注册到「打开方式」；系统原本没有默认程序时会直接接管。'
                : 'macOS / Linux 的文件关联由安装包（dmg / deb）注册，无需在应用内设置。'
            }
          >
            {isWin && (
              <div className="space-y-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={assocBusy}
                  onClick={() => {
                    void runAssociate();
                  }}
                >
                  {assocBusy ? '正在注册…' : '注册文件关联'}
                </Button>
                {assoc && (
                  <div
                    className={cn(
                      'rounded-md border px-3 py-2 text-xs leading-relaxed',
                      assoc.ok
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                        : 'border-rose-200 bg-rose-50 text-rose-700',
                    )}
                  >
                    <p>
                      {assoc.ok
                        ? `已注册：${assoc.extensions.join('、') || '无'}`
                        : '写入注册表失败，请检查系统权限或安全软件拦截。'}
                    </p>
                    {assoc.ok && (
                      <p className="mt-1">
                        {assoc.becameDefault.length > 0
                          ? `其中 ${assoc.becameDefault.join('、')} 原本没有默认程序，已设为 Elitor。`
                          : '系统原有默认程序保持不变，可在「打开方式」中选择 Elitor。'}
                      </p>
                    )}
                    {assoc.exePath && <p className="mt-1 break-all opacity-80">{assoc.exePath}</p>}
                    <button
                      type="button"
                      onClick={() => void window.elitor.openDefaultApps()}
                      className="mt-1.5 font-medium underline underline-offset-2 hover:opacity-80"
                    >
                      打开系统「默认应用」设置
                    </button>
                  </div>
                )}
              </div>
            )}
          </Section>

          <Section
            icon={<RefreshCw size={15} />}
            title="更新"
            description="更新来自 GitHub Releases（github.com/Lattce-Z/Elitor）；Windows 安装版可下载后自动安装。"
          >
            <div className="flex items-center justify-between gap-6">
              <span className="text-sm text-slate-700">启动时自动检查更新</span>
              <Switch checked={autoCheck} onChange={changeAutoCheck} label="启动时自动检查更新" />
            </div>

            <div className="mt-3 flex items-center gap-2">
              <Button variant="secondary" size="sm" disabled={checkBusy} onClick={() => void runCheckUpdate()}>
                {checkBusy ? '正在检查…' : '检查更新'}
              </Button>
              {info && <span className="text-xs text-slate-400">当前版本 {info.version}</span>}
            </div>

            {updateFailed && <p className="mt-2 text-xs text-rose-600">{updateFailed}</p>}

            {updateInfo && (
              <div className="mt-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs leading-relaxed text-slate-600">
                {isNewer(updateInfo.latest, updateInfo.current) ? (
                  <>
                    <p className="font-medium text-slate-800">发现新版本 {updateInfo.latest}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        onClick={() => void window.elitor.openUpdatePage(updateInfo.url)}
                      >
                        打开下载页
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={autoBusy}
                        onClick={() => void runAutoUpdate()}
                      >
                        {autoBusy ? '正在启动…' : '下载并自动安装'}
                      </Button>
                    </div>
                  </>
                ) : (
                  <p>已是最新版本（{updateInfo.current}）。</p>
                )}
              </div>
            )}

            {autoReason && (
              <p className="mt-2 text-xs text-amber-600">自动更新不可用：{autoReason}</p>
            )}

            {updateStatus && (
              <p className="mt-2 text-xs text-slate-600">
                {updateStatus.state === 'checking' && '正在向更新服务器查询…'}
                {updateStatus.state === 'downloading' && '发现更新，正在后台下载…'}
                {updateStatus.state === 'none' && '更新服务器上暂时没有适用的版本。'}
                {updateStatus.state === 'error' && `更新失败：${updateStatus.message ?? '未知错误'}`}
                {updateStatus.state === 'ready' && (
                  <>
                    更新已下载完成{updateStatus.version ? `（${updateStatus.version}）` : ''}，
                    <button
                      type="button"
                      onClick={() => void window.elitor.installUpdate()}
                      className="ml-1 font-medium text-sky-700 underline underline-offset-2"
                    >
                      立即重启并安装
                    </button>
                  </>
                )}
              </p>
            )}
          </Section>

          <Section icon={<Info size={15} />} title="关于">
            <dl className="space-y-1.5 text-xs text-slate-600">
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-slate-400">版本</dt>
                <dd>{info ? `Elitor ${info.version}` : '—'}</dd>
              </div>
              <div className="flex gap-2">
                <dt className="w-16 shrink-0 text-slate-400">数据目录</dt>
                <dd className="break-all">{info?.userDataPath ?? '—'}</dd>
              </div>
            </dl>
          </Section>
        </div>

        <DialogFooter className="px-5 py-3">
          <DialogClose asChild>
            <Button>完成</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}