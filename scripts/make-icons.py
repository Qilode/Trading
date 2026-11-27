from PIL import Image, ImageDraw, ImageFont
from io import BytesIO
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / 'build'
OUT.mkdir(exist_ok=True)
S = 1024
img = Image.new('RGB', (S, S), (8, 12, 20))
d = ImageDraw.Draw(img)
for y in range(S):
    t = y / S
    d.line([(0, y), (S, y)], fill=(int(10 + 10 * t), int(18 + 16 * t), int(32 + 30 * t)))
d.rounded_rectangle((48, 48, S - 48, S - 48), radius=190, outline=(34, 211, 238), width=14)
d.arc((150, 150, S - 150, S - 150), 200, 520, fill=(99, 102, 241), width=22)

font_path = 'C:/Windows/Fonts/segoeuib.ttf'
try:
    font = ImageFont.truetype(font_path, 620)
except Exception:
    font = ImageFont.load_default()
text = 'A'
box = d.textbbox((0, 0), text, font=font)
d.text(((S - (box[2] - box[0])) / 2 - box[0], 150), text, font=font, fill=(235, 245, 255))
d.rounded_rectangle((300, 828, 724, 850), radius=10, fill=(34, 211, 238))

img.save(OUT / 'icon.png')
img.save(OUT / 'icon.ico', sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

# .icns container — works on macOS and needs no hdiutil at build time.
def icns_entry(img, size, code):
    buf = BytesIO()
    img.resize((size, size), Image.Resampling.LANCZOS).save(buf, 'PNG')
    data = buf.getvalue()
    return code.encode('ascii') + (8 + len(data)).to_bytes(4, 'big') + data

entries = [icns_entry(img, 256, 'ic08'), icns_entry(img, 512, 'ic09'), icns_entry(img, 1024, 'ic10')]
payload = b''.join(entries)
(OUT / 'icon.icns').write_bytes(b'icns' + (8 + len(payload)).to_bytes(4, 'big') + payload)
print('icons written to', OUT)

