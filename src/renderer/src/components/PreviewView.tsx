import { useEffect, useRef } from 'react';
import { renderMarkdownToHtml } from '../lib/markdown';

interface Props {
  value: string;
  baseDir: string | null;
}

// 纯预览模式：只读渲染，相对图片路径自动解析为绝对路径
export function PreviewView({ value, baseDir }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);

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
