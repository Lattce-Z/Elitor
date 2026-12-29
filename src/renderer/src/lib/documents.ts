// 多标签页的纯数据模型与纯函数（不依赖 React / Electron，便于单测）。
// 标签 id 自增且稳定：首次保存未命名文档只改 path/name，不改 id，
// 不能用 path 当编辑器 key（见 CLAUDE.md：会重建 Vditor、丢光标与撤销历史）。

export type ViewMode = 'source' | 'wysiwyg' | 'split';

export interface TabDoc {
  id: number;
  path: string | null;
  name: string;
  content: string;
  modified: boolean;
  /** 每个标签独立记住视图模式 */
  view: ViewMode;
}

export function createTab(
  id: number,
  init: {
    path?: string | null;
    name?: string;
    content: string;
    modified?: boolean;
    view?: ViewMode;
  },
): TabDoc {
  return {
    id,
    path: init.path ?? null,
    name: init.name ?? '未命名.md',
    content: init.content,
    modified: init.modified ?? false,
    view: init.view ?? 'wysiwyg',
  };
}

export function updateTab(tabs: TabDoc[], id: number, patch: Partial<TabDoc>): TabDoc[] {
  return tabs.map((t) => (t.id === id ? { ...t, ...patch } : t));
}

/** 初始欢迎页：未命名、无路径、未修改、内容仍是欢迎模板 —— 可以被首个打开/导入的文件替换，避免留下空标签 */
export function isPristineWelcome(tab: TabDoc, welcomeContent: string): boolean {
  return (
    tab.path === null &&
    !tab.modified &&
    tab.name === '未命名.md' &&
    tab.content === welcomeContent
  );
}

/**
 * 比较「编辑器回写的内容」与「存档内容」时用的规范化：
 * 统一换行、去掉每行行尾空白和文末空行。
 * 编辑器挂载（Vditor/CodeMirror）常把内容规范化后回写一次，这不算用户编辑，
 * 不能因此把恢复出来的草稿排进自动保存——否则会用旧草稿覆盖磁盘上的新版本。
 */
export function normalizeForCompare(s: string): string {
  return s.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n+$/, '');
}

/** 路径比较键：走宿主平台 path.resolve，Windows 下忽略大小写 */
function pathKey(p: string): string {
  const resolved = window.elitor.path.resolve(p);
  return window.elitor.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

export function samePath(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  return pathKey(a) === pathKey(b);
}

export function findTabByPath(tabs: TabDoc[], path: string): TabDoc | undefined {
  return tabs.find((t) => samePath(t.path, path));
}

export function anyModified(tabs: TabDoc[]): boolean {
  return tabs.some((t) => t.modified);
}

export function dirtyTabIds(tabs: TabDoc[]): number[] {
  return tabs.filter((t) => t.modified).map((t) => t.id);
}

/**
 * 关闭某标签后应该激活哪个标签：
 * - 关闭的是非活动标签：活动标签不变
 * - 关闭的是活动标签：优先右邻，其次左邻
 * - 没有剩余标签：返回 null（调用方需新建一个欢迎标签）
 */
export function nextActiveAfterClose(
  tabs: TabDoc[],
  closingId: number,
  activeId: number,
): number | null {
  const remaining = tabs.filter((t) => t.id !== closingId);
  if (remaining.length === 0) return null;
  if (activeId !== closingId) return activeId;
  const idx = tabs.findIndex((t) => t.id === closingId);
  if (idx === -1) return remaining[0].id;
  return (tabs[idx + 1] ?? tabs[idx - 1]).id;
}
