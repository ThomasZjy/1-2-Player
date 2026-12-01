from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
OUT = Path(__file__).resolve().parent
W, H = 1200, 1600

FONT = "C:/Windows/Fonts/msyh.ttc"
FONT_B = "C:/Windows/Fonts/msyhbd.ttc"
MONO = "C:/Windows/Fonts/consola.ttf"

def f(size, bold=False):
    return ImageFont.truetype(FONT_B if bold else FONT, size)

def text(draw, xy, value, size=20, bold=False, fill="#1a2b42", anchor="la"):
    draw.text(xy, value, font=f(size, bold), fill=fill, anchor=anchor)

def rounded_image(base, img, box, radius=18):
    x, y, w, h = box
    img = img.convert("RGB").resize((w, h), Image.LANCZOS)
    mask = Image.new("L", (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), radius=radius, fill=255)
    base.paste(img, (x, y), mask)

# background
bg = Image.new("RGB", (W, H), "#edf5ff")
top = (226, 240, 255)
bottom = (249, 252, 255)
for yy in range(H):
    t = yy / (H - 1)
    c = tuple(round(top[i] * (1 - t) + bottom[i] * t) for i in range(3))
    ImageDraw.Draw(bg).line((0, yy, W, yy), fill=c)

# soft orbit rings
layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
ld = ImageDraw.Draw(layer)
ld.ellipse((-280, -260, 760, 780), outline=(96, 155, 235, 40), width=2)
ld.ellipse((-180, -160, 660, 680), outline=(96, 155, 235, 28), width=1)
ld.ellipse((760, 860, 1480, 1580), outline=(96, 155, 235, 30), width=2)
bg = Image.alpha_composite(bg.convert("RGBA"), layer)

d = ImageDraw.Draw(bg)

# header
logo = Image.new("RGBA", (76, 76), (0, 0, 0, 0))
lg = ImageDraw.Draw(logo)
for yy in range(76):
    t = yy / 75
    c = (round(53 - 12 * t), round(126 - 8 * t), round(242 + 6 * t), 255)
    lg.line((0, yy, 76, yy), fill=c)
lg.rounded_rectangle((0, 0, 75, 75), radius=22, outline=(255, 255, 255, 70), width=1)
lg.polygon([(30, 23), (30, 53), (54, 38)], fill=(255, 255, 255, 255))
bg.alpha_composite(logo, (60, 62))

text(d, (152, 68), "1-2-Player", 34, True, "#15263d")
text(d, (154, 111), "MULTI-TRACK REVIEW", 12, False, "#6b829b")

pill = Image.new("RGBA", (184, 52), (0, 0, 0, 0))
pd = ImageDraw.Draw(pill)
pd.rounded_rectangle((0, 0, 183, 51), radius=26, fill=(255, 255, 255, 220), outline=(171, 198, 230, 180), width=1)
bg.alpha_composite(pill, (956, 74))
text(d, (978, 91), "v1.2.5", 22, True, "#2c6fd6")
text(d, (1074, 95), "ORBIT", 12, True, "#6b829b")

text(d, (62, 176), "更清楚，更顺手", 54, True, "#14243a")
text(d, (64, 250), "审片、剪辑、效果与导出的一次体验收口", 22, False, "#526a83")
text(d, (1138, 258), "2026.12.01", 15, False, "#7c91a6", anchor="ra")

# hero frame shadow
shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
sd = ImageDraw.Draw(shadow)
sd.rounded_rectangle((42, 326, 1158, 1046), radius=26, fill=(27, 51, 84, 55))
shadow = shadow.filter(ImageFilter.GaussianBlur(16))
bg = Image.alpha_composite(bg, shadow)
d = ImageDraw.Draw(bg)

# hero card
card = Image.new("RGBA", (1116, 716), (0, 0, 0, 0))
cd = ImageDraw.Draw(card)
cd.rounded_rectangle((0, 0, 1115, 715), radius=24, fill=(255, 255, 255, 245), outline=(190, 211, 235, 220), width=1)
bg.alpha_composite(card, (42, 318))

hero = Image.open(ROOT / "demo/tools/out/v125-main.png")
rounded_image(bg, hero, (54, 330, 1092, 683), radius=16)
# inner subtle border
d.rounded_rectangle((54, 330, 1146, 1013), radius=16, outline=(255, 255, 255, 90), width=1)

# section
text(d, (64, 1052), "本次更新", 18, True, "#2c6fd6")
text(d, (1140, 1055), "4 个高频场景，减少干扰与猜测", 14, False, "#7c91a6", anchor="ra")

updates = [
    ("01", "审片：把工作台收成播放器", "纯净播放器 + 段落 dock；上一段 / 下一段 / 队列随手可点。", "队列只在需要时展开，审片界面更安静。", "安静审片"),
    ("02", "多视口：不再黑格", "空轨显示“无对应轨道”；切 1/2/4 视口后画面稳定重绘。", "格间分割更清楚，4 格内容稳定显示。", "稳定 4 格"),
    ("03", "效果：目标不再靠猜", "自动 / 片段 / 整轨三态；默认自动，一键覆盖并明确提示。", "整轨「一次撤销」，不怕误操作。", "范围明确"),
    ("04", "导出：技术项退到后面", "编码器 / 管线收进高级设置；路径单行，不再折成三行。", "路径、尺寸、范围优先，技术项需要时再展开。", "参数优先"),
]

for i, (idx, title, body, extra, tag) in enumerate(updates):
    col = i % 2
    row = i // 2
    x = 60 + col * 560
    y = 1088 + row * 222
    cw, ch = 520, 198
    sh = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((x + 2, y + 5, x + cw + 2, y + ch + 5), radius=18, fill=(31, 60, 94, 25))
    bg = Image.alpha_composite(bg, sh.filter(ImageFilter.GaussianBlur(8)))
    d = ImageDraw.Draw(bg)
    d.rounded_rectangle((x, y, x + cw, y + ch), radius=18, fill=(255, 255, 255, 238), outline=(205, 220, 238, 210), width=1)
    d.rounded_rectangle((x + 22, y + 23, x + 48, y + 49), radius=8, fill=(232, 242, 255, 255))
    text(d, (x + 35, y + 29), idx, 10, True, "#2c6fd6", anchor="ma")
    text(d, (x + 64, y + 22), title, 20, True, "#182a42")
    # 2-line body, split by punctuation-safe break
    if len(body) > 31:
        cut = body.rfind("；", 0, 34)
        if cut < 12:
            cut = 31
        lines = [body[:cut + 1], body[cut + 1:]]
    else:
        lines = [body]
    for j, line in enumerate(lines):
        text(d, (x + 22, y + 78 + j * 27), line, 15, False, "#5b7085")
    text(d, (x + 22, y + 126), extra, 13, False, "#7a8ea3")
    d.line((x + 22, y + 153, x + 50, y + 153), fill=(82, 139, 240), width=2)
    text(d, (x + 58, y + 143), tag, 12, True, "#2c6fd6")

# footer
d.line((64, 1530, 1136, 1530), fill=(186, 207, 230), width=1)
text(d, (64, 1548), "1-2-Player · Orbit", 15, True, "#2a4058")
text(d, (1128, 1548), "Windows 10 / 11 x64 · 安装包见群文件", 13, False, "#73879b", anchor="ra")
text(d, (64, 1574), "小字对比度、工程名省略、焦点环与重复分隔线等细节同步修正。", 12, False, "#8b9fb2")

bg.convert("RGB").save(OUT / "1-2-Player-v1.2.5-群公告.png", quality=95)
print(OUT / "1-2-Player-v1.2.5-群公告.png")
