import { useEffect, useRef } from 'react';
import { renderMarkdownToHtml } from '../lib/markdown';

interface Props {
  value: string;
  baseDir: string | null;
  /** 上抛内容根（同时是滚动容器），供目录面板扫描标题 */
  onContentRoot?: (el: HTMLElement | null) => void;
}

// 纯预览模式：只读渲染，相对图片路径自动解析为绝对路径
export function PreviewView({ value, baseDir, onContentRoot }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);

  // 同 VditorView：回调走 ref 镜像，不进 effect 依赖
  const onRootRef = useRef(onContentRoot);
  onRootRef.current = onContentRoot;

  // 容器元素身份稳定（内容只是被反复 innerHTML 覆盖），只在挂载/卸载时上报
  useEffect(() => {
    onRootRef.current?.(hostRef.current);
    return () => onRootRef.current?.(null);
  }, []);

  useEffect(() => {
    let alive = true;
    const timer = setTimeout(async () => {
      const html = await renderMarkdownToHtml(value, baseDir);
      if (alive && hostRef.current) hostRef.current.innerHTML = html;
    }, 120);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [value, baseDir]);

  return <div ref={hostRef} className="preview-pane vditor-reset" />;
}
