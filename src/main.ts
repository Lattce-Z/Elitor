import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import path from 'path';
import fs from 'fs/promises';
import { readFileSync, statSync } from 'fs';
import { pathToFileURL, fileURLToPath } from 'url';
import { mdToDocxBuffer } from './word-export';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

const isMac = process.platform === 'darwin';

// 必须在任何 getPath 之前设置，保证 mac/Linux 的 userData 目录名是 Elitor 而不是 elitor
app.setName('Elitor');

let mainWindow: BrowserWindow | null = null;
let isDirty = false;
let allowClose = false;
// 区分「关闭窗口」和「退出应用」：before-quit 时置真，close 拦截后重置
let quitRequested = false;
// macOS Finder「打开方式」/拖 Dock 可能在窗口或 ready 之前到达，先缓存
let pendingOpenPath: string | null = null;
// Linux 打包版沙箱不可用时，需要在 ready 后带 --no-sandbox 自我重启
let relaunchWithNoSandbox = false;

/* ------------------------------------------------------------------ */
/* 绿色版：数据目录跟随 exe（免安装、不写注册表、数据全在程序目录内）     */
/* ------------------------------------------------------------------ */
function setupPortablePaths() {
  // 绿色便携只针对 Windows。
  // macOS 的 exe 在 .app 包内（只读/会破坏签名），Linux 装在 /opt 时也无写权限，
  // 两者都使用系统默认目录：~/Library/Application Support/Elitor、~/.config/Elitor。
  if (!app.isPackaged || process.platform !== 'win32') return;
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
/* Linux 沙箱回退                                                       */
/* Ubuntu 23.10+ 默认限制非特权 user namespace，解压/绿色方式运行的        */
/* chrome-sandbox 又不是 root:root + SUID，直接启动会 abort。            */
/* 检测到这种环境时自动加 --no-sandbox，并允许用环境变量强制覆盖。          */
/* ------------------------------------------------------------------ */
function applyLinuxSandboxFallback() {
  if (process.platform !== 'linux') return;
  if (process.env.ELITOR_FORCE_SANDBOX === '1') return;
  // 已由启动器/开发脚本传入 --no-sandbox，无需再处理
  if (process.argv.includes('--no-sandbox')) return;

  const readProc = (p: string): string | null => {
    try {
      return readFileSync(p, 'utf8').trim();
    } catch {
      return null;
    }
  };

  let sandboxUsable = false;
  try {
    const st = statSync(path.join(path.dirname(process.execPath), 'chrome-sandbox'));
    sandboxUsable = st.uid === 0 && (st.mode & 0o4000) !== 0;
  } catch {
    /* 没有该文件（部分发行版走 user namespace） */
  }

  const usernsRestricted =
    readProc('/proc/sys/kernel/apparmor_restrict_unprivileged_userns') === '1' ||
    readProc('/proc/sys/kernel/unprivileged_userns_clone') === '0';
  const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

  if (
    process.env.ELITOR_FORCE_NO_SANDBOX === '1' ||
    (!sandboxUsable && (isRoot || usernsRestricted))
  ) {
    if (app.isPackaged) {
      // 不能在这里 appendSwitch：Linux 上晚追加的 --no-sandbox 会让之后新建的
      // renderer（PDF 导出的隐藏窗口）在初始化共享内存时崩溃。改为带参数重启，
      // 让 Chromium 从启动开始就处于 no-sandbox 状态。
      relaunchWithNoSandbox = true;
      console.warn('[Elitor] Linux sandbox unavailable; restarting with --no-sandbox.');
      return;
    }
    // 开发模式无法安全自我重启（会连同 Forge 的 Vite 进程一起退出）。
    // 该回退只保证主窗口可用；PDF 导出需要 npm run start:linux 传入启动参数。
    app.commandLine.appendSwitch('no-sandbox');
    console.warn(
      '[Elitor] Linux sandbox unavailable; starting with --no-sandbox. ' +
        'Use "npm run start:linux" in development to keep PDF export working.',
    );
  }
}

applyLinuxSandboxFallback();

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
    // Linux 桌面文件的 Exec 使用 %U，文件管理器会传 file:///... 而不是裸路径；
    // 先还原成宿主平台路径，Windows 的普通路径参数保持不变。
    let candidate = arg;
    if (/^file:/i.test(candidate)) {
      try {
        candidate = fileURLToPath(candidate);
      } catch {
        continue;
      }
    }
    if (path.resolve(candidate) === path.resolve(process.execPath)) continue;
    try {
      const stat = statSync(candidate);
      if (!stat.isFile()) continue;
      const ext = path.extname(candidate).slice(1).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext)) return candidate;
    } catch {
      /* 路径不存在则跳过 */
    }
  }
  return null;
}

// 把打开请求送到渲染进程；窗口未建好或仍在加载时返回 false，调用方保留 pending
function deliverOpenPath(filePath: string): boolean {
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  if (mainWindow.webContents.isLoading()) return false;
  mainWindow.show();
  mainWindow.focus();
  mainWindow.webContents.send('file:opened', filePath);
  return true;
}

function openPathInWindow(filePath: string) {
  pendingOpenPath = filePath;
  if (!mainWindow || mainWindow.isDestroyed()) {
    if (app.isReady()) createWindow();
    return;
  }
  if (deliverOpenPath(filePath)) {
    pendingOpenPath = null;
  } else {
    // 页面仍在加载：等本次导航完成后再投递
    mainWindow.webContents.once('did-finish-load', flushPendingOpenPath);
  }
}

function flushPendingOpenPath() {
  if (pendingOpenPath && deliverOpenPath(pendingOpenPath)) pendingOpenPath = null;
}

// React 注册好 file:opened 订阅后主动报到，再投递启动参数/macOS 打开请求。
// 不能在 createWindow 里只靠 did-finish-load：它可能早于 React 挂载，
// 导致文件打开事件被 preload 之前的空白页吞掉（Linux 打包版已实测）。
ipcMain.on('renderer:ready', flushPendingOpenPath);

// macOS 关掉所有窗口后应用仍在运行，菜单命令仍然可点：需要时先建一个窗口
function ensureMainWindow(): BrowserWindow | null {
  if (mainWindow && !mainWindow.isDestroyed()) return mainWindow;
  if (!app.isReady()) return null;
  createWindow();
  return mainWindow;
}

function sendMenuCommand(cmd: string) {
  const win = ensureMainWindow();
  if (!win) return;
  if (win.webContents.isLoading()) {
    win.webContents.once('did-finish-load', () => win.webContents.send('menu:command', cmd));
  } else {
    win.webContents.send('menu:command', cmd);
  }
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

// 只关闭当前窗口，不退出应用（macOS 的 Cmd+W）
ipcMain.handle('app:closeWindow', () => {
  allowClose = true;
  mainWindow?.close();
});

/* ------------------------------------------------------------------ */
/* 窗口                                                                */
/* ------------------------------------------------------------------ */
function createWindow() {
  allowClose = false;
  isDirty = false;
  quitRequested = false;

  // Vditor 运行时（代码高亮/公式/图标）默认从 CDN 拉资源，桌面应用必须本地化：
  // 开发模式指向 node_modules/vditor；打包版指向随包的 resources/vditor
  const vditorBase = app.isPackaged
    ? path.join(process.resourcesPath, 'vditor')
    : path.join(app.getAppPath(), 'node_modules', 'vditor');
  // 必须用 pathToFileURL：Windows 得到标准 file:///C:/...，且空格/#/? 会被正确转义
  const vditorCdn = pathToFileURL(vditorBase).href;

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

  // 未保存时拦截关闭，由渲染进程弹确认框。
  // reason 区分「关窗」与「退出」：macOS 上 Cmd+W 不能把应用一起退掉。
  mainWindow.on('close', (e) => {
    if (isDirty && !allowClose) {
      e.preventDefault();
      const reason: 'quit' | 'close' = quitRequested ? 'quit' : 'close';
      quitRequested = false; // 本次退出已被取消
      mainWindow?.webContents.send('confirm-close', { reason });
    }
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
    allowClose = false;
    isDirty = false;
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
  const send = sendMenuCommand;

  const template: Electron.MenuItemConstructorOptions[] = [
    // macOS 的应用菜单（About / Services / Hide / Quit，Cmd+Q 由此获得）
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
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
        ...(isMac
          ? [{ role: 'close' as const, label: '关闭窗口' }]
          : [{ label: '退出', accelerator: 'Alt+F4', click: () => send('quit') }]),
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
    ...(isMac ? [{ role: 'windowMenu' as const, label: '窗口' }] : []),
    {
      label: '帮助',
      submenu: [
        {
          label: '关于 Elitor',
          click: () => {
            if (isMac) {
              app.showAboutPanel();
              return;
            }
            dialog.showMessageBox(mainWindow!, {
              type: 'info',
              title: '关于 Elitor',
              message: 'Elitor',
              detail: `本地桌面 Markdown 编辑器\n版本 ${app.getVersion()}\nElectron ${process.versions.electron}`,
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
  // macOS 的「打开方式」/拖到 Dock 不走 argv，而是这个事件；
  // 它可能在 ready 之前触发，所以必须在此处（模块加载阶段）同步注册。
  app.on('open-file', (event, filePath) => {
    event.preventDefault();
    if (!app.isReady()) {
      pendingOpenPath = filePath;
      return;
    }
    openPathInWindow(filePath);
  });

  // 区分「退出应用」与「关闭窗口」：退出会先触发 before-quit
  app.on('before-quit', () => {
    quitRequested = true;
  });

  app.on('second-instance', (_e, argv) => {
    const filePath = extractFilePathFromArgv(argv);
    if (filePath) openPathInWindow(filePath);
    else {
      const win = ensureMainWindow();
      win?.show();
      win?.focus();
    }
  });

  app.on('window-all-closed', () => {
    // macOS 惯例：关掉窗口后应用留在 Dock，靠 activate 重新开窗
    if (!isMac) app.quit();
  });

  app.whenReady().then(() => {
    if (relaunchWithNoSandbox) {
      // 保留原命令行（启动文件、调试端口等），追加 --no-sandbox 后重启
      app.relaunch({ args: process.argv.slice(1).concat('--no-sandbox') });
      app.exit(0);
      return;
    }
    if (isMac) {
      app.setAboutPanelOptions({
        applicationName: 'Elitor',
        applicationVersion: app.getVersion(),
        version: `Electron ${process.versions.electron}`,
        copyright: 'MIT License',
      });
    }
    buildMenu();

    // 启动时拖到程序图标上的文件（argv 传参）
    const startFilePath = extractFilePathFromArgv(process.argv);
    if (startFilePath) pendingOpenPath = startFilePath;

    createWindow();
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
    else {
      mainWindow?.show();
      mainWindow?.focus();
    }
  });
}
