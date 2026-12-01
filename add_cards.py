#!/usr/bin/env python3
"""Thêm thẻ thủ công vào static/cards.json (không dùng Gemini).

Mỗi thẻ thuộc một bộ (`deck`), ví dụ "EMS". Bộ lấy từ trường `deck` của thẻ, hoặc từ --deck.

Cách dùng:
    python3 add_cards.py new_cards.json --deck EMS   # thêm vào bộ EMS
    python3 add_cards.py new_cards.json          # mỗi thẻ tự ghi "deck"
    cat new_cards.json | python3 add_cards.py -  # đọc từ stdin
    python3 add_cards.py new_cards.json --dry-run   # chỉ kiểm tra, không ghi
    python3 add_cards.py new_cards.json --replace   # ghi đè thẻ trùng `word` (giữ nguyên id)
    python3 add_cards.py --remove 図面 敷地          # xoá thẻ theo `word`

Furigana viết dạng ngoặc vuông ngay sau cụm kanji:  食[た]べ物[もの]、今日[きょう]
Xem GUIDE-THEM-TU-VUNG.md để biết định dạng đầy đủ.
"""
import argparse
import json
import re
import sys
import time
import uuid
from pathlib import Path

ROOT = Path(__file__).resolve().parent
DATA_FILE = ROOT / "static" / "cards.json"  # served as-is by the static site
# Pitch accent dictionary (Kanjium, CC BY-SA 4.0) — downloaded once, cached in data/ (not committed)
ACCENTS_URL = "https://raw.githubusercontent.com/mifunetoshiro/kanjium/master/data/source_files/raw/accents.txt"
ACCENTS_FILE = ROOT / "data" / "kanjium-accents.txt"


def load_accent_dict():
    if not ACCENTS_FILE.exists():
        import urllib.request
        print("⬇  Đang tải từ điển pitch accent Kanjium (~3MB, chỉ một lần)...")
        try:
            ACCENTS_FILE.parent.mkdir(exist_ok=True)
            urllib.request.urlretrieve(ACCENTS_URL, ACCENTS_FILE)
        except Exception as e:  # noqa: BLE001
            print(f"⚠️  Không tải được từ điển pitch ({e}); bỏ qua tự điền pitch.")
            return {}
    d = {}
    for line in ACCENTS_FILE.read_text(encoding="utf-8").splitlines():
        p = line.split("\t")
        if len(p) >= 3 and re.fullmatch(r"[0-9,]+", p[2]):
            d.setdefault((p[0], p[1] or p[0]), p[2])
    return d


def kata2hira(s):
    return "".join(chr(ord(ch) - 0x60) if "ァ" <= ch <= "ヶ" else ch for ch in s)

KANJI = r"㐀-䶿一-鿿豈-﫿々〆ヶ"
RUBY_RE = re.compile(rf"([{KANJI}]+)\[([^\[\]]+)\]")
HAS_KANJI = re.compile(rf"[{KANJI}]")


def parse_furigana(text):
    """'食[た]べ物[もの]' -> (plain, reading, segments)."""
    segments, pos = [], 0
    for m in RUBY_RE.finditer(text):
        if m.start() > pos:
            segments.append({"text": text[pos:m.start()], "reading": ""})
        segments.append({"text": m.group(1), "reading": m.group(2)})
        pos = m.end()
    if pos < len(text):
        segments.append({"text": text[pos:], "reading": ""})
    plain = "".join(s["text"] for s in segments)
    if "[" in plain or "]" in plain:
        raise ValueError(f"Ngoặc furigana không hợp lệ (chỉ đặt [..] ngay sau kanji): {text}")
    reading = "".join(s["reading"] or s["text"] for s in segments)
    return plain, reading, segments


SMALL_KANA = set("ゃゅょぁぃぅぇぉゎャュョァィゥェォヮ")


def mora_count(kana):
    n = 0
    for i, ch in enumerate(kana):
        if not (ch in SMALL_KANA and i > 0):
            n += 1
    return n


def parse_pitch(value, reading, label):
    """pitch: int, list of ints, or "0,3" -> [ints] (NHK downstep numbers, 0 = heiban)."""
    if value is None or value == "" or value == []:
        return []
    if isinstance(value, int):
        values = [value]
    elif isinstance(value, str):
        values = [int(x) for x in re.split(r"[,\s]+", value.strip()) if x]
    else:
        values = [int(x) for x in value]
    L = mora_count(reading)
    for v in values:
        if not 0 <= v <= L:
            raise ValueError(f"{label}: pitch {v} không hợp lệ, '{reading}' chỉ có {L} mora (0..{L})")
    return values


def build_card(item, idx):
    def req(key):
        v = str(item.get(key) or "").strip()
        if not v:
            raise ValueError(f"Thẻ #{idx}: thiếu trường bắt buộc '{key}'")
        return v

    word_plain, word_reading, word_segments = parse_furigana(req("word"))
    reading = str(item.get("reading") or "").strip() or word_reading
    if HAS_KANJI.search(reading):
        raise ValueError(f"Thẻ #{idx} ({word_plain}): có kanji nhưng thiếu furigana [..] hoặc trường 'reading'")

    example_raw = str(item.get("example") or "").strip()
    ex_plain, ex_reading, ex_segments = parse_furigana(example_raw) if example_raw else ("", "", [])

    pitch = parse_pitch(item.get("pitch"), reading, f"Thẻ #{idx} ({word_plain})")

    card = {
        "deck": str(item.get("deck") or "").strip(),
        "word": word_plain,
        "reading": reading,
        "word_segments": word_segments,
        "romaji": str(item.get("romaji") or "").strip(),
        "meaning": req("meaning"),
        "han_viet": str(item.get("han_viet") or "").strip(),
        "word_type": str(item.get("word_type") or "").strip(),
        "jlpt": str(item.get("jlpt") or "").strip(),
        "example": ex_plain,
        "example_segments": ex_segments,
        "example_reading": ex_reading,
        "example_meaning": str(item.get("example_meaning") or "").strip(),
        "pitch": pitch,
    }
    if pitch and item.get("pitch_estimated"):
        card["pitch_estimated"] = True
    return card


def load():
    return json.loads(DATA_FILE.read_text(encoding="utf-8")) if DATA_FILE.exists() else []


def save(cards):
    DATA_FILE.parent.mkdir(exist_ok=True)
    tmp = DATA_FILE.with_suffix(".tmp")
    tmp.write_text(json.dumps(cards, ensure_ascii=False, indent=2), encoding="utf-8")
    tmp.replace(DATA_FILE)


def deck_summary(cards):
    counts = {}
    for c in cards:
        counts[c.get("deck") or "(chưa có bộ)"] = counts.get(c.get("deck") or "(chưa có bộ)", 0) + 1
    detail = ", ".join(f"{d}: {n}" for d, n in counts.items())
    return f"Tổng số thẻ: {len(cards)}" + (f" ({detail})" if detail else "")


def remove_cards(words, dry_run, deck=None):
    """Remove cards by word — in every deck, or only in `deck` when given."""
    cards = load()
    targets = set(words)
    hit = lambda c: c["word"] in targets and (not deck or c.get("deck") == deck)  # noqa: E731
    kept = [c for c in cards if not hit(c)]
    removed_cards = [c for c in cards if hit(c)]
    removed = [f"{c['word']} [{c.get('deck', '')}]" for c in removed_cards]
    missing = targets - {c["word"] for c in removed_cards}
    missing = targets - set(removed)
    if not dry_run:
        save(kept)
    prefix = "[dry-run] " if dry_run else ""
    print(f"{prefix}🗑  Xoá {len(removed)}: {'、'.join(removed) or '-'}")
    if missing:
        print(f"{prefix}⚠️  Không tìm thấy: {'、'.join(sorted(missing))}")
    print(deck_summary(kept))


def main():
    ap = argparse.ArgumentParser(description="Thêm thẻ flashcard thủ công")
    ap.add_argument("input", nargs="?", help="File JSON (mảng thẻ hoặc 1 thẻ), hoặc '-' để đọc stdin")
    ap.add_argument("--dry-run", action="store_true", help="Chỉ kiểm tra, không ghi file")
    ap.add_argument("--replace", action="store_true", help="Ghi đè nội dung thẻ trùng word")
    ap.add_argument("--deck", help="Tên bộ cho các thẻ không ghi trường 'deck', ví dụ EMS")
    ap.add_argument("--remove", nargs="+", metavar="WORD", help="Xoá các thẻ có word này (mọi bộ, hoặc chỉ bộ --deck)")
    args = ap.parse_args()

    if args.remove:
        return remove_cards(args.remove, args.dry_run, (args.deck or "").strip() or None)
    if not args.input:
        ap.error("cần file JSON đầu vào (hoặc '-'), hoặc dùng --remove")

    raw = sys.stdin.read() if args.input == "-" else Path(args.input).read_text(encoding="utf-8")
    items = json.loads(raw)
    if isinstance(items, dict):
        items = [items]

    try:
        new_cards = [build_card(it, i + 1) for i, it in enumerate(items)]
    except ValueError as e:
        sys.exit(f"❌ {e}")

    cards = load()
    # A word is unique within a deck; the same word may appear in several decks (separate progress)
    by_key = {(c.get("deck", ""), c["word"]): c for c in cards}
    existing = sorted({c.get("deck") for c in cards if c.get("deck")})

    # Resolve each card's deck: its own "deck" > --deck > (on --replace) the only deck holding that word
    default_deck = (args.deck or "").strip()
    for i, nc in enumerate(new_cards):
        nc["deck"] = nc["deck"] or default_deck
        if not nc["deck"] and args.replace:
            decks = [c.get("deck", "") for c in cards if c["word"] == nc["word"]]
            if len(decks) == 1:
                nc["deck"] = decks[0]
            elif len(decks) > 1:
                sys.exit(f"❌ Thẻ #{i + 1} ({nc['word']}): có trong nhiều bộ ({', '.join(decks)}), hãy chỉ rõ \"deck\" hoặc --deck")
        if not nc["deck"]:
            sys.exit(
                f"❌ Thẻ #{i + 1} ({nc['word']}): chưa có bộ. Thêm \"deck\" vào thẻ hoặc dùng --deck"
                + (f" (bộ hiện có: {', '.join(existing)})" if existing else "")
            )

    added, replaced, skipped = [], [], []
    now = int(time.time() * 1000)

    # Auto-fill pitch from the dictionary when the card does not specify one
    no_pitch = [nc for nc in new_cards if not nc["pitch"]]
    auto_filled, unknown = [], []
    if no_pitch:
        accents = load_accent_dict()
        for nc in no_pitch:
            a = accents.get((nc["word"], nc["reading"])) or accents.get((nc["word"], kata2hira(nc["reading"])))
            if a:
                nc["pitch"] = [int(x) for x in a.split(",")]
                auto_filled.append(nc["word"])
            else:
                unknown.append(nc["word"])

    for nc in new_cards:
        key = (nc["deck"], nc["word"])
        old = by_key.get(key)
        if old:
            if args.replace:
                old.pop("pitch_estimated", None)
                old.update(nc)  # keep id / created (progress is keyed by id)
                replaced.append(nc["word"])
            else:
                skipped.append(nc["word"])
            continue
        card = {"id": uuid.uuid4().hex[:12], **nc, "created": now}
        cards.append(card)
        by_key[key] = card
        added.append(f"{nc['word']} [{nc['deck']}]")

    if not args.dry_run:
        save(cards)

    prefix = "[dry-run] " if args.dry_run else ""
    print(f"{prefix}✅ Thêm {len(added)}: {'、'.join(added) or '-'}")
    if replaced:
        print(f"{prefix}♻️  Ghi đè {len(replaced)}: {'、'.join(replaced)}")
    if skipped:
        print(f"{prefix}⏭  Bỏ qua {len(skipped)} (đã có, dùng --replace để ghi đè): {'、'.join(skipped)}")
    if auto_filled:
        print(f"{prefix}🎵 Pitch tự điền từ từ điển: {'、'.join(auto_filled)}")
    if unknown:
        print(f"{prefix}❓ Không có pitch trong từ điển (thêm 'pitch' + 'pitch_estimated': true rồi chạy --replace): {'、'.join(unknown)}")
    print(deck_summary(cards))


if __name__ == "__main__":
    main()
