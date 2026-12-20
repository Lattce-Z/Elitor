// 主进程：Markdown -> docx 生成（在主进程 Node 环境中运行，docx/jszip 可用 Buffer）
// 样式目标：与 Vditor light 主题的渲染效果（.vditor-reset）视觉对齐，
// 颜色/字号/间距取自 vditor/dist/index.css。
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

/* ------------------------------------------------------------------ */
/* 与 Vditor light 预览对齐的视觉常量                                    */
/* 基准：预览正文 15px ≈ 11.25pt；docx 字号单位 half-point（1pt = 2）      */
/* 颜色无 # 前缀；spacing 单位 twips（1pt = 20）                          */
/* ------------------------------------------------------------------ */
const INK = '24292E'; // 正文/标题字色（Vditor .vditor-reset color）
const MUTED = '6A737D'; // 引用字色（Vditor blockquote color）
const BORDER_TABLE = 'DFE2E5'; // 表格单元格边框（Vditor table td/th border）
const THEAD_BG = 'F6F8FA'; // 表头背景（GitHub 风格表头）
const STRIPE_BG = 'FAFBFC'; // 表格奇数行背景（Vditor table tr background）
const CODE_BG = 'F6F8FA'; // 代码块背景（hljs github pre 背景）
const BORDER_QUOTE = 'EAECEF'; // 引用左边线（Vditor blockquote border-left）
const BORDER_HR = 'D0D7DE'; // 分隔线颜色
const FONT_ASCII = 'Segoe UI'; // 西文字体（应用 body 字体栈首项）
const FONT_EA = 'Microsoft YaHei'; // 东亚字体（预览字体栈中的微软雅黑）
const FONT_MONO = 'Consolas'; // 等宽字体（预览代码字体栈首项）

const BODY_SIZE = 22; // 正文 11pt（预览 15px）
const BODY_LINE = 408; // 行距 1.7（与 .vditor-reset 正文行高一致）
const PARA_AFTER = 240; // 段后 12pt（预览 p margin-bottom 16px）
const HEAD_BEFORE = 360; // 标题段前 18pt（预览 h margin-top 24px）
const HEAD_AFTER = 240; // 标题段后 12pt（预览 h margin-bottom 16px）
const HEAD_LINE = 300; // 标题行距 1.25（预览 h line-height）
const CODE_SIZE = 19; // 行内/块代码 9.5pt（预览 85% × 11pt）
const CODE_LINE = 360; // 代码块行距 1.5
const LIST_AFTER = 80; // 列表项段后 4pt（预览 li + li margin-top 0.25em）

// 标题字号（half-points）：h1 1.75em → 20pt … h6 1em → 11.5pt（按预览 15px 基准换算）
const HEADING_SIZE: Record<number, number> = { 1: 39, 2: 35, 3: 31, 4: 28, 5: 25, 6: 23 };

interface InlineTok {
  text: string;
  bold?: boolean;
  italic?: boolean;
  strike?: boolean;
  code?: boolean;
  color?: string;
  /** 图片（解码后的位图 + 像素尺寸），存在时忽略 text 之外字段 */
  image?: { buf: Buffer; type: 'png' | 'jpg' | 'gif' | 'bmp'; width: number; height: number };
}

type ImgType = 'png' | 'jpg' | 'gif' | 'bmp';

function detectImgType(buf: Buffer): ImgType | null {
  if (buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.length >= 6 && buf.toString('ascii', 0, 3) === 'GIF') return 'gif';
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) return 'bmp';
  return null;
}

// 解析位图真实像素尺寸（PNG/JPEG/GIF/BMP/WebP），供 docx ImageRun 使用
function parseImageSize(buf: Buffer, type: ImgType): { width: number; height: number } | null {
  if (type === 'png' && buf.length >= 24) {
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (type === 'gif' && buf.length >= 10) {
    return { width: buf.readUInt16LE(6), height: buf.readUInt16LE(8) };
  }
  if (type === 'bmp' && buf.length >= 26) {
    return { width: buf.readInt32LE(18), height: Math.abs(buf.readInt32LE(22)) };
  }
  if (type === 'jpg' && buf.length >= 4) {
    let off = 2;
    while (off + 9 < buf.length) {
      if (buf[off] !== 0xff) { off++; continue; }
      const marker = buf[off + 1];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x01) { off += 2; continue; }
      const len = buf.readUInt16BE(off + 2);
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);
      if (isSof && len >= 7) {
        return { height: buf.readUInt16BE(off + 5), width: buf.readUInt16BE(off + 7) };
      }
      off += 2 + len;
    }
  }
  return null;
}

// 归一化图片地址：Markdown 里含空格的地址常写成 `![x](<图片/a b.png>)`，
// 尖括号只是语法包裹，不是路径的一部分；`%20` 等编码也要还原成真实文件名。
function normalizeImgRef(raw: string): string {
  let s = raw.trim();
  if (s.startsWith('<') && s.endsWith('>')) s = s.slice(1, -1).trim();
  if (!/^data:/i.test(s) && s.includes('%')) {
    try {
      s = decodeURIComponent(s);
    } catch {
      /* 文件名本身含 %，保持原样 */
    }
  }
  return s;
}

// 解析图片引用为位图 Buffer：支持 data URL / http(s) / 本地路径（相对路径按文档目录 baseDir 解析）
async function resolveImageBuf(url: string, baseDir: string | null): Promise<Buffer | null> {
  if (url.startsWith('data:')) {
    const dm = /^data:image\/[^;,]+;base64,(.*)$/s.exec(url);
    if (!dm || !dm[1]) return null;
    try {
      return Buffer.from(dm[1], 'base64');
    } catch {
      return null;
    }
  }
  if (/^https?:\/\//i.test(url)) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      const ab = await res.arrayBuffer();
      return Buffer.from(ab);
    } catch {
      return null;
    }
  }
  let abs: string | null = null;
  if (/^file:/i.test(url)) {
    try {
      abs = fileURLToPath(url); // 手写的 file:// 图片
    } catch {
      return null;
    }
  } else if (/^[a-zA-Z]:[\\/]/.test(url) || /^[\\/]{2}/.test(url)) {
    abs = url; // Windows 盘符 / UNC
  } else if (process.platform !== 'win32' && url.startsWith('//')) {
    return null; // POSIX 上的协议相对地址，不是本地文件
  } else if (process.platform !== 'win32' && url.startsWith('/')) {
    abs = url; // POSIX 绝对路径
  } else if (baseDir) {
    // Windows 写的相对路径（assets\a.png）在 POSIX 上也能解析
    const rel = process.platform === 'win32' ? url : url.replace(/\\/g, '/');
    abs = path.resolve(baseDir, rel.replace(/^[\\/]+/, ''));
  }
  if (!abs) return null;
  try {
    const stat = await fs.stat(abs);
    if (!stat.isFile() || stat.size > 20 * 1024 * 1024) return null; // 防超大图
    return await fs.readFile(abs);
  } catch {
    return null;
  }
}

// 行内 Markdown 解析：粗体/斜体/删除线/行内代码/链接/图片
async function parseInline(text: string, baseDir: string | null): Promise<InlineTok[]> {
  const toks: InlineTok[] = [];
  const re =
    /(\*\*\*.+?\*\*\*|\*\*.+?\*\*|~~.+?~~|`.+?`|\*[^*\n]+\*|!\[[^\]]*\]\([^)]*\)|\[[^\]]*\]\([^)]*\))/g;
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) toks.push({ text: text.slice(last, m.index) });
    const tok = m[0];
    last = m.index + tok.length;
    if (tok.startsWith('![')) {
      const alt = /^!\[([^\]]*)\]/.exec(tok)?.[1] || '图片';
      const url = normalizeImgRef(/^!\[[^\]]*\]\(([^)]*)\)/.exec(tok)?.[1] ?? '');
      const buf = await resolveImageBuf(url, baseDir);
      const type = buf ? detectImgType(buf) : null;
      const size = buf && type ? parseImageSize(buf, type) : null;
      if (buf && type && size) {
        toks.push({ text: '', image: { buf, type, ...size } });
      } else {
        toks.push({ text: alt, italic: true, color: '64748b' }); // 无法解码时回退为文件名灰字
      }
    } else if (tok.startsWith('[')) {
      const mm = /^\[([^\]]*)\]\(([^)]*)\)/.exec(tok);
      if (mm) toks.push({ text: `${mm[1]}（${mm[2]}）`, color: '0f766e' });
    } else if (tok.startsWith('***')) {
      toks.push({ text: tok.slice(3, -3), bold: true, italic: true });
    } else if (tok.startsWith('**')) {
      toks.push({ text: tok.slice(2, -2), bold: true });
    } else if (tok.startsWith('~~')) {
      toks.push({ text: tok.slice(2, -2), strike: true });
    } else if (tok.startsWith('`')) {
      toks.push({ text: tok.slice(1, -1), code: true });
    } else if (tok.startsWith('*')) {
      toks.push({ text: tok.slice(1, -1), italic: true });
    }
  }
  if (last < text.length) toks.push({ text: text.slice(last) });
  return toks;
}

const FONT_BODY = { ascii: FONT_ASCII, eastAsia: FONT_EA, hAnsi: FONT_ASCII };

// 行内 token → TextRun / ImageRun：正文/行内代码统一走预览字体与字号
async function inlineRuns(
  text: string,
  baseDir: string | null,
  opts?: { color?: string; bold?: boolean },
): Promise<(TextRun | ImageRun)[]> {
  const runs: (TextRun | ImageRun)[] = [];
  for (const t of await parseInline(text, baseDir)) {
    if (t.image) {
      // 超宽图等比缩放到 Word 页面可用宽度（约 6 英寸 @96dpi = 480px）
      let { width, height } = t.image;
      const MAX_W = 480;
      if (width > MAX_W) {
        height = Math.max(1, Math.round((height * MAX_W) / width));
        width = MAX_W;
      }
      runs.push(new ImageRun({ type: t.image.type, data: t.image.buf, transformation: { width, height } }));
      continue;
    }
    const run: {
      text: string;
      bold?: boolean;
      italics?: boolean;
      strike?: boolean;
      color: string;
      size: number;
      font: typeof FONT_BODY | string;
    } = {
      text: t.text,
      bold: opts?.bold ?? t.bold,
      italics: t.italic,
      strike: t.strike,
      color: opts?.color ?? t.color ?? INK,
      size: t.code ? CODE_SIZE : BODY_SIZE,
      font: t.code ? FONT_MONO : FONT_BODY,
    };
    runs.push(new TextRun(run));
  }
  return runs;
}

const HEADING_MAP: Record<number, (typeof HeadingLevel)[keyof typeof HeadingLevel]> = {
  1: HeadingLevel.HEADING_1,
  2: HeadingLevel.HEADING_2,
  3: HeadingLevel.HEADING_3,
  4: HeadingLevel.HEADING_4,
  5: HeadingLevel.HEADING_5,
  6: HeadingLevel.HEADING_6,
};

function codeParagraph(codeLines: string[]): Paragraph {
  const runs: TextRun[] = codeLines.map((line, idx) =>
    new TextRun({
      text: line,
      font: FONT_MONO,
      size: CODE_SIZE,
      break: idx === codeLines.length - 1 ? 0 : 1,
    }),
  );
  return new Paragraph({
    children: runs,
    shading: { type: ShadingType.CLEAR, fill: CODE_BG },
    indent: { left: 120 },
    spacing: { before: PARA_AFTER, after: PARA_AFTER, line: CODE_LINE },
  });
}

const TABLE_BORDER = { style: BorderStyle.SINGLE, size: 6, color: BORDER_TABLE };

async function buildTable(header: string[], rows: string[][], baseDir: string | null): Promise<Table> {
  const cols = Math.max(1, header.length);
  const pad = (r: string[]) => {
    while (r.length < cols) r.push('');
    return r.slice(0, cols);
  };
  const cell = async (text: string, isHead: boolean, bg?: string) =>
    new TableCell({
      shading: bg ? { type: ShadingType.CLEAR, fill: bg } : undefined,
      margins: { top: 90, bottom: 90, left: 195, right: 195 }, // 预览 td/th padding 6px 13px
      children: [new Paragraph({ children: await inlineRuns(text, baseDir, { bold: isHead }) })],
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: TABLE_BORDER,
      bottom: TABLE_BORDER,
      left: TABLE_BORDER,
      right: TABLE_BORDER,
      insideHorizontal: TABLE_BORDER,
      insideVertical: TABLE_BORDER,
    },
    rows: [
      new TableRow({
        tableHeader: true,
        children: await Promise.all(pad(header).map((c) => cell(c, true, THEAD_BG))),
      }),
      // 预览斑马纹：奇数数据行 #fafbfc，偶数行白
      ...(await Promise.all(
        rows.map(
          async (r, i) =>
            new TableRow({
              children: await Promise.all(
                pad(r).map((c) => cell(c, false, i % 2 === 0 ? STRIPE_BG : undefined)),
              ),
            }),
        ),
      )),
    ],
  });
}

export async function mdToDocxBuffer(md: string, baseDir: string | null = null): Promise<Uint8Array> {
  const lines = md.split(/\r?\n/);
  const children: (Paragraph | Table)[] = [];
  let paraBuffer: string[] = [];
  let i = 0;

  const flushPara = async () => {
    if (paraBuffer.length > 0) {
      children.push(
        new Paragraph({
          children: await inlineRuns(paraBuffer.join(' '), baseDir),
          spacing: { after: PARA_AFTER, line: BODY_LINE },
        }),
      );
      paraBuffer = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    // 代码围栏
    if (/^\s*```/.test(line)) {
      await flushPara();
      const code: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) {
        code.push(lines[i]);
        i++;
      }
      i++; // 跳过结束围栏
      children.push(codeParagraph(code));
      continue;
    }

    // 标题
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) {
      await flushPara();
      const level = h[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      children.push(
        new Paragraph({
          heading: HEADING_MAP[level],
          spacing: { before: HEAD_BEFORE, after: HEAD_AFTER, line: HEAD_LINE },
          // 显式覆盖 Word 内置 Heading 主题样式（默认蓝色）：预览是黑色加粗
          children: await inlineRuns(h[2], baseDir, { color: INK, bold: true }),
        }),
      );
      i++;
      continue;
    }

    // 分隔线
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      await flushPara();
      children.push(
        new Paragraph({
          border: { bottom: { color: BORDER_HR, style: BorderStyle.SINGLE, size: 12 } },
          spacing: { before: HEAD_BEFORE, after: HEAD_AFTER },
          children: [],
        }),
      );
      i++;
      continue;
    }

    // 表格
    if (line.trim().startsWith('|') && i + 1 < lines.length && /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[i + 1])) {
      await flushPara();
      const splitRow = (s: string) =>
        s.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const header = splitRow(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(splitRow(lines[i]));
        i++;
      }
      children.push(await buildTable(header, rows, baseDir));
      continue;
    }

    // 引用
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (quote) {
      await flushPara();
      children.push(
        new Paragraph({
          indent: { left: 240 },
          border: { left: { style: BorderStyle.SINGLE, size: 24, color: BORDER_QUOTE } },
          children: await inlineRuns(quote[1], baseDir, { color: MUTED }),
          spacing: { after: PARA_AFTER },
        }),
      );
      i++;
      continue;
    }

    // 无序列表
    const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
    if (ul) {
      await flushPara();
      children.push(
        new Paragraph({
          numbering: { reference: 'bullet-list', level: 0 },
          children: await inlineRuns(ul[1], baseDir),
          spacing: { after: LIST_AFTER },
        }),
      );
      i++;
      continue;
    }

    // 有序列表
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (ol) {
      await flushPara();
      children.push(
        new Paragraph({
          numbering: { reference: 'ordered-list', level: 0 },
          children: await inlineRuns(ol[1], baseDir),
          spacing: { after: LIST_AFTER },
        }),
      );
      i++;
      continue;
    }

    if (!line.trim()) {
      await flushPara();
      i++;
      continue;
    }

    paraBuffer.push(line.trim());
    i++;
  }
  await flushPara();

  const doc = new Document({
    numbering: {
      config: [
        {
          reference: 'bullet-list',
          levels: [
            {
              level: 0,
              format: 'bullet',
              text: '•',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 360, hanging: 360 } } },
            },
          ],
        },
        {
          reference: 'ordered-list',
          levels: [
            {
              level: 0,
              format: 'decimal',
              text: '%1.',
              alignment: AlignmentType.LEFT,
              style: { paragraph: { indent: { left: 360, hanging: 360 } } },
            },
          ],
        },
      ],
    },
    sections: [{ properties: {}, children }],
  });

  const buf = await Packer.toBuffer(doc);
  return new Uint8Array(buf);
}
