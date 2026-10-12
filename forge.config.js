const path = require('path');

module.exports = {
  packagerConfig: {
    asar: true,
    name: 'Elitor',
    executableName: 'Elitor',
    appBundleId: 'com.elitor.app',
    // 直接构建到 out/Elitor-win32-x64，避免 staging 目录跨盘 rename 被系统/杀软瞬时锁定
    tmpdir: false,
    // Vditor 运行时（代码高亮/公式/图标）需从本地拉取资源，
    // 把整个 vditor 包作为额外资源复制到 resources/vditor
    extraResource: [path.resolve(__dirname, 'node_modules', 'vditor')],
    win32metadata: {
      ProductName: 'Elitor',
      CompanyName: 'Elitor',
    },
  },
  rebuildConfig: {},
  makers: [
    {
      name: '@electron-forge/maker-zip',
      platforms: ['win32'],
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
