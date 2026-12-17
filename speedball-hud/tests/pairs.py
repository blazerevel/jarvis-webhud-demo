"""Side-by-side pictures: v0.4 as it was | v0.5 as built | the design mockup (a picture tool, not a check).

   python3 tests/pairs.py BEFORE_DIR AFTER_DIR MOCKUP_DIR OUT_DIR
   BEFORE_DIR holds before-<scene>.png (tests/shots.py --tree <v0.4 copy> --prefix before), AFTER_DIR holds
   after-<scene>.png (tests/shots.py --prefix after), MOCKUP_DIR holds the design review's v05-<scene>.png.
   Each scene becomes pair-<scene>.png in OUT_DIR, with a plain label over each panel. A scene with no mockup gets
   two panels. The phone-sized pictures (phone, guide: 780 x 1688, double density) are shown at half size, so all
   panels are 1:1 with what a person sees."""
import os, sys
from PIL import Image, ImageDraw, ImageFont

BEFORE, AFTER, MOCK, OUT = sys.argv[1:5]
os.makedirs(OUT, exist_ok=True)
FONT = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 20)
SCENES = ['start', 'maui-mid', 'maui-shot', 'maui-shot-steady', 'maui-arrow', 'maui-nomic', 'maui-callout', 'maui-between',
          'maui-uav', 'maui-other-end', 'sunol-mid', 'nosignal', 'phone', 'guide', 'check']
GAP, HEAD = 16, 44

def load(path, half):
    im = Image.open(path).convert('RGB')
    if half: im = im.resize((im.width // 2, im.height // 2), Image.LANCZOS)
    return im

made = []
for s in SCENES:
    half = s in ('phone', 'guide')
    panels = []
    for label, path in (('v0.4 (before)', os.path.join(BEFORE, 'before-' + s + '.png')),
                        ('v0.5 (built)', os.path.join(AFTER, 'after-' + s + '.png')),
                        ('design mockup', os.path.join(MOCK, 'v05-' + s + '.png'))):
        if os.path.exists(path): panels.append((label, load(path, half)))
    if len(panels) < 2: continue
    w = sum(im.width for _, im in panels) + GAP * (len(panels) + 1)
    h = max(im.height for _, im in panels) + HEAD + GAP
    out = Image.new('RGB', (w, h), (28, 28, 30))
    d = ImageDraw.Draw(out)
    x = GAP
    for label, im in panels:
        d.text((x, 12), label, font=FONT, fill=(235, 235, 235))
        out.paste(im, (x, HEAD))
        d.rectangle([x - 1, HEAD - 1, x + im.width, HEAD + im.height], outline=(90, 90, 96))
        x += im.width + GAP
    name = os.path.join(OUT, 'pair-' + s + '.png')
    out.save(name); made.append(name)
print('\n'.join(made))
