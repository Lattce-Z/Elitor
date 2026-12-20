// window.elitor 桥的类型定义（与 src/preload.ts 暴露的 API 对应）
export interface FileResult {
  path: string;
  name: string;
  content: string;
}

export interface ElitorBridge {
  /** 打开对话框支持多选；取消返回 null，读失败的单个文件会被跳过 */
  openFile(): Promise<FileResult[] | null>;
  saveFile(filePath: string | null, content: string): Promise<FileResult | null>;
  saveFileAs(content: string): Promise<FileResult | null>;
  readTextFile(filePath: string): Promise<string>;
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
  /** 同步原生菜单「自动保存」勾选状态（状态本身存于渲染进程 localStorage） */
  setAutoSaveChecked(enabled: boolean): void;
  quit(): Promise<void>;
  /** 关闭当前窗口但不退出应用（macOS 的 Cmd+W） */
  closeWindow(): Promise<void>;
}

declare global {
  interface Window {
    elitor: ElitorBridge;
  }
}

export {};
