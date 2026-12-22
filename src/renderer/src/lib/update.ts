// 版本比较与更新偏好（纯逻辑，不依赖 React / Electron，便于单测）。
// 只处理 "1.2.3" / "1.2.3-beta.1" 这类常见格式；解析不了的段落按 0 处理。

export const UPDATE_AUTO_CHECK_KEY = 'elitor.update.autoCheck';
export const UPDATE_LAST_CHECK_KEY = 'elitor.update.lastCheck';
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ParsedVersion {
  main: number[];
  pre: string | null;
}

export function parseVersion(v: string): ParsedVersion {
  const clean = v.trim().replace(/^v/i, '').split('+')[0];
  const [mainPart, prePart] = clean.split('-', 2);
  const main = mainPart.split('.').map((p) => {
    const n = Number.parseInt(p, 10);
    return Number.isFinite(n) && n >= 0 ? n : 0;
  });
  return { main, pre: prePart ?? null };
}

/** a > b 返回 1，a < b 返回 -1，相同返回 0。正式版高于同号预发布版。 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  for (let i = 0; i < Math.max(pa.main.length, pb.main.length); i++) {
    const x = pa.main[i] ?? 0;
    const y = pb.main[i] ?? 0;
    if (x !== y) return x > y ? 1 : -1;
  }
  // 主版本相同：有预发布标签的更低
  if (pa.pre && !pb.pre) return -1;
  if (!pa.pre && pb.pre) return 1;
  if (pa.pre && pb.pre) {
    return pa.pre === pb.pre ? 0 : pa.pre > pb.pre ? 1 : -1;
  }
  return 0;
}

export function isNewer(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

export function loadAutoCheck(): boolean {
  try {
    return localStorage.getItem(UPDATE_AUTO_CHECK_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveAutoCheck(enabled: boolean): void {
  try {
    localStorage.setItem(UPDATE_AUTO_CHECK_KEY, enabled ? '1' : '0');
  } catch {
    /* 存储不可用则忽略 */
  }
}

/** 启动时是否该自动查一次：默认 24 小时内只查一次 */
export function shouldAutoCheck(now = Date.now()): boolean {
  if (!loadAutoCheck()) return false;
  try {
    const last = Number(localStorage.getItem(UPDATE_LAST_CHECK_KEY) ?? 0);
    return !Number.isFinite(last) || now - last > DAY_MS;
  } catch {
    return true;
  }
}

export function markChecked(now = Date.now()): void {
  try {
    localStorage.setItem(UPDATE_LAST_CHECK_KEY, String(now));
  } catch {
    /* 忽略 */
  }
}