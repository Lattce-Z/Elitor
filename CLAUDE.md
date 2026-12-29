# CLAUDE.md — Elitor 项目速读（面向 AI 的跨会话上下文）

> 给 AI 助手看：读本项目前先读此文件。所有信息均来自实际构建/调试/打包/验证过程，可信。
> 用户语言：简体中文。用户画像：编程任务要附完整工程化指导（命名规范 + 编译运行指令）。

## 1. 项目是什么

本地桌面 Markdown 编辑器，Electron 应用，跨平台：**Windows x64（绿色 zip）/ macOS arm64（dmg）/ Ubuntu x64（deb）**。**软件名与代码仓库目录名统一为 Elitor**（对外名称、文件/产物名一律 Elitor）。

功能：多标签页（多文件打开、独立视图/滚动位置、逐个未保存确认）、三种视图（源码/所见即所得/源码+预览分栏同步滚动）、搜索替换（三视图共用面板，Ctrl+F/Ctrl+H）、自动保存（默认开，仅已有路径文档，时长可调）、**外部修改检测**（2s 轮询 + 焦点补查，干净标签自动重载、脏标签冲突二选一）、**会话恢复 / 崩溃草稿**（恢复标签/视图/活动标签/窗口位置，脏标签内容每秒快照，强杀后可带脏标记恢复）、**检查更新 / 自动更新**（GitHub Releases 比对版本，启动 24h 一次；Windows Squirrel 安装版走 update.electronjs.org 自动安装）、**统一设置页**（工具栏齿轮 / 文件 → 设置… / Ctrl+,：自动保存开关与时长、新文档默认视图、Windows 文件关联、版本与数据目录）、导出 PDF / Word / HTML（工具栏「导出」下拉统一入口）、导入 Word、表格/图片一键插入、目录（大纲）侧边栏（仅所见即所得视图，可折叠、点击跳转、滚动反高亮）、现代化 UI、拖文件到程序图标打开、未保存守卫。原始需求见根目录 `reqiute.md`（未修改，勿动）。

数据目录：Windows 便携（exe 旁 `userData/`）；macOS `~/Library/Application Support/Elitor`；Linux `~/.config/Elitor`。

## 2. 技术栈与关键事实

- Electron Forge 8 + Vite 8（plugin-vite 三目标构建）+ React 19 + TypeScript + Tailwind 4（CSS-first @theme）+ Radix UI + lucide-react。
- **Electron 版本底线 ≥ 44.7.2**：44.7.0/44.7.1 在 Windows 上存在“原生对话框（保存/打开）打开后鼠标指针消失”的 Chromium 回归，44.7.2 起修复（electron/electron#54878）。`package.json` 的 `electron` 已锁 `^44.7.2`，不要降级。
- 编辑器：Vditor 4（wysiwyg / sv 分栏 / preview）+ CodeMirror 6（源码视图）。
- Word 导出：docx 9（自写 Markdown→docx 行扫描解析）；Word 导入：mammoth + turndown。
- **打包目标**：`maker-zip`（win32 绿色包）、`maker-squirrel`（win32 安装版 `ElitorSetup.exe`，负责 `.md` 文件关联）、`maker-dmg`（darwin arm64）、`maker-deb`（linux x64）。**不能交叉打包**：dmg 只能在 macOS 构建，deb 只能在 Linux 构建。
- **环境**：Windows 主开发机（Windows 11 / Node 22 / npm 10 验证）；Linux 验证机为 Ubuntu 26.04 x64（Node 22.22.1 / npm 10.9.8 / Wayland + XWayland，已跑通开发、打包、deb 解包运行）。mac 需真机构建验证。仓库内 Windows 命令按 PowerShell 写，Linux 用 bash/zsh；交付脚本双份提供。npm registry 已是 npmmirror。
- **npm 版本下限 10**：Ubuntu 26.04 自带 npm 9.2 会跳过 `@electron-forge/maker-deb` 的 optional dependency `electron-installer-debian`，`make:linux` 直接失败。本机已把 npm 10.9.8 装在 `~/.local` 并加入 `~/.zshrc` PATH；`scripts/build-linux.sh` 有版本检查。
- Electron 二进制下载必须走镜像：项目根 `.npmrc` 已有 `electron_mirror=https://npmmirror.com/mirrors/electron/`；`npm start/package/make` 前需设 `$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'`。

## 3. 目录结构（开发者）

```
Elitor/
├─ src/
│  ├─ main.ts                 # 主进程：窗口、中文菜单、全部 IPC、PDF 导出、绿色便携、单实例、argv 拖文件打开
│  ├─ html-export.ts          # 主进程：HTML 单文件组装（图片 data URL、KaTeX woff2 字体、hljs 主题内联），不依赖 Electron，可单测
│  ├─ win-association.ts      # 主进程：Windows 文件关联 + 安装集成（Squirrel 事件、HKCU 关联、快捷方式、控制面板卸载项）
│  ├─ word-export.ts          # 主进程：Markdown→docx（docx 依赖 Node Buffer，禁止放渲染进程）
│  ├─ preload.ts              # contextBridge 暴露 window.elitor（含 vditorCdn、path 工具、webUtils.getPathForFile）
│  └─ renderer/
│     ├─ index.html           # 渲染入口（CSP 已定稿，见 §5）
│     └─ src/
│        ├─ App.tsx           # 应用骨架：多标签状态、文件生命周期、搜索/自动保存协调、菜单命令分发、目录开关
│        ├─ components/       # Toolbar / TabBar / SearchBar / StatusBar / VditorView / SourceView / OutlinePanel / SettingsDialog / ui/
│        ├─ lib/documents.ts  # 多标签纯模型：TabDoc / createTab / updateTab / samePath / findTabByPath / nextActiveAfterClose
│        ├─ lib/search.ts     # 搜索匹配纯逻辑：findMatches / buildSearchRegex / replaceMatches（大小写/全词/正则/零宽保护）
│        ├─ lib/search-adapters.ts # 三视图搜索替换适配器：wysiwyg DOM Highlight / sv textarea / CM 自定义 Decoration
│        ├─ lib/autosave.ts   # 自动保存调度器：AutoSaveScheduler（按标签防抖、串行、保存期间再输入、flushAll、setDelay）
│        ├─ lib/settings.ts   # 设置项：默认视图 / 自动保存时长的读取、校验与持久化
│        ├─ lib/external.ts   # 外部修改检测：statStamp（mtimeMs+size 指纹）/ isDiskChanged
│        ├─ lib/session.ts    # 会话/崩溃草稿：SessionData、parseSession 校验、buildSession（脏标签带 draft）
│        ├─ lib/update.ts     # 版本比较（compareVersions/isNewer）、自动检查开关与 24h 节流
│        ├─ lib/markdown.ts   # 渲染 HTML、Word 导入、图片路径重写（不再含 docx 导出）
│        ├─ lib/paths.ts      # 跨平台路径解析：相对/绝对/file://，Windows 与 POSIX 分支
│        ├─ lib/platform.ts   # 平台判定 + 快捷键文案（Ctrl / ⌘）
│        ├─ lib/outline.ts    # 目录：从渲染 DOM 生成大纲树 + 跳转 / 滚动定位
│        ├─ lib/elitor.d.ts   # window.elitor 类型声明（改 preload 时必须同步）
│        └─ styles/index.css  # Tailwind4 + Vditor 样式覆写 + 标签栏 + 搜索高亮
├─ assets/                    # 应用图标：icon.png（2048 源图）+ icon.ico + icon.icns
├─ scripts/generate-icon.py   # 生成上面三个图标（Python + Pillow ≥ 9.4）
├─ scripts/build-win.ps1      # Windows 打包 → release/Elitor-win32-x64.zip + release/ElitorSetup.exe
├─ scripts/build-mac.sh       # macOS arm64 打包 → release/Elitor-macOS-arm64.dmg
├─ scripts/build-linux.sh     # Linux x64 打包 → release/elitor_<ver>_amd64.deb
├─ forge.config.js            # 打包配置：asar、extraResource(vditor, assets)、icon、tmpdir:false、outDir 可被 ELITOR_OUT_DIR 覆盖、三平台 makers
├─ vite.{main,preload,renderer}.config.ts  # 两个都是空 defineConfig（产物名交给 Forge 插件）
├─ vitest.config.mts          # 单测配置：include test/**，默认 node 环境（jsdom 由文件头 docblock 指定）
├─ test/                      # 单测：paths/markdown/documents（jsdom）、html-export/search/autosave/settings/external（node）、helpers/host.ts
├─ tsconfig.json / .npmrc / .gitignore   # tsconfig include 含 src/test/vitest.config.mts
├─ reqiute.md                 # 原始需求文档（勿改）
└─ README.md                  # 给人看的完整工程化指南（用户会看，保持同步）
```

## 4. 常用命令

```powershell
$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'
npm install      # 装依赖（electron 二进制走镜像）
npm start        # 开发模式（热更新）
npm run lint     # tsc --noEmit 类型检查（改完代码必跑）
python scripts/generate-icon.py   # Windows；Linux 没 python 命令，用 python3
npm run package  # 打包当前平台文件夹 → out/Elitor-<platform>-<arch>/
npm run make:win   # Windows → out/make/zip/win32/x64/*.zip + out/make/squirrel.windows/x64/ElitorSetup.exe
                   # 若 out/**/app.asar 被 VSCode 占用（EBUSY）：设 $env:ELITOR_OUT_DIR='out-verify' 再打包
npm run make:mac   # macOS（仅 arm64）→ out/make/*.dmg
npm run make:linux # Linux → out/make/deb/x64/*.deb

# Linux（Ubuntu 26.04 实测）
npm ci                                # 需 npm ≥ 10（见 §2）
npm run lint
npm run start:linux                   # 开发模式；显式传 --no-sandbox（见 §6）
python3 scripts/generate-icon.py      # 重新生成图标（Pillow ≥ 9.4）
bash scripts/build-linux.sh           # npm ci + lint + make + 复制 release + sha256

# 交付脚本（ci + lint + 打包 + 复制到 release/ + 校验值）
powershell -ExecutionPolicy Bypass -File scripts\build-win.ps1
bash scripts/build-mac.sh
bash scripts/build-linux.sh
```

## 5. 不可违背的实现约定（改代码前必读）

- **Forge 产物名约定（勿覆盖）**：主进程产物 `.vite/build/main.cjs`、preload `.vite/build/preload.cjs`、渲染页 `.vite/renderer/main_window/index.html`；`package.json` `"main": ".vite/build/main.cjs"`；主进程 `preload: path.join(__dirname,'preload.cjs')`。**禁止**在 vite.main/preload.config.ts 里自定义 `build.lib`/`fileName`——那会覆盖插件命名，导致 preload 路径失效、弹 "Error" 窗口（踩过）。
- **CSP（index.html 已定稿，勿收紧）**：`default-src 'self'; script-src 'self' file: 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' file:; img-src 'self' data: file: blob: https:; connect-src 'self' ws: wss: file:; font-src 'self' data: file:; worker-src 'self' blob:`。Vditor 用 XHR 拉图标、注入内联脚本，`file:` 与 `unsafe-inline/eval` 缺一不可。`img-src` 的 `https:` 是为放行文档中的外链网络图片（http 不放行，防劫持）。
- **Vditor 本地化（离线可用）**：主进程注入 `--vditor-cdn=file://<base>`，dev 指向 `node_modules/vditor`，打包版指向 `resources/vditor`（forge `extraResource` 随包）；preload 从 `process.argv` 解析后暴露 `window.elitor.vditorCdn`；Vditor 配置 `cdn: window.elitor.vditorCdn`、`cache:{enable:false}`、`lang:'zh_CN'`。
- **应用图标（勿手改成品，改脚本再跑）**：`assets/icon.png`（2048 源图）+ `assets/icon.ico`（16/24/32/48/64/128/256）+ `assets/icon.icns`（32/64/128/256/512/1024）均由 `python3 scripts/generate-icon.py` 生成（Pillow ≥ 9.4 原生支持 ICNS 写入；Windows 可用 `python`）。`forge.config.js` 的 `packagerConfig.icon` **必须不带扩展名**（`assets/icon`）——`@electron/packager` 的 `normalizeIconExtension()` 会按平台换成 `.ico`（win32）或 `.icns`（darwin）；写死 `.ico` 会让 mac 包回退到 Electron 默认图标，写死 `.png` 会让 exe 图标失效。`BrowserWindow.icon` 用 PNG：开发模式 `app.getAppPath()/assets/icon.png`，打包版 `process.resourcesPath/assets/icon.png`；`extraResource` 把整个 `assets/` 目录带进 `resources/assets`（asar 内没有 assets，不能用 `app.getAppPath()`）。
- **Word 导出必须在主进程**：docx/jszip 的 `nodebuffer` 类型依赖全局 `Buffer`，渲染进程无 Node 集成会抛 “nodebuffer is not supported” 且 UI 无反馈（踩过，用户报"导出没反应"）。渲染进程只传 `{markdown, suggestedName, baseDir}`，主进程 `src/word-export.ts` 生成后弹保存对话框写文件。**图片导出**：行内 `![alt](url)` 由 `parseInline` 异步解码（data URL / http(s) 下载 / 本地路径按 baseDir 解析），经 `detectImgType`+`parseImageSize` 识别 PNG/JPEG/GIF/BMP 与像素尺寸后输出 docx `ImageRun`（超宽图等比缩到 480px）；解码失败才回退为文件名灰字。所有 `inlineRuns` 调用点都是 async，新增图片分支时别退回同步。
- **导出/导入命令必须有 try/catch + 状态栏提示**，禁止静默失败（用户明确抱怨过）。
- **图片策略**：文档里手写/外部填入的本地图片**不读字节流**，一律把 `src` 重写成 `file://` 绝对地址直连（`fixImages`，预览 / 分栏预览 / wysiwyg 编辑区共用；`webSecurity:false` 与 CSP `img-src` 的 `file:` 已放行）。**wysiwyg 的 DOM 就是文档本体**：IR 模式每次输入都会把 DOM 串回 Markdown，所以 `input` 回调必须经 `restoreLocalImageSrcs` 把文档目录内的 `file://<baseDir>/...` 还原成相对路径（含空格时套 `<>`），否则盘符绝对路径会被写进 md、换机器即失效；文档目录外的图片保持原样不改。工具栏插入/拖入的图片仍走 base64 内嵌（单文件便携，`upload.handler` 自行 `insertMD`）。**`resolveLocalPath` 必须先 `decodePathEscapes`**：Lute 会把中文与空格编码进 `src`（`./%E5%9B%BE%E7%89%87/...%202026.png`），直接 `path.resolve` 会得到带字面 `%XX` 的不存在路径（踩过：`![](<.\图片\截图 2026.png>)` 在 wysiwyg 只剩裂图）。**Markdown 里含空格的图片地址必须写成 `<>` 包裹或 `%20`**，否则 CommonMark 不认，Lute 原样输出文本（`![](.\截图 2026.png)` 即此例）。**`fixImages` 必须跳过相同值**：MutationObserver 监听 `src`，重复 `setAttribute('src', 同一个 URL)` 会再次触发自身，渲染进程无限循环 100% CPU（已实测，图片文档切分栏即复现）。
- **Vditor 4 upload.handler 铁律（已踩）**：`handler(files)` 返回**字符串会被当作错误信息直接 tip.show 显示**（整串 JSON 连同超长 base64 会以"乱码"形式浮在编辑器上方），且 handler 路径下 Vditor **不会插入任何内容**；正确写法是 handler 内 `vd.insertMD('![alt](url)')` 自行插入，成功返回 `null`、失败返回错误字符串。Vditor 的 d.ts 把 handler 返回类型声明为 `Promise<string> | Promise<null>`，实现返回 `Promise<string | null>` 时需 `as unknown as` 桥接（tsc 联合类型不认 Promise<string|null>）。
- **PDF 导出两个坑（已踩）**：① `readVditorCss()` 必须含打包版候选 `process.resourcesPath/vditor/dist/index.css`——asar 里没有 node_modules，旧候选全 miss 时 CSS 为空，`.vditor-copy { display:none }` 不生效，Vditor 给代码块插的复制按钮容器（含 `<textarea>`）会以"空白输入框+缩放手柄"出现在 PDF 里；② `exportPdf` 拼 HTML 前用 `/ <div class="vditor-copy"[^>]*>[\s\S]*?<\/div> /g` 移除复制按钮，双保险。③ 正文含公式/代码块时还要额外注入 `katexInlineCss()` 与 `highlight.js/styles/github.min.css`——渲染阶段等来的已是成型的 KaTeX/高亮 HTML，Vditor 的 index.css 不含这两套样式，缺了公式会散架、代码无色。开发版靠 node_modules 候选正常，打包版必炸，冒烟必须测打包版。
- **绿色便携（仅 Windows）**：主进程在 `app.isPackaged && process.platform === 'win32'` 时把 userData/crashDumps/logs 重定向到 exe 旁 `userData/`；macOS/Linux 使用系统标准目录（`.app` 包内只读且会破坏签名，`/opt` 普通用户无写权限）。**Squirrel 安装版必须跳过该重定向**：exe 位于 `%LOCALAPPDATA%\Elitor\app-<version>\`，版本目录旁有 `Update.exe`，或 exe 路径落在 `%LOCALAPPDATA%` 下即判定为安装版，数据用默认的 `%APPDATA%\Elitor`——否则升级换版本目录会丢用户数据。单实例锁 + argv 解析（拖 .md/.txt 到图标或命令行传参打开）；窗口内拖放打开时要把 Vditor 编辑器区域内的拖放留给编辑器。
- **Windows 文件关联（安装版核心）**：`src/win-association.ts` 只写 `HKCU\Software\Classes`（每用户，免管理员）：ProgID `Elitor.Markdown` / `Elitor.Text`（含 `DefaultIcon`、`shell\open\command`）、各扩展名的 `OpenWithProgids`、`Applications\Elitor.exe\SupportedTypes`；`.md/.markdown/.mdown/.mkd` 在系统原本无默认时写入默认，`.txt/.text` 只进「打开方式」。**Markdown 的文件图标不用程序图标**：`Elitor.Markdown\DefaultIcon` 指向 `assets/icons/MarkdownFile.ico`（白色文档线框 + 蓝色 M，与 `assets/icon.png` 同一套纯几何画法，`python scripts/generate-markdown-icon.py` 生成，打包后在 `resources/assets/icons/`，缺失时退回 exe 图标），因为文件图标表达的是文件类型，换软件图标不该改用户桌面上 .md 的长相；外层纸张轮廓是为了让图标在文件夹里跟其它文档同尺寸——只画 M 会把方形撑满显得过大。该 ICO 里 16–96 用**未压缩 DIB 帧、128/256 才用 PNG**——PNG 压缩帧老式 GDI/GDI+ 读取器（部分安装器、老对话框）会画成错位或被裁掉一角。Squirrel 以 `--squirrel-install/--squirrel-updated/--squirrel-uninstall/--squirrel-obsolete/--squirrel-firstrun` 运行 exe：前两者注册后 `app.quit()`，uninstall 清理后退出，firstrun 只补注册并继续启动；处理必须在 `requestSingleInstanceLock` **之前**（否则会弹窗口/被单实例拦截）。三个坑：① `reg query` 对「默认值未设置」仍输出本地化 `(值未设置)` 且 exit 0，不能用来判断，改用 PowerShell `Get-ItemProperty`（见 `queryDefaultProgIds`）；② `OpenWithProgids` 的值必须写零长度 `REG_NONE`（`/t REG_NONE /d ""`），否则「打开方式」不显示；③ 卸载只删仍指向当前 exe 的 ProgID，避免误删绿色版后来注册的关联。菜单已不再直接放文件关联项：绿色版到「设置 → 文件关联」点「注册文件关联」（IPC `app:associateFiles`），渲染进程展示结果并提供「打开默认应用设置」按钮（IPC `app:openDefaultApps`，内部 `ms-settings:defaultapps`）。Win10+ 的 UserChoice 受保护，程序无法静默改默认应用。
- **Windows 快捷方式与卸载项（Squirrel 不会自动建）**：安装事件里必须调用 `Update.exe --createShortcut=Elitor.exe --shortcut-locations=Desktop,StartMenu`，否则装完没有任何快捷方式（旧版 Squirrel 不会替应用建；electron-squirrel-startup 也是这么做的）。快捷方式指向安装根的 `Elitor.exe` 桩，升级换 `app-<version>` 目录不失效。同时在 `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Elitor` 幂等补齐 DisplayName/DisplayVersion/DisplayIcon/InstallLocation/UninstallString/QuietUninstallString/NoModify/NoRepair——Squirrel 正常会写，但显式确保后控制面板/「设置 → 应用」一定能找到；另建开始菜单「卸载 Elitor」（`Update.exe --uninstall`）。卸载事件：`--removeShortcut` + 删除自建快捷方式/卸载键；桌面 `.lnk` 只在 TargetPath 位于 `%LOCALAPPDATA%\Elitor` 下才删。`--squirrel-uninstall` 的直接调用退出码可能是 -1，但清理照常完成（Squirrel 删不掉正在运行的自身 Update.exe，会残留 3–4MB 空壳）。
- **跨平台路径（渲染进程严禁拼分隔符）**：相对/绝对/`file://` 统一由 `lib/paths.ts` 的 `resolveLocalPath` 处理，底层调用 preload 暴露的 `path.resolve` / `path.relative` / `pathToFileURL` / `path.fileURLToPath` / `path.isAbsolute`。`resolveLocalPath` 内部先 `decodePathEscapes` 还原 `%XX` 再做路径运算；反向的「绝对路径 → 文档相对路径」用 `relativeToDoc`（正斜杠，目录外用 null 表示不转换）。POSIX 绝对路径必须原样使用，不能拼到 `baseDir` 下；Windows 写的相对路径 `assets\a.png` 在 Linux 上也要能解析。主进程的 `word-export.ts` 同样用 `fileURLToPath` + `path.isAbsolute` 分支。Vditor 的 CDN 前缀必须用 `pathToFileURL(vditorBase).href`，不要手拼 `'file://' + encodeURI(...)`。
- **macOS 打开文件**：Finder「打开方式」/拖到 Dock 通过 `app.on('open-file')` 到达，**不走 argv**；该事件可能在 `ready` 之前触发，因此主进程在 `requestSingleInstanceLock` 分支内、`whenReady` 之前同步注册，未就绪时先存 `pendingOpenPath`；React 注册好 `onFileOpened` 后经 `renderer:ready` 触发补发。preload 仍缓冲 `file:opened` 作为兜底。
- **关闭 vs 退出（统一由渲染进程确认）**：`before-quit` 置 `quitRequested`；收到 `renderer:ready` 后，主进程 `close` 事件**总是** `preventDefault` 并发 `confirm-close` 载荷 `{ reason: 'quit' | 'close' }`（`allowClose`、未就绪或 `webContents.isCrashed()` 时直接放行，避免窗口关不掉）；渲染进程收到后先 `searchAdapterRef.current?.flushValue?.()` 同步 Vditor 防抖中的最新内容，再决定直接 `quit()`/`closeWindow()` 还是走守卫。`createWindow` 开头重置 `allowClose/isDirty/quitRequested/rendererReady`，`closed` 清空 `mainWindow`。macOS 上 `Ctrl/Cmd+W` 关标签、`Ctrl/Cmd+Shift+W` 关窗口、`Cmd+Q` 才退出；`window-all-closed` 在 darwin 不退出。`doc:modified` 仍上报 `isDirty`，但不再作为是否拦截关闭的判据（否则刚输入完 200ms 内的最后一笔会漏判）。
- **未保存守卫（多标签，曾整体失效，勿回退）**：`onConfirmClose` 在空依赖 `useEffect` 里注册，通过 `tabsRef`/`guardRef` 读最新值。守卫核心 `runGuard(ids, action)` 持有 `{ action, remaining }`，按顺序逐个弹窗（保存/不保存/取消）；`handleGuardSave` 保存期间禁用按钮，SaveAs 取消视为中止整个流程；「不保存」不立即改脏标志——若后续在下一个弹窗点取消，已跳过的标签仍保持脏状态。窗口关闭对多脏标签逐个弹窗；开启自动保存且调度器 `hasPending()` 时先 `flushAll()`，全部干净就直接关窗不长提醒，否则对剩余脏标签再弹窗。关闭标签走 `closeTab`（若是活动标签先 `flushValue()` 再守卫）；外部打开（`onFileOpened`/窗口拖放/单实例 argv）改为新开或激活标签，不再覆盖当前文档、不需要守卫。`guardRef.current || flushingCloseRef.current` 期间忽略重复的 `confirm-close`。
- **Linux 沙箱（已踩，勿回退成 appendSwitch）**：`chrome-sandbox` 非 root/无 SUID，或 `/proc/sys/kernel/apparmor_restrict_unprivileged_userns=1`、`unprivileged_userns_clone=0` 时：
  - **打包版**（`app.isPackaged`）在 `whenReady` 里用 `app.relaunch({ args: process.argv.slice(1).concat('--no-sandbox') })` + `app.exit(0)` 带参数重启一次，保留启动文件/调试端口；已带 `--no-sandbox` 时直接返回。
  - **开发模式**无法自我重启（会带走 Forge/Vite），必须用 `npm run start:linux`；普通 `npm start` 仍会 `appendSwitch` 兜底，但 Linux 上晚追加的 `--no-sandbox` 会让之后新建的 renderer（PDF 导出的隐藏 BrowserWindow）在共享内存初始化时崩溃，表现为 PDF 导出 “Printing failed” + renderer 崩溃。**禁止**再把 packaged 路径改回 appendSwitch。
  - 安装版 deb 的 `chrome-sandbox` 由 electron-installer-debian 设为 root:root 4755，正常启用沙箱，不触发回退。
  - `ELITOR_FORCE_SANDBOX=1` / `ELITOR_FORCE_NO_SANDBOX=1` 可覆盖。
- **Linux .deb 打包元数据**：`maker-deb.options.bin` 必须是 `'Elitor'`（与 packager 产物大小写一致，Linux 大小写敏感）；MIME 选项是单数 `mimeType`（写成 `mimeTypes` 被静默忽略，`.desktop` 不会有 `MimeType=`）；桌面项 `Exec=elitor %U`，主进程 argv 必须先 `fileURLToPath` 再 `statSync`。
- **启动参数打开文件**：`whenReady` 时缓存 argv 文件；React 的 `onFileOpened` 注册完成后调用 `window.elitor.rendererReady()`（IPC `renderer:ready`），主进程再 `flushPendingOpenPath`。不要再只依赖 `createWindow` 里的 `did-finish-load`（早于 React 挂载会丢事件，Linux 打包版已实测）。
- **macOS 菜单**：模板首项必须是 `{ role: 'appMenu' }`（提供 About/Hide/`Cmd+Q`），末尾 `{ role: 'windowMenu' }`（`Cmd+M` 等）；文件菜单的关闭是自定义项「关闭标签页 `Ctrl/Cmd+W`」「关闭窗口 `Ctrl/Cmd+Shift+W`」（不再用 `{ role: 'close' }`），`Alt+F4` 退出只保留在非 darwin；编辑菜单含「查找… `CmdOrCtrl+F`」「替换… `Ctrl+H`（mac 用 `Cmd+Alt+F` 避开 Cmd+H 隐藏应用）」。零窗口时菜单命令经 `ensureMainWindow()` + 队列发送，否则点「新建」无反应。
- **视图枚举与多标签**：`ViewMode = 'source'|'wysiwyg'|'split'`（原 `'preview'` 只读视图已撤除，PDF 与 HTML 导出仍走 `renderMarkdownToHtml`）。`TabDoc`（`id/path/name/content/modified/view`）与纯函数在 `lib/documents.ts`。编辑器 key 是 `${active.id}-${active.view}`；标签 `id` 只在新建/打开/导入时自增、跨保存稳定，**禁止用 path 当 key**：首次保存未命名文档会把 path 从 null 改成真实路径，导致保存时重建 Vditor、丢光标和撤销历史。切标签会卸载旧编辑器（卸载 cleanup 先 `flushValue()` 冲刷防抖内容）再挂载新编辑器：撤销历史/光标重置，内容与滚动位置保留（滚动位置存 `scrollPositionsRef`，key `${tabId}:${view}`，只存 ref 不触发重渲染）。打开同路径已存在标签时直接激活它（`samePath` 用宿主 path.resolve，Windows 忽略大小写）；初始欢迎页未改动时会被第一个打开/导入的文档替换；切标签关闭搜索面板；每个标签独立记住视图。
- **统一设置页（唯一入口）**：自动保存、文件关联、新文档默认视图、关于（版本/数据目录）都收在 `components/SettingsDialog.tsx`，入口为菜单「文件 → 设置…」（`CmdOrCtrl+,`）、工具栏齿轮。**新增设置项必须加到这里，不要再往文件菜单塞开关**（1.4 起菜单已移除「自动保存」勾选和「设置文件关联…」）。设置值存 localStorage，读取/校验统一走 `lib/settings.ts`，损坏值回落默认；默认视图只影响新建标签，打开文件仍继承当前标签视图。新增 IPC：`app:info` / `app:associateFiles` / `app:openDefaultApps`，preload 暴露为 `getAppInfo` / `associateFiles` / `openDefaultApps`，改 preload 必须同步 `lib/elitor.d.ts`。非 Windows 不渲染关联按钮（dmg/deb 安装包负责）。
- **检查更新 / 自动更新（1.4）**：仓库公开，更新源就是 GitHub Releases，**不需要自建服务器**。`update:check` 在主进程用 `net.fetch` 调 `https://api.github.com/repos/Lattce-Z/Elitor/releases/latest`（渲染进程 CSP 的 `connect-src` 不放外网，别在渲染进程直接 fetch），取 `tag_name` 去 `v` 前缀返回 `{current, latest, url, notes, publishedAt}`。版本比较在 `lib/update.ts`（段落比较 + 预发布低于正式版），设置页与启动检查共用。启动自动检查通过 `shouldAutoCheck()`（默认 24h，`elitor.update.lastCheck`）延时 4s 执行，只 `showTip` 不打断；开关 `elitor.update.autoCheck`。自动更新：仅 `win32 + app.isPackaged + isSquirrelInstalled()` 三者同时满足才把 `autoUpdater.setFeedURL` 指到 `https://update.electronjs.org/Lattce-Z/Elitor/win32-x64/<version>` 并 `checkForUpdates()`；事件经 `update:status` 推到设置页（checking/downloading/none/ready/error），下载完成后由 `update:install` 调 `quitAndInstall()`。**自动更新真正生效的前提是 release 里上传 Squirrel 的 `RELEASES` + `*.nupkg`**（只传 zip 会得到 none）。绿色版/开发模式返回 `{supported:false, reason}`，UI 显示原因并提供下载页。外链统一走 `app:openExternal`，主进程只放行 `github.com`。
- **启动方式决定恢复范围（1.4.1）**：主进程在冷启动时判断 argv 里有没有文件，得到 `launchMode: 'file' | 'restore'`，并通过 **`app:launchInfo`**（preload `getLaunchMode()`）交给渲染进程，返回 `{ mode, startupFile }`。**不要改回用 `file:opened` 事件投递启动文件**：事件与「会话恢复」的异步流程抢时序，实测会偶发丢文件（启动文件没打开，或者被恢复的标签覆盖）。渲染进程在恢复 effect 末尾自己 `openPath(startupFile)`，并用 `startupFileRef/startupOpenedRef/restoreStartedRef` 三个 ref 保证「恢复只跑一次、文件只开一次」（effect 依赖变化会重跑；`app:launchInfo` 是幂等的，可以重复问）。两种模式的差别只在这里：`restore` 恢复整份会话；`file` 只恢复带 `draft` 的标签（`crashDraftTabs`），正常打开/正常退出的干净标签不回来，避免双击一个文件还得先关一堆旧标签。第二个实例（应用已开着）仍走 `openPathInWindow` + `file:opened` 追加标签，与启动方式无关。
- **恢复出的草稿不许自动回写磁盘（1.4.1）**：编辑器挂载时会把内容规范化后回写一次（`handleValueChange`），若当成用户编辑就会把草稿排进自动保存，1.5s 后静默覆盖磁盘上的新版本（已实测：恢复出的 dirty.md 被草稿盖掉、脏点消失）。恢复提交时把带草稿的标签登记进 `restoredGuardRef`，`handleValueChange` 先用 `normalizeForCompare`（`lib/documents.ts`：统一换行、去行尾空白、去文末空行）判断是不是规范化回写，是则只同步内容、不动脏标记、不排保存；内容真的有差异才删掉登记、走正常流程。
- **会话恢复 / 崩溃草稿（1.4）**：`lib/session.ts` 的 `SessionData = { version:1, activeIndex, tabs:[{path,name,view,draft?}] }`；`parseSession` 严格校验（版本不符/结构非法整体返回 null，空路径、空名、非法视图的标签丢弃，活动下标钳制），`buildSession(tabs, activeId, includeDrafts=true)` 只给脏标签写 `draft`。主进程 IPC `session:read` / `session:write`，`session.json` 写 `app.getPath('userData')` 并用 `.tmp` + rename 原子落盘。渲染进程：**恢复完成后才允许写**（`sessionReadyRef`，否则初始欢迎页会覆盖上次会话），标签/活动标签变化 1s 后写一次；启动恢复时文件标签重新读磁盘，草稿与磁盘不同才覆盖并标脏，文件已删除跳过；与启动参数已打开的同路径标签去重，不覆盖已有内容。**正常退出**在守卫结束后写一次 `buildSession(..., false)`（不带草稿）——否则用户选了「不保存」下次又被恢复。窗口位置/大小存 `window-state.json`，`close` 时同步写（最大化存 `normalBounds`），恢复时校验是否仍与某个显示器工作区重叠，否则只用尺寸。**不要**把 session 写进 localStorage：多窗口/绿色版目录与 userData 才对得上。
- **外部修改检测（1.4）**：`lib/external.ts` 用 `{ mtimeMs, size }` 指纹（`statStamp`）判断，不读内容；主进程 IPC `file:stat`，preload `statFile`。`App.tsx` 每 2s 轮询 + `window focus` 立即查；`document.visibilityState === 'hidden'` 时跳过（被遮挡/最小化不空转，回前台补查）。指纹变了才读磁盘：内容与本地相同→只更新指纹；干净标签 `reloadTabFromDisk`（换内容、清脏、`revisions[id]++` 重挂载编辑器、tip 提示）；脏标签 `enqueueConflict` 进队列（`externalConflict` 一次一个 + `conflictQueueRef` 排队），弹「文件已在磁盘上更改」，「保留我的更改」推进指纹并解冻自动保存、「重新加载」用磁盘替换。冲突期间 `blockedAutoSaveRef` 冻结该标签自动保存。**保存前必须复核磁盘**（`checkDiskConflict`，手动保存与 `autoSaveTab` 共用）：指纹不一致且内容不同就转冲突、本次不写——否则外部改动落在 2s 轮询间隔内会被自动保存静默覆盖（已实测）。`reloadingTabsRef` 在重载后 `setTimeout(0)` 内丢弃旧 Vditor 卸载 flush 的旧内容。文件被删除（stat 返回 null）目前忽略不提示。
- **Vditor input 防抖与 flushValue**：Vditor `afterRenderEvent` 用 `options.undoDelay`（默认 800ms）防抖后才回调 `options.input`。本项目在 VditorView 显式设 `undoDelay: 200`，并给搜索适配器挂 `flushValue()`（`vd.getValue()` + `restoreLocalImageSrcs` → `onValueChange`）。VditorView 卸载 cleanup、`closeTab`、`requestCloseWindow`、`onConfirmClose`、窗口 blur/visibilitychange 触发自动保存前都必须调用 `flushValue()`，否则刚输入完就关标签/关窗/切视图/自动保存会漏掉最后一段输入（已实测：新开文档插入文本 700ms 后 `modified` 仍未置位，直接关标签丢内容；改成主进程统一拦截关闭 + flush 后已修复）。**flushValue 只在真的发生过 input 事件（`hasPendingInput`）时才上报**：Vditor 会把初始 Markdown 规范化，未编辑就 flush 会把欢迎页等干净文档误标脏（打包版冒烟抓到的 bug）；`options.input` 回调与 `flushValue` 成功上报后都要清掉该标记，监听挂在内容根 `scrollEl`（wysiwyg 是 pre，sv 是 textarea）的 `input` 事件上（Vditor 搜索替换的 execCommand/setRangeText 也会触发它）。`VditorView` 的 `onValueChange`/`onSearchAdapter`/`onContentRoot` 等回调一律走 ref 镜像，不能进 effect 依赖。
- **搜索替换（三视图适配器）**：纯匹配在 `lib/search.ts`（空查询不匹配；正则语法错误抛 SyntaxError，由面板显示「表达式错误」；零宽匹配推进 lastIndex 防死循环；全词用 `[A-Za-z0-9_一-龥]` 边界；替换是字面文本，不展开 `$1`）。`SearchBar` 的查询/选项变化经 `handleSearchChange` 写回 App 的 `searchQuery/searchOptions`，由 App effect 调适配器 `search/highlight`；`searchAdapterRef` 单例由当前编辑器在 after/effect 注册、卸载传 null，`adapterTick` 触发重搜；查询/选项变化回到第 1 个匹配，内容变化只刷新高亮不抢滚动。三个适配器：
  - wysiwyg：`collectSegments` 扫 contentRoot 文本节点（**排除** `textarea/script/style/.vditor-copy/.vditor-wysiwyg__pre/.vditor-wysiwyg__preview/.vditor-ir__marker/.vditor-ir__marker--pre/.katex*`、svg、`.vditor-panel`），**每个文本节点单独匹配**（v1 不跨加粗/链接等格式边界）；高亮用 CSS Custom Highlight API（`::highlight(elitor-search-all/current)`，全局两个名字，关闭/卸载清理），替换用 Range + `document.execCommand('insertText'/'delete')` 触发 Vditor input → restoreLocalImageSrcs → onValueChange。**不要把只读代码块预览 `.vditor-wysiwyg__preview` 纳入匹配**：execCommand 改不了它，会出现显示 1/1 却替换不掉（已踩，代码块请在源码/分栏视图搜）。替换后 `SearchBar` 要把焦点还给查找输入框（execCommand 需要临时 focus 编辑区）。
  - 分栏(sv)：直接操作 `textarea.vditor-sv`（Vditor sv 的源码区就是 textarea），`setRangeText` + 派发 `input` 事件；textarea 无法给全部匹配上色，v1 用 `setSelectionRange` 高亮当前匹配并近似滚到行；Vditor 预览更新异步，替换后立即读 `.vditor-preview` 可能仍是旧内容，稍等即刷新。
  - 源码(CM6)：用自定义 `StateField` + `Decoration.mark`（`searchHighlightField`/`setSearchHighlights`），**不能依赖 `@codemirror/search` 的 `setSearchQuery` 高亮**——其 `searchHighlighter` 只在自身 panel 打开时返回装饰，面板不开永远无高亮（已实测，因此也没有引入该依赖）；替换走 CM 事务保留撤销历史。
  - 菜单「编辑」有查找/替换项，快捷键走原生菜单 accelerator；CDP `Input.dispatchKeyEvent` 模拟菜单加速器不稳，冒烟用 PowerShell `SetForegroundWindow` + `SendKeys`。
- **自动保存**：`lib/autosave.ts` 的 `AutoSaveScheduler({ delayMs, save })` 按标签防抖（1.5s）、同一标签串行；保存前拍内容快照，完成时 `cur.content === content` 才清脏标志，保存期间又有新输入则完成后重新防抖；失败/取消保留待保存内容但不自动重试，等下次编辑或手动 flush。开关存 localStorage `elitor.autosave`（默认开启，`!== '0'`），时长存 `elitor.autosave.delay`（档位 800/1500/3000/5000ms，经 `lib/settings.ts` 校验），统一在**设置页**修改（`SettingsDialog`，菜单 文件 → 设置… / `Ctrl+,` / 工具栏齿轮）；改时长调 `AutoSaveScheduler.setDelay()`，已排队内容按新时长重新计时。菜单里**不再有**「自动保存」勾选项与 `menu:autosaveChecked` IPC。**只对 `tab.path !== null` 的标签 schedule**（`handleValueChange` 里条件调度），未命名标签不自动保存。`autoSaveTab` 走 `window.elitor.saveFile(path, content)` 静默保存（不刷最近文件/不弹提示），成功后更新 `lastAutoSaveAt`；**落盘前先 `checkDiskConflict`**（见外部修改检测），外部改动在轮询间隔内也能拦下，不静默覆盖。StatusBar 仅在 `active.path` 有值时显示「已自动保存 HH:mm:ss」。`removeTab` 调 `cancel(id)`，手动保存当前内容时 `cancel(tabId)`。blur/visibility hidden 先 flushValue 再 `flushAll()`；关窗流程见「关闭 vs 退出」。
- 主进程 `file:open` 支持多选（`multiSelections`），返回 `FileResult[] | null`，读取失败的单个文件跳过；渲染进程逐个开成标签。
- **目录（大纲）面板**（仅 `wysiwyg`）：目录内容**来自渲染后的 DOM 里的 `h1…h6`，不解析 Markdown 源码**（`lib/outline.ts`），所以与正文天然一一对应、点击绝不错位。几个硬约束：
  1. Vditor 的内容根是 `vd.vditor.wysiwyg?.element`（wysiwyg 的 `<pre class="vditor-reset">`，它同时就是滚动容器），由 `VditorView` 经 `onContentRoot` 上抛给 `App`。
  2. `onContentRoot` 传进子组件时必须走 ref 镜像，**不能进 `useEffect` 依赖数组**——App 每次按键都重渲染，进了依赖会每次输入 destroy + new Vditor。
  3. 只缓存根元素，**绝不跨重建缓存标题元素**：Vditor 粘贴/撤销重做会整体替换 `innerHTML`，旧引用会变成游离节点。同理，结构签名未变而跳过 `setTree` 时，跳转目标必须从每次重建都刷新的 `elMapRef` 取，不能用渲染树里的 `el`。
  4. `activeKey` 与滚动监听都留在 `OutlinePanel` 内部，**不要提到 `App`**，否则每帧滚动全应用重渲染。反高亮函数 `activeKeyFromScroll` 的「触底 → 高亮最后一项」**必须先判 `maxScroll > 4`**：内容不足一屏时 `scrollHeight - clientHeight` 为 0，少了这个前提就会把「没得滚」误判成「已滚到底」，短文档一打开就高亮最后一项（用户明明在顶部）。已踩，打包版冒烟时才暴露。
  5. 面板 CSS 类名统一 `toc-` 前缀，**禁用 `outline-` 前缀**：`cn()` 里的 tailwind-merge 会把 `outline-item` 与 `outline-item--active` 视作同组 Tailwind `outline-*` 工具类并丢掉前者，样式静默失效（已踩）。
  6. `.app-editor` 是横向 flex，`.app-editor-main` 既是 `.editor-pane{position:absolute}` 的定位上下文、又是 flex column 宿主——不要退回 `display:block`，否则编辑区会失去确定高度而无法滚动。
- **Tailwind Preflight 与 Vditor 列表**：Tailwind 4 的 Preflight 把 `ol/ul` 重置为 `list-style:none`，Vditor 的 reset 只恢复了 `ul`，导致有序列表没有数字。`styles/index.css` 末尾已用 `.vditor-reset ol`（decimal / 嵌套 lower-alpha、lower-roman）恢复，**不要删除或改成全局 `ol` 规则**（会污染应用自身的列表）；该规则对分栏预览的 `.vditor-reset` 同样生效。
- **链接颜色（1.4.1）**：Vditor 的 reset 完全没给 `a` 定过颜色和装饰，正文里的 Markdown 链接和普通文字一模一样。`styles/index.css` 里补了 `.vditor-reset a`（`--color-accent` + 1px 下划线 + `text-underline-offset: 2px`，hover 加深加粗），编辑区/分栏预览共用；导出侧不能依赖主题变量，`src/html-export.ts` 的 `EXPORT_CSS` 里另写了 `.export-content a`（`#0284c7` + 下划线），PDF 导出复用同一份 CSS，所以三处只需维护两份规则。**裸 URL 不会被自动识别成链接**（Lute 不做 GFM autolink），这是渲染层能力，不是样式问题。
- 最近文件 localStorage key：`elitor.recent`（上限 10）；文本扩展名白名单：md/markdown/mdown/mkd/txt/text。
- 主进程 IPC 通道命名：`动词:对象` 小写，如 `doc:save`、`export:pdf`、`menu:command`。

## 6. 坑与注意事项（已踩过，勿重蹈）

1. **Electron 二进制下载卡死** → 必须走 npmmirror（`.npmrc` + `ELECTRON_MIRROR`）。
2. **打包 EPERM: rename temp → out** → 系统/杀软瞬时锁定 staging。已用 `forge.config.js` 的 `tmpdir: false` 根治（直接构建到 out，无 rename）；若再遇到，先删 `out\Elitor-win32-x64` 并确认没有进程占用再打包。
3. **打包版 Vditor 资源缺失** → asar 默认不含 node_modules（`resources\app.asar` 里没有 vditor），代码高亮/图标会失效；必须 `extraResource` 带出 `resources/vditor`，且主进程按 `app.isPackaged` 分流路径。
4. **渲染进程无 Node 全局**（Buffer/process）→ 任何依赖 Node 环境的库（docx 等）必须在主进程跑。
5. **Edit 工具对 App.tsx 反复报 "File has not been read yet"**（明明读过）→ 改用它时改用 PowerShell 按行处理 + UTF8 无 BOM 写回。
6. **Bash 在 Windows 一律报错** → 只用 PowerShell；管道/`&&` 逐段判定，避免复杂重定向。
7. **computer_use_tool 截图超时不可用** → 验证窗口用 Add-Type + EnumWindows 枚举标题；渲染错误看 `ELECTRON_ENABLE_LOGGING` 控制台输出。
8. **CSP 收紧会立刻打断 Vditor**（先拦 connect-src 图标，再拦 script-src 内联脚本）→ 按 §5 的 CSP 原样保留。
9. **electron-packager 目标目录占用（EBUSY/EPERM）** → 三个已知占用源，按概率排序：① **VSCode 打开了 `out\Elitor-win32-x64\resources\app.asar`（或正在索引/预览该目录）会持有文件句柄**，报 `EBUSY: resource busy or locked, unlink '...\app.asar'`，关掉 VSCode 里那个标签页即可（已实测确认，排查时最容易被忽略——进程列表里看不到占用者；可用 Restart Manager 定位到 VSCode 进程）；② 用户正开着旧版 `Elitor.exe`；③ 杀软瞬时扫描。排查先查 `Get-Process -Name Elitor` 和 `out\Elitor-win32-x64` 占用，**不要直接杀用户进程**（有未保存内容风险），必要时提示用户关闭；不想关 VSCode 时可设 `$env:ELITOR_OUT_DIR='out-verify'` 换输出目录（forge.config.js 已支持）。注意：失败的本次打包**已经清空了目标目录其余内容**，旧产物会一并丢失。
10. **App.tsx 欢迎文档模板串尾有杂散 ``` 行会触发 TS 语法错误** → 编辑该文件后必跑 `npm run lint`。
11. **Ubuntu 26.04 自带 npm 9.2 导致 Linux 打包失败** → npm 9 不安装 maker-deb 的 optional dependency `electron-installer-debian`，`npm ls` 显示 `UNMET OPTIONAL DEPENDENCY`；`make:linux` 报找不到该模块。用 npm ≥ 10（本机 10.9.8 在 `~/.local`），`scripts/build-linux.sh` 已加主版本检查。npm ci 后若 `node_modules/electron/dist` 不存在是正常的：Electron 44 改为首次 `require('electron')` 时懒下载，可手动 `node node_modules/electron/install.js` 预处理。
12. **Linux `--no-sandbox` 不能在主进程里晚追加** → `app.commandLine.appendSwitch('no-sandbox')` 在主脚本里执行时 Chromium 已初始化，主窗口能开，但之后新建的 renderer（PDF 导出的隐藏 BrowserWindow）会在 `platform_shared_memory_region_posix` 里 FATAL，PDF 导出报 “Printing failed”。打包版改用 `app.relaunch` 带 `--no-sandbox` 重启；开发模式用 `npm run start:linux`；不要再把 packaged 分支改回 appendSwitch。
13. **启动参数打开文件曾丢失** → 只在 `createWindow` 里注册 `did-finish-load` 补发不够（早于 React 挂载/可能被空白页消耗）。现在改为主进程缓存 + 渲染进程 `renderer:ready` 后再投递；`preload` 的 `file:opened` 缓冲保留作兜底。
14. **分栏图片重写自触发死循环** → `fixImages` 对已经是同一 `file://` URL 的 img 再次 `setAttribute('src', ...)` 会触发监听 `src` 的 MutationObserver，无限循环打满 CPU（图片文档切换分栏即复现）。只有目标 URL 与当前值不同才写入。
15. **`reg query … /ve` 判断「默认值未设置」不可靠** → 值不存在时 reg.exe 仍打印本地化的 `(值未设置)`（中文系统是 GBK 字节，按 UTF-8 读会乱码）且退出码为 0，正则会把乱码当 ProgID，导致「已有默认程序」误判、安装后不关联（已踩）。用 `win-association.ts` 里的 `queryDefaultProgIds`（PowerShell `Get-ItemProperty` 一次性查多个扩展名）判断。
16. **Squirrel 安装事件必须同步处理并立即退出** → `--squirrel-install/updated/uninstall` 在 `app.whenReady` 之前同步写注册表，处理完 `app.quit()`；`--squirrel-firstrun` 不要退出（否则安装完应用不启动）。且整个判断要在 `requestSingleInstanceLock` 之前，安装器事件不参与单实例。
17. **含空格的本地图片路径有两道坎** → ① `![](.\截图 2026.png)` 这种目标带未转义空格的写法，CommonMark 根本不解析（Lute 输出的是纯文本，连 `<img>` 都没有），必须写成 `![](<./图片/截图 2026.png>)` 或把空格换成 `%20`；② 即便成了链接，Lute 输出给 DOM 的 `src` 是百分号编码的（`./%E5%9B%BE%E7%89%87/...%202026.png`），`resolveLocalPath` 不做 `decodePathEscapes` 就会 `path.resolve` 出带字面 `%XX` 的路径、图片照样裂。两者叠加的表现就是"改了 `<>` 还是不显示"。
18. **静态导出必须等异步渲染落地** → `Vditor.preview()` 返回的 promise 实测约 **20ms** 就 resolve，而三样东西都还在异步加载：mermaid（3.5MB 脚本，首次整篇约 3.7s）、KaTeX（`katex.min.js`）、highlight.js。早一刻取 `innerHTML`，PDF / HTML 里就只剩代码块原文、原始 TeX、无色代码。`renderMarkdownToHtml` 用 `waitForRender` 轮询 `pendingRender`，8000ms 兜底，三种判据各不相同：
    - mermaid：`.language-mermaid[data-processed="true"]`（**语法错误时也会带**，能兜住失败情形）；
    - KaTeX：`.language-math[data-math]`——Vditor 只把 innerHTML 换成公式并写 `data-math`，**不移除** `language-math` class，所以不能靠 class 判断；
    - 高亮：代码块被加 `hljs` class。**Vditor 对预览区只高亮前 6 个代码块**（`index.js` 里 `index > 5` 直接 return），所以只检查前 6 个，否则第 7 个起会让每次导出白等到超时。

    新增其他图表语言（graphviz/plantuml/markmap/echarts…）时要补各自判据并加进 `CHART_LANGS`（它们**不设** `data-processed`，也不能被当成待高亮的代码块）。

    **别再盲目扩大等待范围**：实测这套 Vditor 4 构建里，`echarts` 与 `markmap` 块永远不置 `data-processed`（`echarts` 在游离/挂载 DOM 里都停在源码状态，`markmap` 连 `data-processed` 都没有），`graphviz` 会置位但不出图（wasm 渲染失败）。把它们纳入等待只会让每次导出白等 8s，所以只等 `mermaid`。超时时 `waitForRender` 返回 `true`，`renderMarkdownToHtml` 据此返回 `{ html, incomplete }`，App 在提示条里写明"部分图表/公式未渲染完成"——不许静默导出半成品。
19. **导出 HTML 的图片/字体必须内联** → 导出物是单文件，`file://` 绝对路径换台机器就裂，所以正文里的本地图片逐个读成 data URL；KaTeX 的字体在 `dist/js/katex/fonts/` 下、CSS 里是相对 `url(fonts/…)`，只保留并内联 woff2（woff/ttf 会让体积翻倍，现代浏览器都支持 woff2）。这份逻辑在 `src/html-export.ts`，与 Electron 无关，可直接用 node/electron 脚本单测。实测量级：含 1 图 + 2 公式的文档 468KB（20 个 woff2 占大头），纯文字 49KB。
20. **PDF 打印页要落盘再 `loadFile`** → 曾把整篇 HTML 塞进 `data:text/html` URL，含 base64 内嵌图片的文档能把 URL 撑到几十 MB，连续创建这种隐藏窗口时 renderer 崩过一次（crashpad 断连）。现在写 `app.getPath('temp')/elitor-print-<ts>.html` 再 `loadFile`，`finally` 里 `win.destroy()` 之后 `fs.unlink`（Windows 上删不掉也不影响导出，系统临时目录会清）。实测 A4 打印 84KB PDF，`loadFile` 约 300ms。

## 7. 验证方法（交付前必做）

- **单元测试（改纯逻辑必跑）**：`npm test`（vitest，119 例，约 3–30s）。覆盖 `lib/paths.ts` 的两平台分支、`lib/markdown.ts` 的 `fixImages` / `restoreLocalImageSrcs` / 三个完成判据 / `waitForRender`、`src/html-export.ts` 的全部导出函数、`lib/documents.ts` 的标签模型与路径查重、`lib/search.ts` 的匹配/替换语义、`lib/autosave.ts` 的调度器（假定时器并发/失败/flush/setDelay）、`lib/settings.ts` 的读取与容错、`lib/external.ts` 的指纹判定、`lib/session.ts` 的会话校验与构建、`lib/update.ts` 的版本比较。**只收不依赖 Electron 的纯逻辑**：真实 Vditor 出图、PDF 打印、导出物渲染效果仍在下面的 CDP 冒烟里验证，不要在单测里造 DOM 假渲染冒充验证。新增纯函数请随手补用例；改 `pendingRender` 的判据必须同步改 `test/markdown.test.ts`（那是防 Vditor 升级悄悄失效的唯一护栏）。Windows 注意：在 Git Bash 里 cwd 为小写盘符（`d:\...`）时跑 vitest 会因盘符大小写产生双模块实例而报 `failed to find the runner`，用 PowerShell `Set-Location 'D:\...'`（盘符大写）即可，测试本身无问题。
- **开发模式冒烟**：Windows `npm start`；Linux `npm run start:linux`（带 `ELECTRON_ENABLE_LOGGING=1`）→ 确认标题为 `未命名.md — Elitor`（说明 React 挂载+document.title 生效）→ 控制台无未处理异常。Linux 首次启动 Vite 会做依赖优化并整页 reload，启动参数里的文件可能被 reset，等页面稳定后用第二个实例 `node_modules/electron/dist/electron --no-sandbox . <file:// URI>` 验证打开即可。
- **未保存守卫回归（每次改 App/main 守卫都要跑）**：CDP 里向 `.vditor-reset[contenteditable="true"]` 插入文本 → 标题变为 `● 未命名.md — Elitor` → 用 `PostMessage(WM_CLOSE)` 关窗 → **窗口不能消失**，页内出现「未保存的更改」→ 点「不保存」才关闭。三选项都要测；**插入文本后不等 200ms 立刻关标签/关窗也必须弹窗且保存/不丢内容**（测 `flushValue`）；多脏标签关窗要逐个弹窗：第一个点不保存 → 出现第二个 → 点取消后窗口保留且两标签仍脏；`Ctrl+W` 关脏标签同样弹守卫。
- **多标签 / 搜索替换 / 自动保存冒烟**：
  - 多标签：第二个实例 `electron . file1.md` / `file2.md` 依次启动 → 两个标签，标题跟随活动标签；切标签正文/目录/视图/滚动位置正确；`Ctrl+W` 关标签后活动标签取右邻否则左邻；关闭最后一个标签自动补一个欢迎标签。
  - 搜索：用 PowerShell `SetForegroundWindow` + `SendKeys '^f'`/`'^h'`（CDP `Input.dispatchKeyEvent` 对菜单 accelerator 不稳）打开面板；查询后检查计数与高亮：wysiwyg 看 `CSS.highlights.get('elitor-search-all').size`、源码看 `.cm-elitor-search-match/.cm-elitor-search-current`、分栏看 `textarea.vditor-sv` 选区；替换后核对 DOM 文本 + Markdown 落盘（自动保存/手动保存）+ 焦点回到查找框；非法正则显示「表达式错误」；`Esc` 关闭后高亮清理。
  - 自动保存：打开有路径文件 → 输入后 2s 内磁盘文件更新、标签脏点消失、状态栏出现「已自动保存」；未命名标签输入后等 2s 仍保持脏且无自动保存；输入后立刻 WM_CLOSE → 自动保存 pending 被冲刷、窗口直接关闭且磁盘内容完整。
  - 外部修改检测：打开有路径文件 → PowerShell 直接改写/追加同一路径 → 干净标签 2s 内正文更新、脏点消失；用 CDP `Input.insertText` 造脏后再改写磁盘 → 弹「文件已在磁盘上更改」，`保留我的更改` 后本地与磁盘都不变且 3s 内不再弹，`重新加载` 后正文为磁盘版本、旧内容没有被卸载 flush 回灌；外部改动抢在 1.5s 自动保存前时，磁盘必须保留外部版本（自动保存被拦下）。**注意**：窗口被遮挡/最小化时 `visibilityState` 为 `hidden`，轮询会跳过——冒烟前先 PowerShell `ShowWindow(hwnd,9)` + `SetForegroundWindow` 把窗口切到前台，否则只会看到「没有反应」。
- **会话恢复 / 崩溃草稿冒烟**：开两个文件 → 其中一个切源码视图、新建未命名标签输入内容 → 等 2s 看 `%APPDATA%\Elitor\session.json`（第二项应为 `view:"source"`，未命名项带 `draft`）→ 强杀 electron 主进程重启：三标签按序恢复、A 仍是源码视图、未命名标签脏且草稿完整 → 改窗口大小（Win32 `MoveWindow`）后关窗重启，尺寸/位置按上次恢复（`window-state.json`）→ 再制造脏标签、WM_CLOSE 后在守卫里点「不保存」→ 重启只恢复文件标签，`session.json` 中不再有 `draft`。
- **检查更新冒烟**：设置 → 更新 → 检查更新，应显示「已是最新版本」或「发现新版本」；观察 `localStorage['elitor.update.lastCheck']` 在启动 4s 后被写入；开发模式下点「下载并自动安装」必须返回「开发模式下不执行自动更新」，不能假装成功。自动安装只能在本机用 Squirrel 安装版验证，且对应 release 必须已上传 `RELEASES` + `*.nupkg`。
- **打包版冒烟**：用 `ELITOR_OUT_DIR=out-verify npm run package`（避免占用 out/）启动 `out-verify/Elitor-win32-x64/Elitor.exe <file> --remote-debugging-port=9223` → 查标题、启动文件、第二实例多标签、搜索面板、自动保存落盘、无错误退出 → 结束进程 → 运行 `scripts/build-win.ps1` 产出 `release/Elitor-win32-x64.zip` + `release/ElitorSetup.exe`。
- **Windows 安装版/文件关联冒烟（已跑通）**：`ElitorSetup.exe --silent` → 确认 `%LOCALAPPDATA%\Elitor\app-1.1.0\Elitor.exe` 存在 → 桌面 `Elitor.lnk` 目标为 `%LOCALAPPDATA%\Elitor\Elitor.exe`，开始菜单 `Programs\Elitor\` 下有 `Elitor.lnk` 与 `卸载 Elitor.lnk` → `HKCU\...\Uninstall\Elitor` 的 DisplayName/UninstallString 正确（winget list 能看到）→ `reg query HKCU\Software\Classes\.md /ve` 得到 `Elitor.Markdown`、`shell\open\command` 指向安装版 exe → 传 `.md` 路径启动，标题应为 `<file>.md — Elitor`，且 `app-1.1.0\userData` **不存在**（数据在 `%APPDATA%\Elitor`）→ `Update.exe --uninstall --silent` 后关联/桌面与开始菜单快捷方式/卸载项/程序目录清空（可能残留 `Update.exe` 空壳，手动删）。测完务必清理注册表测试痕迹，避免污染用户默认关联。
- **Linux 打包/deb 冒烟（Ubuntu 26.04 已跑通）**：`npm run make:linux` → `dpkg-deb -I/-c release/elitor_*.deb` 检查 `Depends`、`chrome-sandbox` 为 `-rwsr-xr-x root/root`、`/usr/bin/elitor -> ../lib/elitor/Elitor`；`dpkg-deb --fsys-tarfile ... | tar -xO ./usr/share/applications/elitor.desktop` 检查 `Exec=elitor %U` 与 `MimeType=text/markdown;` → `desktop-file-validate` → `dpkg-deb -x` 到临时目录运行 `usr/lib/elitor/Elitor <file:// URI>`（沙箱不可用时自动重启，验证启动文件、PDF/Word 导出/导入）→ 最后用 `sudo apt install` 做安装版文件关联与卸载冒烟。
- **截图/窗口枚举**：Add-Type + EnumWindows（`computer_use_tool` 截图在本机超时不可用）。
- **CDP 用法**：Windows `npm start -- -- --remote-debugging-port=9222`（注意两个 `--`，Forge 8 需要第二层分隔符）；Linux `npm run start:linux -- --remote-debugging-port=9222`，再 `fetch('http://127.0.0.1:9222/json')` 取 `webSocketDebuggerUrl`。主进程调试可用 `--inspect=9230`（Forge 参数同样透传）。
- **mac 验证**：必须在 Apple Silicon 真机完成 dmg 安装、Finder 打开、`Cmd+Q`/`Cmd+W` 冒烟；Windows/Linux 上不能交叉打包验证。Linux 已完成开发、打包、deb 解包运行冒烟，安装版待 sudo 验证。
- **交付**：zip/dmg/deb + README；交付说明写清验证方式与已知边界。

## 8. 产物与交付位置

- 开发产物：`.vite/`（构建中间产物，勿手改）。
- 打包产物：`out/Elitor-<platform>-<arch>/`（文件夹）、`out/make/{zip,deb,squirrel.windows}/...` 或 `out/make/*.dmg`。
- 交付物：`release/Elitor-win32-x64.zip`、`release/ElitorSetup.exe`、`release/Elitor-macOS-arm64.dmg`、`release/elitor_<ver>_amd64.deb`。
- 文档：`README.md`（用户可见，改架构必须同步更新）、本文件 `CLAUDE.md`。

## 9. 已知边界（对用户如实说明）

- 应用未签名 → Windows SmartScreen、macOS Gatekeeper 提示属正常。macOS 首次启动可能提示「已损坏」，需 `xattr -dr com.apple.quarantine /Applications/Elitor.app`；必要时才考虑 ad-hoc 签名。
- Windows 安装版基于 Squirrel，按用户安装到 `%LOCALAPPDATA%\Elitor`（不写 Program Files、不需要管理员）；安装后创建桌面快捷方式、开始菜单「Elitor / 卸载 Elitor」，并在「设置 → 应用」（控制面板）注册卸载项。卸载后可能残留 3–4MB 的 `Update.exe` 空壳目录，可手动删除。Win10+ 的默认应用受 UserChoice 保护，程序只能注册「打开方式」并在系统无默认时接管，不能静默改掉用户已选的默认程序。
- macOS 包仅 arm64（M 系列），Intel Mac 无法运行；Electron 44 的最低 macOS 版本以官方 release notes 为准，文档里不要写死。
- Linux：安装版 deb 的 `chrome-sandbox` 为 root:root + 4755，默认启用沙箱；绿色解压版沙箱不可用时自动带 `--no-sandbox` 重启一次；开发模式请用 `npm run start:linux`；PDF 中文需 `fonts-noto-cjk`。构建需要 npm ≥ 10 + `dpkg`/`fakeroot`。
- Word 导出是自写解析器，覆盖常用语法（标题/表格/代码块/引用/列表/行内样式），极端复杂文档建议用**分栏**视图核对；docx 里字体仍写 `Segoe UI / Microsoft YaHei / Consolas`，跨平台由 Word 替换。
- 字体渲染依赖系统字体。
- 搜索替换 v1 边界：所见即所得视图只在单个文本节点内匹配（跨加粗/链接等格式边界不命中），且不搜索只读代码块预览（代码块请在源码/分栏视图搜）；替换为字面文本，正则模式不支持 `$1` 捕获组替换；分栏视图只能高亮/选中当前匹配，无法给全部匹配同时上色。搜索面板在切换标签时自动关闭。
- 自动保存只对已有真实路径的文档生效，未命名标签（含刚导入的 Word）仍需手动保存；防抖默认 1.5s，可在设置页改为 0.8/1.5/3/5 秒；保存失败时保留未保存状态并在下次编辑/手动保存/关窗冲刷时重试，不会无限自动重试。
- 外部修改检测：文件被删除/改名时 `file:stat` 返回 null，目前直接忽略（标签保持原内容，保存会重建文件），不提示；没有自动合并，冲突只能「保留」或「重新加载」二选一；窗口被遮挡/最小化时不轮询，回前台才补查；只比较 mtime+size，不算内容哈希（同大小同时间戳的边缘情况会漏判）。
- 会话恢复只恢复标签、视图、活动标签与窗口位置/大小，不恢复光标与滚动位置；草稿在标签变化后 1s 写一次，崩溃前最后一秒的输入可能没有进草稿；恢复出的脏标签不会自动保存（等用户编辑或手动保存），以免拿旧草稿覆盖磁盘上的新版本。
- 更新：自动安装只对 Squirrel 安装版生效，且 release 必须有 `RELEASES` + `*.nupkg`；只有 zip 时更新服务器会回答「没有可用版本」。程序未签名，安装包仍会触发 SmartScreen；macOS 无签名不能自动更新。GitHub API 未认证限额 60 次/小时，24h 一次的检查足够。
- 切换标签后撤销历史与光标位置会重置（内容与滚动位置保留）；这是为避免多实例 Vditor 常驻内存的取舍，后续如需保留需改为隐藏挂载并处理尺寸/定时器问题。
- 目录只在所见即所得视图可用（源码、分栏下工具栏按钮置灰，菜单触发会提示）；目录来自渲染后的 DOM，编辑器初始化完成前会短暂显示空态。
- 最近文件存的是绝对路径，不跨平台通用（各平台各自记录）。
- `.deb` 的 `maintainer` / `homepage` 已填为 `Lattce-Z <Lattce-Z@users.noreply.github.com>` 与仓库地址；变更时同步 `forge.config.js`。
