// 渲染进程统一路径语义。
// 真正的路径运算交给 preload 暴露的宿主平台 Node path 原语（见 src/preload.ts），
// 这里只负责「远程 / 绝对 / 相对」的分类与 Windows、POSIX 的差异分支。
// 注意：绝不能自己拼 '\\' 或 '/'，否则在另一个平台会得到不存在的路径。

const REMOTE = /^(https?:|data:|blob:)/i;
const WIN_ABS = /^[a-zA-Z]:[\\/]/;
const WIN_UNC = /^[\\/]{2}/;

/** 绝对路径 -> 标准 file:// URL（pathToFileURL 会正确转义空格、#、? 等字符） */
export function fileUrl(abs: string): string {
  return window.elitor.path.toFileURL(abs);
}

/** Vditor 的 linkBase：目录的 file:// URL，必须带结尾斜杠 */
export function linkBaseFor(dir: string | null): string {
  if (!dir) return '';
  const href = fileUrl(dir);
  return href.endsWith('/') ? href : href + '/';
}

/**
 * 还原 URL 里的 %XX 百分号编码。
 * Lute 会把非 ASCII 字符与空格写成 `%E5%9B%BE...`（如 `<./图片/截图 2026.png>` 渲染出的
 * src 就是 `./%E5%9B%BE%E7%89%87/...%202026.png`）。不解码就去 path.resolve，会得到
 * 带字面 `%XX` 的不存在路径，图片必然加载失败。
 * 文件名里本身带 `%`（如 `100%.png`）时 decodeURIComponent 会抛错，此时保持原样。
 */
export function decodePathEscapes(s: string): string {
  if (!s.includes('%')) return s;
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * 绝对路径 -> 文档目录下的相对路径（正斜杠，便于 Markdown 跨平台）。
 * 目标不在文档目录内（需要 `..` 或跨盘符）时返回 null，调用方保留原值。
 */
export function relativeToDoc(abs: string, baseDir: string | null): string | null {
  if (!baseDir) return null;
  const rel = window.elitor.path.relative(baseDir, abs);
  if (!rel || rel === '' || rel.startsWith('..') || window.elitor.path.isAbsolute(rel)) return null;
  return rel.replace(/\\/g, '/');
}

/**
 * 把 Markdown 里的图片/链接地址解析成宿主平台上的绝对路径。
 * - 远程 / data / blob：返回 null（调用方跳过）
 * - file://：还原为本地路径
 * - 绝对路径：按当前平台原样返回
 * - 相对路径：基于文档目录 baseDir 解析；兼容「Windows 写的文档在 Linux 打开」
 * - 无 baseDir（未保存文档）：返回 null
 */
export function resolveLocalPath(src: string, baseDir: string | null): string | null {
  const trimmed = src.trim();
  if (!trimmed || REMOTE.test(trimmed)) return null;

  // file:// 交给 fileURLToPath 自己解码（它已处理 %XX）
  if (/^file:/i.test(trimmed)) {
    try {
      return window.elitor.path.fileURLToPath(trimmed);
    } catch {
      return null;
    }
  }

  // 其余分支先还原 %XX：Vditor/Lute 会把中文与空格编码进 src
  const raw = decodePathEscapes(trimmed);

  if (window.elitor.platform === 'win32') {
    if (WIN_ABS.test(raw) || WIN_UNC.test(raw)) return raw;
    if (!baseDir) return null;
    // Markdown 里的根相对路径（\img\a.png）按文档目录处理，保持原有行为
    return window.elitor.path.resolve(baseDir, raw.replace(/^[\\/]+/, ''));
  }

  // POSIX
  if (raw.startsWith('//')) return null; // 协议相对地址，不是本地文件
  if (raw.startsWith('/')) return raw; // 真正的 POSIX 绝对路径
  if (WIN_ABS.test(raw) || WIN_UNC.test(raw)) return null; // 别的机器上的 Windows 路径
  if (!baseDir) return null;
  return window.elitor.path.resolve(baseDir, raw.replace(/\\/g, '/'));
}
