// window.elitor 桥的类型定义（与 src/preload.ts 暴露的 API 对应）
export interface FileResult {
  path: string;
  name: string;
  content: string;
}

export interface ElitorBridge {
  openFile(): Promise<FileResult | null>;
  saveFile(filePath: string | null, content: string): Promise<FileResult | null>;
  saveFileAs(content: string): Promise<FileResult | null>;
  readTextFile(filePath: string): Promise<string>;
  readImageAsDataUrl(
    filePath: string,
  ): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }>;
  writeImage(payload: {
    dir: string;
    name: string;
    data: Uint8Array;
  }): Promise<{ relPath: string }>;
  exportPdf(payload: { html: string; title: string }): Promise<string | null>;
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
  };
  platform: string;
  vditorCdn: string;
  onFileOpened(cb: (filePath: string) => void): void;
  onConfirmClose(cb: () => void): void;
  onMenuCommand(cb: (cmd: string) => void): void;
  setDocModified(dirty: boolean): void;
  quit(): Promise<void>;
}

declare global {
  interface Window {
    elitor: ElitorBridge;
  }
}

export {};
