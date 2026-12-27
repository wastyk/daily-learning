#!/usr/bin/env python3
"""Pick the countries for a hub quiz and write content/quizzes/DATE/quiz.json.

  python3 scripts/make_quiz.py DATE            # mini quiz (weekdays + Saturday)
  python3 scripts/make_quiz.py DATE --weekly   # bigger Sunday quiz

Mini: that day's 2 countries + 3 older ones for review.
Weekly: 10 from the past 7 days + 2 older ones for review.
Review picks favor countries that have been quizzed the least, then the
oldest. Bonus questions are left empty ("bonus": []) for Claude to write.
Run build_index.py first so content/index.json is current. Refuses to
overwrite an existing quiz.json unless --force.
"""
import argparse
import datetime as dt
import json
import random
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
ALIASES = {"UAE": "United Arab Emirates", "USA": "United States of America",
           "Czech Republic": "Czechia", "DR Congo": "Dem. Rep. Congo",
           "Democratic Republic of the Congo": "Dem. Rep. Congo",
           "Bosnia and Herzegovina": "Bosnia and Herz.", "Ivory Coast": "Côte d'Ivoire",
           "Central African Republic": "Central African Rep.", "South Sudan": "S. Sudan",
           "Dominican Republic": "Dominican Rep.", "Eswatini": "eSwatini"}


def atlas_names():
    t = json.loads((ROOT / "vendor/countries-50m.json").read_text())
    return {g["properties"]["name"] for g in t["objects"]["countries"]["geometries"]}


def clean(name, atlas):
    n = re.sub(r"\s*\(.*?\)\s*", "", name).strip()
    n = ALIASES.get(n, n)
    return n if n in atlas else None


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("date")
    ap.add_argument("--weekly", action="store_true")
    ap.add_argument("--force", action="store_true")
    a = ap.parse_args()
    day = dt.date.fromisoformat(a.date)
    out = CONTENT / "quizzes" / a.date / "quiz.json"
    if out.exists() and not a.force:
        raise SystemExit(f"{out} exists; not overwriting")

    atlas = atlas_names()
    first_seen = {}
    for d in json.loads((CONTENT / "index.json").read_text())["days"]:
        for c in (d.get("geography") or {}).get("countries", []):
            n = clean(c["name"], atlas)
            if n and dt.date.fromisoformat(d["date"]) <= day:
                first_seen.setdefault(n, d["date"])
                first_seen[n] = min(first_seen[n], d["date"])
    quizzed = Counter()
    for p in (CONTENT / "quizzes").glob("*/quiz.json"):
        if p.parent.name < a.date:
            quizzed.update(json.loads(p.read_text()).get("countries", []))

    rnd = random.Random(a.date)

    def rank(names):
        names = list(names)
        rnd.shuffle(names)
        return sorted(names, key=lambda n: (quizzed[n], first_seen[n]))

    if a.weekly:
        start = (day - dt.timedelta(days=6)).isoformat()
        recent = [n for n, s in first_seen.items() if start <= s <= a.date]
        rnd.shuffle(recent)
        main_set = sorted(recent, key=lambda n: quizzed[n])[:10]
        title = f"Weekly quiz: week of {day:%B} {day.day}, {day.year}"
        n_total = 12
    else:
        main_set = [n for n, s in first_seen.items() if s == a.date]
        title = f"Mini quiz: {day:%A, %B} {day.day}"
        n_total = 5
    review = rank(n for n in first_seen if n not in main_set and first_seen[n] < a.date)
    countries = main_set + review[: max(0, n_total - len(main_set))]
    if not countries:
        raise SystemExit("no covered countries found for this date")
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"title": title, "countries": countries, "notes": {}, "bonus": []},
                              indent=2, ensure_ascii=False) + "\n")
    print(out, countries)


if __name__ == "__main__":
    main()
