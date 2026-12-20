#!/usr/bin/env python3
"""Build content/index.json from the markdown files under content/.

Layout it understands:
  content/news/YYYY-MM-DD.md                 daily news briefing
  content/geography/YYYY-MM-DD/snippet.md    daily country snippets (+ map PNGs)
  content/history/YYYY-MM-DD.md              daily history slice
  content/quizzes/YYYY-MM-DD/quiz.md         weekly geography quiz (+ quiz.png)
  content/timeline.md                        the history route

Run it after adding files:  python3 scripts/build_index.py
"""
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
DATE = re.compile(r"(\d{4}-\d{2}-\d{2})")


def strip_md(text):
    text = re.sub(r"!\[[^\]]*\]\([^)]*\)", "", text)
    text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*_`#>]", "", text)
    return re.sub(r"\s+", " ", text).strip()


def title_of(md):
    for line in md.splitlines():
        if line.startswith("# "):
            return line[2:].strip()
    return ""


def news_entry(path):
    md = path.read_text(encoding="utf-8")
    top = []
    m = re.search(r"^## Top 3[^\n]*\n(.*?)(?=\n---|\n## )", md, re.S | re.M)
    if m:
        for line in m.group(1).splitlines():
            b = re.match(r"\s*\d+\.\s*\*\*(.+?)\*\*", line)
            if b:
                top.append(b.group(1).strip().rstrip(",.:"))
    return {"title": title_of(md), "top": top, "words": len(md.split())}


def geo_entry(path):
    md = path.read_text(encoding="utf-8")
    countries = []
    for sec in re.split(r"^## ", md, flags=re.M)[1:]:
        head = sec.splitlines()[0].strip()
        m = re.match(r"^((?:[\U0001F1E6-\U0001F1FF]{2}|\S+)\s+)?(.+)$", head)
        flag, name = "", head
        if m and m.group(1) and re.match(r"[\U0001F1E6-\U0001F1FF]", m.group(1)):
            flag, name = m.group(1).strip(), m.group(2).strip()
        img = re.search(r"!\[[^\]]*\]\(([^)]+)\)", sec)
        cap = re.search(r"\*\*Capital:\*\*\s*([^·\n]+)", sec)
        why = re.search(r"\*\*Why (?:it matters now|now)[^*\n]*:\*\*\s*(.+)", sec)
        countries.append({
            "name": name,
            "flag": flag,
            "map": f"{path.parent.name}/{img.group(1)}" if img else "",
            "capital": strip_md(cap.group(1)).rstrip(".") if cap else "",
            "why": strip_md(why.group(1)) if why else "",
        })
    return {"title": title_of(md), "countries": countries, "words": len(md.split())}


def history_entry(path):
    md = path.read_text(encoding="utf-8")
    title = title_of(md)
    first = ""
    for para in md.split("\n\n")[1:]:
        if para.strip():
            first = strip_md(para)
            break
    return {
        "title": title,
        "wildcard": title.lower().startswith("sunday wildcard"),
        "lede": first[:260],
        "words": len(md.split()),
    }


def timeline():
    path = CONTENT / "timeline.md"
    if not path.exists():
        return []
    parts, current = [], None
    for line in path.read_text(encoding="utf-8").splitlines():
        if line.startswith("## "):
            current = {"part": line[3:].strip(), "slices": []}
            parts.append(current)
        else:
            m = re.match(r"^(\d+)\.\s+(.+)$", line.strip())
            if m and current is not None:
                current["slices"].append({"n": int(m.group(1)), "label": m.group(2).strip()})
    return parts


def main():
    days = {}

    def day(d):
        return days.setdefault(d, {"date": d})

    for p in sorted((CONTENT / "news").glob("*.md")):
        m = DATE.search(p.name)
        if m:
            day(m.group(1))["news"] = {"path": f"news/{p.name}", **news_entry(p)}
    for p in sorted((CONTENT / "geography").glob("*/snippet.md")):
        m = DATE.search(p.parent.name)
        if m:
            day(m.group(1))["geography"] = {"path": f"geography/{p.parent.name}/snippet.md", **geo_entry(p)}
    for p in sorted((CONTENT / "history").glob("*.md")):
        m = DATE.search(p.name)
        if m:
            day(m.group(1))["history"] = {"path": f"history/{p.name}", **history_entry(p)}
    for p in sorted((CONTENT / "quizzes").glob("*/quiz.json")):
        m = DATE.search(p.parent.name)
        if m:
            q = json.loads(p.read_text(encoding="utf-8"))
            day(m.group(1))["quiz"] = {
                "path": f"quizzes/{p.parent.name}/quiz.json",
                "title": q.get("title", "Geography quiz"),
                "questions": len(q.get("countries", [])) + sum(1 for b in q.get("bonus", []) if b.get("choices")),
            }

    index = {
        "days": [days[d] for d in sorted(days, reverse=True)],
        "timeline": timeline(),
    }
    out = CONTENT / "index.json"
    out.write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"Wrote {out.relative_to(ROOT)}: {len(days)} days")


if __name__ == "__main__":
    main()
