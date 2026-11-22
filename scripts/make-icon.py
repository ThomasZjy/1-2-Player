"""生成 1-2-Player 的应用图标（PNG + 多尺寸 ICO）。

用法：
    python scripts/make-icon.py
输出：
    assets/icon.png (512)
    assets/icon.ico (16/24/32/48/64/128/256)
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets"
OUT.mkdir(parents=True, exist_ok=True)

SIZE = 512
SCALE = 4
W = SIZE * SCALE


def font(size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(r"C:\Windows\Fonts\msyhbd.ttc", size)


def rounded_background() -> Image.Image:
    image = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    # 深色底，顶部略亮，做出纸面质感。
    for y in range(W):
        t = y / W
        r = int(20 + 12 * t)
        g = int(23 + 13 * t)
        b = int(30 + 15 * t)
        draw.line([(0, y), (W, y)], fill=(r, g, b, 255))
    mask = Image.new("L", (W, W), 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, W - 1, W - 1], radius=int(W * 0.22), fill=255)
    image.putalpha(mask)
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle(
        [int(W * 0.035), int(W * 0.035), int(W * 0.965), int(W * 0.965)],
        radius=int(W * 0.19), outline=(227, 164, 74, 90), width=int(W * 0.008),
    )
    return image


def draw_digit(image: Image.Image, text: str, center_x: int, center_y: int, size: int, fill, stroke=None):
    draw = ImageDraw.Draw(image)
    f = font(size)
    box = draw.textbbox((0, 0), text, font=f)
    x = center_x - (box[2] - box[0]) / 2 - box[0]
    y = center_y - (box[3] - box[1]) / 2 - box[1]
    if stroke:
        draw.text((x, y), text, font=f, fill=fill, stroke_width=int(W * 0.012), stroke_fill=stroke)
    else:
        draw.text((x, y), text, font=f, fill=fill)
    return (x, y, x + box[2] - box[0], y + box[3] - box[1])


def main() -> None:
    image = rounded_background()
    # 轻微的投影，让数字从深色底上浮起来。
    shadow = Image.new("RGBA", (W, W), (0, 0, 0, 0))
    draw_digit(shadow, "1", int(W * 0.33), int(W * 0.52), int(W * 0.52), (0, 0, 0, 150))
    draw_digit(shadow, "2", int(W * 0.67), int(W * 0.52), int(W * 0.52), (0, 0, 0, 150))
    shadow = shadow.filter(ImageFilter.GaussianBlur(int(W * 0.012)))
    image.alpha_composite(shadow, (0, int(W * 0.012)))

    draw_digit(image, "1", int(W * 0.33), int(W * 0.52), int(W * 0.52), (227, 164, 74, 255), (48, 36, 18, 255))
    draw_digit(image, "2", int(W * 0.67), int(W * 0.52), int(W * 0.52), (233, 240, 248, 255), (30, 38, 48, 255))

    # 底部播放三角，点明“播放器”。
    draw = ImageDraw.Draw(image)
    cy = int(W * 0.835)
    half = int(W * 0.035)
    draw.polygon(
        [(int(W * 0.5) - half, cy - half), (int(W * 0.5) - half, cy + half), (int(W * 0.5) + half, cy)],
        fill=(227, 164, 74, 230),
    )

    final = image.resize((SIZE, SIZE), Image.LANCZOS)
    final.save(OUT / "icon.png")
    final.save(
        OUT / "icon.ico",
        sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)],
    )
    print("wrote", OUT / "icon.png")
    print("wrote", OUT / "icon.ico")


if __name__ == "__main__":
    main()
