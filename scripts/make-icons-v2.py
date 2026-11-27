from PIL import Image, ImageDraw, ImageFont, ImageFilter
from io import BytesIO
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / 'build'
OUT.mkdir(exist_ok=True)

SC = 2
S = 1024 * SC
D = lambda *pts: tuple(int(p * SC) for p in pts)


def gradient(size, c1, c2):
    small = Image.new('RGB', (256, 256))
    px = small.load()
    for y in range(256):
        for x in range(256):
            t = (x * 0.55 + y * 0.45) / 255
            px[x, y] = tuple(int(c1[i] * (1 - t) + c2[i] * t) for i in range(3))
    return small.resize((size, size), Image.Resampling.BICUBIC)


bg = gradient(S, (6, 11, 24), (12, 22, 44))
grid = Image.new('RGBA', (S, S), (0, 0, 0, 0))
gd = ImageDraw.Draw(grid)
for i in range(-S, S * 2, 96 * SC):
    gd.line([(i, 0), (i + S, S)], fill=(80, 180, 230, 10), width=SC)
    gd.line([(i, S), (i + S, 0)], fill=(130, 100, 240, 8), width=SC)
bg = Image.alpha_composite(bg.convert('RGBA'), grid)

shell = Image.new('RGBA', (S, S), (0, 0, 0, 0))
sd = ImageDraw.Draw(shell)
sd.rounded_rectangle(D(54, 54, 970, 970), radius=190 * SC, outline=(255, 255, 255, 255), width=10 * SC)
edge = gradient(S, (34, 211, 238), (139, 92, 246)).convert('RGBA')
shell = Image.composite(edge, Image.new('RGBA', (S, S), (0, 0, 0, 0)), shell.getchannel('A'))
glow = shell.filter(ImageFilter.GaussianBlur(22 * SC))
glow.putalpha(glow.getchannel('A').point(lambda a: int(a * 0.65)))
bg = Image.alpha_composite(bg, glow)
bg = Image.alpha_composite(bg, shell)

glass = Image.new('RGBA', (S, S), (0, 0, 0, 0))
ImageDraw.Draw(glass).rounded_rectangle(D(86, 86, 938, 938), radius=160 * SC, fill=(18, 32, 58, 125))
bg = Image.alpha_composite(bg, glass.filter(ImageFilter.GaussianBlur(1 * SC)))


def arc_layer(color, bbox, start, end, width):
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0))
    ImageDraw.Draw(layer).arc(D(*bbox), start, end, fill=(*color, 255), width=width * SC)
    return layer


orbit = Image.new('RGBA', (S, S), (0, 0, 0, 0))
orbit = Image.alpha_composite(orbit, arc_layer((34, 211, 238), (160, 160, 864, 864), 288, 442, 9))
orbit = Image.alpha_composite(orbit, arc_layer((139, 92, 246), (160, 160, 864, 864), 112, 262, 9))
oglow = orbit.filter(ImageFilter.GaussianBlur(12 * SC))
oglow.putalpha(oglow.getchannel('A').point(lambda a: int(a * 0.7)))
bg = Image.alpha_composite(bg, oglow)
bg = Image.alpha_composite(bg, orbit)
od = ImageDraw.Draw(bg)
for cx, cy, col in [(512 + 352, 512 - 60, (34, 211, 238)), (512 - 352, 512 + 60, (139, 92, 246))]:
    x, y, r = int(cx * SC), int(cy * SC), 12 * SC
    od.ellipse((x - r, y - r, x + r, y + r), fill=(*col, 255))

mark = Image.new('RGBA', (S, S), (0, 0, 0, 0))
md = ImageDraw.Draw(mark)
metal = gradient(S, (125, 249, 255), (167, 139, 250)).convert('RGBA')
md.polygon(D(508, 232, 592, 392, 452, 806, 344, 806), fill=(255, 255, 255, 255))
md.polygon(D(508, 232, 592, 392, 720, 806, 614, 806), fill=(255, 255, 255, 255))
md.rectangle(D(410, 612, 654, 682), fill=(255, 255, 255, 255))
mark = Image.composite(metal, Image.new('RGBA', (S, S), (0, 0, 0, 0)), mark.getchannel('A'))
md2 = ImageDraw.Draw(mark)
md2.polygon(D(590, 398, 510, 612, 606, 612), fill=(10, 18, 34, 255))
hd = ImageDraw.Draw(mark)
hd.line(D(508, 236, 348, 802), fill=(255, 255, 255, 170), width=5 * SC)
hd.line(D(516, 236, 716, 802), fill=(255, 255, 255, 90), width=4 * SC)
mglow = mark.filter(ImageFilter.GaussianBlur(18 * SC))
mglow.putalpha(mglow.getchannel('A').point(lambda a: int(a * 0.55)))
bg = Image.alpha_composite(bg, mglow)
bg = Image.alpha_composite(bg, mark)

try:
    font = ImageFont.truetype('C:/Windows/Fonts/consolab.ttf', 26 * SC)
except Exception:
    font = ImageFont.load_default()
wd = ImageDraw.Draw(bg)
text = 'A X I O M'
bb = wd.textbbox((0, 0), text, font=font)
wd.text(((S - (bb[2] - bb[0])) / 2, 886 * SC), text, font=font, fill=(120, 220, 240, 150))

final = bg.convert('RGB').resize((1024, 1024), Image.Resampling.LANCZOS)
final.save(OUT / 'icon.png')
final.save(OUT / 'icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])


def icns_entry(img, size, code):
    buf = BytesIO()
    img.resize((size, size), Image.Resampling.LANCZOS).save(buf, 'PNG')
    data = buf.getvalue()
    return code.encode('ascii') + (8 + len(data)).to_bytes(4, 'big') + data


entries = [icns_entry(final, 256, 'ic08'), icns_entry(final, 512, 'ic09'), icns_entry(final, 1024, 'ic10')]
payload = b''.join(entries)
(OUT / 'icon.icns').write_bytes(b'icns' + (8 + len(payload)).to_bytes(4, 'big') + payload)
print('modern icons written to', OUT)

