import { useCallback, useEffect, useRef, useState } from 'react';
import { Toolbar, type RecentItem } from './components/Toolbar';
import { TabBar } from './components/TabBar';
import { StatusBar } from './components/StatusBar';
import { VditorView } from './components/VditorView';
import { SourceView } from './components/SourceView';
import { OutlinePanel } from './components/OutlinePanel';
import { SearchBar, type SearchInfo } from './components/SearchBar';
import { SettingsDialog } from './components/SettingsDialog';
import { Button } from './components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from './components/ui/dialog';
import { TooltipProvider } from './components/ui/tooltip';
import { renderMarkdownToHtml, wordBufferToMarkdown } from './lib/markdown';
import { isDiskChanged, statStamp } from './lib/external';
import { buildSession, crashDraftTabs, parseSession } from './lib/session';
import { isNewer, markChecked, shouldAutoCheck } from './lib/update';
import type { FileStat } from './lib/elitor';
import { MOD } from './lib/platform';
import { DEFAULT_SEARCH_OPTIONS, type SearchMatch, type SearchOptions } from './lib/search';
import type { EditorSearchAdapter } from './lib/search-adapters';
import {
  AUTOSAVE_DELAY_MS,
  AUTOSAVE_KEY,
  AutoSaveScheduler,
  type SaveResult,
} from './lib/autosave';
import {
  loadAutoSaveDelay,
  loadDefaultView,
  saveAutoSaveDelay,
  saveDefaultView,
} from './lib/settings';
import {
  anyModified,
  createTab,
  dirtyTabIds,
  findTabByPath,
  isPristineWelcome,
  nextActiveAfterClose,
  normalizeForCompare,
  updateTab,
  type TabDoc,
  type ViewMode,
} from './lib/documents';

const RECENT_KEY = 'elitor.recent';
const OUTLINE_KEY = 'elitor.outline.open';
const TEXT_EXT = new Set(['md', 'markdown', 'mdown', 'mkd', 'txt', 'text']);

const WELCOME_MD = `# 欢迎使用 Elitor

- 三种视图：所见即所得、源码、分栏
- 导出 PDF / Word / HTML，导入 Word
- 目录面板随滚动定位
- 多标签页同时打开多个文档
- 拖入 Markdown 文件或图片即可打开 / 插入

新建 ${MOD}+N　打开 ${MOD}+O　保存 ${MOD}+S`;

interface GuardFlow {
  action: () => void;
  /** 关闭窗口时剩余还要逐个确认的脏标签 id */
  remaining: number[];
}

function formatClock(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

export default function App() {
  const [tabs, setTabs] = useState<TabDoc[]>(() => [
    createTab(0, { name: '未命名.md', content: WELCOME_MD, view: loadDefaultView() }),
  ]);
  const [activeId, setActiveId] = useState(0);
  const [outlineOpen, setOutlineOpen] = useState(
    () => localStorage.getItem(OUTLINE_KEY) !== '0',
  );
  const [recent, setRecent] = useState<RecentItem[]>(() => loadRecent());
  const [tip, setTip] = useState<string | null>(null);
  // 当前视图的内容根（同时是滚动容器），由 VditorView 上抛；仅 wysiwyg 有值
  const [contentRoot, setContentRoot] = useState<HTMLElement | null>(null);
  // 未保存确认：当前展示的标签 + 流程状态
  const [guardTabId, setGuardTabId] = useState<number | null>(null);
  const [guardBusy, setGuardBusy] = useState(false);
  // 自动保存：默认开启，设置持久化到 localStorage；只对已有真实路径的标签生效
  const [autoSaveEnabled, setAutoSaveEnabled] = useState(
    () => localStorage.getItem(AUTOSAVE_KEY) !== '0',
  );
  const [autoSaveDelayMs, setAutoSaveDelayMs] = useState(() => loadAutoSaveDelay());
  const [defaultView, setDefaultView] = useState<ViewMode>(() => loadDefaultView());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [lastAutoSaveAt, setLastAutoSaveAt] = useState<number | null>(null);
  // 外部修改：编辑器内容被磁盘版本替换时，用修订号强制重挂载编辑器
  const [revisions, setRevisions] = useState<Record<number, number>>({});
  const [externalConflict, setExternalConflict] = useState<{
    tabId: number;
    name: string;
    diskContent: string;
    stamp: string;
  } | null>(null);
  // 会话恢复完成前不要写 session.json，否则会用初始欢迎页覆盖上次会话
  const [sessionReady, setSessionReady] = useState(false);
  // 搜索替换面板
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchReplace, setSearchReplace] = useState(false);
  const [searchInitialQuery, setSearchInitialQuery] = useState('');
  const [searchFocusSignal, setSearchFocusSignal] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOptions, setSearchOptions] = useState<SearchOptions>(DEFAULT_SEARCH_OPTIONS);
  const [searchInfo, setSearchInfo] = useState<SearchInfo>({ current: 0, total: 0, error: null });
  // 编辑器搜索适配器就绪计数：切换视图后适配器重新注册时触发重新搜索
  const [adapterTick, setAdapterTick] = useState(0);

  const tabsRef = useRef(tabs);
  const activeIdRef = useRef(activeId);
  const nextTabIdRef = useRef(1);
  const guardRef = useRef<GuardFlow | null>(null);
  const guardTabIdRef = useRef<number | null>(null);
  guardTabIdRef.current = guardTabId;
  const guardBusyRef = useRef(false);
  const tipTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 滚动位置记忆：key = `${tabId}:${view}`，只存 ref，不触发重渲染
  const scrollPositionsRef = useRef<Record<string, number>>({});
  // 搜索状态 ref / 匹配缓存
  const searchAdapterRef = useRef<EditorSearchAdapter | null>(null);
  const matchesRef = useRef<SearchMatch[]>([]);
  const currentMatchRef = useRef(0);
  const searchOpenRef = useRef(false);
  searchOpenRef.current = searchOpen;
  // 自动保存调度器（effect 里创建；回调经 ref 读取最新状态）
  const autoSaveEnabledRef = useRef(autoSaveEnabled);
  autoSaveEnabledRef.current = autoSaveEnabled;
  const schedulerRef = useRef<AutoSaveScheduler | null>(null);
  const autoSaveFnRef = useRef<(tabId: number, content: string) => Promise<SaveResult>>(
    async () => 'error',
  );
  const flushingCloseRef = useRef(false);
  // 外部修改检测：每个标签最近一次见到的磁盘 stat 标记
  const diskStampsRef = useRef<Map<number, string>>(new Map());
  // 冲突未决的标签：暂停自动保存，避免静默覆盖别人的改动
  const blockedAutoSaveRef = useRef<Set<number>>(new Set());
  // 正在从磁盘重载的标签：忽略旧编辑器卸载时 flush 出来的旧内容
  const reloadingTabsRef = useRef<Set<number>>(new Set());
  const pollingRef = useRef(false);
  const externalConflictRef = useRef<typeof externalConflict>(null);
  externalConflictRef.current = externalConflict;
  const conflictQueueRef = useRef<Array<NonNullable<typeof externalConflict>>>([]);
  const sessionReadyRef = useRef(false);
  // 恢复出来的草稿标签：编辑器挂载时会把内容规范化后回写一次，不能当成用户编辑去自动保存
  // （否则会用旧草稿把磁盘上的新版本盖掉）。第一次回写只同步内容，不动脏标记、不排保存。
  const restoredGuardRef = useRef<Map<number, string>>(new Map());
  // 启动文件与「恢复只跑一次」的守卫：effect 的依赖可能变化导致重跑，
  // 重跑时 launchInfo 已经交过文件了，只能靠 ref 记住
  const startupFileRef = useRef<string | null>(null);
  const startupOpenedRef = useRef(false);
  const restoreStartedRef = useRef(false);

  const active = tabs.find((t) => t.id === activeId) ?? tabs[0];

  // 调度器只创建一次；组件卸载时清理所有定时器
  useEffect(() => {
    const s = new AutoSaveScheduler({
      delayMs: AUTOSAVE_DELAY_MS,
      save: (tabId, content) => autoSaveFnRef.current(tabId, content),
    });
    schedulerRef.current = s;
    return () => {
      s.dispose();
      if (schedulerRef.current === s) schedulerRef.current = null;
    };
  }, []);

  // 防抖时长设置：持久化并立即应用到调度器（已排队的待保存内容按新时长重新计时）
  useEffect(() => {
    saveAutoSaveDelay(autoSaveDelayMs);
    schedulerRef.current?.setDelay(autoSaveDelayMs);
  }, [autoSaveDelayMs]);

  // 新文档默认视图：持久化，只影响之后新建的标签
  useEffect(() => {
    saveDefaultView(defaultView);
  }, [defaultView]);

  // 自动保存开关变化：持久化、取消或补排待保存任务
  useEffect(() => {
    try {
      localStorage.setItem(AUTOSAVE_KEY, autoSaveEnabled ? '1' : '0');
    } catch {
      /* 存储不可用则忽略 */
    }
    const s = schedulerRef.current;
    if (!s) return;
    if (!autoSaveEnabled) {
      s.cancelAll();
      return;
    }
    for (const tab of tabsRef.current) {
      if (tab.modified && tab.path) s.schedule(tab.id, tab.content);
    }
  }, [autoSaveEnabled]);

  // 同步提交：先更新 ref 再 setState，确保连续事件（多文件打开、守卫流程）读到最新列表
  const commitTabs = useCallback((next: TabDoc[]) => {
    tabsRef.current = next;
    setTabs(next);
  }, []);

  const setActiveBoth = useCallback((id: number) => {
    activeIdRef.current = id;
    setActiveId(id);
  }, []);

  const activeTab = useCallback((): TabDoc => {
    return tabsRef.current.find((t) => t.id === activeIdRef.current) ?? tabsRef.current[0];
  }, []);

  /* ---------------- 提示 ---------------- */
  const showTip = useCallback((msg: string) => {
    if (tipTimer.current) clearTimeout(tipTimer.current);
    setTip(msg);
    tipTimer.current = setTimeout(() => setTip(null), 2400);
  }, []);

  /* ---------------- 外部修改检测 ---------------- */
  const rememberStamp = useCallback((tabId: number, stat: FileStat | null) => {
    const stamp = statStamp(stat);
    if (stamp) diskStampsRef.current.set(tabId, stamp);
  }, []);

  // 用磁盘内容替换标签正文：修订号变化会让编辑器重挂载（value 只在挂载时读取）
  const reloadTabFromDisk = useCallback(
    (tabId: number, diskContent: string, stamp: string, notify: boolean) => {
      reloadingTabsRef.current.add(tabId);
      blockedAutoSaveRef.current.delete(tabId);
      schedulerRef.current?.cancel(tabId);
      diskStampsRef.current.set(tabId, stamp);
      commitTabs(updateTab(tabsRef.current, tabId, { content: diskContent, modified: false }));
      setRevisions((prev) => ({ ...prev, [tabId]: (prev[tabId] ?? 0) + 1 }));
      // 旧编辑器卸载时 flush 的旧内容必须被忽略；等本次提交完成后再解除
      window.setTimeout(() => reloadingTabsRef.current.delete(tabId), 0);
      if (notify) showTip('文件已在外部修改，已重新加载');
    },
    [commitTabs, showTip],
  );

  // 冲突排队：一次只弹一个，避免多标签同时被外部改动时互相覆盖对话框
  const enqueueConflict = useCallback((tabId: number, diskContent: string, stamp: string) => {
    const tab = tabsRef.current.find((t) => t.id === tabId);
    if (!tab?.path) return;
    if (
      externalConflictRef.current?.tabId === tabId ||
      conflictQueueRef.current.some((c) => c.tabId === tabId)
    ) {
      return;
    }
    // 先冻结该标签的自动保存，避免用户在对话框上犹豫时被静默覆盖
    blockedAutoSaveRef.current.add(tabId);
    schedulerRef.current?.cancel(tabId);
    diskStampsRef.current.set(tabId, stamp);
    const item = { tabId, name: tab.name, diskContent, stamp };
    if (externalConflictRef.current) {
      conflictQueueRef.current.push(item);
    } else {
      externalConflictRef.current = item;
      setExternalConflict(item);
    }
  }, []);

  const settleConflict = useCallback(() => {
    externalConflictRef.current = null;
    setExternalConflict(null);
    const next = conflictQueueRef.current.shift();
    if (next) {
      externalConflictRef.current = next;
      setExternalConflict(next);
    }
  }, []);

  const reloadConflictTab = useCallback(() => {
    const cur = externalConflictRef.current;
    if (!cur) return;
    reloadTabFromDisk(cur.tabId, cur.diskContent, cur.stamp, true);
    settleConflict();
  }, [reloadTabFromDisk, settleConflict]);

  const keepLocalChanges = useCallback(() => {
    const cur = externalConflictRef.current;
    if (!cur) return;
    // 标记已推进到最新磁盘版本：不再重复提示，下次保存会覆盖磁盘
    diskStampsRef.current.set(cur.tabId, cur.stamp);
    blockedAutoSaveRef.current.delete(cur.tabId);
    settleConflict();
  }, [settleConflict]);

  const dropExternalStateForTab = useCallback((tabId: number) => {
    diskStampsRef.current.delete(tabId);
    blockedAutoSaveRef.current.delete(tabId);
    reloadingTabsRef.current.delete(tabId);
    conflictQueueRef.current = conflictQueueRef.current.filter((c) => c.tabId !== tabId);
    if (externalConflictRef.current?.tabId === tabId) settleConflict();
  }, [settleConflict]);

  /* ---------------- 会话恢复 / 崩溃草稿 ---------------- */
  // 按启动方式分两种：
  // - 从快捷方式（restore）：恢复上次整份会话，脏标签用草稿覆盖并标脏（崩溃恢复）。
  // - 带着文件启动（file）：只接回崩溃草稿，上次正常打开/正常退出留下的干净标签不恢复，
  //   否则双击一个 .md 还得先手动关掉一堆旧标签。磁盘上已不存在的文件直接跳过。
  useEffect(() => {
    if (restoreStartedRef.current) return;
    restoreStartedRef.current = true;
    let cancelled = false;
    void (async () => {
      let restored = false;
      let restoredDrafts = 0;
      let fileMode = false;
      try {
        const launch = await window.elitor.getLaunchMode();
        fileMode = launch.mode === 'file';
        if (launch.startupFile) startupFileRef.current = launch.startupFile;
        const parsed = parseSession(await window.elitor.readSession());
        if (parsed) {
          const source = fileMode ? crashDraftTabs(parsed) : parsed.tabs;
          const loaded: TabDoc[] = [];
          const stamps: Array<[number, FileStat | null]> = [];
          for (const s of source) {
            let content: string;
            let modified = false;
            if (s.path) {
              let disk: string;
              try {
                disk = await window.elitor.readTextFile(s.path);
              } catch {
                continue; // 文件已被删除/移动：不恢复这个标签
              }
              if (s.draft !== undefined && s.draft !== disk) {
                content = s.draft;
                modified = true;
                restoredDrafts++;
              } else {
                content = disk;
              }
            } else if (s.draft !== undefined) {
              content = s.draft;
              modified = true;
              restoredDrafts++;
            } else {
              continue; // 未命名标签没有草稿就没有可恢复的内容
            }
            const tab = createTab(nextTabIdRef.current++, {
              path: s.path,
              name: s.name,
              content,
              modified,
              view: s.view,
            });
            loaded.push(tab);
            if (s.path) stamps.push([tab.id, await window.elitor.statFile(s.path)]);
          }
          if (loaded.length > 0) {
            let existing = tabsRef.current;
            // 带着文件启动时，那个文件本身可能就有崩溃草稿：把草稿盖回已打开的标签，不能丢
            for (const t of loaded) {
              const same = t.path ? findTabByPath(existing, t.path) : undefined;
              if (same && t.modified && same.content !== t.content) {
                existing = updateTab(existing, same.id, { content: t.content, modified: true });
              }
            }
            // 启动参数可能已经先打开了文件：不重复加同路径标签，也不覆盖已有内容
            const pristine =
              existing.length === 1 && isPristineWelcome(existing[0], WELCOME_MD);
            const deduped = loaded.filter(
              (t) => t.path === null || !findTabByPath(existing, t.path),
            );
            const next = pristine ? deduped : [...existing, ...deduped];
            // 恢复过程是异步的（读会话 + 逐个读磁盘），这期间启动参数可能刚把文件打开并提交了标签。
            // 这里以提交时刻的标签为准把「新出现的标签」接回去，否则会把刚打开的文件覆盖掉。
            const cur = tabsRef.current;
            const appeared = cur.filter(
              (t) => !next.some((n) => n.id === t.id) && !isPristineWelcome(t, WELCOME_MD),
            );
            const finalTabs = [...appeared, ...next];
            if (finalTabs.length > 0) {
              const ids = new Set(finalTabs.map((t) => t.id));
              for (const [id, st] of stamps) if (ids.has(id)) rememberStamp(id, st);
              commitTabs(finalTabs);
              // 带草稿的标签先进入「挂载保护」：编辑器初始化时的规范化回写不许触发自动保存
              for (const t of finalTabs) {
                if (t.modified) restoredGuardRef.current.set(t.id, t.content);
              }
              // 恢复模式沿用上次的活动标签；从文件启动时活动标签留在刚打开的那个文件上
              if (!fileMode && deduped.length > 0) {
                setActiveBoth(deduped[Math.min(parsed.activeIndex, deduped.length - 1)].id);
              }
              restored = true;
            }
          }
        }
      } catch (err) {
        console.error('恢复会话失败', err);
      }
      sessionReadyRef.current = true;
      setSessionReady(true);
      // 启动文件由这里打开（不走主进程事件，避免和会话恢复抢时序）
      if (startupFileRef.current && !startupOpenedRef.current) {
        startupOpenedRef.current = true;
        await commandsRef.current.openPath(startupFileRef.current);
      }
      if (cancelled) return;
      if (restored) {
        if (fileMode) {
          // 从文件启动只接回崩溃草稿，干净标签按设计不回来，所以只在有草稿时提示
          if (restoredDrafts > 0) showTip(`已恢复 ${restoredDrafts} 个未保存的草稿`);
        } else {
          showTip(
            restoredDrafts > 0
              ? `已恢复上次会话，其中 ${restoredDrafts} 个标签有未保存内容`
              : '已恢复上次打开的标签',
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [commitTabs, rememberStamp, setActiveBoth, showTip]);

  // 启动时自动检查更新：24 小时内只查一次，发现新版本只提示、不打断
  useEffect(() => {
    if (!shouldAutoCheck()) return;
    let cancelled = false;
    // 稍等一会再查：先让会话恢复/首屏渲染完成，避免抢网络和提示位
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const r = await window.elitor.checkUpdate();
          if (cancelled || !r.ok) return;
          markChecked();
          if (isNewer(r.info.latest, r.info.current)) {
            showTip(`发现新版本 ${r.info.latest}，可在「设置 → 更新」中查看`);
          }
        } catch {
          /* 静默失败：不打扰使用 */
        }
      })();
    }, 4000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [showTip]);

  // 会话落盘：标签/活动标签变化后 1s 写一次（含脏标签内容，相当于持续更新的崩溃草稿）
  useEffect(() => {
    if (!sessionReady) return;
    const timer = window.setTimeout(() => {
      if (!sessionReadyRef.current) return;
      void window.elitor.writeSession(buildSession(tabsRef.current, activeIdRef.current));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [tabs, activeId, sessionReady]);

  /* ---------------- 最近文件 ---------------- */
  function loadRecent(): RecentItem[] {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      const list = raw ? (JSON.parse(raw) as RecentItem[]) : [];
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  const pushRecent = useCallback((path: string, name: string) => {
    setRecent((prev) => {
      const next = [{ path, name }, ...prev.filter((r) => r.path !== path)].slice(0, 10);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* 存储不可用则忽略 */
      }
      return next;
    });
  }, []);

  const removeRecent = useCallback((path: string) => {
    setRecent((prev) => {
      const next = prev.filter((r) => r.path !== path);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        /* 忽略 */
      }
      return next;
    });
  }, []);

  /* ---------------- 标签操作 ---------------- */
  const addLoadedTab = useCallback(
    (
      init: { path: string | null; name: string; content: string; modified?: boolean },
      viewOverride?: ViewMode,
    ): TabDoc => {
      const view = viewOverride ?? activeTab()?.view ?? 'wysiwyg';
      const tab = createTab(nextTabIdRef.current++, { ...init, view });
      const cur = tabsRef.current;
      // 初始欢迎页尚未被改动时直接替换它，避免打开第一个文件后还留着空欢迎标签
      const next =
        cur.length === 1 && isPristineWelcome(cur[0], WELCOME_MD) ? [tab] : [...cur, tab];
      commitTabs(next);
      setActiveBoth(tab.id);
      return tab;
    },
    [activeTab, commitTabs, setActiveBoth],
  );

  const openPath = useCallback(
    async (p: string) => {
      const existing = findTabByPath(tabsRef.current, p);
      if (existing) {
        setActiveBoth(existing.id);
        showTip('已切换到 ' + existing.name);
        return;
      }
      try {
        const text = await window.elitor.readTextFile(p);
        const stat = await window.elitor.statFile(p);
        // await 期间可能已有同路径标签被打开（连点/多次拖入），再查一次
        const again = findTabByPath(tabsRef.current, p);
        if (again) {
          setActiveBoth(again.id);
          return;
        }
        const name = window.elitor.path.basename(p);
        const tab = addLoadedTab({ path: p, name, content: text });
        rememberStamp(tab.id, stat);
        pushRecent(p, name);
        showTip('已打开 ' + name);
      } catch (err) {
        console.error('打开文件失败', p, err);
        removeRecent(p);
        showTip('无法打开该文件');
      }
    },
    [addLoadedTab, pushRecent, rememberStamp, removeRecent, setActiveBoth, showTip],
  );

  const removeTab = useCallback(
    (id: number) => {
      const cur = tabsRef.current;
      if (!cur.some((t) => t.id === id)) return;
      // 关闭标签时取消它的自动保存待办，避免保存已关闭的文档
      schedulerRef.current?.cancel(id);
      dropExternalStateForTab(id);
      setRevisions((prev) => {
        if (!(id in prev)) return prev;
        const next = { ...prev };
        delete next[id];
        return next;
      });
      const nextActive = nextActiveAfterClose(cur, id, activeIdRef.current);
      // 清理该标签的滚动位置记录
      for (const key of Object.keys(scrollPositionsRef.current)) {
        if (key.startsWith(`${id}:`)) delete scrollPositionsRef.current[key];
      }
      if (nextActive === null) {
        // 关掉最后一个标签：保留一个空欢迎标签
        const view = activeTab()?.view ?? 'wysiwyg';
        const fresh = createTab(nextTabIdRef.current++, { content: WELCOME_MD, view });
        commitTabs([fresh]);
        setActiveBoth(fresh.id);
        return;
      }
      commitTabs(cur.filter((t) => t.id !== id));
      if (activeIdRef.current === id) setActiveBoth(nextActive);
    },
    [activeTab, commitTabs, dropExternalStateForTab, setActiveBoth],
  );

  /* ---------------- 未保存守卫（逐个确认） ---------------- */
  const finishGuard = useCallback(() => {
    guardRef.current = null;
    guardBusyRef.current = false;
    setGuardBusy(false);
    setGuardTabId(null);
  }, []);

  // 依次对 tabIds 中仍脏的标签弹出确认框；全部处理完执行 action
  const runGuard = useCallback((tabIds: number[], action: () => void) => {
    const cur = tabsRef.current;
    const ids = tabIds.filter((id) => cur.some((t) => t.id === id && t.modified));
    if (ids.length === 0) {
      action();
      return;
    }
    guardRef.current = { action, remaining: ids.slice(1) };
    guardBusyRef.current = false;
    setGuardBusy(false);
    setGuardTabId(ids[0]);
  }, []);

  const advanceGuard = useCallback(() => {
    const flow = guardRef.current;
    if (!flow) return;
    const cur = tabsRef.current;
    while (flow.remaining.length > 0) {
      const id = flow.remaining.shift()!;
      if (cur.some((t) => t.id === id && t.modified)) {
        setGuardTabId(id);
        return;
      }
    }
    guardRef.current = null;
    guardBusyRef.current = false;
    setGuardBusy(false);
    setGuardTabId(null);
    flow.action();
  }, []);

  /* ---------------- 保存 ---------------- */
  // 覆盖前确认磁盘没被外部改过（轮询有 2s 间隔，保存动作前再兜一次竞态）。
  // 返回 true 表示检测到冲突：已排队弹窗并冻结该标签的自动保存。
  const checkDiskConflict = useCallback(
    async (tab: TabDoc): Promise<boolean> => {
      if (!tab.path) return false;
      const st = await window.elitor.statFile(tab.path);
      if (!isDiskChanged(diskStampsRef.current.get(tab.id), st)) return false;
      const stamp = statStamp(st);
      if (!stamp) return false;
      let disk: string;
      try {
        disk = await window.elitor.readTextFile(tab.path);
      } catch {
        // 读不到（被删除/占用）就按普通保存流程走
        return false;
      }
      // 磁盘内容与本地一致（例如只是 mtime 变了）：更新标记即可
      if (disk === tab.content) {
        diskStampsRef.current.set(tab.id, stamp);
        return false;
      }
      enqueueConflict(tab.id, disk, stamp);
      return true;
    },
    [enqueueConflict],
  );

  // 返回 saved / canceled（用户取消保存对话框）/ error
  const saveTabById = useCallback(
    async (
      tabId: number,
      mode: 'save' | 'saveAs',
      quiet = false,
    ): Promise<'saved' | 'canceled' | 'error'> => {
      const tab = tabsRef.current.find((t) => t.id === tabId);
      if (!tab) return 'error';
      const snapshot = tab.content;
      if (mode === 'save' && (await checkDiskConflict(tab))) return 'canceled';
      try {
        const r =
          mode === 'saveAs'
            ? await window.elitor.saveFileAs(snapshot)
            : await window.elitor.saveFile(tab.path, snapshot);
        if (!r) return 'canceled';
        const cur = tabsRef.current.find((t) => t.id === tabId);
        if (!cur) return 'saved';
        // 保存期间用户继续输入：内容不同则保持脏标志
        const stillSame = cur.content === snapshot;
        commitTabs(
          updateTab(tabsRef.current, tabId, {
            path: r.path,
            name: r.name,
            modified: stillSame ? false : true,
          }),
        );
        // 手动保存已落盘当前内容，取消同内容的自动保存待办
        if (stillSame) schedulerRef.current?.cancel(tabId);
        // 记录保存后的磁盘标记：自己写入的不算外部修改
        blockedAutoSaveRef.current.delete(tabId);
        rememberStamp(tabId, await window.elitor.statFile(r.path));
        pushRecent(r.path, r.name);
        if (!quiet) showTip('已保存 ' + r.name);
        return 'saved';
      } catch (err) {
        console.error('save failed', err);
        if (!quiet) showTip('保存失败，请重试');
        return 'error';
      }
    },
    [checkDiskConflict, commitTabs, enqueueConflict, pushRecent, rememberStamp, showTip],
  );

  const handleGuardSave = useCallback(async () => {
    if (guardBusyRef.current) return;
    const id = guardTabIdRef.current;
    if (id === null) return;
    guardBusyRef.current = true;
    setGuardBusy(true);
    const status = await saveTabById(id, 'save');
    guardBusyRef.current = false;
    setGuardBusy(false);
    if (status === 'saved') advanceGuard();
    else if (status === 'canceled') finishGuard();
    // error：保留对话框，用户可重试或取消
  }, [advanceGuard, finishGuard, saveTabById]);

  const handleGuardDiscard = useCallback(() => {
    if (guardBusyRef.current) return;
    advanceGuard();
  }, [advanceGuard]);

  /* ---------------- 文件命令 ---------------- */
  const newFile = useCallback(() => {
    addLoadedTab({ path: null, name: '未命名.md', content: WELCOME_MD }, defaultView);
    showTip('已新建标签页');
  }, [addLoadedTab, defaultView, showTip]);

  const open = useCallback(() => {
    void (async () => {
      try {
        const results = await window.elitor.openFile();
        if (!results || results.length === 0) return;
        let opened = 0;
        let lastName = '';
        let focusId: number | null = null;
        for (const r of results) {
          const existing = findTabByPath(tabsRef.current, r.path);
          if (existing) {
            focusId = existing.id;
            continue;
          }
          const tab = addLoadedTab({ path: r.path, name: r.name, content: r.content });
          rememberStamp(tab.id, await window.elitor.statFile(r.path));
          focusId = tab.id;
          opened++;
          lastName = r.name;
          pushRecent(r.path, r.name);
        }
        if (focusId !== null) setActiveBoth(focusId);
        if (opened > 0) {
          showTip(opened > 1 ? `已打开 ${opened} 个文件` : '已打开 ' + lastName);
        }
      } catch (err) {
        console.error('open failed', err);
        showTip('打开文件失败');
      }
    })();
  }, [addLoadedTab, pushRecent, rememberStamp, setActiveBoth, showTip]);

  const save = useCallback(() => {
    void saveTabById(activeIdRef.current, 'save');
  }, [saveTabById]);

  const saveAs = useCallback(() => {
    void saveTabById(activeIdRef.current, 'saveAs');
  }, [saveTabById]);

  const closeTab = useCallback(
    (id: number) => {
      // 编辑器的 input 回调有防抖：先冲刷最新内容，再判断是否脏
      if (id === activeIdRef.current) searchAdapterRef.current?.flushValue?.();
      runGuard([id], () => removeTab(id));
    },
    [removeTab, runGuard],
  );

  const closeActiveTab = useCallback(() => {
    closeTab(activeIdRef.current);
  }, [closeTab]);

  const requestCloseWindow = useCallback(
    (reason: 'quit' | 'close') => {
      searchAdapterRef.current?.flushValue?.();
      runGuard(dirtyTabIds(tabsRef.current), () => {
        // 用户已在守卫里做过取舍：最后写一次不带草稿的会话，避免下次启动恢复已放弃的改动
        sessionReadyRef.current = false;
        void (async () => {
          try {
            await window.elitor.writeSession(
              buildSession(tabsRef.current, activeIdRef.current, false),
            );
          } catch {
            /* 写失败不影响关闭 */
          }
          if (reason === 'quit') void window.elitor.quit();
          else void window.elitor.closeWindow();
        })();
      });
    },
    [runGuard],
  );

  const activateTab = useCallback(
    (id: number) => {
      if (!tabsRef.current.some((t) => t.id === id)) return;
      setActiveBoth(id);
    },
    [setActiveBoth],
  );

  const setActiveView = useCallback(
    (v: ViewMode) => {
      commitTabs(updateTab(tabsRef.current, activeIdRef.current, { view: v }));
    },
    [commitTabs],
  );

  const handleValueChange = useCallback(
    (tabId: number, md: string) => {
      // 外部重载时旧编辑器卸载会把旧内容 flush 上来，必须丢弃，否则会覆盖刚读入的磁盘版本
      if (reloadingTabsRef.current.has(tabId)) return;
      const cur = tabsRef.current.find((t) => t.id === tabId);
      if (!cur || cur.content === md) return;
      // 恢复出来的草稿：编辑器挂载时的规范化回写（只差行尾空白）不算用户编辑
      const restored = restoredGuardRef.current.get(tabId);
      if (restored !== undefined) {
        if (normalizeForCompare(restored) === normalizeForCompare(md)) {
          if (cur.content !== md) commitTabs(updateTab(tabsRef.current, tabId, { content: md }));
          return;
        }
        restoredGuardRef.current.delete(tabId); // 真的改了，之后按正常流程自动保存
      }
      const next = updateTab(tabsRef.current, tabId, { content: md, modified: true });
      commitTabs(next);
      // 自动保存只对已有路径、且没有未决外部冲突的标签生效
      if (
        autoSaveEnabledRef.current &&
        cur.path &&
        !blockedAutoSaveRef.current.has(tabId) &&
        schedulerRef.current
      ) {
        schedulerRef.current.schedule(tabId, md);
      }
    },
    [commitTabs],
  );

  // 自动保存的实际落盘回调（安静保存：不弹提示、不刷最近文件、不改文件名提示）
  const autoSaveTab = useCallback(
    async (tabId: number, content: string): Promise<SaveResult> => {
      const tab = tabsRef.current.find((t) => t.id === tabId);
      if (!tab || !tab.path) return 'error';
      // 有未决外部冲突时暂停自动保存：不能静默覆盖磁盘上的新版本
      if (blockedAutoSaveRef.current.has(tabId)) return 'canceled';
      // 落盘前再查一次磁盘：外部改动可能发生在 2s 轮询间隔内
      if (await checkDiskConflict(tab)) return 'canceled';
      try {
        const r = await window.elitor.saveFile(tab.path, content);
        if (!r) return 'error';
        const cur = tabsRef.current.find((t) => t.id === tabId);
        if (!cur) return 'saved';
        // 保存期间用户继续输入：内容不同则保持脏标志（调度器会再保存新内容）
        const stillSame = cur.content === content;
        commitTabs(
          updateTab(tabsRef.current, tabId, {
            path: r.path,
            name: r.name,
            modified: stillSame ? false : cur.modified,
          }),
        );
        setLastAutoSaveAt(Date.now());
        rememberStamp(tabId, await window.elitor.statFile(r.path));
        return 'saved';
      } catch (err) {
        console.error('autosave failed', err);
        showTip('自动保存失败：' + tab.name);
        return 'error';
      }
    },
    [checkDiskConflict, commitTabs, rememberStamp, showTip],
  );
  autoSaveFnRef.current = autoSaveTab;

  /* ---------------- 搜索替换 ---------------- */
  const registerSearchAdapter = useCallback((adapter: EditorSearchAdapter | null) => {
    searchAdapterRef.current = adapter;
    setAdapterTick((n) => n + 1);
  }, []);

  const refreshSearch = useCallback(
    (scroll: boolean) => {
      const adapter = searchAdapterRef.current;
      if (!adapter) {
        matchesRef.current = [];
        currentMatchRef.current = 0;
        setSearchInfo((prev) =>
          prev.total === 0 && prev.current === 0 && prev.error === null
            ? prev
            : { current: 0, total: 0, error: null },
        );
        return;
      }
      try {
        const matches = adapter.search(searchQuery, searchOptions);
        matchesRef.current = matches;
        let idx = currentMatchRef.current;
        if (matches.length === 0) idx = 0;
        else if (idx >= matches.length) idx = matches.length - 1;
        else if (idx < 0) idx = 0;
        currentMatchRef.current = idx;
        adapter.highlight(matches, idx, scroll);
        setSearchInfo({
          current: matches.length ? idx + 1 : 0,
          total: matches.length,
          error: null,
        });
      } catch (err) {
        matchesRef.current = [];
        currentMatchRef.current = 0;
        adapter.clearHighlight();
        setSearchInfo({
          current: 0,
          total: 0,
          error: err instanceof Error ? err.message : '搜索表达式无效',
        });
      }
    },
    [searchQuery, searchOptions],
  );

  const openSearch = useCallback((replace: boolean) => {
    if (!searchOpenRef.current) {
      const sel = searchAdapterRef.current?.getSelectedText() ?? '';
      const q = sel && !sel.includes('\n') ? sel.slice(0, 200) : '';
      setSearchInitialQuery(q);
      setSearchQuery(q);
      setSearchOptions(DEFAULT_SEARCH_OPTIONS);
      matchesRef.current = [];
      currentMatchRef.current = 0;
      setSearchInfo({ current: 0, total: 0, error: null });
      setSearchOpen(true);
    }
    setSearchReplace(replace);
    setSearchFocusSignal((n) => n + 1);
  }, []);

  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    const adapter = searchAdapterRef.current;
    adapter?.clearHighlight();
    adapter?.focus();
  }, []);

  const handleSearchChange = useCallback((query: string, options: SearchOptions) => {
    currentMatchRef.current = 0;
    setSearchQuery(query);
    setSearchOptions(options);
  }, []);

  const searchNext = useCallback(() => {
    const adapter = searchAdapterRef.current;
    const matches = matchesRef.current;
    if (!adapter || matches.length === 0) return;
    const idx = (currentMatchRef.current + 1) % matches.length;
    currentMatchRef.current = idx;
    adapter.highlight(matches, idx, true);
    setSearchInfo({ current: idx + 1, total: matches.length, error: null });
  }, []);

  const searchPrev = useCallback(() => {
    const adapter = searchAdapterRef.current;
    const matches = matchesRef.current;
    if (!adapter || matches.length === 0) return;
    const idx = (currentMatchRef.current - 1 + matches.length) % matches.length;
    currentMatchRef.current = idx;
    adapter.highlight(matches, idx, true);
    setSearchInfo({ current: idx + 1, total: matches.length, error: null });
  }, []);

  const searchReplaceOne = useCallback(
    (replacement: string) => {
      const adapter = searchAdapterRef.current;
      const matches = matchesRef.current;
      if (!adapter || matches.length === 0) return;
      const idx = Math.min(Math.max(currentMatchRef.current, 0), matches.length - 1);
      adapter.replace(matches, idx, replacement);
      refreshSearch(false);
    },
    [refreshSearch],
  );

  const searchReplaceAll = useCallback(
    (replacement: string) => {
      const adapter = searchAdapterRef.current;
      const matches = matchesRef.current;
      if (!adapter || matches.length === 0) return;
      adapter.replaceAll(matches, replacement);
      refreshSearch(false);
    },
    [refreshSearch],
  );

  const importWord = useCallback(() => {
    void (async () => {
      try {
        const r = await window.elitor.importWord();
        if (!r) return;
        const md = await wordBufferToMarkdown(r.buffer);
        const name = window.elitor.path.basename(r.path).replace(/\.docx$/i, '.md');
        addLoadedTab({ path: null, name, content: md, modified: true });
        showTip('已导入 Word 文档');
      } catch (err) {
        console.error('importWord failed', err);
        showTip('导入 Word 失败，请重试');
      }
    })();
  }, [addLoadedTab, showTip]);

  const exportPdf = useCallback(() => {
    void (async () => {
      try {
        const tab = activeTab();
        const baseDir = tab.path ? window.elitor.path.dirname(tab.path) : null;
        const { html, incomplete } = await renderMarkdownToHtml(tab.content, baseDir);
        const target = await window.elitor.exportPdf({ html, title: tab.name });
        if (!target) showTip('已取消导出');
        else showTip(incomplete ? 'PDF 已导出（部分图表/公式未渲染完成）' : 'PDF 已导出');
      } catch (err) {
        console.error('exportPdf failed', err);
        showTip('导出 PDF 失败，请重试');
      }
    })();
  }, [activeTab, showTip]);

  const exportWord = useCallback(() => {
    void (async () => {
      try {
        // docx 由主进程生成（渲染进程无 Node Buffer 环境）
        const tab = activeTab();
        const baseDir = tab.path ? window.elitor.path.dirname(tab.path) : null;
        const target = await window.elitor.exportWord({
          markdown: tab.content,
          suggestedName: tab.name,
          baseDir,
        });
        showTip(target ? 'Word 已导出' : '已取消导出');
      } catch (err) {
        console.error('exportWord failed', err);
        showTip('导出 Word 失败，请重试');
      }
    })();
  }, [activeTab, showTip]);

  const exportHtml = useCallback(() => {
    void (async () => {
      try {
        // 复用 PDF 的渲染链路：图表等待、图片路径修正都已经在里面
        const tab = activeTab();
        const baseDir = tab.path ? window.elitor.path.dirname(tab.path) : null;
        const { html, incomplete } = await renderMarkdownToHtml(tab.content, baseDir);
        const r = await window.elitor.exportHtml({ html, title: tab.name });
        if (!r) {
          showTip('已取消导出');
          return;
        }
        const warn = [
          incomplete ? '部分图表/公式未渲染完成' : '',
          r.missing > 0 ? `${r.missing} 张图片未能内嵌` : '',
        ].filter(Boolean);
        showTip(warn.length > 0 ? `HTML 已导出（${warn.join('，')}）` : 'HTML 已导出');
      } catch (err) {
        console.error('exportHtml failed', err);
        showTip('导出 HTML 失败，请重试');
      }
    })();
  }, [activeTab, showTip]);

  const openSettings = useCallback(() => setSettingsOpen(true), []);

  /* ---------------- 全局事件订阅 ---------------- */
  const commandsRef = useRef({
    newFile,
    open,
    openPath,
    save,
    saveAs,
    closeActiveTab,
    requestCloseWindow,
    activateTab,
    setActiveView,
    openSearch,
    closeSearch,
    openSettings,
    importWord,
    exportPdf,
    exportWord,
    exportHtml,
  });
  commandsRef.current = {
    newFile,
    open,
    openPath,
    save,
    saveAs,
    closeActiveTab,
    requestCloseWindow,
    activateTab,
    setActiveView,
    openSearch,
    closeSearch,
    openSettings,
    importWord,
    exportPdf,
    exportWord,
    exportHtml,
  };

  useEffect(() => {
    window.elitor.onMenuCommand((cmd) => {
      const c = commandsRef.current;
      switch (cmd) {
        case 'new':
          c.newFile();
          break;
        case 'open':
          c.open();
          break;
        case 'save':
          c.save();
          break;
        case 'saveAs':
          c.saveAs();
          break;
        case 'close-tab':
          c.closeActiveTab();
          break;
        case 'close-window':
          c.requestCloseWindow('close');
          break;
        case 'import-word':
          c.importWord();
          break;
        case 'export-pdf':
          c.exportPdf();
          break;
        case 'export-word':
          c.exportWord();
          break;
        case 'export-html':
          c.exportHtml();
          break;
        case 'view:source':
          c.setActiveView('source');
          break;
        case 'view:wysiwyg':
          c.setActiveView('wysiwyg');
          break;
        case 'view:split':
          c.setActiveView('split');
          break;
        case 'edit:find':
          c.openSearch(false);
          break;
        case 'edit:replace':
          c.openSearch(true);
          break;
        case 'settings:open':
          c.openSettings();
          break;
        case 'view:toggle-outline': {
          // 目录只覆盖所见即所得，其余视图下明确提示而不是静默无响应
          const tab = tabsRef.current.find((t) => t.id === activeIdRef.current);
          if (!tab || tab.view !== 'wysiwyg') {
            showTip('目录仅在所见即所得视图可用');
            break;
          }
          setOutlineOpen((o) => !o);
          break;
        }
      }
    });
    // 外部打开（Finder / 拖到程序图标 / 命令行）直接新开标签（或切换到已打开的同路径标签），
    // 不再覆盖当前文档，因此不需要过未保存守卫
    window.elitor.onFileOpened((p) => {
      void commandsRef.current.openPath(p);
    });
    // 订阅完成后再通知主进程投递启动参数里的文件；避免打开事件早于 listener 丢失
    window.elitor.rendererReady();
    window.elitor.onConfirmClose(({ reason }) => {
      // 主进程拦截到关闭/退出。守卫订阅只注册一次，必须读 ref 中的最新状态。
      // 弹窗/自动保存冲刷期间重复点关闭：忽略，等当前流程收尾
      if (guardRef.current || flushingCloseRef.current) return;
      // 先把编辑器里防抖中的最新内容同步上来，再判断是否有未保存更改
      searchAdapterRef.current?.flushValue?.();
      if (!anyModified(tabsRef.current)) {
        if (reason === 'quit') void window.elitor.quit();
        else void window.elitor.closeWindow();
        return;
      }
      // 开启自动保存时，先把还在防抖中的自动保存落盘；全部干净就直接关闭，不再打扰
      const s = schedulerRef.current;
      if (autoSaveEnabledRef.current && s && s.hasPending()) {
        flushingCloseRef.current = true;
        void s.flushAll().finally(() => {
          flushingCloseRef.current = false;
          if (!anyModified(tabsRef.current)) {
            if (reason === 'quit') void window.elitor.quit();
            else void window.elitor.closeWindow();
          } else {
            commandsRef.current.requestCloseWindow(reason);
          }
        });
        return;
      }
      commandsRef.current.requestCloseWindow(reason);
    });
    // 拖文件到窗口打开（支持多个）
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDrop = (e: DragEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('.vditor')) return; // 编辑器内图片拖入交给 Vditor
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      const paths = files
        .map((f) => window.elitor.getPathForFile(f))
        .filter((p) => {
          const ext = window.elitor.path.extname(p || '').slice(1).toLowerCase();
          return !!p && TEXT_EXT.has(ext);
        });
      if (paths.length === 0) return;
      e.preventDefault();
      void (async () => {
        for (const p of paths) await commandsRef.current.openPath(p);
      })();
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [showTip]);

  // 窗口失焦 / 页面隐藏时立即冲刷待保存的自动保存（不等防抖）
  useEffect(() => {
    const flush = () => {
      // 先同步编辑器里尚未上抛的最新内容（会重新排入自动保存待办），再立即落盘
      searchAdapterRef.current?.flushValue?.();
      if (autoSaveEnabledRef.current) void schedulerRef.current?.flushAll();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('blur', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  // 外部修改轮询：每 2s 检查一次，窗口重新获得焦点时立即检查。
  // 干净标签直接重载；脏标签弹冲突对话框，由用户决定保留还是放弃。
  useEffect(() => {
    const check = async () => {
      if (pollingRef.current || document.visibilityState === 'hidden') return;
      pollingRef.current = true;
      try {
        for (const tab of [...tabsRef.current]) {
          if (!tab.path) continue;
          if (externalConflictRef.current?.tabId === tab.id) continue;
          if (conflictQueueRef.current.some((c) => c.tabId === tab.id)) continue;
          const stat = await window.elitor.statFile(tab.path);
          // 轮询期间标签可能已关闭/另存为到别的路径
          const cur = tabsRef.current.find((t) => t.id === tab.id);
          if (!cur || cur.path !== tab.path) continue;
          const known = diskStampsRef.current.get(tab.id);
          if (!known) {
            rememberStamp(tab.id, stat);
            continue;
          }
          if (!isDiskChanged(known, stat)) continue;
          const stamp = statStamp(stat);
          if (!stamp) continue;
          let disk: string;
          try {
            disk = await window.elitor.readTextFile(tab.path);
          } catch {
            // 文件被删/被占用：留到下次轮询，不误判成修改
            continue;
          }
          if (disk === cur.content) {
            diskStampsRef.current.set(tab.id, stamp);
            continue;
          }
          if (cur.modified) enqueueConflict(tab.id, disk, stamp);
          else reloadTabFromDisk(tab.id, disk, stamp, true);
        }
      } finally {
        pollingRef.current = false;
      }
    };
    const timer = window.setInterval(() => {
      void check();
    }, 2000);
    window.addEventListener('focus', check);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [enqueueConflict, reloadTabFromDisk, rememberStamp]);

  // 未保存状态上报主进程（用于关闭拦截）：任意标签脏即视为脏
  const anyDirty = anyModified(tabs);
  useEffect(() => {
    window.elitor.setDocModified(anyDirty);
  }, [anyDirty]);

  // 搜索：切换标签时关闭面板（各标签的查找上下文不同）
  useEffect(() => {
    setSearchOpen(false);
    setSearchReplace(false);
  }, [active.id]);

  // 查询/选项/视图/适配器变化时刷新匹配并定位到当前匹配
  useEffect(() => {
    if (!searchOpen) return;
    refreshSearch(true);
  }, [searchOpen, searchQuery, searchOptions, active.id, active.view, adapterTick, refreshSearch]);

  // 文档内容变化（编辑/替换）后刷新匹配数，但不抢滚动位置
  useEffect(() => {
    if (!searchOpen) return;
    refreshSearch(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active.content]);

  // 关闭搜索面板时清掉编辑器内高亮
  useEffect(() => {
    if (searchOpen) return;
    searchAdapterRef.current?.clearHighlight();
    matchesRef.current = [];
    currentMatchRef.current = 0;
  }, [searchOpen]);

  // 窗口标题跟随活动标签
  useEffect(() => {
    document.title = `${active.modified ? '● ' : ''}${active.name} — Elitor`;
  }, [active.name, active.modified]);

  // 目录面板开合状态持久化
  useEffect(() => {
    try {
      localStorage.setItem(OUTLINE_KEY, outlineOpen ? '1' : '0');
    } catch {
      /* 存储不可用则忽略 */
    }
  }, [outlineOpen]);

  /* ---------------- 渲染 ---------------- */
  const scrollKeyFor = (tabId: number, view: ViewMode) => `${tabId}:${view}`;
  const baseDir = active.path ? window.elitor.path.dirname(active.path) : null;
  const editorKey = `${active.id}-${active.view}-${revisions[active.id] ?? 0}`;
  const outlineAvailable = active.view === 'wysiwyg';
  const showOutline = outlineOpen && outlineAvailable;
  const guardTab = guardTabId !== null ? tabs.find((t) => t.id === guardTabId) : undefined;
  const activeScrollKey = scrollKeyFor(active.id, active.view);

  return (
    <TooltipProvider>
      <div className="app-root">
        <Toolbar
          view={active.view}
          onViewChange={setActiveView}
          onNew={newFile}
          onOpen={open}
          onSave={save}
          onSaveAs={saveAs}
          onImportWord={importWord}
          onExportPdf={exportPdf}
          onExportWord={exportWord}
          onExportHtml={exportHtml}
          recent={recent}
          onOpenRecent={(p) => void openPath(p)}
          onOpenSettings={openSettings}
          fileName={active.name}
          modified={active.modified}
          outlineOpen={outlineOpen}
          outlineAvailable={outlineAvailable}
          onToggleOutline={() => setOutlineOpen((o) => !o)}
        />

        <TabBar
          tabs={tabs.map((t) => ({ id: t.id, name: t.name, path: t.path, modified: t.modified }))}
          activeId={active.id}
          onActivate={activateTab}
          onClose={closeTab}
          onNew={newFile}
        />

        <div className="app-editor">
          {showOutline && (
            <OutlinePanel root={contentRoot} onClose={() => setOutlineOpen(false)} />
          )}

          <div className="app-editor-main">
            {active.view === 'wysiwyg' && (
              <VditorView
                key={editorKey}
                mode="wysiwyg"
                value={active.content}
                baseDir={baseDir}
                onContentRoot={setContentRoot}
                initialScrollTop={scrollPositionsRef.current[activeScrollKey] ?? 0}
                onScrollTopChange={(top) => {
                  scrollPositionsRef.current[activeScrollKey] = top;
                }}
                onSearchAdapter={registerSearchAdapter}
                onValueChange={(md) => handleValueChange(active.id, md)}
              />
            )}
            {active.view === 'split' && (
              <VditorView
                key={editorKey}
                mode="sv"
                value={active.content}
                baseDir={baseDir}
                initialScrollTop={scrollPositionsRef.current[activeScrollKey] ?? 0}
                onScrollTopChange={(top) => {
                  scrollPositionsRef.current[activeScrollKey] = top;
                }}
                onSearchAdapter={registerSearchAdapter}
                onValueChange={(md) => handleValueChange(active.id, md)}
              />
            )}
            {active.view === 'source' && (
              <SourceView
                key={editorKey}
                value={active.content}
                initialScrollTop={scrollPositionsRef.current[activeScrollKey] ?? 0}
                onScrollTopChange={(top) => {
                  scrollPositionsRef.current[activeScrollKey] = top;
                }}
                onSearchAdapter={registerSearchAdapter}
                onValueChange={(md) => handleValueChange(active.id, md)}
              />
            )}
            {searchOpen && (
              <SearchBar
                showReplace={searchReplace}
                initialQuery={searchInitialQuery}
                focusSignal={searchFocusSignal}
                info={searchInfo}
                onChange={handleSearchChange}
                onNext={searchNext}
                onPrev={searchPrev}
                onReplace={searchReplaceOne}
                onReplaceAll={searchReplaceAll}
                onClose={closeSearch}
              />
            )}
          </div>
        </div>

        <StatusBar
          fileName={active.name}
          filePath={active.path}
          content={active.content}
          modified={active.modified}
          view={active.view}
          autoSaveNotice={
            autoSaveEnabled && active.path && lastAutoSaveAt
              ? `已自动保存 ${formatClock(lastAutoSaveAt)}`
              : null
          }
        />

        {/* 未保存确认（多脏标签关闭窗口时逐个弹出） */}
        <Dialog
          open={guardTabId !== null && !!guardTab}
          onOpenChange={(o) => {
            if (!o && !guardBusyRef.current) finishGuard();
          }}
        >
          <DialogContent>
            <DialogTitle>未保存的更改</DialogTitle>
            <DialogDescription>
              “{guardTab?.name ?? ''}” 有尚未保存的更改，是否先保存？
            </DialogDescription>
            <DialogFooter>
              <Button variant="secondary" disabled={guardBusy} onClick={finishGuard}>
                取消
              </Button>
              <Button
                variant="secondary"
                disabled={guardBusy}
                onClick={() => {
                  void handleGuardSave();
                }}
              >
                {guardBusy ? '保存中…' : '保存'}
              </Button>
              <Button variant="destructive" disabled={guardBusy} onClick={handleGuardDiscard}>
                不保存
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* 外部修改冲突：磁盘版本与本地未保存内容不一致 */}
        <Dialog
          open={!!externalConflict}
          onOpenChange={(o) => {
            // Esc / 点遮罩视为“暂不处理”：保留本地内容，避免反复弹窗
            if (!o) keepLocalChanges();
          }}
        >
          <DialogContent>
            <DialogTitle>文件已在磁盘上更改</DialogTitle>
            <DialogDescription>
              “{externalConflict?.name ?? ''}” 已被其他程序修改。重新加载会丢弃当前未保存的更改；
              保留则继续编辑，下次保存会覆盖磁盘上的版本。
            </DialogDescription>
            <DialogFooter>
              <Button variant="secondary" onClick={keepLocalChanges}>
                保留我的更改
              </Button>
              <Button variant="destructive" onClick={reloadConflictTab}>
                重新加载
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          autoSaveEnabled={autoSaveEnabled}
          autoSaveDelayMs={autoSaveDelayMs}
          defaultView={defaultView}
          onAutoSaveChange={setAutoSaveEnabled}
          onAutoSaveDelayChange={setAutoSaveDelayMs}
          onDefaultViewChange={setDefaultView}
        />

        {/* 轻提示 */}
        {tip && (
          <div className="pointer-events-none fixed bottom-12 left-1/2 z-50 -translate-x-1/2 rounded-full bg-slate-900/90 px-4 py-2 text-sm text-white shadow-lg">
            {tip}
          </div>
        )}
      </div>
    </TooltipProvider>
  );
}
