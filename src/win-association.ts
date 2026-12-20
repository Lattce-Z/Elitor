import { app } from 'electron';
import { execFile, execFileSync } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';

/**
 * Windows 文件关联（仅 Windows）。
 *
 * 绿色 zip 解压即用没法自动挂关联，Squirrel 安装版在安装/更新事件里调用本模块，
 * 把 .md/.markdown/.mdown/.mkd 注册到「打开方式」；.txt/.text 只进候选列表，
 * 不抢系统默认，避免用户装了 Elitor 后记事本打不开文本。
 *
 * 全部写 HKCU（每用户），不需要管理员权限；卸载时只清理仍指向 Elitor 的项，
 * 不碰用户后来改过的默认关联。
 */

const PROG_ID_MARKDOWN = 'Elitor.Markdown';
const PROG_ID_TEXT = 'Elitor.Text';

// 可设为默认的 Markdown 扩展名
const MARKDOWN_EXTENSIONS = ['md', 'markdown', 'mdown', 'mkd'];
// 仅加入「打开方式」候选，不改默认
const TEXT_EXTENSIONS = ['txt', 'text'];

const APPLICATIONS_KEY = 'HKCU\\Software\\Classes\\Applications\\Elitor.exe';
const UNINSTALL_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Elitor';

// 文件图标用「蓝色 M」而不是程序图标：文件图标该表达文件类型，换软件图标时
// 用户桌面上的 .md 外观不该跟着变。由 scripts/generate-markdown-icon.py 生成，
// 打包时随 packagerConfig.extraResource 的 assets 目录进入 resources\assets\icons。
const MARKDOWN_ICON_RELATIVE = path.join('assets', 'icons', 'MarkdownFile.ico');

/** 找 Markdown 文件图标的绝对路径；找不到返回 null（调用方回退到 exe 图标） */
function resolveMarkdownFileIcon(): string | null {
  const candidates = app.isPackaged
    ? [path.join(process.resourcesPath, MARKDOWN_ICON_RELATIVE)]
    : [
        path.join(app.getAppPath(), MARKDOWN_ICON_RELATIVE),
        path.join(process.resourcesPath, MARKDOWN_ICON_RELATIVE),
      ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function reg(args: string[]): boolean {
  try {
    execFileSync('reg', args, { windowsHide: true, stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** 读取注册表某键的默认值（reg.exe 输出里取 REG_SZ / REG_EXPAND_SZ 行） */
function queryDefaultValue(key: string): string | null {
  try {
    const out = execFileSync('reg', ['query', key, '/ve'], {
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const m = out.match(/REG_(?:EXPAND_)?SZ\s+([^\r\n]+)/i);
    return m ? m[1].trim() : null;
  } catch {
    return null;
  }
}

/**
 * 批量查询扩展名当前的默认 ProgID（HKCR 合并视图）。
 * 不能用 reg query 判断：默认值未设置时它仍输出本地化的「(值未设置)」且退出码为 0，
 * 会被误判成「已有默认程序」而不再关联。PowerShell 的 Get-ItemProperty 会直接抛错。
 * 返回 null 表示查询整体失败：调用方应放弃设置默认，只加入「打开方式」。
 */
function queryDefaultProgIds(exts: string[]): Record<string, string | null> | null {
  const extList = exts.map((ext) => `'.${ext}'`).join(', ');
  const script = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    `$exts = @(${extList})`,
    'foreach ($e in $exts) {',
    '  $v = $null',
    '  try { $v = (Get-ItemProperty -LiteralPath ("Registry::HKEY_CLASSES_ROOT\\" + $e) -Name "(default)" -ErrorAction Stop)."(default)" } catch { $v = $null }',
    '  Write-Output ($e + "`t" + [string]$v)',
    '}',
  ].join('\n');
  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const map: Record<string, string | null> = {};
    for (const line of out.split(/\r?\n/)) {
      const tab = line.indexOf('\t');
      if (tab <= 0) continue;
      const ext = line.slice(0, tab).trim().toLowerCase();
      const value = line.slice(tab + 1).trim();
      map[ext] = value || null;
    }
    return map;
  } catch {
    return null;
  }
}

/** 注册表里的打开命令是否指向当前进程的 exe（卸载时防误删别的安装实例） */
function commandTargetsCurrentExe(command: string | null): boolean {
  if (!command) return false;
  const match = command.match(/^"([^"]+)"/) ?? command.match(/^(\S+)/);
  if (!match) return false;
  return path.resolve(match[1]).toLowerCase() === path.resolve(process.execPath).toLowerCase();
}

function progIdBelongsToCurrentExe(progId: string): boolean {
  return commandTargetsCurrentExe(
    queryDefaultValue(`HKCU\\Software\\Classes\\${progId}\\shell\\open\\command`),
  );
}

function registerProgId(
  progId: string,
  typeName: string,
  exePath: string,
  iconPath: string | null,
): boolean {
  const ok = reg(['add', `HKCU\\Software\\Classes\\${progId}`, '/ve', '/d', typeName, '/f']);
  // 图标缺失时退回 exe 图标，宁可显示程序图标也不要让文件变成白纸图标
  const iconValue = iconPath ? `"${iconPath}",0` : `"${exePath}",0`;
  reg(['add', `HKCU\\Software\\Classes\\${progId}\\DefaultIcon`, '/ve', '/d', iconValue, '/f']);
  reg([
    'add',
    `HKCU\\Software\\Classes\\${progId}\\shell\\open\\command`,
    '/ve',
    '/d',
    `"${exePath}" "%1"`,
    '/f',
  ]);
  return ok;
}

function registerApplicationEntry(exePath: string): void {
  reg([
    'add',
    `${APPLICATIONS_KEY}\\shell\\open\\command`,
    '/ve',
    '/d',
    `"${exePath}" "%1"`,
    '/f',
  ]);
  reg(['add', `${APPLICATIONS_KEY}\\DefaultIcon`, '/ve', '/d', `"${exePath}",0`, '/f']);
  reg(['add', APPLICATIONS_KEY, '/v', 'FriendlyAppName', '/d', 'Elitor', '/f']);
  for (const ext of [...MARKDOWN_EXTENSIONS, ...TEXT_EXTENSIONS]) {
    reg([
      'add',
      `${APPLICATIONS_KEY}\\SupportedTypes`,
      '/v',
      `.${ext}`,
      '/t',
      'REG_SZ',
      '/d',
      '',
      '/f',
    ]);
  }
}

/**
 * 通知资源管理器刷新关联/图标缓存。
 * 用异步 execFile 且忽略错误：即使系统精简掉 ie4uinit 也不影响关联本身。
 */
function notifyShell(): void {
  try {
    const child = execFile('ie4uinit.exe', ['-show'], { windowsHide: true }, () => {});
    child.unref();
  } catch {
    /* 忽略 */
  }
}

export interface FileAssociationResult {
  ok: boolean;
  exePath: string;
  /** 本次加入「打开方式」的扩展名（含 . 前缀） */
  extensions: string[];
  /** 原本没有默认程序、本次被设为默认的扩展名 */
  becameDefault: string[];
}

/**
 * 注册当前 exe 为 Markdown 文件打开方式。
 * 幂等，可在安装、更新、菜单手工触发时重复调用。
 */
export function registerWindowsFileAssociations(): FileAssociationResult {
  const exePath = process.execPath;
  const result: FileAssociationResult = {
    ok: false,
    exePath,
    extensions: [],
    becameDefault: [],
  };
  if (process.platform !== 'win32') return result;

  // 不要用 && 短路：即使 Markdown ProgID 写入失败，也要继续注册 Text 和打开方式
  const markdownIcon = resolveMarkdownFileIcon();
  const markdownOk = registerProgId(PROG_ID_MARKDOWN, 'Elitor Markdown 文档', exePath, markdownIcon);
  const textOk = registerProgId(PROG_ID_TEXT, 'Elitor 文本文件', exePath, null);
  result.ok = markdownOk && textOk;
  registerApplicationEntry(exePath);

  // 只在系统当前没有默认程序时接管，避免覆盖用户已有的编辑器
  const currentDefaults = queryDefaultProgIds(MARKDOWN_EXTENSIONS);
  for (const ext of MARKDOWN_EXTENSIONS) {
    reg([
      'add',
      `HKCU\\Software\\Classes\\.${ext}\\OpenWithProgids`,
      '/v',
      PROG_ID_MARKDOWN,
      '/t',
      'REG_NONE',
      '/d',
      '',
      '/f',
    ]);
    if (currentDefaults) {
      const current = currentDefaults[`.${ext}`] ?? null;
      if (!current || current === PROG_ID_MARKDOWN) {
        reg(['add', `HKCU\\Software\\Classes\\.${ext}`, '/ve', '/d', PROG_ID_MARKDOWN, '/f']);
        if (!current) result.becameDefault.push(`.${ext}`);
      }
    }
    result.extensions.push(`.${ext}`);
  }

  for (const ext of TEXT_EXTENSIONS) {
    reg([
      'add',
      `HKCU\\Software\\Classes\\.${ext}\\OpenWithProgids`,
      '/v',
      PROG_ID_TEXT,
      '/t',
      'REG_NONE',
      '/d',
      '',
      '/f',
    ]);
    result.extensions.push(`.${ext}`);
  }

  notifyShell();
  return result;
}

/** 卸载时清理关联；只删除确实指向当前 exe 的 ProgID，避免误伤绿色版 */
export function unregisterWindowsFileAssociations(): void {
  if (process.platform !== 'win32') return;

  const progIds: Array<[string, string[]]> = [
    [PROG_ID_MARKDOWN, MARKDOWN_EXTENSIONS],
    [PROG_ID_TEXT, TEXT_EXTENSIONS],
  ];
  for (const [progId, exts] of progIds) {
    const owns = progIdBelongsToCurrentExe(progId);
    for (const ext of exts) {
      reg(['delete', `HKCU\\Software\\Classes\\.${ext}\\OpenWithProgids`, '/v', progId, '/f']);
      if (owns && queryDefaultValue(`HKCU\\Software\\Classes\\.${ext}`) === progId) {
        reg(['delete', `HKCU\\Software\\Classes\\.${ext}`, '/ve', '/f']);
      }
    }
    if (owns) reg(['delete', `HKCU\\Software\\Classes\\${progId}`, '/f']);
  }

  if (commandTargetsCurrentExe(queryDefaultValue(`${APPLICATIONS_KEY}\\shell\\open\\command`))) {
    reg(['delete', APPLICATIONS_KEY, '/f']);
  }
  notifyShell();
}

/* ------------------------------------------------------------------ */
/* 安装版集成：快捷方式 + 控制面板卸载项                                 */
/* ------------------------------------------------------------------ */

/** Squirrel 安装根目录（含 Update.exe），非安装版返回 null */
function getSquirrelRootDir(): string | null {
  try {
    const root = path.resolve(path.dirname(process.execPath), '..');
    return existsSync(path.join(root, 'Update.exe')) ? root : null;
  } catch {
    return null;
  }
}

function runSquirrelUpdate(args: string[]): void {
  const root = getSquirrelRootDir();
  if (!root) return;
  try {
    execFileSync(path.join(root, 'Update.exe'), args, {
      windowsHide: true,
      stdio: 'ignore',
      timeout: 30000,
    });
  } catch {
    /* 快捷方式失败不影响文件关联/卸载项，不阻断安装 */
  }
}

function runPowerShellScript(script: string): void {
  try {
    execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      { windowsHide: true, stdio: 'ignore', timeout: 20000 },
    );
  } catch {
    /* 忽略：快捷方式属于增强功能，失败不影响应用使用 */
  }
}

/**
 * 桌面 + 开始菜单快捷方式。
 * Squirrel 安装器本身不建快捷方式，必须由应用在 --squirrel-install 里调用
 * Update.exe --createShortcut（electron-squirrel-startup 也是这么做的），
 * 否则安装后桌面/开始菜单都没有入口。快捷方式指向安装根目录的 Elitor.exe 桩，
 * 升级换 app-<版本> 目录也不会失效。
 */
function ensureInstallationShortcuts(): void {
  runSquirrelUpdate([
    '--createShortcut=Elitor.exe',
    '--shortcut-locations=Desktop,StartMenu',
  ]);
}

/**
 * 显式写入控制面板「应用和功能」卸载项。
 * Squirrel 正常安装时会写同一个键，这里做幂等补齐：
 * 某些环境（旧版 Squirrel / 安装事件顺序异常）会缺失，导致控制面板找不到程序。
 */
function ensureUninstallRegistryEntry(): void {
  const root = getSquirrelRootDir();
  if (!root) return;
  const update = path.join(root, 'Update.exe');
  const iconCandidates = [path.join(root, 'app.ico'), process.execPath];
  const icon = iconCandidates.find((p) => existsSync(p)) ?? process.execPath;
  reg(['add', UNINSTALL_KEY, '/v', 'DisplayName', '/d', 'Elitor', '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'DisplayVersion', '/d', app.getVersion(), '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'Publisher', '/d', 'Elitor', '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'DisplayIcon', '/d', icon, '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'InstallLocation', '/d', root, '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'UninstallString', '/d', `"${update}" --uninstall`, '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'QuietUninstallString', '/d', `"${update}" --uninstall -s`, '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'NoModify', '/t', 'REG_DWORD', '/d', '1', '/f']);
  reg(['add', UNINSTALL_KEY, '/v', 'NoRepair', '/t', 'REG_DWORD', '/d', '1', '/f']);
}

/** 开始菜单里加一个「卸载 Elitor」快捷方式（与控制面板卸载项等价） */
function ensureUninstallShortcut(): void {
  if (!getSquirrelRootDir()) return;
  runPowerShellScript(
    [
      '$ErrorActionPreference = "SilentlyContinue"',
      '$root = Join-Path $env:LOCALAPPDATA "Elitor"',
      '$dir = Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\Elitor"',
      'New-Item -ItemType Directory -Force -Path $dir | Out-Null',
      '$ws = New-Object -ComObject WScript.Shell',
      '$lnk = $ws.CreateShortcut((Join-Path $dir "卸载 Elitor.lnk"))',
      '$lnk.TargetPath = (Join-Path $root "Update.exe")',
      '$lnk.Arguments = "--uninstall"',
      // 安装事件执行时 Squirrel 可能还没生成 app.ico，回退到版本目录里的 Elitor.exe
      '$icon = Join-Path $root "app.ico"',
      'if (-not (Test-Path $icon)) { $icon = Get-ChildItem -Path (Join-Path $root "app-*") -Directory -ErrorAction SilentlyContinue | ForEach-Object { Join-Path $_.FullName "Elitor.exe" } | Where-Object { Test-Path $_ } | Select-Object -First 1 }',
      'if ($icon -and (Test-Path $icon)) { $lnk.IconLocation = $icon + ",0" }',
      '$lnk.Description = "卸载 Elitor"',
      '$lnk.Save()',
    ].join('\n'),
  );
}

/**
 * 卸载时兜底清理快捷方式。
 * Squirrel 的 --removeShortcut 会处理它自己创建的项，但桌面 .lnk 在部分环境会残留，
 * 这里只在快捷方式确实指向本安装目录时才删除，不误删用户的同名快捷方式。
 */
function removeInstallationShortcuts(): void {
  runPowerShellScript(
    [
      '$ErrorActionPreference = "SilentlyContinue"',
      '$root = Join-Path $env:LOCALAPPDATA "Elitor"',
      '$ws = New-Object -ComObject WScript.Shell',
      '$desk = Join-Path ([Environment]::GetFolderPath("Desktop")) "Elitor.lnk"',
      'if (Test-Path $desk) {',
      '  $t = $ws.CreateShortcut($desk).TargetPath',
      '  if ($t -and $t.StartsWith($root, [StringComparison]::OrdinalIgnoreCase)) { Remove-Item $desk -Force }',
      '}',
      '$dir = Join-Path $env:APPDATA "Microsoft\\Windows\\Start Menu\\Programs\\Elitor"',
      'Remove-Item (Join-Path $dir "Elitor.lnk") -Force',
      'Remove-Item (Join-Path $dir "卸载 Elitor.lnk") -Force',
      'if ((Get-ChildItem $dir -Force | Measure-Object).Count -eq 0) { Remove-Item $dir -Force }',
    ].join('\n'),
  );
}

/**
 * 处理 Squirrel 安装器事件（--squirrel-install / --squirrel-uninstall 等）。
 * 必须在 requestSingleInstanceLock / whenReady 之前调用；返回 true 表示本次是
 * 安装器事件、注册表已处理完，调用方不要再启动窗口和单实例逻辑。
 */
export function handleSquirrelInstallEvents(): boolean {
  if (process.platform !== 'win32' || !app.isPackaged) return false;
  const flag = process.argv.find((arg) => arg.startsWith('--squirrel-'));
  if (!flag) return false;

  switch (flag) {
    case '--squirrel-install':
    case '--squirrel-updated':
      // 新版本目录变了，重新把关联指向当前 exe；同时补建快捷方式和控制面板卸载项
      registerWindowsFileAssociations();
      ensureInstallationShortcuts();
      ensureUninstallRegistryEntry();
      ensureUninstallShortcut();
      app.quit();
      return true;
    case '--squirrel-firstrun':
      // 安装后第一次启动：幂等补齐关联/快捷方式/卸载项，然后正常启动应用
      registerWindowsFileAssociations();
      ensureInstallationShortcuts();
      ensureUninstallRegistryEntry();
      ensureUninstallShortcut();
      return false;
    case '--squirrel-uninstall':
      unregisterWindowsFileAssociations();
      runSquirrelUpdate(['--removeShortcut=Elitor.exe']);
      removeInstallationShortcuts();
      reg(['delete', UNINSTALL_KEY, '/f']);
      app.quit();
      return true;
    case '--squirrel-obsolete':
      app.quit();
      return true;
    default:
      return false;
  }
}
