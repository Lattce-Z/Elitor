const path = require('path');

module.exports = {
  // 默认 out/；VSCode 打开/索引 out/ 下的 app.asar 会锁文件导致 EBUSY，
  // 可用 ELITOR_OUT_DIR=out-verify 临时换目录验证打包。
  outDir: process.env.ELITOR_OUT_DIR || 'out',
  packagerConfig: {
    asar: true,
    name: 'Elitor',
    executableName: 'Elitor',
    appBundleId: 'com.elitor.app',
    // 不要写扩展名：electron-packager 会按平台选 icon.ico（win32）/ icon.icns（darwin）。
    // 由 scripts/generate-icon.py 生成，勿手改。
    icon: path.resolve(__dirname, 'assets', 'icon'),
    // 直接构建到 out/Elitor-win32-x64，避免 staging 目录跨盘 rename 被系统/杀软瞬时锁定
    tmpdir: false,
    // Vditor 运行时（代码高亮/公式/图标）需从本地拉取资源，
    // 把整个 vditor 包作为额外资源复制到 resources/vditor；
    // assets 供主进程设置 BrowserWindow 窗口/任务栏图标（resources/assets/icon.png）
    extraResource: [
      path.resolve(__dirname, 'node_modules', 'vditor'),
      path.resolve(__dirname, 'assets'),
    ],
    win32metadata: {
      ProductName: 'Elitor',
      CompanyName: 'Elitor',
    },
    // 仅 macOS 生效：声明文档类型，Finder 的「打开方式」才能列出 Elitor
    extendInfo: {
      CFBundleDocumentTypes: [
        {
          CFBundleTypeName: 'Markdown Document',
          CFBundleTypeRole: 'Editor',
          LSHandlerRank: 'Alternate',
          CFBundleTypeExtensions: ['md', 'markdown', 'mdown', 'mkd', 'txt', 'text'],
          LSItemContentTypes: ['net.daringfireball.markdown', 'public.plain-text'],
        },
      ],
      LSApplicationCategoryType: 'public.app-category.productivity',
    },
  },
  rebuildConfig: {},
  makers: [
    // Windows：绿色 zip
    {
      name: '@electron-forge/maker-zip',
      platforms: ['win32'],
    },
    // Windows：Squirrel 安装版（ElitorSetup.exe，装到 %LOCALAPPDATA%\Elitor，
    // 安装/更新时由主进程注册 .md 文件关联；数据放 %APPDATA%\Elitor，升级不丢）
    {
      name: '@electron-forge/maker-squirrel',
      platforms: ['win32'],
      config: {
        // 不要写小写 elitor：安装目录、快捷方式、控制面板显示名都由它决定
        name: 'Elitor',
        title: 'Elitor',
        setupExe: 'ElitorSetup.exe',
        setupIcon: path.resolve(__dirname, 'assets', 'icon.ico'),
        iconUrl: 'https://raw.githubusercontent.com/Lattce-Z/Elitor/main/assets/icon.ico',
        // Squirrel 的 MSI 只是附赠品，安装版用 Setup.exe 即可（也避免依赖外置 WiX）
        noMsi: true,
        description: '本地桌面 Markdown 编辑器',
        authors: 'Elitor',
      },
    },
    // macOS：dmg 安装包（需在 macOS 上构建）
    {
      name: '@electron-forge/maker-dmg',
      platforms: ['darwin'],
      config: {
        name: 'Elitor',
        icon: path.resolve(__dirname, 'assets', 'icon.icns'),
      },
    },
    // Ubuntu/Debian：deb 安装包（需在 Linux 上构建）
    {
      name: '@electron-forge/maker-deb',
      platforms: ['linux'],
      config: {
        options: {
          name: 'elitor',
          productName: 'Elitor',
          // Linux 可执行文件名来自 packagerConfig.executableName（Elitor，大小写敏感）；
          // electron-installer-debian 默认按 package.json name 找小写 elitor，必须显式指定。
          bin: 'Elitor',
          genericName: 'Markdown Editor',
          section: 'editors',
          categories: ['Office', 'TextEditor'],
          // 选项名是单数 mimeType（electron-installer-debian 4.x）
          mimeType: ['text/markdown'],
          icon: path.resolve(__dirname, 'assets', 'icon.png'),
          maintainer: 'Lattce-Z <Lattce-Z@users.noreply.github.com>',
          homepage: 'https://github.com/Lattce-Z/Elitor',
        },
      },
    },
  ],
  plugins: [
    {
      name: '@electron-forge/plugin-vite',
      config: {
        build: [
          {
            entry: 'src/main.ts',
            config: 'vite.main.config.ts',
            target: 'main',
          },
          {
            entry: 'src/preload.ts',
            config: 'vite.preload.config.ts',
            target: 'preload',
          },
        ],
        renderer: [
          {
            name: 'main_window',
            config: 'vite.renderer.config.ts',
          },
        ],
      },
    },
  ],
};
