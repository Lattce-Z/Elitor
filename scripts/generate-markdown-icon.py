"""
生成 Markdown 文件图标（白色文档线框 + 蓝色 M），用于 Windows 文件关联的 DefaultIcon。

为什么单独一个图标：
文件图标应该表达"这是一种文件类型"，而不是"这是哪个程序"。VS Code 的 .md
关联图标就是一枚蓝色的 M 字形，装上后同类文件外观统一，且换软件图标时
文件外观不会跟着变。

为什么外面套一圈文档线框：
只画 M 的话图形会把整个方形撑满，跟旁边的文件夹、图片、压缩包放在一起显得
又大又空，也看不出"这是个文件"。外面加纸张轮廓（同 assets/icon.png 那套纯几何
画法：白底 + 灰线框 + 折角），M 就能缩到纸张内部，视觉重量和其它文件图标一致。

构造方式与 scripts/generate-icon.py 保持一致：先按 SUPERSAMPLE 倍画大图再降采样，
避免小尺寸锯齿。

输出：
  assets/icons/MarkdownFile.svg          矢量源，改形状改这里
  assets/icons/MarkdownFile.png          256px 预览（也给 deb/文档用）
  assets/icons/MarkdownFile.ico          多尺寸 ICO（16~256），Windows 关联用
  assets/icons/MarkdownFile-preview.png  各尺寸实拍对照图，仅用于评审

用法：python scripts/generate-markdown-icon.py
"""

from io import BytesIO
import struct
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw

# ---------- 配色 ----------
COLOR = (0x51, 0x9A, 0xBA, 255)          # M 的蓝：Seti 主题里的 markdown
PAGE_FILL = (255, 255, 255, 255)         # 纸张白（深色桌面上也能看清轮廓）
PAGE_STROKE = (0x8A, 0x91, 0x98, 255)    # 纸张线框，中性灰
FOLD_FILL = (0xE3, 0xE8, 0xEC, 255)      # 折角里的浅灰，暗示纸翻起来
FOLD_EDGE = (0xC2, 0xC9, 0xCF, 255)      # 折过来的纸边，比外框浅一档，避免看着像"缺了个窗口"
FOLD_EDGE_RATIO = 0.55   # 折过来的纸边线宽 / 外框线宽

# ---------- 几何（归一化到画布边长 1） ----------
PAGE_LEFT, PAGE_TOP, PAGE_RIGHT, PAGE_BOTTOM = 0.135, 0.055, 0.865, 0.945
FOLD_RATIO = 0.30        # 折角边长 / 纸张宽
RADIUS_RATIO = 0.08      # 纸张圆角 / 纸张宽
M_WIDTH_RATIO = 0.62     # M 宽度 / 纸张宽
M_STROKE_RATIO = 0.22    # M 笔画粗细 / M 宽度
M_MID_Y = 0.63           # 中间 V 的谷底（占 M 高度比例），越大越深
M_INSET_TOP = 0.10       # M 距折角下沿的留白 / 纸张高
M_INSET_BOTTOM = 0.15    # M 距纸张底边的留白 / 纸张高

SUPERSAMPLE = 8
ICON_SIZES = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
PNG_FRAME_MIN_SIZE = 128   # 这个尺寸及以上用 PNG 帧，更小用未压缩 DIB（见 write_ico）

PROJECT_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = PROJECT_ROOT / "assets" / "icons"


def geometry(unit: float, stroke: float) -> dict:
    """按画布边长 unit、线框粗细 stroke 算出全部坐标。render 与 write_svg 共用。"""
    x0, y0 = PAGE_LEFT * unit, PAGE_TOP * unit
    x1, y1 = PAGE_RIGHT * unit, PAGE_BOTTOM * unit
    pw, ph = x1 - x0, y1 - y0
    fold = FOLD_RATIO * pw

    mw = M_WIDTH_RATIO * pw
    s = M_STROKE_RATIO * mw
    m_top = y0 + fold + M_INSET_TOP * ph + s / 2
    m_bottom = y1 - M_INSET_BOTTOM * ph - s / 2
    mx = (x0 + x1) / 2 - mw / 2
    left, right = mx + s / 2, mx + mw - s / 2
    mid_y = m_top + M_MID_Y * (m_bottom - m_top)

    return {
        "page": (x0, y0, x1, y1),
        "radius": RADIUS_RATIO * pw,
        "fold": fold,
        "stroke": stroke,
        "m": {
            "points": [
                (left, m_bottom),
                (left, m_top),
                ((x0 + x1) / 2, mid_y),
                (right, m_top),
                (right, m_bottom),
            ],
            "stroke": s,
        },
    }


def render(size: int) -> Image.Image:
    """按目标尺寸放大 SUPERSAMPLE 倍绘制再降采样，避免小尺寸锯齿。"""
    big = size * SUPERSAMPLE
    g = geometry(big, max(1, round(size * 0.03)) * SUPERSAMPLE)

    img = Image.new("RGBA", (big, big), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    x0, y0, x1, y1 = g["page"]
    fold, stroke = g["fold"], g["stroke"]

    # ---------- 纸张：圆角矩形 ----------
    draw.rounded_rectangle(
        [x0, y0, x1, y1],
        radius=g["radius"],
        fill=PAGE_FILL,
        outline=PAGE_STROKE,
        width=stroke,
    )

    # ---------- 折角（往内折到正面） ----------
    # 纸角沿对角线折过来以后：外轮廓在角上是斜切的（那块纸已经不在原位），
    # 折过来的三角贴在纸面上——它的两条直角边是纸张原来的边，斜边是折痕。
    draw.polygon([(x1 - fold, y0), (x1, y0 + fold), (x1 - fold, y0 + fold)], fill=FOLD_FILL)
    # 折痕压在斜边上：按两倍线宽画，最后按轮廓裁掉外面那一半，裁完才和整张纸同宽
    draw.line([(x1 - fold, y0), (x1, y0 + fold)], fill=PAGE_STROKE, width=stroke * 2)
    # 折过来的两条纸边：画得比外框细、比外框浅——它们是纸的切口，不是文档的边框
    draw.line(
        [(x1 - fold, y0), (x1 - fold, y0 + fold), (x1, y0 + fold)],
        fill=FOLD_EDGE,
        width=max(1, round(stroke * FOLD_EDGE_RATIO)),
        joint="curve",
    )

    # ---------- 蓝色 M ----------
    m = g["m"]
    draw.line(m["points"], fill=COLOR, width=round(m["stroke"]), joint="curve")
    # 把两条腿的底部切成平口（line 端点会发圆，16px 下显得虚）
    leg = m["stroke"] / 2
    bottom = m["points"][0][1]
    for px, _ in (m["points"][0], m["points"][-1]):
        draw.rectangle([px - leg, bottom - leg, px + leg, bottom + leg], fill=COLOR)

    # ---------- 按纸张轮廓裁一次 ----------
    # 折痕按两倍线宽画、纸边压在中线上画，都会有一半探到轮廓外；这里用
    # 「圆角矩形减去右上角斜切块」的蒙版裁掉，线宽才和整张纸一致。
    mask = Image.new("L", (big, big), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.rounded_rectangle([x0, y0, x1, y1], radius=g["radius"], fill=255)
    mask_draw.polygon([(x1 - fold, y0), (x1, y0), (x1, y0 + fold)], fill=0)
    img.putalpha(ImageChops.multiply(img.split()[3], mask))

    return img.resize((size, size), Image.LANCZOS)


def png_frame(im: Image.Image) -> bytes:
    buf = BytesIO()
    im.save(buf, format="PNG", optimize=True)
    return buf.getvalue()


def dib_frame(im: Image.Image) -> bytes:
    """32 位未压缩帧：BMP 头 + 自下而上 BGRA 像素 + 全 0 的 AND 掩码。

    小尺寸必须用这种格式：GDI/GDI+ 以及一部分第三方程序（安装器、老对话框）
    读不了 PNG 压缩的图标帧，会把它画成错位/被裁掉的一角。128/256 才用 PNG。
    """
    w, h = im.size
    header = struct.pack("<IiiHHIIiiII", 40, w, h * 2, 1, 32, 0, 0, 0, 0, 0, 0)
    stride = w * 4
    px = im.tobytes("raw", "BGRA")
    xor = b"".join(px[y * stride:(y + 1) * stride] for y in reversed(range(h)))
    mask_stride = ((w + 31) // 32) * 4
    return header + xor + b"\x00" * (mask_stride * h)


def write_ico(path: Path, images):
    """手写 ICO 容器：小尺寸塞未压缩 DIB，大尺寸塞 PNG（体积小且保留细节）。"""
    blobs = [
        png_frame(im) if im.width >= PNG_FRAME_MIN_SIZE else dib_frame(im) for im in images
    ]

    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries, data = b"", b""
    for im, blob in zip(images, blobs):
        w = 0 if im.width >= 256 else im.width
        h = 0 if im.height >= 256 else im.height
        entries += struct.pack("<BBBBHHII", w, h, 0, 0, 1, 32, len(blob), offset)
        data += blob
        offset += len(blob)

    path.write_bytes(header + entries + data)


def write_svg(path: Path):
    """与 render() 同参数的矢量版（viewBox 100×100），方便以后改形状。"""
    g = geometry(100.0, 3.1)
    x0, y0, x1, y1 = g["page"]
    fold, stroke, radius = g["fold"], g["stroke"], g["radius"]
    m = g["m"]
    # PIL 里两条腿的底部被矩形补成平口（末端多出半个笔画），矢量版把端点下移同样的量对齐
    pts = list(m["points"])
    half = m["stroke"] / 2
    pts[0] = (pts[0][0], pts[0][1] + half)
    pts[-1] = (pts[-1][0], pts[-1][1] + half)
    d = "M " + " L ".join(f"{x:.2f} {y:.2f}" for x, y in pts)
    # 轮廓：圆角矩形，右上角斜切（纸角已经折到正面，原位是空的）
    silhouette = (
        f"M {x0 + radius:.2f} {y0:.2f} H {x1 - fold:.2f} L {x1:.2f} {y0 + fold:.2f} "
        f"V {y1 - radius:.2f} "
        f"A {radius:.2f} {radius:.2f} 0 0 1 {x1 - radius:.2f} {y1:.2f} "
        f"H {x0 + radius:.2f} A {radius:.2f} {radius:.2f} 0 0 1 {x0:.2f} {y1 - radius:.2f} "
        f"V {y0 + radius:.2f} A {radius:.2f} {radius:.2f} 0 0 1 {x0 + radius:.2f} {y0:.2f} Z"
    )
    # 描边按两倍线宽画，靠 clipPath 裁掉外侧一半——和像素版一致（PIL 的 outline 往里画）
    svg = f"""<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100" height="100">
  <!-- Markdown 文件类型图标：文档线框 + 蓝色 M。由 scripts/generate-markdown-icon.py 生成，改形状请两边同步。 -->
  <defs><clipPath id="page"><path d="{silhouette}"/></clipPath></defs>
  <g clip-path="url(#page)">
    <path d="{silhouette}" fill="#ffffff"/>
    <path d="M {x1 - fold:.2f} {y0:.2f} L {x1:.2f} {y0 + fold:.2f} L {x1 - fold:.2f} {y0 + fold:.2f} Z"
          fill="#e3e8ec"/>
    <path d="M {x1 - fold:.2f} {y0:.2f} L {x1 - fold:.2f} {y0 + fold:.2f} L {x1:.2f} {y0 + fold:.2f}"
          fill="none" stroke="#c2c9cf" stroke-width="{stroke * FOLD_EDGE_RATIO:.2f}"
          stroke-linejoin="round"/>
    <path d="M {x1 - fold:.2f} {y0:.2f} L {x1:.2f} {y0 + fold:.2f}"
          fill="none" stroke="#8a9198" stroke-width="{stroke * 2:.2f}"/>
    <path d="{silhouette}" fill="none" stroke="#8a9198" stroke-width="{stroke * 2:.2f}"
          stroke-linejoin="round"/>
    <path d="{d}" fill="none" stroke="#519aba" stroke-width="{m['stroke']:.2f}"
          stroke-linejoin="round" stroke-linecap="butt"/>
  </g>
</svg>
"""
    path.write_text(svg, encoding="utf-8")


def make_preview(images, path: Path):
    """白底 + 深底两行，按 1:1 排各尺寸，模拟资源管理器里的实际观感。"""
    pad = 16
    tallest = max(im.height for im in images)
    row_h = tallest + pad * 2
    width = sum(im.width + pad for im in images) + pad
    canvas = Image.new("RGBA", (width, row_h * 2), (255, 255, 255, 255))
    draw = ImageDraw.Draw(canvas)
    draw.rectangle([0, row_h, width, row_h * 2], fill=(32, 32, 32, 255))

    for row in range(2):
        x = pad
        for im in images:
            scale = min(1.0, (row_h - pad * 2) / im.height)
            tile = im if scale == 1.0 else im.resize(
                (max(1, int(im.width * scale)), max(1, int(im.height * scale))), Image.LANCZOS
            )
            y = row * row_h + pad + (tallest - tile.height) // 2
            canvas.alpha_composite(tile, (x, y))
            x += im.width + pad
    canvas.save(path, "PNG")


def main():
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)

    images = [render(s) for s in ICON_SIZES]
    by_size = dict(zip(ICON_SIZES, images))

    by_size[256].save(ASSETS_DIR / "MarkdownFile.png", "PNG")
    write_ico(ASSETS_DIR / "MarkdownFile.ico", images)
    write_svg(ASSETS_DIR / "MarkdownFile.svg")
    make_preview(images, ASSETS_DIR / "MarkdownFile-preview.png")

    for p in ("MarkdownFile.png", "MarkdownFile.ico", "MarkdownFile.svg", "MarkdownFile-preview.png"):
        target = ASSETS_DIR / p
        print(f"{target}  {target.stat().st_size / 1024:.1f} KB")


if __name__ == "__main__":
    main()