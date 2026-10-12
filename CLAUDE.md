# CLAUDE.md — Elitor 项目速读（面向 AI 的跨会话上下文）

> 给 AI 助手看：读本项目前先读此文件。所有信息均来自实际构建/调试/打包/验证过程，可信。
> 用户语言：简体中文。用户画像：编程任务要附完整工程化指导（命名规范 + 编译运行指令）。

## 1. 项目是什么

本地桌面 Markdown 编辑器（绿色免安装），Electron 应用。**软件名：Elitor；代码仓库目录名：Eiltor**（拼写不一致是既定事实，不要"纠正"；对外名称一律 Elitor，改文件/产物名时用 Elitor）。

功能：四种视图（预览/源码/所见即所得/源码+预览同步滚动）、导出 PDF、导出 Word、导入 Word、表格/图片一键插入、现代化 UI、拖文件到 exe 图标打开、未保存守卫。原始需求见根目录 `reqiute.md`（未修改，勿动）。

## 2. 技术栈与关键事实

- Electron Forge 8 + Vite 8（plugin-vite 三目标构建）+ React 19 + TypeScript + Tailwind 4（CSS-first @theme）+ Radix UI + lucide-react。
- 编辑器：Vditor 4（wysiwyg / sv 分栏 / preview）+ CodeMirror 6（源码视图）。
- Word 导出：docx 9（自写 Markdown→docx 行扫描解析）；Word 导入：mammoth + turndown。
- **环境硬约束**：Windows 主机，**Bash 不可用，一切 shell 用 PowerShell**；Node v22 / npm 10；npm registry 已是 npmmirror。
- Electron 二进制下载必须走镜像：项目根 `.npmrc` 已有 `electron_mirror=https://npmmirror.com/mirrors/electron/`；`npm start/package/make` 前需设 `$env:ELECTRON_MIRROR='https://npmmirror.com/mirrors/electron/'`。

## 3. 目录结构（开发者）

```
Eiltor/
├─ src/
│  ├─ main.ts                 # 主进程：窗口、中文菜单、全部 IPC、PDF 导出、绿色便携、单实例、argv 拖文件打开
│  ├─ word-export.ts          # 主进程：Markdown→docx（docx 依赖 Node Buffer，禁止放渲染进程）
│  ├─ preload.ts              # contextBridge 暴露 window.elitor（含 vditorCdn、path 工具、webUtils.getPathForFile）
│  └─ renderer/
│     ├─ index.html           # 渲染入口（CSP 已定稿，见 §5）
│     └─ src/
│        ├─ App.tsx           # 应用骨架：视图状态、文件生命周期、菜单命令分发（menu:command）
│        ├─ components/       # Toolbar / StatusBar / VditorView / SourceView / PreviewView / ui/
│        ├─ lib/markdown.ts   # 渲染 HTML、Word 导入、图片路径重写（不再含 docx 导出）
│        ├─ lib/elitor.d.ts   # window.elitor 类型声明（改 preload 时必须同步）
│        └─ styles/index.css  # Tailwind4 + Vditor 样式覆写
├─ forge.config.js            # 打包配置：asar、extraResource(vditor)、tmpdir:false、maker-zip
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
npm run package  # 打包绿色文件夹 → out/Elitor-win32-x64/
npm run make     # 打 zip（maker-zip）
```

## 5. 不可违背的实现约定（改代码前必读）

- **Forge 产物名约定（勿覆盖）**：主进程产物 `.vite/build/main.cjs`、preload `.vite/build/preload.cjs`、渲染页 `.vite/renderer/main_window/index.html`；`package.json` `"main": ".vite/build/main.cjs"`；主进程 `preload: path.join(__dirname,'preload.cjs')`。**禁止**在 vite.main/preload.config.ts 里自定义 `build.lib`/`fileName`——那会覆盖插件命名，导致 preload 路径失效、弹 "Error" 窗口（踩过）。
- **CSP（index.html 已定稿，勿收紧）**：`default-src 'self'; script-src 'self' file: 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline' file:; img-src 'self' data: file: blob:; connect-src 'self' ws: wss: file:; font-src 'self' data: file:; worker-src 'self' blob:`。Vditor 用 XHR 拉图标、注入内联脚本，`file:` 与 `unsafe-inline/eval` 缺一不可。
- **Vditor 本地化（离线可用）**：主进程注入 `--vditor-cdn=file://<base>`，dev 指向 `node_modules/vditor`，打包版指向 `resources/vditor`（forge `extraResource` 随包）；preload 从 `process.argv` 解析后暴露 `window.elitor.vditorCdn`；Vditor 配置 `cdn: window.elitor.vditorCdn`、`cache:{enable:false}`、`lang:'zh_CN'`。
- **Word 导出必须在主进程**：docx/jszip 的 `nodebuffer` 类型依赖全局 `Buffer`，渲染进程无 Node 集成会抛 “nodebuffer is not supported” 且 UI 无反馈（踩过，用户报"导出没反应"）。渲染进程只传 `{markdown, suggestedName}`，主进程 `src/word-export.ts` 生成后弹保存对话框写文件。
- **导出/导入命令必须有 try/catch + 状态栏提示**，禁止静默失败（用户明确抱怨过）。
- **图片策略**：上传/粘贴一律转 base64 内嵌（单文件便携）；预览与 PDF 导出时把相对/Windows 绝对路径重写为 `file://`（`fixImages` + 按文档目录算 linkBase）。
- **绿色便携**：主进程在 `app.isPackaged` 时把 userData/crashDumps/logs 重定向到 exe 旁 `userData/`；卸载=删目录。单实例锁 + argv 解析（拖 .md/.txt 到图标或命令行传参打开）；窗口内拖放打开时要把 Vditor 编辑器区域内的拖放留给编辑器。
- **未保存守卫**：渲染进程改文档 → `doc:modified` 上报 isDirty → 窗口 close 时 preventDefault + 确认对话框（保存/不保存/取消），与新建/打开/导入/退出联动。
- **视图枚举**：`'preview'|'source'|'wysiwyg'|'split'`；编辑器用 `key={`${view}-${filePath??'untitled'}`}` 强制重挂载。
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
9. **electron-packager 目标目录占用** → 用户可能正开着旧版 exe；打包失败先查 `Get-Process -Name Elitor` 和 `out\Elitor-win32-x64` 占用，不要直接杀用户进程（有未保存内容风险），必要时提示用户关闭。
10. **App.tsx 欢迎文档模板串尾有杂散 ``` 行会触发 TS 语法错误** → 编辑该文件后必跑 `npm run lint`。

## 7. 验证方法（交付前必做）

- **开发模式冒烟**：`npm start`（带 `ELECTRON_ENABLE_LOGGING=1`）→ EnumWindows 确认标题为 `未命名.md — Elitor`（说明 React 挂载+document.title 生效）→ 控制台无未处理异常。
- **打包版冒烟**：直接启动 `out\Elitor-win32-x64\Elitor.exe` → 同上查窗口标题 + stderr 无错误 → 结束后确认进程全部退出（否则 zip 会被占用）→ `Compress-Archive` 生成 `release\Elitor-绿色版-win32-x64.zip`（约 158 MB）。
- **端到端导出验证**：开发模式带 `-- --remote-debugging-port=9222` 启动，用 CDP（`Runtime.evaluate` 调 `window.elitor.exportWord({markdown, suggestedName})`）触发，EnumWindows 确认原生"保存文件"对话框弹出即链路通。
- **交付**：zip + README 经 `present_files` 交付；交付说明写清验证方式与已知边界。

## 8. 产物与交付位置

- 开发产物：`.vite/`（构建中间产物，勿手改）。
- 打包产物：`out\Elitor-win32-x64\`（绿色文件夹，`Elitor.exe` 直接可跑）。
- 交付 zip：`release\Elitor-绿色版-win32-x64.zip`。
- 文档：`README.md`（用户可见，改架构必须同步更新）、本文件 `CLAUDE.md`。

## 9. 已知边界（对用户如实说明）

- 应用未签名 → SmartScreen 提示属正常。
- Word 导出是自写解析器，覆盖常用语法（标题/表格/代码块/引用/列表/行内样式），极端复杂文档建议用预览核对。
- 字体渲染依赖系统字体。
