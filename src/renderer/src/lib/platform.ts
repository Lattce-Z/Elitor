// 平台判定与 UI 文案里的修饰键显示。
// preload 在页面脚本之前执行，模块顶层读取 window.elitor.platform 是安全的。
export const isMac = window.elitor.platform === 'darwin';

/** 快捷键修饰键：macOS 显示 ⌘，其余显示 Ctrl */
export const MOD = isMac ? '⌘' : 'Ctrl';
