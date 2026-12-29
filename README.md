# Elitor —— 本地桌面 Markdown 编辑器（Windows / macOS / Linux）

## 一、这是什么

一个本地运行的桌面 Markdown 编辑器，基于 Electron + Vditor 构建，**完全离线可用**（不依赖任何网络 CDN，所有编辑器资源随包携带）。

### 平台支持

| 平台 | 交付物 | 安装方式 | 数据目录 |
|---|---|---|---|
| Windows x64 | 安装版 `ElitorSetup.exe` | 双击安装（每用户，无需管理员） | `%APPDATA%\Elitor` |
| Windows x64 | 绿色 `Elitor-win32-x64.zip` | 解压即用，无需安装 | exe 旁 `userData/`（便携） |
| macOS arm64 | `.dmg` | 拖入「应用程序」 | `~/Library/Application Support/Elitor` |
| Ubuntu / Debian x64 | `.deb` | `sudo apt install ./elitor_x.y.z_amd64.deb` | `~/.config/Elitor` |

### 功能清单

| 功能 | 说明 |
|---|---|
| 多标签页 | 同时打开多个文件，标签栏切换/关闭/新建（`Ctrl+N` 新建标签、`Ctrl+O` 可多选打开、`Ctrl+W` 关闭当前标签、`Ctrl+Shift+W` 关闭窗口）；每个标签独立记住视图与滚动位置；关闭有未保存更改的标签逐个确认 |
| 搜索替换 | `Ctrl+F` 查找、`Ctrl+H` 替换（macOS 为 `Cmd+F` / `Cmd+Option+F`）；支持区分大小写、全词匹配、正则；源码 / 分栏 / 所见即所得三个视图共用面板。所见即所得 v1 仅匹配单个文本节点内的文本（跨加粗/链接等格式边界不命中，只读代码块预览不参与替换，代码块请在源码/分栏视图搜索）；分栏视图高亮当前匹配并自动滚动 |
| 自动保存 | 默认开启，仅对已有真实路径的文档生效：停止输入约 1.5s 后静默落盘（时长可在设置中改为 0.8/1.5/3/5 秒）；窗口失焦/隐藏/关闭前立即冲刷。未命名文档不自动保存（仍需 `Ctrl+S`） |
| 外部修改检测 | 文件被其他程序改动时自动发现（2s 轮询 + 窗口重新获得焦点立即检查）：干净标签直接重载并在提示条告知；有未保存更改的标签弹出「文件已在磁盘上更改」，可选「保留我的更改」或「重新加载」，多个标签排队逐个处理。保存/自动保存落盘前都会再核对磁盘，绝不用本地版本静默覆盖别人的修改 |
| 统一设置 | 工具栏齿轮、「文件 → 设置…」或 `Ctrl/Cmd+,` 打开：自动保存开关与防抖时长、新文档默认视图、Windows 文件关联、更新、版本与数据目录；更改立即生效并保存在本地 |
| 检查更新 / 自动更新 | 与 GitHub Releases 比对版本（`github.com/Lattce-Z/Elitor`）：设置里手动检查、启动时 24 小时自动查一次；有新版可打开下载页。Windows 安装版（Squirrel）还能在后台下载并重启安装；绿色版/开发模式只提示下载页 |
| 会话恢复 / 崩溃草稿 | 启动时恢复上次打开的标签（含各自视图与活动标签）；窗口位置和大小一并恢复。未保存的内容（含未命名标签）每秒落一份草稿，崩溃/强杀后下次启动会带脏标记恢复并提示；正常退出且在确认框里选过「不保存」的改动不会被重新恢复 |
| 三种视图 | 源码 / 所见即所得（WYSIWYG）/ 源码+预览分栏（双向同步滚动） |
| 导出 PDF / Word / HTML | 工具栏「导出」下拉统一入口（`Ctrl+P` 为 PDF）。PDF 走本地渲染 + A4 打印；Word 解析为 .docx（标题、表格、代码块、引用、列表、行内样式）；HTML 输出**自包含单文件**——样式、本地图片（转 data URL）、公式字体（KaTeX woff2）、代码高亮主题全部内联，换机器或断网也能正常显示 |
| 静态渲染等待 | 导出前会等 mermaid 图表、KaTeX 公式、代码高亮的异步渲染落地再取 HTML，避免 PDF / HTML 里出现代码块原文、原始 TeX 和未着色代码 |
| 导入 Word | 读取 .docx/.docm/.dotx，经 mammoth + turndown 转为 Markdown |
| 表格 / 图片一键插入 | 工具栏一键插入表格；图片支持直接粘贴、拖入、上传（转为 base64 内嵌，单文件便携）；文档里手写的本地图片路径按原样保留，显示时解析为 `file://` 直连，不读字节流 |
| 目录（大纲）侧边栏 | 左侧可收起目录，标题按层级缩进、可展开折叠；点击跳转，正文滚动时自动高亮当前章节。支持所见即所得视图（`Ctrl+Shift+O` 或菜单「视图 → 显示 / 隐藏目录」） |
| 现代化 UI | Tailwind CSS 4 + Radix UI 组件，深浅配色、工具栏、状态栏、最近文件 |
| 拖文件打开 | 将 .md/.txt 文件拖到 exe 图标（或窗口）上即可打开（支持多个文件，各开一个标签）；命令行传参打开 |
| 未保存守卫 | 关闭标签 / 关闭窗口前确认；关闭多脏标签窗口时逐个标签弹窗（保存 / 不保存 / 取消）；输入后立即关窗也会先同步最新内容再判断 |

## 二、安装与使用（最终用户）

### Windows（安装版，推荐）

1. 双击 `ElitorSetup.exe`，按提示安装（**按当前用户安装**，装到 `%LOCALAPPDATA%\Elitor`，不需要管理员权限）。
2. 安装时会自动把 `.md` / `.markdown` / `.mdown` / `.mkd` 注册到「打开方式」；如果系统原本没有默认程序，会直接设为 Elitor。`.txt` / `.text` 只加入「打开方式」候选，不抢记事本的默认。
3. 安装器会创建**桌面快捷方式**和**开始菜单 → Elitor**（内含「Elitor」与「卸载 Elitor」）；双击 `.md` 文件或任一快捷方式即可打开，也可把文件拖到快捷方式/编辑器窗口上。
4. 数据保存在 `%APPDATA%\Elitor`，升级/重装不会丢。卸载方式：Windows「设置 → 应用 → 已安装的应用」里找到 **Elitor** 点卸载，或运行开始菜单里的「卸载 Elitor」；卸载会同时清理文件关联和快捷方式（用户数据保留）。
5. 未签名安装包首次运行可能被 SmartScreen 提示，点「更多信息 → 仍要运行」。
6. 若安装后双击 Markdown 文件仍由其他程序打开，到「设置 → 应用 → 默认应用」把对应扩展名改为 Elitor；也可以在应用内「设置 → 文件关联」重新注册。

### Windows（绿色版）

1. 解压 `Elitor-win32-x64.zip`，双击 `Elitor.exe` 即可运行，**无需安装**。
2. 数据保存在 exe 旁边的 `userData` 文件夹内（请解压到**可写目录**，不要放在 `C:\Program Files`）。
3. 卸载 = 删除整个文件夹，不留系统残留。
4. 把 `.md` 文件拖到 `Elitor.exe` 图标或编辑器窗口即可打开。
5. 需要文件关联时，打开应用内「设置 → 文件关联」点「注册文件关联」即可（绿色版移动文件夹后需重新执行一次）。
6. 首次运行若被 SmartScreen 提示，属正常现象（未签名程序），点「更多信息 → 仍要运行」。

### macOS（Apple Silicon）

1. 打开 `Elitor-macOS-arm64.dmg`，把 Elitor 拖入「应用程序」。
2. 应用未签名，首次启动会被 Gatekeeper 拦截：
   - macOS 14 及以前：在 Finder 里**右键 → 打开**；
   - macOS 15 起：到「系统设置 → 隐私与安全性」，点「仍要打开」；
   - 或直接在终端执行 `xattr -dr com.apple.quarantine /Applications/Elitor.app`。
3. 若提示「已损坏」，同样是未签名 + 隔离属性导致，执行上面的 `xattr` 命令即可。
4. 仅支持 Apple Silicon（M 系列）；Intel Mac 无法运行。

### Ubuntu / Debian

```bash
sudo apt install ./elitor_1.0.0_amd64.deb   # 自动补齐依赖
elitor                                       # 或从应用菜单启动
sudo apt remove elitor                       # 卸载
```

- 双击 `.md` 文件可直接用 Elitor 打开（`.desktop` 已注册 `text/markdown`，也能接收 `%U` 传入的 `file://` 路径）。
- `.deb` 由 electron-installer-debian 打包，`chrome-sandbox` 为 root:root + SUID，默认启用 Chromium 沙箱。
- 绿色解压版若 `chrome-sandbox` 权限不足，打包程序会在启动时自动带 `--no-sandbox` 重启一次并打印警告；
  也可以手动修复（脚本会自动定位安装目录）：
  ```bash
  ELITOR_DIR="$(dirname "$(readlink -f "$(command -v elitor)")")"
  sudo chown root:root "$ELITOR_DIR/chrome-sandbox"
  sudo chmod 4755 "$ELITOR_DIR/chrome-sandbox"
  ```
- 导出 PDF 中文缺字时安装字体：`sudo apt install fonts-noto-cjk`（本机已装）。

## 三、项目结构（开发者）

```
Elitor/
├─ src/
│  ├─ main.ts                        # 主进程：窗口、菜单、文件 IPC、PDF/Word/HTML 导出、绿色便携、单实例
│  ├─ win-association.ts             # 主进程：Windows 文件关联（Squirrel 安装/卸载事件 + HKCU 注册）
│  ├─ word-export.ts                 # 主进程：Markdown -> docx 生成（docx 依赖 Node Buffer，必须在主进程运行）
│  ├─ html-export.ts                 # 主进程：HTML 单文件组装（图片转 data URL、KaTeX 字体与高亮主题内联）
│  ├─ preload.ts                     # 预加载：contextBridge 暴露 window.elitor API
│  └─ renderer/
│     ├─ index.html                  # 渲染入口（含 CSP 定义）
│     └─ src/
│        ├─ main.tsx                 # React 挂载
│        ├─ App.tsx                  # 应用骨架：标签页状态、文件生命周期、搜索/自动保存协调、菜单命令分发
│        ├─ components/
│        │  ├─ Toolbar.tsx           # 顶部工具栏（视图切换、插入、导入导出、目录开关）
│        │  ├─ TabBar.tsx            # 标签栏（切换 / 关闭 / 新建，脏标记与自动滚入可视区）
│        │  ├─ SearchBar.tsx         # 查找替换浮层面板（选项、计数、上一个/下一个、替换/全部替换）
│        │  ├─ StatusBar.tsx         # 状态栏（字数、编码、视图、最近自动保存时间）
│        │  ├─ VditorView.tsx        # Vditor 封装（WYSIWYG / 分栏，搜索适配器注册、滚动记忆、卸载冲刷）
│        │  ├─ SourceView.tsx        # CodeMirror 6 源码视图（含自定义搜索高亮字段）
│        │  ├─ OutlinePanel.tsx      # 目录（大纲）侧边栏
│        │  ├─ SettingsDialog.tsx    # 统一设置页（自动保存、默认视图、文件关联、关于）
│        │  └─ ui/                   # Radix UI 基础组件（button/tooltip/dialog/dropdown-menu）
│        ├─ lib/
│        │  ├─ elitor.d.ts           # window.elitor 类型声明
│        │  ├─ documents.ts          # 多标签纯数据模型（TabDoc、路径查重、关闭后活动标签选择）
│        │  ├─ search.ts             # 搜索匹配纯逻辑（大小写/全词/正则、零宽保护、替换）
│        │  ├─ search-adapters.ts    # 三个视图的搜索替换适配器（DOM Highlight / textarea / CM Decoration）
│        │  ├─ autosave.ts           # 自动保存调度器（按标签防抖、串行、保存期间再输入、flushAll）
│        │  ├─ settings.ts           # 设置项（默认视图、自动保存时长）读取/校验/持久化
│        │  ├─ external.ts           # 外部修改检测纯逻辑（mtime/size 指纹、是否被改动）
│        │  ├─ session.ts            # 会话/崩溃草稿模型与校验（标签、视图、脏标签内容快照）
│        │  ├─ update.ts             # 版本比较、自动检查偏好与 24h 节流
│        │  ├─ markdown.ts           # Markdown 渲染 / Word 导入（mammoth+turndown）/ 图片路径重写
│        │  ├─ paths.ts              # 跨平台路径解析（相对/绝对/file://，Windows 与 POSIX 分支）
│        │  ├─ platform.ts           # 平台判定与快捷键文案（Ctrl / ⌘）
│        │  ├─ outline.ts            # 从渲染 DOM 生成目录树 + 跳转 / 滚动定位
│        │  └─ ui.ts                 # 工具函数
│        └─ styles/index.css         # Tailwind 4 @theme + Vditor 样式覆写 + 标签栏/搜索高亮样式
├─ assets/                           # 应用图标（icon.png 源图 + icon.ico + icon.icns）
├─ scripts/generate-icon.py          # 生成 icon.png / icon.ico / icon.icns（Python + Pillow ≥ 9.4）
├─ scripts/build-{win.ps1,mac.sh,linux.sh}  # 各平台打包脚本
├─ forge.config.js                   # Electron Forge 打包配置（win zip + squirrel / mac dmg / linux deb）
├─ vite.{main,preload,renderer}.config.ts  # Vite 构建配置（产物名由 Forge 插件接管）
├─ vitest.config.mts                 # 单测配置（默认 node 环境，需要 DOM 的文件用 @vitest-environment 切换）
├─ test/                             # 单元测试（paths / markdown / html-export / documents / search / autosave）
├─ tsconfig.json
├─ .npmrc                           # electron 二进制镜像（npmmirror）
└─ reqiute.md                        # 原始需求文档
```

## 四、开发 / 构建命令

环境要求：Node.js ≥ 22.13、npm ≥ 10（npm 9 会跳过 `maker-deb` 的 optional dependency，
导致 Linux 打包失败）；生成图标需要 Python + Pillow ≥ 9.4。Ubuntu 26.04 / Node 22.22.1 /
npm 10.9.8 已跑通，Windows 11 / Node 22 已验证。

```bash
# 0) 重新生成应用图标（可选；产物 assets/icon.png + icon.ico + icon.icns）
python3 scripts/generate-icon.py     # Ubuntu 没有 python 命令；Windows 可用 python

# 1) 安装依赖（electron 二进制走 npmmirror 镜像）
npm install

# 2) 开发模式（热更新，自动拉起应用）
npm start            # Windows / macOS
npm run start:linux  # Linux：显式传 --no-sandbox，PDF 导出才能创建打印 renderer

# 3) 类型检查（tsc --noEmit）
npm run lint

# 4) 单元测试（vitest，node + jsdom 两套环境）
npm test             # 单次跑完
npm run test:watch   # 改动即跑

# 5) 打包（按平台在对应系统上执行）
npm run make:win      # Windows -> out/make/zip/win32/x64/*.zip
                      #            + out/make/squirrel.windows/x64/ElitorSetup.exe
npm run make:mac      # macOS   -> out/make/*.dmg（仅 arm64）
npm run make:linux    # Linux   -> out/make/deb/x64/*.deb
```

> Ubuntu 26.04 自带 npm 9.2；它不会安装 `@electron-forge/maker-deb` 的 optional dependency
> `electron-installer-debian`，表现为打包时找不到该模块。请使用 npm ≥ 10，例如：
> `npm install -g npm@10.9.8 --prefix "$HOME/.local"`，并把 `$HOME/.local/bin` 加入 `PATH`。
> `scripts/build-linux.sh` 会先检查 npm 主版本，低于 10 直接报错退出。

跨平台交付脚本（会先 `npm ci` + 类型检查，再把产物复制到 `release/` 并输出校验值）：

```bash
powershell -ExecutionPolicy Bypass -File scripts\build-win.ps1   # Windows
bash scripts/build-mac.sh                                        # macOS (Apple Silicon)
bash scripts/build-linux.sh                                      # Linux (需 dpkg + fakeroot)
```

> **不能交叉打包**：`.dmg` 必须在 macOS 构建，`.deb` 必须在 Linux 构建并验证。

> 若镜像下载失败，先确认 `.npmrc` 中的 `electron_mirror=https://npmmirror.com/mirrors/electron/` 存在；
> 或在执行 `npm start / package / make` 前设置环境变量
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。

### 单元测试覆盖范围

`test/` 下只放**不依赖 Electron 运行时**的纯逻辑，119 个用例：

| 文件 | 环境 | 覆盖 |
|---|---|---|
| `test/paths.test.ts` | jsdom | `decodePathEscapes` / `relativeToDoc` / `resolveLocalPath` / `linkBaseFor`，Windows 与 POSIX 两套分支分别灌入对应 path 实现 |
| `test/markdown.test.ts` | jsdom | `fixImages`（含 MutationObserver 验证「同值不重复写」）、`restoreLocalImageSrcs`、`pendingRender` 三个完成判据、`waitForRender` 的完成/超时分支、`renderMarkdownToHtml` 的 incomplete 上报、`countWords` |
| `test/html-export.test.ts` | node | `escapeHtmlText`、`inlineLocalImages`（真文件读成 data URL / 缺失计 missing）、`katexInlineCss`（只留 woff2）、`buildExportHtml`（title 去扩展名、清复制按钮容器、有公式才背字体） |
| `test/documents.test.ts` | jsdom | 标签创建/更新、欢迎页可替换判定、Windows 忽略大小写/ POSIX 大小写敏感的路径查重、脏集合、关闭标签后的活动标签选择 |
| `test/search.test.ts` | node | 普通/大小写/全词/正则匹配、正则语法错误抛出、零宽匹配防死循环、`replaceMatches` 不展开 `$`、`escapeRegExp` |
| `test/autosave.test.ts` | node（假定时器） | 防抖只保存最后一次、标签独立、保存期间再输入完成后重新防抖、失败保留待办不自动重试、`flush`/`flushAll`、`cancel`/`dispose`、`setDelay` 改时长后按新时长重新计时 |
| `test/settings.test.ts` | node | 默认视图/自动保存时长的读取、非法值与越界值回落默认、写入持久化 |
| `test/external.test.ts` | node | `statStamp` 生成 mtime+size 指纹、文件不存在返回 null、`isDiskChanged` 的 mtime/大小变化与相同指纹判定 |
| `test/session.test.ts` | node | `parseSession` 结构校验（版本、非法视图/空路径/空名丢弃、活动下标修正、空草稿视为无草稿）、`buildSession` 只给脏标签带草稿、正常退出不带草稿 |
| `test/update.test.ts` | node | 版本解析（v 前缀/预发布/构建号）、数字段比较、预发布低于正式版、非法段落按 0 处理 |

真实渲染链路（Vditor 出图、PDF 打印、导出物在浏览器里的呈现）不在单测范围内，仍靠 CDP 冒烟验证。

`test/helpers/host.ts` 用等价实现替代 `window.elitor.path`：jsdom 环境下 `node:url` 会被解析成
jsdom 自带的那份（没有 `toFileURL` / `fileURLToPath`），所以这两个函数在测试里手写。

### 命名规范（约定）

- 文件名一律小写连字符：`vite.main.config.ts`、`VditorView.tsx`（React 组件用 PascalCase）。
- 渲染进程常量/枚举用驼峰：`type ViewMode = 'wysiwyg' | 'source' | 'split'`。
- 主进程 IPC 通道用 `动词:对象` 冒号小写命名，如 `doc:save`、`file:exportPdf`、`menu:command`。
- 产物目录：`out/`（打包文件夹）、`release/`（交付产物：zip / ElitorSetup.exe / dmg / deb）、`.vite/`（构建中间产物）。

### 关键实现说明

- **产物名约束（勿改）**：主进程构建产物固定为 `.vite/build/main.cjs`、preload 固定为
  `.vite/build/preload.cjs`、渲染页面在 `.vite/renderer/main_window/index.html`。
  `package.json` 的 `main` 指向 `.vite/build/main.cjs`。**不要**在 vite 配置里自定义
  `build.lib`/`fileName`，否则会覆盖 Forge 插件的命名约定导致 preload 路径失效。
- **Vditor 本地化**：打包时通过 `forge.config.js` 的 `extraResource` 把 `node_modules/vditor`
  复制到 `resources/vditor`；主进程按 `app.isPackaged` 决定注入的 `--vditor-cdn=file://…` 路径。
- **应用图标**：`assets/icon.png`（2048×2048 源图）、`icon.ico`（16–256）、`icon.icns`
  均由 `python3 scripts/generate-icon.py` 生成（Windows 可用 `python`），**勿手改**。`forge.config.js` 的
  `packagerConfig.icon` **故意不带扩展名**——electron-packager 会按平台选 `.ico`（win32）
  或 `.icns`（darwin）。主进程 `BrowserWindow.icon` 用 PNG：开发模式读项目 `assets/`，
  打包版读 `resources/assets/`（`extraResource` 把整个 `assets/` 随包带出，asar 内没有 assets）。
- **跨平台路径**：渲染进程**禁止自己拼 `\` 或 `/`**。相对/绝对/`file://` 的解析统一走
  `lib/paths.ts`，底层用 preload 暴露的 Node `path` 原语（`resolve`、`pathToFileURL`、
  `fileURLToPath`）。主进程的 Word 导出用 `path.isAbsolute`/`fileURLToPath` 做同样处理。
- **便携目录仅 Windows**：macOS 的 `process.execPath` 在 `.app` 包内（只读、会破坏签名），
  Linux 装在 `/opt` 时普通用户无写权限，因此只在 `win32` 上把 `userData` 重定向到 exe 旁。
  Squirrel 安装版的 exe 在 `%LOCALAPPDATA%\Elitor\app-<version>\`（同级有 `Update.exe`），
  必须识别出来并跳过便携重定向，使用 `%APPDATA%\Elitor`——否则升级换版本目录会丢用户数据。
- **Windows 文件关联**（`src/win-association.ts`）：只写 `HKCU\Software\Classes`（每用户，免管理员），
  注册 ProgID `Elitor.Markdown` / `Elitor.Text`、各扩展名的 `OpenWithProgids`，以及
  `Applications\Elitor.exe\SupportedTypes`。`.md` 系列的文件图标用 `assets/icons/MarkdownFile.ico`
  （白色文档线框 + 蓝色 M，`python scripts/generate-markdown-icon.py` 生成），**不用程序图标**——文件图标该表达
  文件类型，换软件图标时用户桌面上的文档外观不该跟着变。Squirrel 以 `--squirrel-install` / `--squirrel-updated` /
  `--squirrel-uninstall` 参数运行 exe，主进程在 `requestSingleInstanceLock` **之前**处理并退出；
  `--squirrel-firstrun` 只补注册、继续正常启动。默认值只在系统原本没有默认程序时写入，
  不覆盖用户已选的编辑器。两个坑：① `reg query` 对“默认值未设置”仍输出本地化的
  「(值未设置)」且退出码为 0，不能用它判断，改用 PowerShell `Get-ItemProperty`；
  ② `OpenWithProgids` 的值必须是零长度 `REG_NONE`（`reg add … /t REG_NONE /d "" /f`）。
  卸载时只清理仍指向当前 exe 的 ProgID，避免误删绿色版后来注册的关联。
- **Windows 快捷方式与卸载入口**：Squirrel 安装器**不会自动创建快捷方式**，必须由应用在
  `--squirrel-install` 事件里调用 `Update.exe --createShortcut=Elitor.exe
  --shortcut-locations=Desktop,StartMenu`（桌面 + 开始菜单）；快捷方式指向安装根目录的
  `Elitor.exe` 桩，升级换 `app-<version>` 目录不会失效。应用同时幂等写入
  `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Elitor`（DisplayName、
  DisplayVersion、DisplayIcon、UninstallString 等），保证「设置 → 应用」/控制面板一定能看到；
  并额外创建开始菜单「卸载 Elitor」（指向 `Update.exe --uninstall`）。卸载事件里调用
  `--removeShortcut`、删除自建快捷方式与卸载项；桌面 `.lnk` 只在目标位于
  `%LOCALAPPDATA%\Elitor` 下时才删，避免误删用户同名快捷方式。
- **macOS 文件打开**：Finder「打开方式」/拖到 Dock 通过 `app.on('open-file')` 到达，
  **不走 argv**；该事件可能在 `ready` 之前触发，主进程会先缓存再在页面加载完成后补发。
- **关闭 vs 退出**：主进程用 `before-quit` 标记退出意图，`confirm-close` 携带
  `{ reason: 'quit' | 'close' }`；渲染进程分别调用 `quit()` / `closeWindow()`。
  文件菜单里 `Ctrl/Cmd+W` 关闭当前标签、`Ctrl/Cmd+Shift+W` 关闭窗口，macOS 上 `Cmd+Q` 才退出应用。
  渲染进程就绪后（收到 `renderer:ready`），主进程会拦截所有窗口关闭并交给渲染进程处理：
  渲染进程先调用当前编辑器的 `flushValue()` 同步 Vditor 防抖中的最新 Markdown，再判断是否有
  未保存标签——没有则直接关闭，有则逐个弹窗确认（或先对开启自动保存的标签 `flushAll` 落盘）。
  渲染进程未就绪或已崩溃时主进程直接放行，避免窗口无法关闭。
- **多标签页**：`lib/documents.ts` 定义 `TabDoc`（`id` 自增且跨保存稳定——首次保存只改
  `path/name`，**绝不能用 path 当编辑器 key**，否则保存未命名文档会重建 Vditor、丢光标与撤销
  历史）。每个标签独立记住 `view` 与滚动位置（滚动位置只存在 ref 映射里，不上抛 state，避免
  每次滚动重渲染）。切标签会卸载旧编辑器、挂载新编辑器（key 为
  `${tab.id}-${tab.view}-${revision}`；外部重载时 `revision` 递增强制重挂载，而保存未命名文档不变），
  因此切回后撤销历史与光标会重置（内容与滚动位置保留）。外部打开/拖入/单实例参数打开都在新标签
  中打开，若同路径已打开则切换过去；初始欢迎页未被改动时会被第一个打开/导入的文档替换。
  多个脏标签关闭窗口时按标签顺序逐个弹窗；点「不保存」只在本次关闭流程中跳过，若随后取消关闭，
  标签仍保持脏状态。
- **搜索替换**：匹配语义在 `lib/search.ts`（区分大小写 / 全词 / 正则，替换为普通文本，不展开
  `$1`）；`lib/search-adapters.ts` 为三个视图提供统一适配器：
  - 源码（CodeMirror 6）：自定义 `StateField` + `Decoration.mark` 高亮（**不要**用
    `@codemirror/search` 的 `setSearchQuery` 高亮——它的 highlighter 只在自身查找面板打开时生效），
    替换走事务，保留撤销历史。
  - 分栏（Vditor sv）：操作 `textarea.vditor-sv`，`setRangeText` + 派发 `input` 事件让 Vditor
    同步 Markdown 与预览；高亮当前匹配通过选区 + 滚动定位（textarea 无法给全部匹配上色）。
  - 所见即所得（Vditor IR）：扫描内容根的文本节点，用 CSS Custom Highlight API 高亮（不修改 DOM），
    替换用 Range 选中 + `execCommand('insertText')` 触发 Vditor 的 input 链路。**v1 只在单个
    文本节点内匹配**（跨加粗/链接等格式边界不命中）；只读的 `.vditor-wysiwyg__preview`（代码块
    预览）、隐藏 raw pre、语法标记、KaTeX MathML、SVG 都被排除，避免显示出「替换不掉」的匹配；
    代码块内容请在源码/分栏视图搜索。
- **自动保存**：`lib/autosave.ts` 的 `AutoSaveScheduler` 按标签防抖（默认 1.5s，可在设置中改成
  0.8/1.5/3/5 秒，localStorage `elitor.autosave` 控制开关、`elitor.autosave.delay` 存时长），
  同一标签串行写；保存前拍内容快照，完成时内容没变才清脏标志，
  保存期间又有新输入则完成后重新防抖。仅对 `path !== null` 的标签生效，未命名标签不自动保存。
  失败时保留待保存内容但不自动死循环重试，下次编辑或手动 flush 再试；状态栏显示最近一次自动保存
  时间。窗口失焦/页面隐藏时立即 `flushAll`；窗口关闭时若还有自动保存待办会先冲刷，全部干净就
  不再弹未保存确认。**每次落盘前都先 `stat` 磁盘**：指纹与自己上次记录的不一致且内容不同，
  立即转冲突处理、本次不写——否则外部改动发生在 2s 轮询间隔内时会被自动保存静默覆盖（已实测踩到）。
- **外部修改检测**：`lib/external.ts` 只用 `{ mtimeMs, size }` 指纹判断（不读内容），主进程
  `file:stat` 返回该对象。渲染进程每 2s 轮询一次，窗口重新获得焦点时立即检查；页面隐藏（最小化/
  被遮挡）时跳过轮询以免空转，靠焦点事件补查。发现指纹变化后读一次磁盘：内容与本地一致就只更新
  指纹（例如别的程序原样重写）；干净标签直接换成磁盘内容并清除脏标志（`revision` 递增让编辑器
  重挂载）；脏标签进入冲突队列，弹出「文件已在磁盘上更改」——「保留我的更改」把指纹推进到最新
  磁盘版本并解冻自动保存，「重新加载」用磁盘内容替换。冲突期间该标签的自动保存被冻结
  （`blockedAutoSaveRef`），多个标签同时冲突时排队逐个弹窗。`reloadingTabsRef` 在重载后的一帧内
  丢弃旧 Vditor 卸载时 flush 上来的旧内容，避免覆盖刚读入的磁盘版本。
- **会话恢复 / 崩溃草稿**：`lib/session.ts` 定义 `SessionData`（`tabs` + `activeIndex`，脏标签带
  `draft` 内容快照）并负责校验，主进程把 `session.json` 原子写入 `userData`（先写 `.tmp` 再 rename）。
  渲染进程在标签/活动标签变化后 1s 落一次盘；启动时读回：有路径的标签重新从磁盘读内容，草稿与
  磁盘不同才用草稿覆盖并标脏，文件已删除的标签跳过。**正常退出走守卫后写一份不带草稿的会话**，
  避免用户选了「不保存」下次又被恢复。窗口位置/大小单独存 `window-state.json`（最大化时记
  `normalBounds`），恢复前检查是否仍落在某个显示器工作区内，否则只保留尺寸。
- **检查更新 / 自动更新**：不需要自建服务器。检查走主进程 `update:check` 调 GitHub API
  `releases/latest`（渲染进程 CSP 不放行外网，网络请求一律在主进程发），拿 `tag_name` 与
  当前版本比；自动更新用 Electron 自带的 Squirrel `autoUpdater`，feed 指向
  `https://update.electronjs.org/Lattce-Z/Elitor/win32-x64/<version>`（Electron 官方托管，
  消费 GitHub Release 里的 Squirrel 产物）。只有「Windows + 已打包 + Squirrel 安装版」才启用
  自动安装，绿色版会覆盖程序目录内的用户数据、开发模式没有安装目录，都只提供下载页。
  启动自动检查 24 小时一次（`elitor.update.lastCheck`），开关存 `elitor.update.autoCheck`。
  打开外链走 `app:openExternal`，主进程只放行 `github.com` 的 http(s) 地址。
- **Vditor `undoDelay`**：Vditor 默认 800ms 防抖才回调 `options.input`，所以这里设为 200ms，
  并在编辑器卸载、关闭标签/窗口判断脏状态、失焦自动保存前调用 `flushValue()`（`vd.getValue()`
  + `restoreLocalImageSrcs`）同步最新内容，避免刚输入完就关标签/关窗丢改动。
- **Linux 沙箱回退**：`chrome-sandbox` 非 root 且无 SUID、或系统限制非特权 user namespace 时：
  - 安装版 `.deb` 的 `chrome-sandbox` 被 electron-installer-debian 设为 root:root + 4755，正常走沙箱；
  - 绿色解压版沙箱不可用时，主进程在 `ready` 阶段带 `--no-sandbox` **自我重启一次**。
    不能只调用 `app.commandLine.appendSwitch('no-sandbox')`——Linux 上晚追加的开关会让之后
    新建的 renderer（PDF 导出的隐藏窗口）在共享内存初始化时崩溃；
  - 开发模式不要依赖自我重启（会连同 Forge/Vite 进程一起退出），请用 `npm run start:linux`；
  - `ELITOR_FORCE_SANDBOX=1` 强制开启沙箱，`ELITOR_FORCE_NO_SANDBOX=1` 强制关闭。
- **Linux .deb 元数据**：`maker-deb` 的 `bin: 'Elitor'` 必须与 packager 产物的大小写一致
  （Linux 文件系统区分大小写）；MIME 选项是单数 `mimeType`（写成 `mimeTypes` 会被静默忽略）；
  桌面项为 `Exec=elitor %U`，主进程的 argv 解析必须支持 `file://`（用 `fileURLToPath` 还原）。
- **启动文件打开**：主进程在 `ready` 时缓存启动参数中的文件；React 注册好 `file:opened`
  监听后通过 `renderer:ready` 通报，主进程再投递。不要只依赖 `did-finish-load`——
  它可能早于 React 挂载，导致事件丢失。
- **图片策略**：**显示走路径直连，存储保持相对路径**，不读图片字节流。
  - 正文里手写的相对/绝对路径，由 `lib/markdown.ts` 的 `fixImages` 经 `lib/paths.ts`
    `resolveLocalPath` 解析后改写成 `file://` 绝对 URL 直连显示（依赖主窗口 `webSecurity: false`
    与 CSP 的 `img-src … file:`）；路径里的 `%XX` 必须先解码，Lute 会把中文和空格编码进 `src`。
  - 所见即所得模式下 DOM 就是文档本体，`input` 回调必须经 `restoreLocalImageSrcs` 把
    `file://<文档目录>/…` 还原成相对路径（含空格套 `<>`），否则盘符绝对路径会写进 md。
  - 只有工具栏插入/拖入走 base64 内嵌（`vd.insertMD` 直接插 data URL），保证单文件可迁移。
  - 导出 HTML 时另做一次：把 `file://` 图片读成 data URL 塞进导出物（只影响导出文件，不改文档本身）。
  - 含空格的地址必须写成 `![](<图片/a b.png>)` 或 `%20`，裸空格按 CommonMark 不算链接。
- **分栏/所见即所得图片重写**：`fixImages` 在 sv 与 wysiwyg 两种模式的 `MutationObserver`
  回调里执行，**值相同时绝不能再 `setAttribute('src', ...)`**——重复写入同一个 URL 会再次
  触发观察器，渲染进程会无限循环（实测 100% CPU）。
- **Vditor 上传约定**：Vditor 4 的 `upload.handler` 返回字符串会被当作“错误信息”显示在提示条
  且不会插入内容，返回 `null` 才是成功——插入动作必须由 handler 自己完成（用 `vd.insertMD` 插入
  Markdown，不要返回 JSON 字符串，否则提示条会显示整串 JSON）。
- **Word 导出必须在主进程**：docx/jszip 的 `nodebuffer` 类型依赖 Node 全局 `Buffer`，
  渲染进程（无 Node 集成）里调用会直接抛异常且无 UI 反馈。因此 docx 生成放在主进程
  `src/word-export.ts`，渲染进程只通过 IPC 传 Markdown 文本（含 `baseDir`）。导出图片时
  `![alt](地址)` 的图片会真实嵌入 docx（支持 base64 / http(s) / 本地路径，自动识别
  PNG/JPG/GIF/BMP 尺寸，超宽图等比缩到 480px）。
- **PDF 导出样式依赖**：PDF 页面要加载 vditor 样式表（代码块背景、标题等）。打包版必须能从
  `resources/vditor/dist/index.css` 读到（asar 内没有 node_modules）；导出前还会移除 Vditor
  代码块的复制按钮容器，避免其隐藏 `<textarea>` 在样式缺失时以空白框出现在 PDF 里。
  正文若含公式或代码块，还会额外内联 `katex.min.css`（字体转 woff2 data URL）与
  `highlight.js/styles/github.min.css`——渲染阶段等的是「成型的 KaTeX/高亮 HTML」，
  少了这两份样式，公式会散架、代码没有颜色。
- **HTML 导出是自包含单文件**（`src/html-export.ts`）：正文里的 `file://` 图片逐个读成
  data URL；公式存在时才背上 KaTeX 的 woff2 字体（约 300KB→base64 400KB），纯文字文档
  停在 50KB 上下；外链图片原样保留，读不到的本地图片计为 `missing` 并在提示条里告知数量。
  组装逻辑与 Electron 无关，可单独跑测试。
- **绿色便携（Windows）**：主进程将 `userData`、日志、崩溃转储重定向到 exe 旁 `userData/` 目录；
  macOS/Linux 使用系统标准目录。
- **打包稳定性**：`forge.config.js` 设 `tmpdir: false`，直接构建到 `out/`，避免 staging
  目录跨盘 rename 被系统/杀软瞬时锁定（EPERM）。若 VSCode 打开了 `out/**/app.asar`
  （或其索引占用文件句柄），打包会报 `EBUSY … app.asar`；关掉该标签页，或用
  `ELITOR_OUT_DIR=out-verify npm run make:win` 换一个输出目录。
- **目录（大纲）的实现取向**：目录内容**不解析 Markdown 源码**，而是直接扫描当前视图
  已渲染出来的 `h1…h6`（`lib/outline.ts`）。这样目录项与正文标题天然一一对应，点击跳转
  不会错位；代码块里的 `#`、引用块内的标题等边界也自动与渲染结果保持一致。代价是
  目录依赖编辑器渲染完成，故用 `MutationObserver`（150ms 去抖）跟随 DOM 重建。
  注意两点：① 只缓存内容根元素、每次重建重新收集标题，因为 Vditor 粘贴/撤销重做时会
  整体替换 `innerHTML`；② 目录面板的 CSS 类名统一用 `toc-` 前缀，**不要用 `outline-`**——
  `cn()` 里的 tailwind-merge 会把 `outline-item` / `outline-item--active` 当成同一组
  Tailwind `outline-*` 工具类而丢掉前者，样式会静默失效。

## 五、验证与已知边界

- **Windows 11 x64 / Node 22 已验证**：开发模式启动无控制台错误；窗口标题、渲染进程、
  离线 Vditor 资源均正常。
- **统一设置页（1.4.0）**：CDP 冒烟验证——工具栏齿轮可打开设置对话框；自动保存开关
  切换后 `elitor.autosave` 立即更新，时长切换写入 `elitor.autosave.delay` 并由调度器重新计时；
  默认视图与「关于」中的版本/数据目录正常显示；「完成」关闭对话框。文件关联按钮仅在 Windows
  渲染，实际注册需在打包版手工确认（会写 HKCU）。
- **检查更新（1.4.0）**：CDP 冒烟验证——设置页「更新」区读取当前版本 1.4.0，点「检查更新」经主进程
  请求 GitHub API 后显示「已是最新版本（1.4.0）」（GitHub 上最新 release 是 1.0.0）；启动 4s 后
  自动检查并写入 `elitor.update.lastCheck`；开发模式下点「下载并自动安装」返回
  「开发模式下不执行自动更新」，不误报成功。
- **会话恢复 / 崩溃草稿（1.4.0）**：CDP 冒烟验证——打开两个文件后把其中一个切到源码视图、
  再新建未命名标签输入内容，强杀进程重启：三个标签按原顺序恢复、文件 A 仍是源码视图、未命名标签
  带脏标记且草稿内容完整；改窗口大小后关闭重启，窗口按上次的尺寸与位置打开；正常关窗并在守卫里
  选「不保存」后重启，只恢复两个文件标签，被放弃的未命名标签不再出现（会话文件里也没有草稿）。
- **外部修改检测（1.4.0）**：CDP 冒烟验证——直接改写已打开文件的磁盘内容后，干净标签
  2s 内自动换成磁盘版本、脏点消失；有本地输入时弹「文件已在磁盘上更改」，「保留我的更改」后本地
  内容与磁盘均不被覆盖、也不再重复提示，「重新加载」后正文变为磁盘版本且旧编辑器没有把本地内容
  回灌；外部改动抢在 1.5s 自动保存之前时，自动保存被拦下（磁盘保留外部版本，未被静默覆盖）；
  窗口被遮挡时暂停轮询，切回前台立即补查。
- **链接样式（1.4.1）**：Vditor 的 reset 没给 `a` 定过颜色，正文链接和普通文字同色。现已在
  `styles/index.css` 补 `.vditor-reset a`（强调色 + 下划线，hover 加深），导出侧在
  `EXPORT_CSS` 补 `.export-content a`（PDF 复用同一份 CSS）。CDP 验证：链接 `rgb(2,132,199)`、
  `text-decoration: underline`，正文 `rgb(36,41,46)` 无下划线；`test/html-export.test.ts`
  加了回归断言（116 例）。裸 URL（`https://...`）仍不会被识别成链接，这是 Lute 不实现 GFM autolink 的限制。
- **启动方式决定恢复范围（1.4.1）**：CDP 冒烟验证——从快捷方式（无文件参数）启动恢复整份会话
  （干净标签 + 草稿标签，活动标签回到上次那个）；带文件参数启动只打开那个文件 + 恢复带草稿的
  崩溃标签（`dirty.md` 带脏点、`未命名.md` 草稿），上次正常关闭的干净标签（`clean.md`）不再回来，
  活动标签落在双击的文件上；无会话时带文件启动只有一个标签。同时修掉「恢复出的草稿被自动保存
  回写覆盖磁盘」的问题：冒烟时 `dirty.md` 磁盘内容保持原样、脏点保留（`normalizeForCompare` 单测覆盖）。
- **多标签页 / 搜索替换 / 自动保存（本次新增）**：经 CDP 冒烟验证——
  - 多标签：外部打开多个文件各自成标签、切换标签正文与目录联动、`Ctrl+N` 新建、`Ctrl+W` 关闭、
    关闭脏标签弹守卫（取消保留 / 保存落盘后关闭 / 不保存关闭）、多脏标签关窗逐个弹窗、
    刚输入完立刻关标签/关窗口也会先 flush 最新内容（不再丢最后一段输入）。
  - 搜索替换：三视图（源码 / 分栏 / 所见即所得）均验证查询、匹配计数、上一个/下一个、
    单条替换、全部替换、正则语法错误提示、`Esc` 关闭清理高亮；wysiwyg 替换后 DOM→Markdown
    回写与自动保存内容一致；分栏替换后预览与磁盘同步；源码视图高亮与事务替换正常。
  - 自动保存：有路径文档编辑后防抖/失焦/关窗口自动落盘并清除脏标记，状态栏显示时间；
    未命名标签保持脏状态不自动保存；关闭窗口时自动保存待办会先冲刷再关闭。
  - 生产打包版（`ELITOR_OUT_DIR=out-verify npm run package`）同样验证了启动文件打开、第二实例多标签、
    搜索面板高亮与自动保存落盘，关闭无残留。
  - 1.4.0 打包版（`out/Elitor-win32-x64/Elitor.exe`）：版本号显示 1.4.0、绿色版数据目录重定向到 exe
    旁 `userData`、启动文件打开与 `session.json` 落盘正常。
- **Windows 安装版 / 文件关联已验证**：`ElitorSetup.exe --silent` 安装到
  `%LOCALAPPDATA%\Elitor` 后，`.md` 默认关联与「打开方式」均指向安装版 exe；
  双击/传参打开 `.md` 标题正确；数据写入 `%APPDATA%\Elitor` 而非版本目录；
  桌面与开始菜单快捷方式均创建（开始菜单另含「卸载 Elitor」），
  `HKCU\...\Uninstall\Elitor` 卸载项可在「设置 → 应用」/winget 中看到；
  `Update.exe --uninstall` 后关联、快捷方式、卸载项、程序文件均被清理（Squirrel 可能残留
  3–4MB 的 `Update.exe` 空壳，可手动删除）。绿色版通过「设置 → 文件关联 → 注册文件关联」注册
  后同样生效，卸载不经过安装器，需自行删除文件夹。
- **未保存守卫**：CDP 驱动验证——改内容后关窗会弹出「未保存的更改」，保存 / 不保存 / 取消
  三条路径均正确；有改动时通过拖放或 Finder 打开新文件会先提示。
- **跨平台路径**：CDP 验证 `path.toFileURL` 对含空格、`#`、`?` 的路径转义正确，
  `fileURLToPath` 往返一致，`isAbsolute` 判断正确。
- **Word 导出**：用真实文档（含中文、代码块、转义符）经真实 UI 链路触发，确认生成 docx 并弹出保存对话框。
- **导出 HTML（v1.2.0）**：dev 与打包版都验过。含 1 图 + 2 公式 + 1 代码块 + 1 mermaid 的文档，
  导出物 468KB（20 个 woff2 字体 + 图片 data URL 为主），用浏览器打开后图片 `naturalWidth` 577、
  公式宽高 65×20、字体 `KaTeX_Main`、关键字色 `rgb(215,58,73)`、正文宽 739px；纯文字文档 49KB、
  3ms 组装、零字体。图片文件被删时 `missing` 计数并在提示条告知，外链图片原样保留。
- **PDF 打印页落盘**：改为临时 HTML + `loadFile` 后，A4 打印 84KB PDF、加载约 300ms，临时文件无残留。
- **目录**：经 CDP 逐项验证（层级缩进、展开折叠、点击跳转、滚动反高亮、持久化、视图限制等）。
- **Ubuntu 26.04 x64 / Node 22.22.1 / npm 10.9.8 已验证**：
  - 开发模式 `npm run start:linux` 启动正常，CDP 确认四视图、目录、本地图片转 base64；
  - 打包版 `out/Elitor-linux-x64`：沙箱不可用时自动重启、启动参数 `file://` 文件打开、
    PDF（中文 + 图片）、Word 导出（含图片）、Word 导入均通过；
  - `npm run make:linux` 与 `bash scripts/build-linux.sh` 产出 deb；解包检查
    `chrome-sandbox` 为 4755、`.desktop` 含 `Exec=elitor %U` / `MimeType=text/markdown;`，
    解包运行通过。
  - 待办：用 `sudo apt install` 安装 deb 后做应用菜单、`gio open` 文件关联与卸载冒烟。
- **macOS**：需在 Apple Silicon 真机完成 dmg 安装、Finder 打开、`Cmd+Q`/`Cmd+W` 冒烟；
  Windows/Linux 上无法交叉验证。
- 已知边界：
  - 应用未签名：Windows SmartScreen、macOS Gatekeeper 会提示；mac 提示「已损坏」时执行
    `xattr -dr com.apple.quarantine /Applications/Elitor.app`。
  - macOS 仅 arm64；Linux 绿色解压版沙箱不可用时会自动带 `--no-sandbox` 重启，也可按上文修
    `chrome-sandbox` 权限以启用沙箱。
  - Windows 安装版基于 Squirrel，按用户安装（`%LOCALAPPDATA%\Elitor`），不写 Program Files，
    同一台机器多用户需各自安装；卸载后可能残留 3–4MB 的 `Update.exe` 空壳目录，可手动删除。
  - 字体渲染依赖系统字体；Linux 导出中文 PDF 建议装 `fonts-noto-cjk`。
  - Word 导出基于自写解析器，覆盖常用语法；极端复杂文档建议用**分栏**视图核对（预览视图已撤除）。
  - **只有 mermaid 图表能保证在导出物里出图**。`echarts` / `markmap` / `graphviz` 在当前 Vditor 4
    构建下渲染不可靠（实测 `echarts`、`markmap` 永不置完成标记，`graphviz` 置位但不出图），
    导出时会保持源码块；`plantuml` 依赖远程服务，离线不可用。真需要这些图表，建议先截图或
    改用 mermaid。
  - Word 导出不支持 mermaid，图表会以代码块文本写入 docx。
  - 搜索替换 v1 边界：所见即所得视图只匹配单个文本节点内的文本（跨加粗/链接等格式边界不命中），且不覆盖只读代码块预览（代码块请在源码/分栏视图搜索）；替换为字面文本，正则模式不支持 `$1` 捕获组替换；分栏视图仅高亮当前匹配。
  - 自动保存只对已有真实路径的文档生效，未命名标签（含刚导入的 Word）仍需手动保存；切换标签后撤销历史与光标位置会重置（内容与滚动位置保留）。
  - 外部修改检测：文件被删除/改名时 `file:stat` 拿到 null，当前忽略（标签保持原内容，保存会重建文件），不提示；不提供自动合并，冲突只能二选一；窗口最小化或被完全遮挡时不轮询，回到前台才会发现外部改动。
  - 会话恢复：只恢复标签、视图、活动标签与窗口位置/大小，不恢复光标位置与滚动位置；草稿每秒快照一次，崩溃前最后一秒内的输入可能丢失；恢复出的脏标签不会自动保存，需要手动保存或再次编辑触发。
  - 更新：自动安装只对 Squirrel 安装版生效，且要求对应 release 里上传了 `RELEASES` + `*.nupkg`（`update.electronjs.org` 读取这两个文件）；只上传 zip 时更新服务器会回答「没有可用版本」。程序未签名，安装包仍会触发 SmartScreen；macOS 无签名不能用自动更新。GitHub API 未认证时每 IP 每小时 60 次，24 小时一次的检查远低于限额。
  - `.deb` 的维护者/主页已在 `forge.config.js` 填写；正式分发前如需变更请同步修改。

## 六、License

MIT
