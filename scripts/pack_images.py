#!/usr/bin/env python3
"""
Pack generated lesson images into public/images/ as validated 16:9 WebP files.

Usage:
    # Single image (+ optional 480px thumbnail):
    python3 scripts/pack_images.py --src /path/to/gen.jpg --dst nce2/l41/scene1_b.webp --thumb nce2/l41/thumb_b.webp

    # Batch via JSON manifest:
    # [{"src": "/abs/a.jpg", "dst": "nce2/l41/scene1_b.webp", "thumb": "nce2/l41/thumb_b.webp"}, ...]
    python3 scripts/pack_images.py --manifest /path/to/manifest.json
"""

import argparse
import hashlib
import json
import sys
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parent.parent
IMG_ROOT = REPO / "public/images"


def pack_one(src: Path, dst_rel: str, thumb_rel: str | None = None) -> None:
    if not src.exists():
        raise FileNotFoundError(f"Source image not found: {src}")

    dst = IMG_ROOT / dst_rel.lstrip("/")
    dst.parent.mkdir(parents=True, exist_ok=True)

    with Image.open(src) as im:
        im = im.convert("RGB")
        w, h = im.size
        ratio = w / max(h, 1)
        if ratio < 1.5:
            raise ValueError(f"Rejected non-landscape image {src.name}: {w}x{h} (ratio={ratio:.2f})")
        im.save(dst, "WEBP", quality=82, method=6)

    new_sha = hashlib.sha256(dst.read_bytes()).hexdigest()[:12]
    # Check against sibling WebP files in the same lesson dir to prevent fake/duplicate files
    for sib in dst.parent.glob("*.webp"):
        if sib == dst or sib.name.startswith("thumb"):
            continue
        sib_sha = hashlib.sha256(sib.read_bytes()).hexdigest()[:12]
        if sib_sha == new_sha:
            dst.unlink()
            raise ValueError(f"Rejected duplicate/fake file: {dst.name} matches {sib.name} (sha={new_sha})")

    print(f"OK    {dst_rel} ({w}x{h}, {dst.stat().st_size}B, sha={new_sha})")

    if thumb_rel:
        tdst = IMG_ROOT / thumb_rel.lstrip("/")
        tdst.parent.mkdir(parents=True, exist_ok=True)
        with Image.open(dst) as im:
            tw = 480
            th = round(tw * im.height / im.width)
            im.resize((tw, th), Image.Resampling.LANCZOS).save(tdst, "WEBP", quality=80, method=6)
        print(f"THUMB {thumb_rel} ({tw}x{th}, {tdst.stat().st_size}B)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Convert and validate lesson images to WebP.")
    parser.add_argument("--src", help="Single source image path")
    parser.add_argument("--dst", help="Destination relative to public/images/, e.g. nce2/l41/scene1_b.webp")
    parser.add_argument("--thumb", help="Optional thumbnail path relative to public/images/")
    parser.add_argument("--manifest", help="JSON manifest file listing {src, dst, thumb?}")
    args = parser.parse_args()

    items = []
    if args.manifest:
        items = json.loads(Path(args.manifest).read_text(encoding="utf-8"))
    elif args.src and args.dst:
        items = [{"src": args.src, "dst": args.dst, "thumb": args.thumb}]
    else:
        parser.error("Provide either --manifest or both --src and --dst")

    for it in items:
        pack_one(Path(it["src"]), it["dst"], it.get("thumb"))

    return 0


if __name__ == "__main__":
    sys.exit(main())
