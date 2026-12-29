import json
import math
import os
from PIL import Image, ImageDraw, ImageFont

SRC = "references/ghibli/all"
OUT = "references/ghibli/sheets"
os.makedirs(OUT, exist_ok=True)


def make_sheets():
    with open(os.path.join(SRC, "manifest.json"), encoding="utf-8") as f:
        manifest = json.load(f)
    items = []
    for i, m in enumerate(manifest, 1):
        rel = m["path"].replace("\\", "/").split("references/ghibli/all/", 1)[1]
        items.append({"id": i, "rel": rel, "slug": m["slug"], "title": m["title"], "url": m["url"]})

    with open(os.path.join(OUT, "index_map.json"), "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=2)

    cols, rows = 5, 4
    tw, th = 384, 216
    label_h = 30
    per_sheet = cols * rows
    try:
        font = ImageFont.truetype("C:/Windows/Fonts/arialbd.ttf", 19)
    except Exception:
        font = ImageFont.load_default()

    sheets = []
    for page in range(math.ceil(len(items) / per_sheet)):
        chunk = items[page * per_sheet:(page + 1) * per_sheet]
        sheet = Image.new("RGB", (cols * tw, rows * (th + label_h)), (20, 20, 24))
        draw = ImageDraw.Draw(sheet)
        for idx, it in enumerate(chunk):
            p = os.path.join(SRC, it["rel"])
            im = Image.open(p).convert("RGB")
            im.thumbnail((tw, th))
            cx = (idx % cols) * tw
            cy = (idx // cols) * (th + label_h)
            x = cx + (tw - im.width) // 2
            y = cy + (th - im.height) // 2
            sheet.paste(im, (x, y))
            draw.rectangle([cx, cy + th, cx + tw, cy + th + label_h], fill=(20, 20, 24))
            draw.text((cx + 6, cy + th + 4), f"#{it['id']}", fill=(255, 220, 60), font=font)
            short = it["rel"].split("/")[-1].split(".")[0]
            draw.text((cx + 72, cy + th + 6), short[:14], fill=(180, 190, 210))
        out_name = f"sheet_{page + 1:02d}.jpg"
        sheet.save(os.path.join(OUT, out_name), quality=90)
        sheets.append(out_name)
    print(f"Wrote {len(sheets)} sheets for {len(items)} images")


if __name__ == "__main__":
    make_sheets()
