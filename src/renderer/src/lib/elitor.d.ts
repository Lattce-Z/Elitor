// window.elitor 桥的类型定义（与 src/preload.ts 暴露的 API 对应）
export interface FileResult {
  path: string;
  name: string;
  content: string;
}

export interface FileStat {
  mtimeMs: number;
  size: number;
}

export interface AppInfo {
  version: string;
  platform: string;
  userDataPath: string;
  packaged: boolean;
}

export interface FileAssociationReport {
  ok: boolean;
  /** 非 Windows 平台不提供应用内注册 */
  unsupported: boolean;
  exePath: string;
  extensions: string[];
  becameDefault: string[];
}

export interface UpdateInfo {
  current: string;
  latest: string;
  url: string;
  notes: string;
  publishedAt: string;
}

export type CheckUpdateResult =
  | { ok: true; info: UpdateInfo }
  | { ok: false; error: string };

export type UpdateStatus = { state: string; message?: string; version?: string };

export interface ElitorBridge {
  /** 打开对话框支持多选；取消返回 null，读失败的单个文件会被跳过 */
  openFile(): Promise<FileResult[] | null>;
  saveFile(filePath: string | null, content: string): Promise<FileResult | null>;
  saveFileAs(content: string): Promise<FileResult | null>;
  readTextFile(filePath: string): Promise<string>;
  /** 文件 mtime/size；文件不存在或无权限时返回 null */
  statFile(filePath: string): Promise<FileStat | null>;
  exportPdf(payload: { html: string; title: string }): Promise<string | null>;
  /**
   * 导出为自包含单文件 HTML（样式/图片/公式字体已内联）。
   * missing 为未能内嵌的本地图片数量（文件已删除等）。
   */
  exportHtml(payload: { html: string; title: string }): Promise<{
    path: string;
    missing: number;
  } | null>;
  exportWord(payload: {
    markdown: string;
    suggestedName: string;
    baseDir?: string | null;
  }): Promise<string | null>;
  importWord(): Promise<{ path: string; buffer: Uint8Array } | null>;
  getPathForFile(file: File): string;
  path: {
    dirname(p: string): string;
    basename(p: string): string;
    join(...parts: string[]): string;
    extname(p: string): string;
    isAbsolute(p: string): boolean;
    resolve(...parts: string[]): string;
    /** 相对路径：from 为目录，to 为目标（同一平台实现） */
    relative(from: string, to: string): string;
    /** 绝对路径 -> 标准 file:// URL（已按平台正确转义） */
    toFileURL(p: string): string;
    /** file:// URL -> 绝对路径 */
    fileURLToPath(url: string): string;
  };
  platform: string;
  vditorCdn: string;
  onFileOpened(cb: (filePath: string) => void): void;
  /** reason 用于区分「关闭窗口」与「退出应用」（macOS 上行为不同） */
  onConfirmClose(cb: (payload: { reason: 'quit' | 'close' }) => void): void;
  onMenuCommand(cb: (cmd: string) => void): void;
  /** React 注册好 file:opened 订阅后调用，触发主进程投递启动文件 */
  rendererReady(): void;
  setDocModified(dirty: boolean): void;
  /** 版本号、平台与数据目录（设置页「关于」） */
  getAppInfo(): Promise<AppInfo>;
  /**
   * 本次冷启动的启动方式：'file' = 双击文件/拖到图标打开，
   * 只恢复崩溃草稿；'restore' = 从快捷方式打开，恢复整个上次会话。
   * startupFile 只在 mode='file' 时非空，并且只会给一次——渲染进程负责在恢复流程结束后打开它。
   */
  getLaunchMode(): Promise<{ mode: 'file' | 'restore'; startupFile: string | null }>;
  /** 注册 Markdown 文件关联（仅 Windows 真正执行，其他平台 unsupported=true） */
  associateFiles(): Promise<FileAssociationReport>;
  /** 打开系统「默认应用」设置页（仅 Windows） */
  openDefaultApps(): Promise<void>;
  quit(): Promise<void>;
  /** 关闭当前窗口但不退出应用（macOS 的 Cmd+W） */
  closeWindow(): Promise<void>;
  /** 读上次会话（结构由 lib/session.ts 校验，损坏返回 null） */
  readSession(): Promise<unknown>;
  /** 原子写入会话（session.json） */
  writeSession(data: unknown): Promise<boolean>;
  /** 查 GitHub Releases 最新正式版并与当前版本比较 */
  checkUpdate(): Promise<CheckUpdateResult>;
  /** 启动自动更新（仅 Windows 安装版支持，其他情况返回 supported=false + 原因） */
  autoUpdate(): Promise<{ supported: boolean; reason?: string }>;
  /** 下载完成后重启并安装 */
  installUpdate(): Promise<boolean>;
  /** 打开 GitHub 页面（主进程限制为 github.com 的 http(s) 链接） */
  openUpdatePage(url: string): Promise<boolean>;
  onUpdateStatus(cb: (payload: UpdateStatus) => void): () => void;
}

declare global {
  interface Window {
    elitor: ElitorBridge;
  }
}

export {};
