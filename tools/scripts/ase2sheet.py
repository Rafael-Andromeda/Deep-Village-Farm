import aseprite, sys, json, os
from PIL import Image

def convert(src, out_png, out_json, name):
    spr = aseprite.Sprite.open(src)
    w, h = spr.size
    n = len(spr.frames)
    sheet = Image.new("RGBA", (w * n, h), (0, 0, 0, 0))
    durations = []
    for i, frame in enumerate(spr.frames):
        img = spr.image(frame=i)  # flattened composite PIL image for this frame
        sheet.paste(img, (i * w, 0))
        durations.append(frame.duration_ms)
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    sheet.save(out_png)

    tags = []
    for t in spr.tags:
        tags.append({"name": t.name, "from": t.from_frame, "to": t.to_frame, "direction": str(t.direction)})

    meta = {
        "name": name,
        "frameWidth": w,
        "frameHeight": h,
        "frameCount": n,
        "durations": durations,
        "tags": tags,
    }
    with open(out_json, "w") as f:
        json.dump(meta, f, indent=2)
    print(f"OK {name}: {w}x{h} x{n} frames -> {out_png}")
    print(json.dumps(meta, indent=2))

if __name__ == "__main__":
    src, out_png, out_json, name = sys.argv[1:5]
    convert(src, out_png, out_json, name)
