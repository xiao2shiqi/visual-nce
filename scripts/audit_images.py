#!/usr/bin/env python3
"""
Audit lesson illustrations for Visual NCE and generate 5x5 contact sheets.

Usage:
    python3 scripts/audit_images.py nce2 41 55
    python3 scripts/audit_images.py nce2 31 40 --out-dir /path/to/out --no-sheets
    python3 scripts/audit_images.py nce2 41 55 --live   # force fetch from nce.xiao27.com

Checks:
  - HTTP 200 / file existence for every root, segment, and curriculum thumb image
  - Wide landscape aspect ratio (flags square or ratio < 1.5)
  - Intra-lesson and cross-lesson SHA256 duplicate detection (catches fake/copied files)
  - Minimum 5 unique images per lesson and per-image display duration share
  - Optional 5-lesson-per-sheet labeled contact sheets for fast visual QA
"""

import argparse
import hashlib
import json
import sys
import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

REPO = Path(__file__).resolve().parent.parent
BASE_URL = "https://nce.xiao27.com"


def load_curriculum_map() -> dict:
    curr = json.loads((REPO / "src/data/curriculum.json").read_text(encoding="utf-8"))
    out = {}

    def walk(obj):
        if isinstance(obj, dict):
            lid = obj.get("id")
            if isinstance(lid, str):
                out[lid] = obj
            for v in obj.values():
                walk(v)
        elif isinstance(obj, list):
            for v in obj:
                walk(v)

    walk(curr)
    return out


def fetch_or_local(url_path: str, cache_dir: Path, force_live: bool) -> Path:
    local_pub = REPO / "public" / url_path.lstrip("/")
    if not force_live and local_pub.exists():
        return local_pub

    safe_name = url_path.lstrip("/").replace("/", "__")
    cached = cache_dir / safe_name
    if not cached.exists() or force_live:
        req = urllib.request.Request(
            f"{BASE_URL}{url_path}", headers={"User-Agent": "Mozilla/5.0"}
        )
        with urllib.request.urlopen(req, timeout=20) as resp:
            if resp.status != 200:
                raise RuntimeError(f"HTTP {resp.status}")
            cached.write_bytes(resp.read())
    return cached


def make_contact_sheet(batch: list[dict], out_path: Path, book: str) -> None:
    tw, th = 360, 202
    pad_x, pad_y = 14, 34
    left_margin = 92
    top_margin = 44
    cols = max(5, max((len(x["frame_records"]) for x in batch), default=5))
    width = left_margin + cols * tw + (cols + 1) * pad_x
    height = top_margin + len(batch) * (th + pad_y) + 20

    canvas = Image.new("RGB", (width, height), (248, 248, 246))
    draw = ImageDraw.Draw(canvas)
    try:
        font_title = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 20)
        font_lbl = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 12)
        font_row = ImageFont.truetype("/System/Library/Fonts/Helvetica.ttc", 16)
    except Exception:
        font_title = font_lbl = font_row = ImageFont.load_default()

    first_n, last_n = batch[0]["num"], batch[-1]["num"]
    draw.text(
        (20, 12),
        f"Visual NCE Image Audit — {book.upper()} L{first_n}–L{last_n}",
        fill=(24, 24, 27),
        font=font_title,
    )

    for r, lesson in enumerate(batch):
        y = top_margin + r * (th + pad_y)
        draw.text((16, y + th // 2 - 10), f"L{lesson['num']}", fill=(24, 24, 27), font=font_row)
        for c, rec in enumerate(lesson["frame_records"]):
            x = left_margin + c * (tw + pad_x)
            if rec["local_path"] and rec["local_path"].exists():
                with Image.open(rec["local_path"]) as im:
                    im_r = im.convert("RGB").resize((tw, th), Image.Resampling.LANCZOS)
                canvas.paste(im_r, (x, y))
            else:
                draw.rectangle([x, y, x + tw - 1, y + th - 1], fill=(254, 226, 226))

            border = (220, 38, 38) if rec["flags"] else (212, 212, 216)
            draw.rectangle([x, y, x + tw - 1, y + th - 1], outline=border, width=2 if rec["flags"] else 1)

            fname = Path(rec["url"]).name
            tag = (" ".join(rec["flags"]) + " ") if rec["flags"] else ""
            color = (185, 28, 28) if rec["flags"] else (63, 63, 70)
            draw.text((x + 2, y + th + 4), f"{tag}{fname} ({rec['dims']})", fill=color, font=font_lbl)

    canvas.save(out_path, "PNG", optimize=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit Visual NCE lesson images.")
    parser.add_argument("book", help="Book prefix, e.g. nce2")
    parser.add_argument("start", type=int, help="Start lesson number (inclusive)")
    parser.add_argument("end", type=int, help="End lesson number (inclusive)")
    parser.add_argument("--out-dir", default="/tmp/visual-nce-audit", help="Output directory for cache and contact sheets")
    parser.add_argument("--live", action="store_true", help="Always fetch from https://nce.xiao27.com")
    parser.add_argument("--no-sheets", action="store_true", help="Skip generating PNG contact sheets")
    args = parser.parse_args()

    out_dir = Path(args.out_dir)
    cache_dir = out_dir / "cache"
    cache_dir.mkdir(parents=True, exist_ok=True)

    curr_map = load_curriculum_map()
    all_hashes: dict[str, list[str]] = {}
    lessons_out = []
    hard_issues = 0

    for num in range(args.start, args.end + 1):
        lid = f"{args.book}-l{num}"
        lpath = REPO / f"src/data/lessons/{lid}.json"
        if not lpath.exists():
            print(f"[SKIP] {lid}: JSON not found")
            continue

        data = json.loads(lpath.read_text(encoding="utf-8"))
        root_img = data.get("image", "")
        segs = data.get("segments", [])
        thumb = curr_map.get(lid, {}).get("image", "")

        # Collect unique frames in order
        frames: list[str] = []
        if root_img:
            frames.append(root_img)
        for s in segs:
            im = s.get("image")
            if im and im not in frames:
                frames.append(im)

        # Calculate duration shares
        cur = root_img
        total_dur = 0.0
        dur_by_img: dict[str, float] = {}
        segs_by_img: dict[str, list[int]] = {}
        for idx, s in enumerate(segs, 1):
            if s.get("image"):
                cur = s["image"]
            dur = max(0.0, (s.get("endTime", 0) or 0) - (s.get("startTime", 0) or 0))
            total_dur += dur
            dur_by_img[cur] = dur_by_img.get(cur, 0.0) + dur
            segs_by_img.setdefault(cur, []).append(idx)

        frame_records = []
        lesson_hashes: dict[str, str] = {}
        for url in frames:
            flags = []
            local_path = None
            dims = "ERR"
            sha = ""
            try:
                local_path = fetch_or_local(url, cache_dir, args.live)
                raw = local_path.read_bytes()
                sha = hashlib.sha256(raw).hexdigest()[:12]
                with Image.open(local_path) as im:
                    w, h = im.size
                    dims = f"{w}x{h}"
                    if w / max(h, 1) < 1.5:
                        flags.append("[SQUARE]")
                        hard_issues += 1
                if sha in lesson_hashes:
                    flags.append(f"[DUP={lesson_hashes[sha]}]")
                    hard_issues += 1
                else:
                    lesson_hashes[sha] = Path(url).name
                all_hashes.setdefault(sha, []).append(f"{lid}:{Path(url).name}")
            except Exception as e:
                flags.append(f"[ERR:{e}]")
                hard_issues += 1

            pct = round(100.0 * dur_by_img.get(url, 0.0) / total_dur, 1) if total_dur else 0.0
            frame_records.append(
                {
                    "url": url,
                    "local_path": local_path,
                    "dims": dims,
                    "sha": sha,
                    "dur_pct": pct,
                    "segs": segs_by_img.get(url, []),
                    "flags": flags,
                }
            )

        # Check thumb
        thumb_status = "OK"
        if thumb:
            try:
                tp = fetch_or_local(thumb, cache_dir, args.live)
                with Image.open(tp) as im:
                    if im.width / max(im.height, 1) < 1.5:
                        thumb_status = f"SQUARE({im.width}x{im.height})"
                        hard_issues += 1
                    else:
                        thumb_status = f"{im.width}x{im.height}"
            except Exception as e:
                thumb_status = f"ERR({e})"
                hard_issues += 1

        if len(frames) < 5:
            hard_issues += 1

        lessons_out.append(
            {
                "id": lid,
                "num": num,
                "title": data.get("title", ""),
                "thumb": thumb,
                "thumb_status": thumb_status,
                "frame_records": frame_records,
            }
        )

    # Print summary
    for l in lessons_out:
        cnt = len(l["frame_records"])
        cnt_flag = " [COUNT<5!]" if cnt < 5 else ""
        print(f"\n{l['id']} | {l['title']} | frames={cnt}{cnt_flag} | thumb={Path(l['thumb']).name} ({l['thumb_status']})")
        for rec in l["frame_records"]:
            fstr = " " + " ".join(rec["flags"]) if rec["flags"] else ""
            print(f"  - {Path(rec['url']).name:34s} | {rec['dims']:9s} | segs={str(rec['segs']):22s} ({rec['dur_pct']:4.1f}%){fstr}")

    dups = {h: refs for h, refs in all_hashes.items() if len(refs) > 1}
    if dups:
        print("\n=== DUPLICATE HASHES ===")
        for h, refs in dups.items():
            print(f"  {h}: {refs}")

    if not args.no_sheets and lessons_out:
        print("\n=== CONTACT SHEETS ===")
        for i in range(0, len(lessons_out), 5):
            batch = lessons_out[i : i + 5]
            sheet_path = out_dir / f"sheet_{args.book}_l{batch[0]['num']}_l{batch[-1]['num']}.png"
            make_contact_sheet(batch, sheet_path, args.book)
            print(f"  {sheet_path}")

    print(f"\nAudit complete: {len(lessons_out)} lessons, {hard_issues} hard issue(s).")
    return 1 if hard_issues else 0


if __name__ == "__main__":
    sys.exit(main())
