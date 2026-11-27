# Elitor —— 本地桌面 Markdown 编辑器（Windows / macOS / Linux）

## 一、这是什么

一个本地运行的桌面 Markdown 编辑器，基于 Electron + Vditor 构建，**完全离线可用**（不依赖任何网络 CDN，所有编辑器资源随包携带）。

### 平台支持

| 平台 | 交付物 | 安装方式 | 数据目录 |
|---|---|---|---|
| Windows x64 | 绿色 zip | 解压即用，无需安装 | exe 旁 `userData/`（便携） |
| macOS arm64 | `.dmg` | 拖入「应用程序」 | `~/Library/Application Support/Elitor` |
| Ubuntu / Debian x64 | `.deb` | `sudo apt install ./elitor_x.y.z_amd64.deb` | `~/.config/Elitor` |

### 功能清单

| 功能 | 说明 |
|---|---|
| 四种视图 | 预览 / 源码 / 所见即所得（WYSIWYG）/ 源码+预览分栏（双向同步滚动） |
| 导出 PDF | 本地渲染后打印为 A4 PDF |
| 导出 Word | 将 Markdown 解析为 .docx（支持标题、表格、代码块、引用、列表、行内样式） |
| 导入 Word | 读取 .docx/.docm/.dotx，经 mammoth + turndown 转为 Markdown |
| 表格 / 图片一键插入 | 工具栏一键插入表格；图片支持直接粘贴、拖入、上传（转为 base64 内嵌，单文件便携）；所见即所得视图里填入本地图片路径也会自动内嵌为 base64 |
| 目录（大纲）侧边栏 | 左侧可收起目录，标题按层级缩进、可展开折叠；点击跳转，正文滚动时自动高亮当前章节。支持所见即所得 / 预览视图（`Ctrl+Shift+O` 或菜单「视图 → 显示 / 隐藏目录」） |
| 现代化 UI | Tailwind CSS 4 + Radix UI 组件，深浅配色、工具栏、状态栏、最近文件 |
| 拖文件打开 | 将 .md/.txt 文件拖到 exe 图标（或窗口）上即可打开；命令行传参打开 |
| 未保存守卫 | 关闭 / 新建 / 打开 / 导入前自动提醒保存 |

## 二、安装与使用（最终用户）

### Windows（绿色版）

1. 解压 `Elitor-win32-x64.zip`，双击 `Elitor.exe` 即可运行，**无需安装**。
2. 数据保存在 exe 旁边的 `userData` 文件夹内（请解压到**可写目录**，不要放在 `C:\Program Files`）。
3. 卸载 = 删除整个文件夹，不留系统残留。
4. 把 `.md` 文件拖到 `Elitor.exe` 图标或编辑器窗口即可打开。
5. 首次运行若被 SmartScreen 提示，属正常现象（未签名程序），点「更多信息 → 仍要运行」。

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
│  ├─ main.ts                        # 主进程：窗口、菜单、文件 IPC、PDF/Word 导出、绿色便携、单实例
│  ├─ word-export.ts                 # 主进程：Markdown -> docx 生成（docx 依赖 Node Buffer，必须在主进程运行）
│  ├─ preload.ts                     # 预加载：contextBridge 暴露 window.elitor API
│  └─ renderer/
│     ├─ index.html                  # 渲染入口（含 CSP 定义）
│     └─ src/
│        ├─ main.tsx                 # React 挂载
│        ├─ App.tsx                  # 应用骨架：视图状态、文件生命周期、菜单命令分发
│        ├─ components/
│        │  ├─ Toolbar.tsx           # 顶部工具栏（视图切换、插入、导入导出、目录开关）
│        │  ├─ StatusBar.tsx         # 状态栏（光标位置、字数、编码）
│        │  ├─ VditorView.tsx        # Vditor 封装（WYSIWYG / 分栏）
│        │  ├─ SourceView.tsx        # CodeMirror 6 源码视图
│        │  ├─ PreviewView.tsx       # Vditor.preview 静态预览
│        │  ├─ OutlinePanel.tsx      # 目录（大纲）侧边栏
│        │  └─ ui/                   # Radix UI 基础组件（button/tooltip/dialog/dropdown-menu）
│        ├─ lib/
│        │  ├─ elitor.d.ts           # window.elitor 类型声明
│        │  ├─ markdown.ts           # Markdown 渲染 / Word 导入（mammoth+turndown）/ 图片路径重写
│        │  ├─ paths.ts              # 跨平台路径解析（相对/绝对/file://，Windows 与 POSIX 分支）
│        │  ├─ platform.ts           # 平台判定与快捷键文案（Ctrl / ⌘）
│        │  ├─ outline.ts            # 从渲染 DOM 生成目录树 + 跳转 / 滚动定位
│        │  └─ ui.ts                 # 工具函数
│        └─ styles/index.css         # Tailwind 4 @theme + Vditor 样式覆写
├─ assets/                           # 应用图标（icon.png 源图 + icon.ico + icon.icns）
├─ scripts/generate-icon.py          # 生成 icon.png / icon.ico / icon.icns（Python + Pillow ≥ 9.4）
├─ scripts/build-{win.ps1,mac.sh,linux.sh}  # 各平台打包脚本
├─ forge.config.js                   # Electron Forge 打包配置（win zip / mac dmg / linux deb）
├─ vite.{main,preload,renderer}.config.ts  # Vite 构建配置（产物名由 Forge 插件接管）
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

# 4) 打包（按平台在对应系统上执行）
npm run make:win      # Windows -> out/make/zip/win32/x64/*.zip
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

### 命名规范（约定）

- 文件名一律小写连字符：`vite.main.config.ts`、`VditorView.tsx`（React 组件用 PascalCase）。
- 渲染进程常量/枚举用驼峰：`type View = 'preview' | 'source' | 'wysiwyg' | 'split'`。
- 主进程 IPC 通道用 `动词:对象` 冒号小写命名，如 `doc:save`、`file:exportPdf`、`menu:command`。
- 产物目录：`out/`（打包文件夹）、`release/`（交付产物：zip/dmg/deb）、`.vite/`（构建中间产物）。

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
- **macOS 文件打开**：Finder「打开方式」/拖到 Dock 通过 `app.on('open-file')` 到达，
  **不走 argv**；该事件可能在 `ready` 之前触发，主进程会先缓存再在页面加载完成后补发。
- **关闭 vs 退出**：主进程用 `before-quit` 标记退出意图，`confirm-close` 携带
  `{ reason: 'quit' | 'close' }`；渲染进程分别调用 `quit()` / `closeWindow()`。
  macOS 上 `Cmd+W` 只关窗，`Cmd+Q` 才退出。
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
- **图片策略**：上传/粘贴图片一律转 base64 内嵌进 Markdown，保证单文件可迁移；
  所见即所得视图里手写或填入的本地图片路径（相对/绝对）也会被主进程 `image:read`
  读成 base64 自动内嵌；预览与 PDF 导出时把尚未内嵌的相对/绝对路径图片重写为 `file://` 才能显示。
- **分栏图片重写**：`fixImages` 在 sv 模式的 `MutationObserver` 回调里执行，**值相同时绝不能
  再 `setAttribute('src', ...)`**——重复写入同一个 URL 会再次触发观察器，渲染进程会无限循环
  （实测 100% CPU）。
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
- **绿色便携（Windows）**：主进程将 `userData`、日志、崩溃转储重定向到 exe 旁 `userData/` 目录；
  macOS/Linux 使用系统标准目录。
- **打包稳定性**：`forge.config.js` 设 `tmpdir: false`，直接构建到 `out/`，避免 staging
  目录跨盘 rename 被系统/杀软瞬时锁定（EPERM）。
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
- **未保存守卫**：CDP 驱动验证——改内容后关窗会弹出「未保存的更改」，保存 / 不保存 / 取消
  三条路径均正确；有改动时通过拖放或 Finder 打开新文件会先提示。
- **跨平台路径**：CDP 验证 `path.toFileURL` 对含空格、`#`、`?` 的路径转义正确，
  `fileURLToPath` 往返一致，`isAbsolute` 判断正确。
- **Word 导出**：用真实文档（含中文、代码块、转义符）经真实 UI 链路触发，确认生成 docx 并弹出保存对话框。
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
  - 字体渲染依赖系统字体；Linux 导出中文 PDF 建议装 `fonts-noto-cjk`。
  - Word 导出基于自写解析器，覆盖常用语法；极端复杂文档建议用预览核对。
  - `.deb` 的维护者/主页已在 `forge.config.js` 填写；正式分发前如需变更请同步修改。

## 六、License

MIT
