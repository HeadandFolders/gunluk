"""Build assets/tatoeba/eng-tur.db from the Tatoeba exports in data/tatoeba.

Keeps one Turkish translation for each English sentence of 6 to 25 words.
Sentences are Tatoeba content (CC BY 2.0 FR), not generated text.
"""

import bz2
import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = ROOT / "data" / "tatoeba"
OUT = ROOT / "assets" / "tatoeba" / "eng-tur.db"

MIN_WORDS = 6
MAX_WORDS = 25
OFFENSIVE = {
    "fuck",
    "fucking",
    "shit",
    "bitch",
    "asshole",
    "bastard",
    "cunt",
    "nigger",
    "nigga",
    "faggot",
    "slut",
    "whore",
}


def text_of(line: str) -> tuple[int, str] | None:
    parts = line.rstrip("\n").split("\t")
    if len(parts) < 2:
        return None
    try:
        sid = int(parts[0])
    except ValueError:
        return None
    text = parts[-1].replace("\u3000", " ").strip()
    return sid, " ".join(text.split())


def words(value: str) -> list[str]:
    return [w for w in "".join(ch.lower() if ch.isalpha() else " " for ch in value).split() if w]


def usable_english(value: str) -> bool:
    count = len(value.split())
    if count < MIN_WORDS or count > MAX_WORDS:
        return False
    if "http" in value.lower() or "www." in value.lower():
        return False
    tokens = words(value)
    if len(tokens) < MIN_WORDS:
        return False
    return not any(token in OFFENSIVE for token in tokens)


def usable_turkish(value: str) -> bool:
    if len(value.split()) < 2:
        return False
    return not any(token in OFFENSIVE for token in words(value))


def main() -> None:
    links: dict[int, int] = {}
    with bz2.open(DATA / "eng-tur_links.tsv.bz2", "rt", encoding="utf-8") as handle:
        for line in handle:
            left, _, right = line.partition("\t")
            try:
                eng_id = int(left)
                tur_id = int(right)
            except ValueError:
                continue
            links.setdefault(eng_id, tur_id)
    print(f"link rows kept {len(links)}")

    english: dict[int, str] = {}
    with bz2.open(DATA / "eng_sentences.tsv.bz2", "rt", encoding="utf-8") as handle:
        for line in handle:
            parsed = text_of(line)
            if not parsed:
                continue
            sid, text = parsed
            if sid not in links or not usable_english(text):
                continue
            english[sid] = text
    print(f"english sentences kept {len(english)}")

    needed = {links[sid] for sid in english}
    turkish: dict[int, str] = {}
    with bz2.open(DATA / "tur_sentences.tsv.bz2", "rt", encoding="utf-8") as handle:
        for line in handle:
            parsed = text_of(line)
            if not parsed:
                continue
            sid, text = parsed
            if sid not in needed or not usable_turkish(text):
                continue
            turkish[sid] = text
    print(f"turkish sentences kept {len(turkish)}")

    OUT.parent.mkdir(parents=True, exist_ok=True)
    if OUT.exists():
        OUT.unlink()
    db = sqlite3.connect(OUT)
    db.execute("CREATE TABLE pair (eng_id INTEGER PRIMARY KEY, english TEXT NOT NULL, turkish TEXT NOT NULL, picked INTEGER NOT NULL DEFAULT 0)")
    rows = []
    for eng_id, text in english.items():
        tur = turkish.get(links[eng_id])
        if tur:
            rows.append((eng_id, text, tur))
    db.executemany("INSERT INTO pair (eng_id, english, turkish) VALUES (?, ?, ?)", rows)
    db.execute("CREATE INDEX pair_picked_idx ON pair (picked)")
    db.commit()
    count = db.execute("SELECT count(*) FROM pair").fetchone()[0]
    db.close()
    print(f"wrote {count} pairs to {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
