// 第三方无类型浏览器构建的声明
declare module 'mammoth/mammoth.browser.js' {
  export function convertToHtml(input: {
    arrayBuffer: ArrayBuffer;
  }): Promise<{ value: string; messages: unknown[] }>;
  export function convertToMarkdown(input: {
    arrayBuffer: ArrayBuffer;
  }): Promise<{ value: string; messages: unknown[] }>;
}

declare module 'mammoth/mammoth.browser' {
  export * from 'mammoth/mammoth.browser.js';
}
