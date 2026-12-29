// 会话恢复 / 崩溃草稿的数据模型与校验（纯逻辑，不依赖 React / Electron，便于单测）。
// 存的是「打开过哪些标签、各自视图、哪些标签有未保存内容」，不存窗口尺寸
// （窗口尺寸由主进程的 window-state.json 负责）。

import type { TabDoc, ViewMode } from './documents';

export const SESSION_VERSION = 1;

export interface SessionTab {
  path: string | null;
  name: string;
  view: ViewMode;
  /** 仅当该标签有未保存更改时存在：崩溃/强杀后恢复草稿用 */
  draft?: string;
}

export interface SessionData {
  version: typeof SESSION_VERSION;
  /** 活动标签在 tabs 里的下标 */
  activeIndex: number;
  tabs: SessionTab[];
}

const VIEWS: ViewMode[] = ['source', 'wysiwyg', 'split'];

function isView(v: unknown): v is ViewMode {
  return typeof v === 'string' && (VIEWS as string[]).includes(v);
}

/**
 * 把 localStorage / 磁盘里读到的任意值规整成 SessionData。
 * 任何结构性问题都返回 null（调用方按「没有会话」处理，绝不半信半疑地恢复）。
 */
export function parseSession(raw: unknown): SessionData | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== SESSION_VERSION) return null;
  if (!Array.isArray(obj.tabs)) return null;

  const tabs: SessionTab[] = [];
  for (const item of obj.tabs) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (typeof t.name !== 'string' || t.name.length === 0) continue;
    if (!isView(t.view)) continue;
    if (t.path !== null && typeof t.path !== 'string') continue;
    if (t.path === '') continue;
    const tab: SessionTab = {
      path: t.path as string | null,
      name: t.name,
      view: t.view,
    };
    // 草稿只在有内容时保留；空字符串视为无草稿
    if (typeof t.draft === 'string' && t.draft.length > 0) tab.draft = t.draft;
    tabs.push(tab);
  }
  if (tabs.length === 0) return null;

  let activeIndex = typeof obj.activeIndex === 'number' ? Math.floor(obj.activeIndex) : 0;
  if (!Number.isFinite(activeIndex) || activeIndex < 0) activeIndex = 0;
  if (activeIndex >= tabs.length) activeIndex = tabs.length - 1;

  return { version: SESSION_VERSION, activeIndex, tabs };
}

/**
 * 只挑出「崩溃残留」的标签：带草稿的才算。
 * 用于「从文件启动」时只把上次没保存的内容接回来，正常读过/正常退出留下的干净标签不恢复——
 * 否则双击一个 .md 还要先手动关掉一堆旧标签。正常退出写会话时不带草稿，所以这里天然筛得掉。
 */
export function crashDraftTabs(session: SessionData): SessionTab[] {
  return session.tabs.filter((t) => t.draft !== undefined);
}

/**
 * 从当前标签列表生成要落盘的会话：脏标签附上内容快照（崩溃草稿）。
 * includeDrafts=false 用于「正常退出」：用户已经在守卫里做过取舍，
 * 不该在下次启动时又把放弃的改动恢复回来。
 */
export function buildSession(tabs: TabDoc[], activeId: number, includeDrafts = true): SessionData {
  const activeIndex = Math.max(
    0,
    tabs.findIndex((t) => t.id === activeId),
  );
  return {
    version: SESSION_VERSION,
    activeIndex,
    tabs: tabs.map((t) => {
      const item: SessionTab = { path: t.path, name: t.name, view: t.view };
      if (includeDrafts && t.modified) item.draft = t.content;
      return item;
    }),
  };
}