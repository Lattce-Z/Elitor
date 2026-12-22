// 外部修改检测的纯逻辑：把 stat 结果压成可比较的标记。
// 主进程只负责返回 { mtimeMs, size }，是否算“被外部改过”由这里判断，便于单测。

export interface FileStat {
  mtimeMs: number;
  size: number;
}

/** stat -> 比较标记；null（文件不存在/无权限）不参与比较 */
export function statStamp(stat: FileStat | null | undefined): string | null {
  if (!stat || !Number.isFinite(stat.mtimeMs) || !Number.isFinite(stat.size)) return null;
  return `${stat.mtimeMs}:${stat.size}`;
}

/**
 * 已知标记与最新 stat 是否表示“磁盘被改过”。
 * 没有已知标记（刚打开还没记录）或 stat 读失败时一律不算冲突，避免误报。
 */
export function isDiskChanged(
  knownStamp: string | null | undefined,
  next: FileStat | null | undefined,
): boolean {
  const nextStamp = statStamp(next);
  if (!knownStamp || !nextStamp) return false;
  return knownStamp !== nextStamp;
}