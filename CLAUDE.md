# CLAUDE.md — Elitor 项目速读（面向 AI 的跨会话上下文）

> 给 AI 助手看：读本项目前先读此文件。所有信息均来自实际构建/调试/打包/验证过程，可信。
> 用户语言：简体中文。用户画像：编程任务要附完整工程化指导（命名规范 + 编译运行指令）。

## 1. 项目是什么

本地桌面 Markdown 编辑器，Electron 应用，跨平台：**Windows x64（绿色 zip）/ macOS arm64（dmg）/ Ubuntu x64（deb）**。**软件名与代码仓库目录名统一为 Elitor**（对外名称、文件/产物名一律 Elitor）。

功能：四种视图（预览/源码/所见即所得/源码+预览同步滚动）、导出 PDF、导出 Word、导入 Word、表格/图片一键插入、目录（大纲）侧边栏（所见即所得/预览视图，可折叠、点击跳转、滚动反高亮）、现代化 UI、拖文件到程序图标打开、未保存守卫。原始需求见根目录 `reqiute.md`（未修改，勿动）。

数据目录：Windows 便携（exe 旁 `userData/`）；macOS `~/Library/Application Support/Elitor`；Linux `~/.config/Elitor`。

## 2. 技术栈与关键事实

- Electron Forge 8 + Vite 8（plugin-vite 三目标构建）+ React 19 + TypeScript + Tailwind 4（CSS-first @theme）+ Radix UI + lucide-react。
- **Electron 版本底线 ≥ 44.7.2**：44.7.0/44.7.1 在 Windows 上存在“原生对话框（保存/打开）打开后鼠标指针消失”的 Chromium 回归，44.7.2 起修复（electron/electron#54878）。`package.json` 的 `electron` 已锁 `^44.7.2`，不要降级。
- 编辑器：Vditor 4（wysiwyg / sv 分栏 / preview）+ CodeMirror 6（源码视图）。
- Word 导出：docx 9（自写 Markdown→docx 行扫描解析）；Word 导入：mammoth + turndown。
- **打包目标**：`maker-zip`（win32 绿色包）、`maker-dmg`（darwin arm64）、`maker-deb`（linux x64）。**不能交叉打包**：dmg 只能在 macOS 构建，deb 只能在 Linux 构建。
- **环境**：Windows 主开发机（Windows 11 / Node 22 / npm 10 验证）；Linux 验证机为 Ubuntu 26.04 x64（Node 22.22.1 / npm 10.9.8 / Wayland + XWayland，已跑通开发、打包、deb 解包运行）。mac 需真机构建验证。仓库内 Windows 命令按 PowerShell 写，Linux 用 bash/zsh；交付脚本双份提供。npm registry 已是 npmmirror。
- **npm 版本下限 10**：Ubuntu 26.04 自带 npm 9.2 会跳过 `@electron-forge/maker-deb` 的 optional dependency `electron-installer-debian`，`make:linux` 直接失败。本机已把 npm 10.9.8 装在 `~/.local` 并加入 `~/.zshrc` PATH；`scripts/build-linux.sh` 有版本检查。
- Electron 二进制下载必须走镜像：项目根 `.npmrc` 已有 `electron_mirror=https://npmmirror.com/mirrors/electron/`；`npm start/package/make` 前需设 `$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'`。

## 3. 目录结构（开发者）

```
Elitor/
├─ src/
│  ├─ main.ts                 # 主进程：窗口、中文菜单、全部 IPC、PDF 导出、绿色便携、单实例、argv 拖文件打开
│  ├─ word-export.ts          # 主进程：Markdown→docx（docx 依赖 Node Buffer，禁止放渲染进程）
│  ├─ preload.ts              # contextBridge 暴露 window.elitor（含 vditorCdn、path 工具、webUtils.getPathForFile）
│  └─ renderer/
│     ├─ index.html           # 渲染入口（CSP 已定稿，见 §5）
│     └─ src/
│        ├─ App.tsx           # 应用骨架：视图状态、文件生命周期、菜单命令分发（menu:command）、目录开关
│        ├─ components/       # Toolbar / StatusBar / VditorView / SourceView / PreviewView / OutlinePanel / ui/
│        ├─ lib/markdown.ts   # 渲染 HTML、Word 导入、图片路径重写（不再含 docx 导出）
│        ├─ lib/paths.ts      # 跨平台路径解析：相对/绝对/file://，Windows 与 POSIX 分支
│        ├─ lib/platform.ts   # 平台判定 + 快捷键文案（Ctrl / ⌘）
│        ├─ lib/outline.ts    # 目录：从渲染 DOM 生成大纲树 + 跳转 / 滚动定位
│        ├─ lib/elitor.d.ts   # window.elitor 类型声明（改 preload 时必须同步）
│        └─ styles/index.css  # Tailwind4 + Vditor 样式覆写
├─ assets/                    # 应用图标：icon.png（2048 源图）+ icon.ico + icon.icns
├─ scripts/generate-icon.py   # 生成上面三个图标（Python + Pillow ≥ 9.4）
├─ scripts/build-win.ps1      # Windows 打包 → release/Elitor-win32-x64.zip
├─ scripts/build-mac.sh       # macOS arm64 打包 → release/Elitor-macOS-arm64.dmg
├─ scripts/build-linux.sh     # Linux x64 打包 → release/elitor_<ver>_amd64.deb
├─ forge.config.js            # 打包配置：asar、extraResource(vditor, assets)、icon、tmpdir:false、三平台 makers
├─ vite.{main,preload,renderer}.config.ts  # 两个都是空 defineConfig（产物名交给 Forge 插件）
├─ tsconfig.json / .npmrc / .gitignore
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
npm run make:win   # Windows → out/make/zip/win32/x64/*.zip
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
- **图片策略**：上传/粘贴一律转 base64 内嵌（单文件便携）；预览与 PDF 导出时把相对/Windows 绝对路径重写为 `file://`（`fixImages` + 按文档目录算 linkBase）。**wysiwyg 模式下**手写/链接填入的本地图片路径（相对或 Windows 绝对）由 `VditorView` 的 MutationObserver 经主进程 IPC `image:read`（白名单扩展名 + 20MB 上限校验）读成 base64 自动内嵌——`fixImages` 只改预览 DOM 不污染源码，而 wysiwyg 的 DOM2Md 会把 data URL 写回 Markdown，二者共同保证"本地路径图片最终也能显示且源文件可移植"。**`fixImages` 必须跳过相同值**：sv 模式的 MutationObserver 监听 `src`，重复 `setAttribute('src', 同一个 URL)` 会再次触发自身，渲染进程无限循环 100% CPU（已实测，图片文档切分栏即复现）。
- **Vditor 4 upload.handler 铁律（已踩）**：`handler(files)` 返回**字符串会被当作错误信息直接 tip.show 显示**（整串 JSON 连同超长 base64 会以"乱码"形式浮在编辑器上方），且 handler 路径下 Vditor **不会插入任何内容**；正确写法是 handler 内 `vd.insertMD('![alt](url)')` 自行插入，成功返回 `null`、失败返回错误字符串。Vditor 的 d.ts 把 handler 返回类型声明为 `Promise<string> | Promise<null>`，实现返回 `Promise<string | null>` 时需 `as unknown as` 桥接（tsc 联合类型不认 Promise<string|null>）。
- **PDF 导出两个坑（已踩）**：① `readVditorCss()` 必须含打包版候选 `process.resourcesPath/vditor/dist/index.css`——asar 里没有 node_modules，旧候选全 miss 时 CSS 为空，`.vditor-copy { display:none }` 不生效，Vditor 给代码块插的复制按钮容器（含 `<textarea>`）会以"空白输入框+缩放手柄"出现在 PDF 里；② `exportPdf` 拼 HTML 前用 `/ <div class="vditor-copy"[^>]*>[\s\S]*?<\/div> /g` 移除复制按钮，双保险。开发版靠 node_modules 候选正常，打包版必炸，冒烟必须测打包版。
- **绿色便携（仅 Windows）**：主进程在 `app.isPackaged && process.platform === 'win32'` 时把 userData/crashDumps/logs 重定向到 exe 旁 `userData/`；macOS/Linux 使用系统标准目录（`.app` 包内只读且会破坏签名，`/opt` 普通用户无写权限）。单实例锁 + argv 解析（拖 .md/.txt 到图标或命令行传参打开）；窗口内拖放打开时要把 Vditor 编辑器区域内的拖放留给编辑器。
- **跨平台路径（渲染进程严禁拼分隔符）**：相对/绝对/`file://` 统一由 `lib/paths.ts` 的 `resolveLocalPath` 处理，底层调用 preload 暴露的 `path.resolve` / `pathToFileURL` / `path.fileURLToPath` / `path.isAbsolute`。POSIX 绝对路径必须原样使用，不能拼到 `baseDir` 下；Windows 写的相对路径 `assets\a.png` 在 Linux 上也要能解析。主进程的 `word-export.ts` 同样用 `fileURLToPath` + `path.isAbsolute` 分支。Vditor 的 CDN 前缀必须用 `pathToFileURL(vditorBase).href`，不要手拼 `'file://' + encodeURI(...)`。
- **macOS 打开文件**：Finder「打开方式」/拖到 Dock 通过 `app.on('open-file')` 到达，**不走 argv**；该事件可能在 `ready` 之前触发，因此主进程在 `requestSingleInstanceLock` 分支内、`whenReady` 之前同步注册，未就绪时先存 `pendingOpenPath`；React 注册好 `onFileOpened` 后经 `renderer:ready` 触发补发。preload 仍缓冲 `file:opened` 作为兜底。
- **关闭 vs 退出**：`before-quit` 置 `quitRequested`，窗口 `close` 拦截时发 `confirm-close` 载荷 `{ reason: 'quit' | 'close' }` 并重置该标记；渲染进程分别调 `window.elitor.quit()` / `closeWindow()`。macOS 上 `Cmd+W` 只关窗、`Cmd+Q` 才退出；`window-all-closed` 在 darwin 不退出；`createWindow` 开头重置 `allowClose/isDirty/quitRequested`，`closed` 里清空 `mainWindow`（`activate` 靠它重建）。
- **未保存守卫（曾整体失效，勿回退）**：`onConfirmClose` 在空依赖 `useEffect` 里注册，**必须用 `modifiedRef` 读最新值**，并把 `pendingRef` 设为 `'quit' | 'close'`，否则关闭有改动的窗口会直接退出且不提示（曾出现过的 P0）。外部打开（`onFileOpened`、窗口拖放）必须走 `openPathGuarded`，不能直接 `openPath`。
- **Linux 沙箱（已踩，勿回退成 appendSwitch）**：`chrome-sandbox` 非 root/无 SUID，或 `/proc/sys/kernel/apparmor_restrict_unprivileged_userns=1`、`unprivileged_userns_clone=0` 时：
  - **打包版**（`app.isPackaged`）在 `whenReady` 里用 `app.relaunch({ args: process.argv.slice(1).concat('--no-sandbox') })` + `app.exit(0)` 带参数重启一次，保留启动文件/调试端口；已带 `--no-sandbox` 时直接返回。
  - **开发模式**无法自我重启（会带走 Forge/Vite），必须用 `npm run start:linux`；普通 `npm start` 仍会 `appendSwitch` 兜底，但 Linux 上晚追加的 `--no-sandbox` 会让之后新建的 renderer（PDF 导出的隐藏 BrowserWindow）在共享内存初始化时崩溃，表现为 PDF 导出 “Printing failed” + renderer 崩溃。**禁止**再把 packaged 路径改回 appendSwitch。
  - 安装版 deb 的 `chrome-sandbox` 由 electron-installer-debian 设为 root:root 4755，正常启用沙箱，不触发回退。
  - `ELITOR_FORCE_SANDBOX=1` / `ELITOR_FORCE_NO_SANDBOX=1` 可覆盖。
- **Linux .deb 打包元数据**：`maker-deb.options.bin` 必须是 `'Elitor'`（与 packager 产物大小写一致，Linux 大小写敏感）；MIME 选项是单数 `mimeType`（写成 `mimeTypes` 被静默忽略，`.desktop` 不会有 `MimeType=`）；桌面项 `Exec=elitor %U`，主进程 argv 必须先 `fileURLToPath` 再 `statSync`。
- **启动参数打开文件**：`whenReady` 时缓存 argv 文件；React 的 `onFileOpened` 注册完成后调用 `window.elitor.rendererReady()`（IPC `renderer:ready`），主进程再 `flushPendingOpenPath`。不要再只依赖 `createWindow` 里的 `did-finish-load`（早于 React 挂载会丢事件，Linux 打包版已实测）。
- **macOS 菜单**：模板首项必须是 `{ role: 'appMenu' }`（提供 About/Hide/`Cmd+Q`），末尾 `{ role: 'windowMenu' }`（`Cmd+M` 等），文件菜单用 `{ role: 'close' }` 提供 `Cmd+W`；`Alt+F4` 退出只保留在非 darwin。零窗口时菜单命令经 `ensureMainWindow()` + 队列发送，否则点「新建」无反应。
- **未保存守卫**：渲染进程改文档 → `doc:modified` 上报 isDirty → 窗口 close 时 preventDefault + 确认对话框（保存/不保存/取消），与新建/打开/导入/退出联动。
- **视图枚举**：`'preview'|'source'|'wysiwyg'|'split'`；编辑器用 `key={`${view}-${docId}`}` 强制重挂载。`docId` 只在新建/打开/导入时自增，**禁止改回 `file.path`**：首次保存未命名文档会把 path 从 null 改成真实路径，导致保存时重建 Vditor、光标和撤销历史丢失（编辑代码块时最明显）。
- **目录（大纲）面板**（仅 `wysiwyg`/`preview`）：目录内容**来自渲染后的 DOM 里的 `h1…h6`，不解析 Markdown 源码**（`lib/outline.ts`），所以与正文天然一一对应、点击绝不错位。几个硬约束：
  1. Vditor 的内容根是 `vd.vditor.wysiwyg?.element`（wysiwyg 的 `<pre class="vditor-reset">`，它同时就是滚动容器）；预览视图是 `.preview-pane`。两者都由 `VditorView` / `PreviewView` 经 `onContentRoot` 上抛给 `App`。
  2. `onContentRoot` 传进子组件时必须走 ref 镜像，**不能进 `useEffect` 依赖数组**——App 每次按键都重渲染，进了依赖会每次输入 destroy + new Vditor。
  3. 只缓存根元素，**绝不跨重建缓存标题元素**：Vditor 粘贴/撤销重做会整体替换 `innerHTML`，旧引用会变成游离节点。同理，结构签名未变而跳过 `setTree` 时，跳转目标必须从每次重建都刷新的 `elMapRef` 取，不能用渲染树里的 `el`。
  4. `activeKey` 与滚动监听都留在 `OutlinePanel` 内部，**不要提到 `App`**，否则每帧滚动全应用重渲染。反高亮函数 `activeKeyFromScroll` 的「触底 → 高亮最后一项」**必须先判 `maxScroll > 4`**：内容不足一屏时 `scrollHeight - clientHeight` 为 0，少了这个前提就会把「没得滚」误判成「已滚到底」，短文档一打开就高亮最后一项（用户明明在顶部）。已踩，打包版冒烟时才暴露。
  5. 面板 CSS 类名统一 `toc-` 前缀，**禁用 `outline-` 前缀**：`cn()` 里的 tailwind-merge 会把 `outline-item` 与 `outline-item--active` 视作同组 Tailwind `outline-*` 工具类并丢掉前者，样式静默失效（已踩）。
  6. `.app-editor` 是横向 flex，`.app-editor-main` 既是 `.editor-pane{position:absolute}` 的定位上下文、又是 flex column 宿主——不要退回 `display:block`，否则 `.preview-pane` 会失去确定高度而无法滚动。
- **Tailwind Preflight 与 Vditor 列表**：Tailwind 4 的 Preflight 把 `ol/ul` 重置为 `list-style:none`，Vditor 的 reset 只恢复了 `ul`，导致有序列表没有数字。`styles/index.css` 末尾已用 `.vditor-reset ol`（decimal / 嵌套 lower-alpha、lower-roman）恢复，**不要删除或改成全局 `ol` 规则**（会污染应用自身的列表）。`PreviewView` 根节点同时带 `preview-pane vditor-reset`，因此同一规则对预览视图生效。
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
9. **electron-packager 目标目录占用（EBUSY/EPERM）** → 三个已知占用源，按概率排序：① **VSCode 打开了 `out\Elitor-win32-x64\resources\app.asar`（或正在索引/预览该目录）会持有文件句柄**，报 `EBUSY: resource busy or locked, unlink '...\app.asar'`，关掉 VSCode 里那个标签页即可（已实测确认，排查时最容易被忽略——进程列表里看不到占用者）；② 用户正开着旧版 `Elitor.exe`；③ 杀软瞬时扫描。排查先查 `Get-Process -Name Elitor` 和 `out\Elitor-win32-x64` 占用，**不要直接杀用户进程**（有未保存内容风险），必要时提示用户关闭。注意：失败的本次打包**已经清空了目标目录其余内容**，旧产物会一并丢失。
10. **App.tsx 欢迎文档模板串尾有杂散 ``` 行会触发 TS 语法错误** → 编辑该文件后必跑 `npm run lint`。
11. **Ubuntu 26.04 自带 npm 9.2 导致 Linux 打包失败** → npm 9 不安装 maker-deb 的 optional dependency `electron-installer-debian`，`npm ls` 显示 `UNMET OPTIONAL DEPENDENCY`；`make:linux` 报找不到该模块。用 npm ≥ 10（本机 10.9.8 在 `~/.local`），`scripts/build-linux.sh` 已加主版本检查。npm ci 后若 `node_modules/electron/dist` 不存在是正常的：Electron 44 改为首次 `require('electron')` 时懒下载，可手动 `node node_modules/electron/install.js` 预处理。
12. **Linux `--no-sandbox` 不能在主进程里晚追加** → `app.commandLine.appendSwitch('no-sandbox')` 在主脚本里执行时 Chromium 已初始化，主窗口能开，但之后新建的 renderer（PDF 导出的隐藏 BrowserWindow）会在 `platform_shared_memory_region_posix` 里 FATAL，PDF 导出报 “Printing failed”。打包版改用 `app.relaunch` 带 `--no-sandbox` 重启；开发模式用 `npm run start:linux`；不要再把 packaged 分支改回 appendSwitch。
13. **启动参数打开文件曾丢失** → 只在 `createWindow` 里注册 `did-finish-load` 补发不够（早于 React 挂载/可能被空白页消耗）。现在改为主进程缓存 + 渲染进程 `renderer:ready` 后再投递；`preload` 的 `file:opened` 缓冲保留作兜底。
14. **分栏图片重写自触发死循环** → `fixImages` 对已经是同一 `file://` URL 的 img 再次 `setAttribute('src', ...)` 会触发监听 `src` 的 MutationObserver，无限循环打满 CPU（图片文档切换分栏即复现）。只有目标 URL 与当前值不同才写入。

## 7. 验证方法（交付前必做）

- **开发模式冒烟**：Windows `npm start`；Linux `npm run start:linux`（带 `ELECTRON_ENABLE_LOGGING=1`）→ 确认标题为 `未命名.md — Elitor`（说明 React 挂载+document.title 生效）→ 控制台无未处理异常。Linux 首次启动 Vite 会做依赖优化并整页 reload，启动参数里的文件可能被 reset，等页面稳定后用第二个实例 `node_modules/electron/dist/electron --no-sandbox . <file:// URI>` 验证打开即可。
- **未保存守卫回归（每次改 App/main 守卫都要跑）**：CDP 里向 `.vditor-reset[contenteditable="true"]` 插入文本 → 标题变为 `● 未命名.md — Elitor` → 用 `PostMessage(WM_CLOSE)` 关窗 → **窗口不能消失**，页内出现「未保存的更改」→ 点「不保存」才关闭。三选项都要测；有改动时拖入另一个 `.md` 也必须先弹框。
- **打包版冒烟**：Windows 启动 `out/Elitor-win32-x64/Elitor.exe` → 查窗口标题 + stderr 无错误 → 结束进程 → 运行 `scripts/build-win.ps1` 产出 `release/Elitor-win32-x64.zip`。
- **Linux 打包/deb 冒烟（Ubuntu 26.04 已跑通）**：`npm run make:linux` → `dpkg-deb -I/-c release/elitor_*.deb` 检查 `Depends`、`chrome-sandbox` 为 `-rwsr-xr-x root/root`、`/usr/bin/elitor -> ../lib/elitor/Elitor`；`dpkg-deb --fsys-tarfile ... | tar -xO ./usr/share/applications/elitor.desktop` 检查 `Exec=elitor %U` 与 `MimeType=text/markdown;` → `desktop-file-validate` → `dpkg-deb -x` 到临时目录运行 `usr/lib/elitor/Elitor <file:// URI>`（沙箱不可用时自动重启，验证启动文件、PDF/Word 导出/导入）→ 最后用 `sudo apt install` 做安装版文件关联与卸载冒烟。
- **截图/窗口枚举**：Add-Type + EnumWindows（`computer_use_tool` 截图在本机超时不可用）。
- **CDP 用法**：Windows `npm start -- -- --remote-debugging-port=9222`（注意两个 `--`，Forge 8 需要第二层分隔符）；Linux `npm run start:linux -- --remote-debugging-port=9222`，再 `fetch('http://127.0.0.1:9222/json')` 取 `webSocketDebuggerUrl`。主进程调试可用 `--inspect=9230`（Forge 参数同样透传）。
- **mac 验证**：必须在 Apple Silicon 真机完成 dmg 安装、Finder 打开、`Cmd+Q`/`Cmd+W` 冒烟；Windows/Linux 上不能交叉打包验证。Linux 已完成开发、打包、deb 解包运行冒烟，安装版待 sudo 验证。
- **交付**：zip/dmg/deb + README；交付说明写清验证方式与已知边界。

## 8. 产物与交付位置

- 开发产物：`.vite/`（构建中间产物，勿手改）。
- 打包产物：`out/Elitor-<platform>-<arch>/`（文件夹）、`out/make/{zip,deb}/...` 或 `out/make/*.dmg`。
- 交付物：`release/Elitor-win32-x64.zip`、`release/Elitor-macOS-arm64.dmg`、`release/elitor_<ver>_amd64.deb`。
- 文档：`README.md`（用户可见，改架构必须同步更新）、本文件 `CLAUDE.md`。

## 9. 已知边界（对用户如实说明）

- 应用未签名 → Windows SmartScreen、macOS Gatekeeper 提示属正常。macOS 首次启动可能提示「已损坏」，需 `xattr -dr com.apple.quarantine /Applications/Elitor.app`；必要时才考虑 ad-hoc 签名。
- macOS 包仅 arm64（M 系列），Intel Mac 无法运行；Electron 44 的最低 macOS 版本以官方 release notes 为准，文档里不要写死。
- Linux：安装版 deb 的 `chrome-sandbox` 为 root:root + 4755，默认启用沙箱；绿色解压版沙箱不可用时自动带 `--no-sandbox` 重启一次；开发模式请用 `npm run start:linux`；PDF 中文需 `fonts-noto-cjk`。构建需要 npm ≥ 10 + `dpkg`/`fakeroot`。
- Word 导出是自写解析器，覆盖常用语法（标题/表格/代码块/引用/列表/行内样式），极端复杂文档建议用预览核对；docx 里字体仍写 `Segoe UI / Microsoft YaHei / Consolas`，跨平台由 Word 替换。
- 字体渲染依赖系统字体。
- 目录只在所见即所得 / 预览两个视图可用（源码、分栏下工具栏按钮置灰，菜单触发会提示）；目录来自渲染后的 DOM，编辑器初始化完成前会短暂显示空态。
- 最近文件存的是绝对路径，不跨平台通用（各平台各自记录）。
- `.deb` 的 `maintainer` / `homepage` 已填为 `Lattce-Z <Lattce-Z@users.noreply.github.com>` 与仓库地址；变更时同步 `forge.config.js`。
