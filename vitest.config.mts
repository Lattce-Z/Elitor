import { defineConfig } from 'vitest/config';

// 单元测试只覆盖「不依赖 Electron 运行时」的纯逻辑：
//   主进程的 HTML 组装（node 环境，有 fs/Buffer）
//   渲染进程的路径语义与图片 src 修正（jsdom 环境，需要 window / DOM）
// 真实渲染链路（Vditor 出图、PDF 打印）仍靠 CDP 冒烟，不在单测里重造。
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
  },
});
