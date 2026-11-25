from PIL import Image, ImageDraw, ImageFont, ImageFilter
import os
from pathlib import Path

# 配置参数
SIZE = 2048                    # 最终画布尺寸
CANVAS = SIZE * 2              # 先用大画布绘制，方便处理阴影
CIRCLE_RADIUS = SIZE * 0.42    # 圆的半径（略小于画布一半，留出阴影空间）
CENTER = (CANVAS // 2, CANVAS // 2)

# 输出位置：项目根/assets。按脚本自身位置定位，cd 到任何目录运行结果都一样
PROJECT_ROOT = Path(__file__).resolve().parent.parent
ASSETS_DIR = PROJECT_ROOT / "assets"
OUTPUT_PNG = ASSETS_DIR / "icon.png"
OUTPUT_ICO = ASSETS_DIR / "icon.ico"
OUTPUT_ICNS = ASSETS_DIR / "icon.icns"

# Windows 的 exe 图标必须是 .ico；打包（electron-packager）只认这一种。
# Pillow 的 ICO 输出上限为 256px，覆盖资源管理器/任务栏/Alt-Tab 各档尺寸。
ICO_SIZES = [(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)]

# macOS 的 .icns：Pillow 会自动按 ic07..ic14 生成这些尺寸的 PNG 条目
ICNS_SIZES = (32, 64, 128, 256, 512, 1024)


def find_font():
    """查找系统中可用的几何无衬线字体"""
    candidates = [
        # Linux
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        # macOS
        "/System/Library/Fonts/Helvetica.ttc",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/Library/Fonts/Arial Bold.ttf",
        # Windows
        "C:/Windows/Fonts/arialbd.ttf",
        "C:/Windows/Fonts/segoeuib.ttf",
        "C:/Windows/Fonts/calibrib.ttf",
    ]
    for path in candidates:
        if os.path.exists(path):
            return path
    raise FileNotFoundError("未找到合适的字体，请手动指定字体路径")


def make_icon():
    # ---------- 1. 创建大画布（透明背景） ----------
    img = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # ---------- 2. 画纯黑正圆 ----------
    bbox = [
        CENTER[0] - CIRCLE_RADIUS, CENTER[1] - CIRCLE_RADIUS,
        CENTER[0] + CIRCLE_RADIUS, CENTER[1] + CIRCLE_RADIUS,
    ]
    draw.ellipse(bbox, fill=(0, 0, 0, 255))

    # ---------- 3. 画白色 "Et"（略小于圆，位置偏右下） ----------
    font_path = find_font()
    font_size = int(CIRCLE_RADIUS * 1.45)   # 字号：略小于圆直径
    font = ImageFont.truetype(font_path, font_size)

    text = "Et"
    # 获取文字尺寸
    text_bbox = draw.textbbox((0, 0), text, font=font)
    tw = text_bbox[2] - text_bbox[0]
    th = text_bbox[3] - text_bbox[1]

    # 位置：偏右下 —— 文字中心相对圆心向右下偏移
    offset_x = CIRCLE_RADIUS * 0.21
    offset_y = CIRCLE_RADIUS * 0.21
    tx = CENTER[0] + offset_x - tw / 2 - text_bbox[0]
    ty = CENTER[1] + offset_y - th / 2 - text_bbox[1]

    # 白色文字
    draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

    # ---------- 4. 抠出正圆区域（把圆外变透明） ----------
    # 用一个圆形蒙版裁剪
    mask = Image.new("L", (CANVAS, CANVAS), 0)
    mask_draw = ImageDraw.Draw(mask)
    mask_draw.ellipse(bbox, fill=255)

    # 但需求是让 t 的沟稍微露出正圆 —— 所以文字可以超出圆一点点
    # 把文字单独保留：先合成"黑圆+白字"，再让文字超出部分保留
    # 做法：先做圆内裁剪版本，再叠加超出的白字
    circle_layer = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    circle_draw = ImageDraw.Draw(circle_layer)
    circle_draw.ellipse(bbox, fill=(0, 0, 0, 255))
    circle_draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

    # 圆内部分（用 mask 裁）
    inner = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    inner.paste(circle_layer, (0, 0), mask)

    # 文字超出圆的部分：单独渲染文字，减去圆内部分
    text_layer = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    text_draw = ImageDraw.Draw(text_layer)
    text_draw.text((tx, ty), text, font=font, fill=(255, 255, 255, 255))

    # 只保留文字中在圆外的部分
    inv_mask = Image.eval(mask, lambda v: 255 - v)  # 圆外为白
    text_outside = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    text_outside.paste(text_layer, (0, 0), inv_mask)

    # 合并
    composed = Image.alpha_composite(inner, text_outside)

    # ---------- 5. 添加正下方阴影 ----------
    # 提取 alpha 通道生成阴影
    alpha = composed.split()[3]
    shadow_offset = (int(SIZE * 0.02), int(SIZE * 0.03))  # 正下方偏移

    # 模糊阴影
    shadow = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    shadow_color = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 160))
    shadow.paste(shadow_color, (0, 0), alpha)
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=SIZE * 0.012))

    # 偏移阴影
    shadow_shifted = Image.new("RGBA", (CANVAS, CANVAS), (0, 0, 0, 0))
    shadow_shifted.paste(shadow, shadow_offset)

    # 合成阴影 + 内容
    final_big = Image.alpha_composite(shadow_shifted, composed)

    # ---------- 6. 裁剪 & 缩放到 2048×2048 ----------
    # 以圆心为中心，裁剪 SIZE×SIZE 区域
    left = CENTER[0] - SIZE // 2
    top = CENTER[1] - SIZE // 2
    final = final_big.crop((left, top, left + SIZE, top + SIZE))

    # 保存：PNG 供窗口图标 / deb；ICO 供 Windows exe；ICNS 供 macOS dmg
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    final.save(OUTPUT_PNG, "PNG")
    final.save(OUTPUT_ICO, format="ICO", sizes=ICO_SIZES)
    if "ICNS" not in Image.SAVE:
        raise SystemExit("当前 Pillow 不支持写 ICNS，请升级到 9.4+（12.3 已实测）")
    final.save(
        OUTPUT_ICNS,
        format="ICNS",
        append_images=[final.resize((s, s), Image.LANCZOS) for s in ICNS_SIZES],
    )
    print(f"已生成图标：{OUTPUT_PNG}  ({final.size[0]}×{final.size[1]})")
    print(f"已生成图标：{OUTPUT_ICO}  ({', '.join(f'{w}×{h}' for w, h in ICO_SIZES)})")
    print(f"已生成图标：{OUTPUT_ICNS}  ({', '.join(f'{s}×{s}' for s in ICNS_SIZES)})")


if __name__ == "__main__":
    make_icon()
