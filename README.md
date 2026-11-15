# Elitor —— 本地桌面 Markdown 编辑器（绿色便携版）

## 一、这是什么

一个本地运行的桌面 Markdown 编辑器，基于 Electron + Vditor 构建，**绿色免安装**、**完全离线可用**（不依赖任何网络 CDN，所有编辑器资源随包携带）。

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

## 二、绿色版使用说明（最终用户）

1. 解压 `Elitor-绿色版-win32-x64.zip`，双击 `Elitor.exe` 即可运行，**无需安装**。
2. 数据全部保存在 exe 旁边的 `userData` 文件夹内（文档历史、最近文件等）。
3. 卸载 = 删除整个文件夹，**不留任何系统残留**（不写注册表、不装系统服务）。
4. 想把某个 Markdown 文件用 Elitor 打开：直接把文件拖到 `Elitor.exe` 图标上，或拖进编辑器窗口。
5. 首次运行若被 SmartScreen 提示，属正常现象（未签名程序），点“更多信息 → 仍要运行”即可。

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
│        │  ├─ outline.ts            # 从渲染 DOM 生成目录树 + 跳转 / 滚动定位
│        │  └─ ui.ts                 # 工具函数
│        └─ styles/index.css         # Tailwind 4 @theme + Vditor 样式覆写
├─ assets/                           # 应用图标（icon.png 源图 + icon.ico 打包用）
├─ scripts/generate-icon.py          # 生成 assets/icon.png 与 icon.ico（Python + Pillow）
├─ forge.config.js                   # Electron Forge 打包配置（绿色便携、vditor 随包）
├─ vite.{main,preload,renderer}.config.ts  # Vite 构建配置（产物名由 Forge 插件接管）
├─ tsconfig.json
├─ .npmrc                           # electron 二进制镜像（npmmirror）
└─ reqiute.md                        # 原始需求文档
```

## 四、开发 / 构建命令

环境要求：Node.js ≥ 22（本项目在 Node 22.23.2 / npm 10.9.8 验证）。

```bash
# 0) 重新生成应用图标（可选，需要 Python + Pillow；产物写入 assets/）
python scripts/generate-icon.py

# 1) 安装依赖（electron 二进制走 npmmirror 镜像）
npm install

# 2) 开发模式（热更新，自动拉起应用）
npm start

# 3) 类型检查（tsc --noEmit）
npm run lint

# 4) 打包绿色文件夹（out/Elitor-win32-x64/）
npm run package

# 5) 打 zip 压缩包（out/make/zip/win32/x64/…）
npm run make
```

> 若镜像下载失败，先确认 `.npmrc` 中的 `electron_mirror=https://npmmirror.com/mirrors/electron/` 存在；
> 或在执行 `npm start / package / make` 前设置环境变量
> `ELECTRON_MIRROR=https://npmmirror.com/mirrors/electron/`。

### 命名规范（约定）

- 文件名一律小写连字符：`vite.main.config.ts`、`VditorView.tsx`（React 组件用 PascalCase）。
- 渲染进程常量/枚举用驼峰：`type View = 'preview' | 'source' | 'wysiwyg' | 'split'`。
- 主进程 IPC 通道用 `动词:对象` 冒号小写命名，如 `doc:save`、`file:exportPdf`、`menu:command`。
- 产物目录：`out/`（打包文件夹）、`release/`（交付 zip）、`.vite/`（构建中间产物）。

### 关键实现说明

- **产物名约束（勿改）**：主进程构建产物固定为 `.vite/build/main.cjs`、preload 固定为
  `.vite/build/preload.cjs`、渲染页面在 `.vite/renderer/main_window/index.html`。
  `package.json` 的 `main` 指向 `.vite/build/main.cjs`。**不要**在 vite 配置里自定义
  `build.lib`/`fileName`，否则会覆盖 Forge 插件的命名约定导致 preload 路径失效。
- **Vditor 本地化**：打包时通过 `forge.config.js` 的 `extraResource` 把 `node_modules/vditor`
  复制到 `resources/vditor`；主进程按 `app.isPackaged` 决定注入的 `--vditor-cdn=file://…` 路径。
- **应用图标**：`assets/icon.png`（2048×2048 源图）与 `assets/icon.ico`（多尺寸 16–256）
  均由 `python scripts/generate-icon.py` 生成，**勿手改**。`forge.config.js` 的
  `packagerConfig.icon` 指向 `.ico`（Windows 的 exe 图标只认 ICO）；主进程
  `BrowserWindow.icon` 用 PNG——开发模式读项目 `assets/`，打包版读 `resources/assets/`
  （`extraResource` 把整个 `assets/` 随包带出，asar 内没有 assets）。
- **图片策略**：上传/粘贴图片一律转 base64 内嵌进 Markdown，保证单文件可迁移；
  所见即所得视图里手写或填入的本地图片路径（相对/绝对）也会被主进程 `image:read`
  读成 base64 自动内嵌；预览与 PDF 导出时把尚未内嵌的相对/绝对路径图片重写为 `file://` 才能显示。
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
- **绿色便携**：主进程将 `userData`、日志、崩溃转储重定向到 exe 旁 `userData/` 目录。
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

- 已在 Windows 11 x64、Node 22 环境验证：开发模式启动无控制台错误；打包版
  `Elitor.exe` 独立运行正常（窗口标题、渲染进程、离线资源加载均确认）。
- **Word 导出实测**：用真实文档（含中文、代码块、转义符）经真实 UI 链路触发导出，
  已确认主进程成功生成 docx 并弹出保存对话框。
- **目录实测**：经 CDP 驱动真实运行中的应用逐项验证通过——树结构与层级缩进、展开折叠
  （单项 / 全部）、点击跳转、滚动反高亮（顶 / 中 / 底）、面板自身随高亮自动滚动、
  开合状态持久化、源码 / 分栏视图下不显示且工具栏按钮置灰、菜单与 `Ctrl+Shift+O`
  （主进程触发菜单项）切换、代码块与引用块内标题不混入、重名标题各自跳转正确、
  整体替换 DOM 后仍可跳转、无标题时的空态提示。
- 已知边界：
  - 字体渲染依赖系统字体（代码高亮字体优先等宽字体栈）。
  - Word 导出基于自写的 Markdown→docx 解析器，覆盖常用语法；极端复杂文档建议用预览核对。
  - 应用未签名，分发给他人时 SmartScreen 会提示。

## 六、License

MIT
