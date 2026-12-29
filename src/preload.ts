import { contextBridge, ipcRenderer, webUtils } from 'electron';
import path from 'path';
import { pathToFileURL, fileURLToPath } from 'url';

// 渲染进程通过 window.elitor 访问主进程能力（contextIsolation 安全桥）
// Vditor 本地资源路径（主进程经 additionalArguments 传入，离线可用）
const vditorCdn =
  process.argv.find((a) => a.startsWith('--vditor-cdn='))?.slice('--vditor-cdn='.length) ??
  '';

// 主进程可能在 React 挂载前就推送打开文件（启动参数 / macOS Finder），先缓冲
const pendingFileOpened: string[] = [];
let fileOpenedCb: ((filePath: string) => void) | null = null;
ipcRenderer.on('file:opened', (_e, filePath: string) => {
  if (fileOpenedCb) fileOpenedCb(filePath);
  else pendingFileOpened.push(filePath);
});

const api = {
  openFile: () => ipcRenderer.invoke('file:open'),
  saveFile: (filePath: string | null, content: string) =>
    ipcRenderer.invoke('file:save', filePath, content),
  saveFileAs: (content: string) => ipcRenderer.invoke('file:saveAs', content),
  readTextFile: (filePath: string) => ipcRenderer.invoke('file:readText', filePath),
  statFile: (filePath: string) => ipcRenderer.invoke('file:stat', filePath),
  exportPdf: (payload: { html: string; title: string }) =>
    ipcRenderer.invoke('export:pdf', payload),
  exportHtml: (payload: { html: string; title: string }) =>
    ipcRenderer.invoke('export:html', payload),
  exportWord: (payload: { markdown: string; suggestedName: string; baseDir?: string | null }) =>
    ipcRenderer.invoke('export:word', payload),
  importWord: () => ipcRenderer.invoke('import:word'),

  // 拖拽到窗口内的文件 -> 真实路径（Electron webUtils）
  getPathForFile: (file: File) => webUtils.getPathForFile(file),

  // Node path 工具（渲染进程无 Node 集成，经桥暴露只读工具）
  // 一律走宿主平台实现，避免渲染进程自己拼分隔符
  path: {
    dirname: (p: string) => path.dirname(p),
    basename: (p: string) => path.basename(p),
    join: (...parts: string[]) => path.join(...parts),
    extname: (p: string) => path.extname(p),
    isAbsolute: (p: string) => path.isAbsolute(p),
    resolve: (...parts: string[]) => path.resolve(...parts),
    relative: (from: string, to: string) => path.relative(from, to),
    toFileURL: (p: string) => pathToFileURL(p).href,
    fileURLToPath: (u: string) => fileURLToPath(u),
  },

  platform: process.platform,

  // Vditor 本地资源前缀（highlight/katex 等离线加载）
  vditorCdn,

  // 主进程 -> 渲染进程事件
  onFileOpened: (cb: (filePath: string) => void) => {
    fileOpenedCb = cb;
    for (const p of pendingFileOpened.splice(0)) cb(p); // 回放挂载前到达的打开请求
  },
  onConfirmClose: (cb: (payload: { reason: 'quit' | 'close' }) => void) => {
    ipcRenderer.on('confirm-close', (_e, payload: { reason: 'quit' | 'close' }) => cb(payload));
  },
  onMenuCommand: (cb: (cmd: string) => void) => {
    ipcRenderer.on('menu:command', (_e, cmd: string) => cb(cmd));
  },

  // 状态上报与控制
  // React 挂载并在渲染进程注册好 file:opened 后报到，主进程再投递启动文件
  rendererReady: () => ipcRenderer.send('renderer:ready'),
  setDocModified: (dirty: boolean) => ipcRenderer.send('doc:modified', dirty),
  // 设置页「关于」与「文件关联」
  getAppInfo: () => ipcRenderer.invoke('app:info'),
  getLaunchMode: () => ipcRenderer.invoke('app:launchInfo'),
  associateFiles: () => ipcRenderer.invoke('app:associateFiles'),
  openDefaultApps: () => ipcRenderer.invoke('app:openDefaultApps'),
  quit: () => ipcRenderer.invoke('app:quit'),
  closeWindow: () => ipcRenderer.invoke('app:closeWindow'),
  // 会话恢复 / 崩溃草稿（主进程原子写入 userData/session.json）
  readSession: () => ipcRenderer.invoke('session:read'),
  writeSession: (data: unknown) => ipcRenderer.invoke('session:write', data),
  // 检查更新 / 自动更新（GitHub Releases + update.electronjs.org）
  checkUpdate: () => ipcRenderer.invoke('update:check'),
  autoUpdate: () => ipcRenderer.invoke('update:auto'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openUpdatePage: (url: string) => ipcRenderer.invoke('app:openExternal', url),
  onUpdateStatus: (cb: (payload: { state: string; message?: string; version?: string }) => void) => {
    const handler = (
      _e: Electron.IpcRendererEvent,
      payload: { state: string; message?: string; version?: string },
    ) => cb(payload);
    ipcRenderer.on('update:status', handler);
    return () => ipcRenderer.off('update:status', handler);
  },
};

contextBridge.exposeInMainWorld('elitor', api);
