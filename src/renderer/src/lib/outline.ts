// 渲染进程：目录（大纲）
//
// 直接从「当前视图已经渲染出来的 DOM」里读标题，不对 Markdown 源码做文本解析。
// 好处是目录节点与正文标题天然一一对应：点击跳转、滚动反高亮操作的都是真实元素，
// 不存在「解析出的标题」和「渲染出的标题」对不齐的问题（setext 标题、行内标记、
// 代码块里的 #、未闭合围栏、引用块内标题等边界情况全部自动正确）。

export interface OutlineNode {
  /** 折叠状态与 React key；同一标题在重建之间保持稳定 */
  key: string;
  /** 1..6 */
  level: number;
  text: string;
  el: HTMLHeadingElement;
  /** 相对滚动内容顶部的绝对偏移。构建时算一次，滚动时纯算术，不再读布局 */
  top: number;
  children: OutlineNode[];
}

export interface Outline {
  tree: OutlineNode[];
  /** 文档顺序的扁平列表，供反高亮扫描 */
  flat: OutlineNode[];
}

const HEADING_RE = /^H[1-6]$/;

// 零宽空格 / BOM：Vditor 会往标题里塞这些不可见字符，统一按码点剔除
// （用码点判断而不是写进正则，免得源码里混入不可见字符）
function normalize(text: string | null): string {
  const kept = Array.from(text ?? '').filter((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code !== 0x200b && code !== 0xfeff;
  });
  return kept.join('').replace(/\s+/g, ' ').trim();
}

// 内容绝对偏移：与当前滚动位置无关（root.getBoundingClientRect().top 与 root.scrollTop
// 同时变化、相减抵消），所以可以缓存。比 offsetTop 稳 —— offsetTop 受 offsetParent
// 影响，Vditor 内部有多层 position:relative，会算错。
function offsetIn(root: HTMLElement, el: HTMLElement): number {
  return el.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop;
}

/**
 * 扫描 root 的直接子节点里的标题，折成树。
 *
 * 只取直接子节点（与 Vditor 自带大纲 outlineRender 遍历 contentElement.children 的
 * 语义一致）：代码块、引用块内的标题不会混进来，与正文渲染结果保持一致。
 */
export function buildOutline(root: HTMLElement): Outline {
  const heads = Array.from(root.children).filter(
    (el): el is HTMLHeadingElement => HEADING_RE.test(el.tagName),
  );

  const seen = new Map<string, number>();
  const flat: OutlineNode[] = [];
  const tree: OutlineNode[] = [];
  const stack: OutlineNode[] = [];

  for (const el of heads) {
    const text = normalize(el.textContent);
    if (!text) continue;

    const level = Number(el.tagName[1]);
    // key 用「层级 + 文本」，重复标题自动加 #n
    const base = `${level}|${text}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);

    const node: OutlineNode = {
      key: n === 1 ? base : `${base}#${n}`,
      level,
      text,
      el,
      top: offsetIn(root, el),
      children: [],
    };
    flat.push(node);

    while (stack.length > 0 && stack[stack.length - 1].level >= level) stack.pop();
    const parent = stack[stack.length - 1];
    if (parent) parent.children.push(node);
    else tree.push(node);
    stack.push(node);
  }

  return { tree, flat };
}

/** 结构签名：标题没变就不必 setState 重渲染整棵树（打字时避免抖动） */
export function outlineSignature(flat: OutlineNode[]): string {
  return flat.map((n) => n.key).join('\n');
}

/**
 * 跳转到标题。直接赋值 scrollTop，不用 behavior:'smooth'：
 * 平滑滚动的中间态会让反高亮来回跳。
 */
export function jumpToHeading(root: HTMLElement, el: HTMLElement): void {
  root.scrollTop = offsetIn(root, el);
}

/** 当前章节：flat 按文档顺序且 top 单调不减，线性扫到第一个越过阈值的为止 */
export function activeKeyFromScroll(root: HTMLElement, flat: OutlineNode[]): string | null {
  if (flat.length === 0) return null;

  const maxScroll = root.scrollHeight - root.clientHeight;
  const y = root.scrollTop;
  // 触底：最后一段可能永远越不过阈值，直接高亮最后一个。
  // 必须先判「确实可滚」：内容不足一屏时 maxScroll 为 0，不加这个前提会把「没得滚」
  // 误判成「已滚到底」，短文档一打开就高亮最后一项（而用户明明在顶部）。
  if (maxScroll > 4 && maxScroll - y <= 4) return flat[flat.length - 1].key;

  let active = flat[0].key;
  for (const node of flat) {
    if (node.top <= y + 4) active = node.key;
    else break;
  }
  return active;
}

/** 收集所有「有子节点」的 key，供「全部折叠 / 全部展开」使用 */
export function parentKeys(tree: OutlineNode[]): string[] {
  const keys: string[] = [];
  const walk = (nodes: OutlineNode[]) => {
    for (const node of nodes) {
      if (node.children.length > 0) {
        keys.push(node.key);
        walk(node.children);
      }
    }
  };
  walk(tree);
  return keys;
}
