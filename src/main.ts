import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import path from 'path';
import fs from 'fs/promises';
import { existsSync, readFileSync, statSync } from 'fs';
import { pathToFileURL, fileURLToPath } from 'url';
import { mdToDocxBuffer } from './word-export';
import { buildExportHtml, katexInlineCss } from './html-export';
import {
  handleSquirrelInstallEvents,
  registerWindowsFileAssociations,
} from './win-association';

declare const MAIN_WINDOW_VITE_DEV_SERVER_URL: string | undefined;
declare const MAIN_WINDOW_VITE_NAME: string;

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';

// 必须在任何 getPath 之前设置，保证 mac/Linux 的 userData 目录名是 Elitor 而不是 elitor
app.setName('Elitor');

let mainWindow: BrowserWindow | null = null;
let isDirty = false;
let allowClose = false;
// 渲染进程挂载完成（注册好 confirm-close 监听）后才接管关闭确认；
// 加载完成前/渲染进程崩溃时允许直接关闭，避免窗口关不掉
let rendererReady = false;
// 区分「关闭窗口」和「退出应用」：before-quit 时置真，close 拦截后重置
let quitRequested = false;
// macOS Finder「打开方式」/拖 Dock 可能在窗口或 ready 之前到达，先缓存
let pendingOpenPath: string | null = null;
// Linux 打包版沙箱不可用时，需要在 ready 后带 --no-sandbox 自我重启
let relaunchWithNoSandbox = false;

/* ------------------------------------------------------------------ */
/* 绿色版：数据目录跟随 exe（免安装、不写注册表、数据全在程序目录内）     */
/* ------------------------------------------------------------------ */
// Squirrel 安装版把程序放在 %LOCALAPPDATA%\Elitor\app-<version>\ 下，
// 同级有 Update.exe；数据必须留在 %APPDATA%\Elitor，否则升级换版本目录后丢失。
function isSquirrelInstalled(): boolean {
  if (process.platform !== 'win32') return false;
  try {
    if (existsSync(path.join(path.dirname(process.execPath), '..', 'Update.exe'))) return true;
  } catch {
    /* 忽略 */
  }
  const localAppData = process.env.LOCALAPPDATA;
  if (!localAppData) return false;
  const exe = path.resolve(process.execPath).toLowerCase();
  return exe.startsWith(path.resolve(localAppData).toLowerCase() + path.sep);
}

function setupPortablePaths() {
  // 绿色便携只针对 Windows。
  // macOS 的 exe 在 .app 包内（只读/会破坏签名），Linux 装在 /opt 时也无写权限，
  // 两者都使用系统默认目录：~/Library/Application Support/Elitor、~/.config/Elitor。
  if (!app.isPackaged || process.platform !== 'win32') return;
  // 安装版不是绿色版：不把 userData 放到版本目录里（升级会被整目录替换）
  if (isSquirrelInstalled()) return;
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
ipcMain.on('renderer:ready', () => {
  rendererReady = true;
  flushPendingOpenPath();
});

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
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: 'Markdown / 文本', extensions: ['md', 'markdown', 'mdown', 'mkd', 'txt', 'text'] },
      { name: '所有文件', extensions: ['*'] },
    ],
  });
  if (r.canceled || r.filePaths.length === 0) return null;
  const results: Array<{ path: string; name: string; content: string }> = [];
  for (const filePath of r.filePaths) {
    try {
      const content = await fs.readFile(filePath, 'utf-8');
      results.push({ path: filePath, name: path.basename(filePath), content });
    } catch (err) {
      console.error('打开文件失败:', filePath, err);
    }
  }
  return results;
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
  /* mermaid 等图表渲染出的 SVG 宽度是 100%，不加约束会撑出页面右边距 */
  .pdf-content svg { max-width: 100%; height: auto; }
`;

/** 读 Vditor 随包的静态资源（开发/打包两套路径都要能命中） */
async function readVditorAsset(...parts: string[]): Promise<Buffer | null> {
  const candidates = [
    path.join(app.getAppPath(), 'node_modules', 'vditor', 'dist', ...parts),
    path.join(process.cwd(), 'node_modules', 'vditor', 'dist', ...parts),
    // 打包版：asar 内没有 node_modules，vditor 随包放在 resources/vditor
    path.join(process.resourcesPath, 'vditor', 'dist', ...parts),
  ];
  for (const c of candidates) {
    try {
      return await fs.readFile(c);
    } catch {
      /* 继续尝试下一个候选路径 */
    }
  }
  return null;
}

async function readVditorCss(): Promise<string> {
  const buf = await readVditorAsset('index.css');
  return buf ? buf.toString('utf-8') : '';
}

ipcMain.handle('export:pdf', async (_e, payload: { html: string; title: string }) => {
  const css = await readVditorCss();
  // 移除代码块的复制按钮容器（内含隐藏 textarea）：打印场景不需要，且若 CSS 缺失会显示成空白输入框
  const cleanHtml = payload.html.replace(/<div class="vditor-copy"[^>]*>[\s\S]*?<\/div>/g, '');
  // 渲染阶段已等过公式和高亮，正文里是成型的 KaTeX HTML 与 hljs span，
  // 但两者的样式不在 Vditor 的 index.css 里，必须单独带上，否则打印出来公式全乱、代码无色
  const extras: string[] = [];
  if (/class=["'][^"']*\bkatex\b/.test(cleanHtml)) {
    extras.push(await katexInlineCss((...parts) => readVditorAsset(...parts)));
  }
  const hljsTheme = await readVditorAsset('js', 'highlight.js', 'styles', 'github.min.css');
  if (hljsTheme) extras.push(hljsTheme.toString('utf-8'));
  const doc = [
    '<!DOCTYPE html><html><head><meta charset="utf-8"><style>',
    css,
    '\n',
    PRINT_CSS,
    '\n',
    extras.join('\n'),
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
  // 落盘再 loadFile，不用 data: URL：含 base64 内嵌图片的文档会把 URL 撑到几十 MB，
  // 连续创建这类隐藏窗口时 renderer 崩过（crashpad 断连）；文件方式稳定得多
  const tmpHtml = path.join(app.getPath('temp'), `elitor-print-${Date.now()}.html`);
  try {
    await fs.writeFile(tmpHtml, doc, 'utf-8');
    await win.loadFile(tmpHtml);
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
    // 删不掉也不影响导出结果，系统临时目录自会清理
    fs.unlink(tmpHtml).catch(() => undefined);
  }
});

/* ------------------------------------------------------------------ */
/* 导出 HTML：自包含单文件（组装逻辑在 html-export.ts，便于单独测试）    */
/* ------------------------------------------------------------------ */
ipcMain.handle('export:html', async (_e, payload: { html: string; title: string }) => {
  try {
    const { doc, missing } = await buildExportHtml({
      html: payload.html,
      title: payload.title,
      readAsset: (...parts) => readVditorAsset(...parts),
    });
    const baseName = sanitizeFileName(payload.title.replace(/\.[^.]+$/, '')) || 'untitled';
    const target = await showSaveDialog(`${baseName}.html`, [
      { name: 'HTML 文档', extensions: ['html', 'htm'] },
    ]);
    if (!target) return null;
    await fs.writeFile(target, doc, 'utf-8');
    return { path: target, missing };
  } catch (err) {
    console.error('HTML 导出失败:', err);
    return null;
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

// 渲染进程把 localStorage 里的自动保存开关同步到原生菜单勾选状态
ipcMain.on('menu:autosaveChecked', (_e, enabled: boolean) => {
  const item = Menu.getApplicationMenu()?.getMenuItemById('autosave');
  if (item) item.checked = !!enabled;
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
  rendererReady = false;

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

  // 关闭统一交给渲染进程确认：渲染进程会先同步冲刷编辑器里防抖中的最新内容，
  // 再决定直接关闭（无未保存更改）还是弹确认框，避免「刚输入完就关窗」漏判。
  // reason 区分「关窗」与「退出」：macOS 上 Cmd+W 不能把应用一起退掉。
  mainWindow.on('close', (e) => {
    if (allowClose) return;
    // 渲染进程尚未就绪或已崩溃时直接放行，避免窗口无法关闭
    if (!rendererReady || !mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.webContents.isCrashed()) return;
    e.preventDefault();
    const reason: 'quit' | 'close' = quitRequested ? 'quit' : 'close';
    quitRequested = false; // 本次退出已被取消
    mainWindow.webContents.send('confirm-close', { reason });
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
/* 文件关联（Windows）：安装版由安装器自动注册，这里给绿色版/被改回时手工触发 */
/* ------------------------------------------------------------------ */
function associateMarkdownFiles() {
  const result = registerWindowsFileAssociations();
  const detail = result.ok
    ? [
        `已注册以下扩展名的「打开方式」：${result.extensions.join('、')}`,
        result.becameDefault.length > 0
          ? `并已将这些原本没有默认程序的类型设为 Elitor：${result.becameDefault.join('、')}`
          : '系统原有默认程序保持不变，可在「打开方式」中选择 Elitor。',
        '',
        '如果双击 Markdown 文件仍由其他程序打开，请到「设置 → 应用 → 默认应用」中把对应类型指定为 Elitor。',
        isSquirrelInstalled() ? '' : '（绿色版移动文件夹后需要重新执行本操作。）',
        `当前程序：${result.exePath}`,
      ]
        .filter(Boolean)
        .join('\n')
    : '写入注册表失败，请检查系统权限或安全软件拦截。';
  void dialog
    .showMessageBox(mainWindow!, {
      type: result.ok ? 'info' : 'error',
      title: '文件关联',
      message: result.ok ? '已设置 Elitor 文件关联' : '设置文件关联失败',
      detail,
      buttons: ['确定', '打开默认应用设置'],
      defaultId: 0,
      cancelId: 0,
    })
    .then((r) => {
      if (r.response === 1 && isWin) void shell.openExternal('ms-settings:defaultapps');
    });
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
        { label: '新建标签页', accelerator: 'CmdOrCtrl+N', click: () => send('new') },
        { label: '打开…', accelerator: 'CmdOrCtrl+O', click: () => send('open') },
        { type: 'separator' },
        { label: '保存', accelerator: 'CmdOrCtrl+S', click: () => send('save') },
        { label: '另存为…', accelerator: 'CmdOrCtrl+Shift+S', click: () => send('saveAs') },
        {
          label: '自动保存',
          id: 'autosave',
          type: 'checkbox',
          checked: true,
          click: () => send('autosave:toggle'),
        },
        { type: 'separator' },
        { label: '关闭标签页', accelerator: 'CmdOrCtrl+W', click: () => send('close-tab') },
        { label: '关闭窗口', accelerator: 'CmdOrCtrl+Shift+W', click: () => send('close-window') },
        { type: 'separator' },
        { label: '导入 Word…', click: () => send('import-word') },
        { type: 'separator' },
        { label: '导出 PDF…', accelerator: 'CmdOrCtrl+P', click: () => send('export-pdf') },
        { label: '导出 Word…', click: () => send('export-word') },
        { label: '导出 HTML…', click: () => send('export-html') },
        ...(isWin
          ? [
              { type: 'separator' as const },
              { label: '设置文件关联…', click: () => associateMarkdownFiles() },
            ]
          : []),
        { type: 'separator' },
        ...(isMac
          ? []
          : [{ label: '退出', accelerator: 'Alt+F4', click: () => send('quit') }]),
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { label: '查找…', accelerator: 'CmdOrCtrl+F', click: () => send('edit:find') },
        // macOS 上 Cmd+H 是系统「隐藏应用」，替换用 Cmd+Option+F 避开冲突
        {
          label: '替换…',
          accelerator: isMac ? 'Cmd+Alt+F' : 'Ctrl+H',
          click: () => send('edit:replace'),
        },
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
// Squirrel 安装器以 --squirrel-install / --squirrel-updated / --squirrel-uninstall
// 参数运行本程序：处理完文件关联后立即退出，不能进入单实例和窗口逻辑。
const handledSquirrelEvent = handleSquirrelInstallEvents();
const gotLock = handledSquirrelEvent ? false : app.requestSingleInstanceLock();

if (handledSquirrelEvent) {
  // handleSquirrelInstallEvents 内部已 app.quit()
} else if (!gotLock) {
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