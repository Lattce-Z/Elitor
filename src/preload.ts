import { contextBridge, ipcRenderer, webUtils } from 'electron';
import path from 'path';

// 渲染进程通过 window.elitor 访问主进程能力（contextIsolation 安全桥）
// Vditor 本地资源路径（主进程经 additionalArguments 传入，离线可用）
const vditorCdn =
  process.argv.find((a) => a.startsWith('--vditor-cdn='))?.slice('--vditor-cdn='.length) ??
  '';

const api = {
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (filePath: string | null, content: string) =>
    ipcRenderer.invoke('file:save', filePath, content),
  saveFileAs: (content: string) => ipcRenderer.invoke('file:saveAs', content),
  readTextFile: (filePath: string) => ipcRenderer.invoke('file:readText', filePath),
  readImageAsDataUrl: (filePath: string) => ipcRenderer.invoke('image:read', filePath),
  writeImage: (payload: { dir: string; name: string; data: Uint8Array }) =>
    ipcRenderer.invoke('file:writeImage', payload),
  exportPdf: (payload: { html: string; title: string }) =>
    ipcRenderer.invoke('export:pdf', payload),
  exportWord: (payload: { markdown: string; suggestedName: string; baseDir?: string | null }) =>
    ipcRenderer.invoke('export:word', payload),
  importWord: () => ipcRenderer.invoke('import:word'),

  // 拖拽到窗口内的文件 -> 真实路径（Electron webUtils）
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  // Node path 工具（渲染进程无 Node 集成，经桥暴露只读工具）
  path: {
    dirname: (p: string) => path.dirname(p),
    basename: (p: string) => path.basename(p),
    join: (...parts: string[]) => path.join(...parts),
    extname: (p: string) => path.extname(p),
  },

  platform: process.platform,

  // Vditor 本地资源前缀（highlight/katex 等离线加载）
  vditorCdn,

  // 主进程 -> 渲染进程事件
  onFileOpened: (cb: (filePath: string) => void) => {
    ipcRenderer.on('file:opened', (_e, filePath: string) => cb(filePath));
  },
  onConfirmClose: (cb: () => void) => {
    ipcRenderer.on('confirm-close', () => cb());
  },
  onMenuCommand: (cb: (cmd: string) => void) => {
    ipcRenderer.on('menu:command', (_e, cmd: string) => cb(cmd));
  },

  // 状态上报与控制
  setDocModified: (dirty: boolean) => ipcRenderer.send('doc:modified', dirty),
  quit: () => ipcRenderer.invoke('app:quit'),
};

contextBridge.exposeInMainWorld('elitor', api);
