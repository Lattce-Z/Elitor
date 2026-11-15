import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import path from 'path';
import fs from 'fs/promises';
import { statSync } from 'fs';
import { mdToDocxBuffer } from './word-export';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

let mainWindow: BrowserWindow | null = null;
let isDirty = false;
let allowClose = false;

/* ------------------------------------------------------------------ */
/* 绿色版：数据目录跟随 exe（免安装、不写注册表、数据全在程序目录内）     */
/* ------------------------------------------------------------------ */
function setupPortablePaths() {
  if (!app.isPackaged) return; // 开发模式保持默认目录
  const exeDir = path.dirname(process.execPath);
  const dataDir = path.join(exeDir, 'userData');
  try {
    app.setPath('userData', dataDir);
    app.setPath('crashDumps', path.join(dataDir, 'Crashpad'));
    app.setPath('logs', path.join(dataDir, 'Logs'));
  } catch {
    /* 个别路径设置失败不影响主体功能 */
  }
}

setupPortablePaths();

/* ------------------------------------------------------------------ */
/* 从命令行参数中提取要打开的文件（拖文件到 exe 图标 / 命令行传参）      */
/* ------------------------------------------------------------------ */
const TEXT_EXTENSIONS = new Set([
  'md',
  'markdown',
  'mdown',
  'mkd',
  'txt',
  'text',
]);

function extractFilePathFromArgv(argv: string[]): string | null {
  for (const arg of argv) {
    if (!arg || arg.startsWith('-')) continue;
    if (path.resolve(arg) === path.resolve(process.execPath)) continue;
    try {
      const stat = statSync(arg);
      if (!stat.isFile()) continue;
      const ext = path.extname(arg).slice(1).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext)) return arg;
    } catch {
      /* 路径不存在则跳过 */
    }
  }
  return null;
}

function openPathInWindow(filePath: string) {
  if (!mainWindow) return;
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('file:opened', filePath);
}

/* ------------------------------------------------------------------ */
/* 文件读写 IPC                                                        */
/* ------------------------------------------------------------------ */
async function saveContentToPath(filePath: string, content: string) {
  await fs.writeFile(filePath, content, 'utf-8');
  return { path: filePath, name: path.basename(filePath), content };
}

async function showSaveDialog(defaultName: string, filters: Electron.FileFilter[]) {
  const r = await dialog.showSaveDialog(mainWindow!, {
    title: '保存文件',
    defaultPath: defaultName,
    filters,
  });
  if (r.canceled || !r.filePath) return null;
  return r.filePath;
}

function sanitizeFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, '_').trim();
  return clean.length > 0 ? clean : 'untitled';
}

ipcMain.handle('file:open', async () => {
  const r = await dialog.showOpenDialog(mainWindow!, {
    title: '打开文件',
    properties: ['openFile'],
    filters: [
      { name: 'Markdown / 文本', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt', 'text'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const filePath = r.filePaths[0];
  const content = await fs.readFile(filePath, 'utf-8');
  return { path: filePath, name: path.basename(filePath), content };
});

ipcMain.handle('file:save', async (_e, filePath: string | null, content: string) => {
  if (filePath) {
    await saveContentToPath(filePath, content);
    return { path: filePath, name: path.basename(filePath), content };
  }
  const target = await showSaveDialog('untitled.md', [
    { name: 'Markdown', extensions: ['md'] },
    { name: '所有文件', extensions: ['*'] },
  ]);
  if (!target) return null;
  await saveContentToPath(target, content);
  return { path: target, name: path.basename(target), content };
});

ipcMain.handle('file:saveAs', async (_e, content: string) => {
  const target = await showSaveDialog('untitled.md', [
    { name: 'Markdown', extensions: ['md'] },
    { name: '所有文件', extensions: ['*'] },
  ]);
  if (!target) return null;
  await saveContentToPath(target, content);
  return { path: target, name: path.basename(target), content };
});

ipcMain.handle('file:readText', async (_e, filePath: string) => {
  return await fs.readFile(filePath, 'utf-8');
});

/* ------------------------------------------------------------------ */
/* 按路径读取本地图片 -> data URL（wysiwyg 内嵌显示用）                   */
/* 仅放行图片扩展名 + 存在性/大小校验，防异常路径与超长 base64           */
/* ------------------------------------------------------------------ */
const IMAGE_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'jfif',
  'gif',
  'webp',
  'bmp',
  'svg',
  'ico',
  'avif',
]);
const MAX_IMAGE_BYTES = 20 * 1024 * 1024; // 20MB 上限，避免超长 base64 拖垮文档
const IMAGE_MIME: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  bmp: 'image/bmp',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  avif: 'image/avif',
};

ipcMain.handle(
  'image:read',
  async (
    _e,
    filePath: unknown,
  ): Promise<{ ok: true; dataUrl: string } | { ok: false; error: string }> => {
    if (typeof filePath !== 'string' || !filePath.trim()) {
      return { ok: false, error: '图片路径无效' };
    }
    const ext = path.extname(filePath).slice(1).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) {
      return { ok: false, error: `不支持的图片格式：${ext ? '.' + ext : '未知'}` };
    }
    try {
      const stat = await fs.stat(filePath);
      if (!stat.isFile()) return { ok: false, error: '该路径不是文件' };
      if (stat.size > MAX_IMAGE_BYTES) {
        return { ok: false, error: '图片超过 20MB，请压缩后再插入' };
      }
      const buf = await fs.readFile(filePath);
      return { ok: true, dataUrl: `data:${IMAGE_MIME[ext] ?? 'image/*'};base64,${buf.toString('base64')}` };
    } catch (err) {
      return { ok: false, error: `无法读取图片：${(err as Error).message}` };
    }
  },
);

/* 保存图片到文档目录的 assets 文件夹，返回相对引用路径 */
ipcMain.handle('file:writeImage', async (_e, payload: { dir: string; name: string; data: Uint8Array }) => {
  const assetsDir = path.join(payload.dir, 'assets');
  await fs.mkdir(assetsDir, { recursive: true });
  const safeName = sanitizeFileName(payload.name);
  const fileName = `${Date.now()}-${safeName}`;
  const target = path.join(assetsDir, fileName);
  await fs.writeFile(target, Buffer.from(payload.data));
  return { relPath: `assets/${fileName}` };
});

/* ------------------------------------------------------------------ */
/* 导出 PDF：把渲染好的 HTML 交给主进程，用 Chromium 打印引擎出 PDF      */
/* ------------------------------------------------------------------ */
const PRINT_CSS = `
  body.pdf-body { background: #fff; }
  .pdf-content { padding: 0 24px; font-size: 14px; line-height: 1.7; color: #1f2937; }
  .pdf-content h1 { font-size: 24px; }
  .pdf-content h2 { font-size: 20px; }
  .pdf-content h3 { font-size: 17px; }
  .pdf-content code { font-family: Consolas, Menlo, monospace; }
  .pdf-content pre { background: #f6f8fa; padding: 12px; border-radius: 6px; overflow-wrap: break-word; }
  .pdf-content table { border-collapse: collapse; width: 100%; }
  .pdf-content th, .pdf-content td { border: 1px solid #d1d5db; padding: 6px 10px; }
  .pdf-content img { max-width: 100%; }
`;

async function readVditorCss(): Promise<string> {
  const candidates = [
    path.join(app.getAppPath(), 'node_modules', 'vditor', 'dist', 'index.css'),
    path.join(process.cwd(), 'node_modules', 'vditor', 'dist', 'index.css'),
    // 打包版：asar 内没有 node_modules，vditor 随包放在 resources/vditor
    path.join(process.resourcesPath, 'vditor', 'dist', 'index.css'),
  ];
  for (const c of candidates) {
    try {
      return await fs.readFile(c, 'utf-8');
    } catch {
      /* 继续尝试下一个候选路径 */
    }
  }
  return '';
}

ipcMain.handle('export:pdf', async (_e, payload: { html: string; title: string }) => {
  const css = await readVditorCss();
  // 移除代码块的复制按钮容器（内含隐藏 textarea）：打印场景不需要，且若 CSS 缺失会显示成空白输入框
  const cleanHtml = payload.html.replace(/<div class="vditor-copy"[^>]*>[\s\S]*?<\/div>/g, '');
  const doc = [
    '<!DOCTYPE html><html><head><meta charset="utf-8"><style>',
    css,
    '\n',
    PRINT_CSS,
    '</style></head><body class="pdf-body"><div class="vditor-reset pdf-content">',
    cleanHtml,
    '</div></body></html>',
  ].join('');

  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      sandbox: true,
      // 文档中可能引用本地 file:// 图片，需允许其加载
      webSecurity: false,
    },
  });
  try {
    await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(doc));
    const pdf = await win.webContents.printToPDF({
      printBackground: true,
      pageSize: 'A4',
      margins: { top: 0.5, bottom: 0.5, left: 0.6, right: 0.6 },
    });
    const baseName = sanitizeFileName(payload.title.replace(/\.[^.]+$/, '')) || 'untitled';
    const target = await showSaveDialog(`${baseName}.pdf`, [
      { name: 'PDF 文档', extensions: ['pdf'] },
    ]);
    if (!target) return null;
    await fs.writeFile(target, pdf);
    return target;
  } catch (err) {
    console.error('PDF 导出失败:', err);
    return null;
  } finally {
    win.destroy();
  }
});

/* ------------------------------------------------------------------ */
/* Word 导出 / 导入                                                     */
/* ------------------------------------------------------------------ */
ipcMain.handle(
  'export:word',
  async (_e, payload: { markdown: string; suggestedName: string; baseDir?: string | null }) => {
    const baseName =
      sanitizeFileName(payload.suggestedName.replace(/\.[^.]+$/, '')) || 'untitled';
    // docx 生成必须在主进程完成：渲染进程无 Node 全局（Buffer），docx/jszip 的 nodebuffer 类型不可用
    const buffer = await mdToDocxBuffer(payload.markdown, payload.baseDir ?? null);
    const target = await showSaveDialog(`${baseName}.docx`, [
      { name: 'Word 文档', extensions: ['docx'] },
    ]);
    if (!target) return null;
    await fs.writeFile(target, Buffer.from(buffer));
    return target;
  },
);

ipcMain.handle('import:word', async () => {
  const r = await dialog.showOpenDialog(mainWindow!, {
    title: '导入 Word 文档',
    properties: ['openFile'],
    filters: [{ name: 'Word 文档', extensions: ['docx'] }],
  });
  if (r.canceled || !r.filePaths[0]) return null;
  const filePath = r.filePaths[0];
  const buf = await fs.readFile(filePath);
  return { path: filePath, buffer: new Uint8Array(buf) };
});

/* ------------------------------------------------------------------ */
/* 应用退出 / 未保存确认                                                */
/* ------------------------------------------------------------------ */
ipcMain.on('doc:modified', (_e, dirty: boolean) => {
  isDirty = !!dirty;
});

ipcMain.handle('app:quit', () => {
  allowClose = true;
  app.quit();
});

/* ------------------------------------------------------------------ */
/* 窗口                                                                */
/* ------------------------------------------------------------------ */
function createWindow() {
  // Vditor 运行时（代码高亮/公式/图标）默认从 CDN 拉资源，桌面应用必须本地化：
  // 开发模式指向 node_modules/vditor；打包版指向随包的 resources/vditor
  const vditorBase = app.isPackaged
    ? path.join(process.resourcesPath, 'vditor')
    : path.join(app.getAppPath(), 'node_modules', 'vditor');
  const vditorCdn = 'file://' + encodeURI(vditorBase.replace(/\\/g, '/'));

  // 窗口/任务栏图标：开发模式读项目的 assets/；打包版由 forge extraResource
  // 复制到 resources/assets/（asar 内没有 assets，不能用 app.getAppPath()）。
  // 注意这里用 PNG 而不是 ICO —— 窗口图标 Electron 支持 PNG，exe 图标才必须 ICO。
  const windowIcon = app.isPackaged
    ? path.join(process.resourcesPath, 'assets', 'icon.png')
    : path.join(app.getAppPath(), 'assets', 'icon.png');

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 900,
    minHeight: 600,
    title: 'Elitor — Markdown 编辑器',
    icon: windowIcon,
    backgroundColor: '#f8fafc',
    show: false,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false, // preload 需要 Node path 工具
      // 本地编辑器：允许渲染进程加载 file:// 图片（用户文档中的本地图）
      webSecurity: false,
      additionalArguments: [`--vditor-cdn=${vditorCdn}`],
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow?.show());

  // 未保存时拦截关闭，由渲染进程弹确认框
  mainWindow.on('close', (e) => {
    if (isDirty && !allowClose) {
      e.preventDefault();
      mainWindow?.webContents.send('confirm-close');
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    // 外部链接一律交给系统浏览器
    if (url.startsWith('http://') || url.startsWith('https://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  if (MAIN_WINDOW_VITE_DEV_SERVER_URL) {
    mainWindow.loadURL(MAIN_WINDOW_VITE_DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(path.join(__dirname, `../renderer/${MAIN_WINDOW_VITE_NAME}/index.html`));
  }
}

/* ------------------------------------------------------------------ */
/* 应用菜单（中文，原生，支持快捷键）                                    */
/* ------------------------------------------------------------------ */
function buildMenu() {
  const send = (cmd: string) => {
    mainWindow?.webContents.send('menu:command', cmd);
  };

  const template: Electron.MenuItemConstructorOptions[] = [
    {
      label: '文件',
      submenu: [
        { label: '新建', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: '打开…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        { type: 'separator' },
        { label: '导入 Word…', click: () => send('import-word') },
        { type: 'separator' },
        { label: '导出 PDF…', accelerator: 'CmdOrCtrl+P', click: () => send('export-pdf') },
        { label: '导出 Word…', click: () => send('export-word') },
        { type: 'separator' },
        { label: '退出', accelerator: 'Alt+F4', click: () => send('quit') },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '预览模式', click: () => send('view:preview') },
        { label: '源码模式', click: () => send('view:source') },
        { label: '所见即所得', click: () => send('view:wysiwyg') },
        { label: '分栏（源码 + 预览）', click: () => send('view:split') },
        { type: 'separator' },
        {
          label: '显示 / 隐藏目录',
          accelerator: 'CmdOrCtrl+Shift+O',
          click: () => send('view:toggle-outline'),
        },
        { type: 'separator' },
        { role: 'togglefullscreen', label: '切换全屏' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '关于 Elitor',
          click: () => {
            dialog.showMessageBox(mainWindow!, {
              type: 'info',
              title: '关于 Elitor',
              message: 'Elitor',
              detail: `本地桌面 Markdown 编辑器（绿色版）\n版本 ${app.getVersion()}\nElectron ${process.versions.electron}`,
            });
          },
        },
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/* ------------------------------------------------------------------ */
/* 生命周期                                                            */
/* ------------------------------------------------------------------ */
const gotLock = app.requestSingleInstanceLock();

if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const filePath = extractFilePathFromArgv(argv);
    if (filePath) openPathInWindow(filePath);
    else mainWindow?.show();
  });

  app.on('window-all-closed', () => {
    app.quit();
  });

  app.whenReady().then(() => {
    buildMenu();
    createWindow();

    // 启动时拖到 exe 图标上的文件（argv 传参）
    const startFilePath = extractFilePathFromArgv(process.argv);
    if (startFilePath) {
      mainWindow?.webContents.once('did-finish-load', () => {
        openPathInWindow(startFilePath);
      });
    }
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
}
