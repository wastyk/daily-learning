#!/usr/bin/env python3
"""Rebuild daily content files from saved session transcripts.

The daily news, geography and history runs write their files inside their own
projects, which this repo can't read directly. Their session transcripts (as
returned by the list_events tool, saved one page per file) still hold every
file they wrote, so this script replays those writes into content/.

Usage:
  python3 scripts/transcript_sync.py PAGES_DIR [PAGES_DIR ...]

Each PAGES_DIR holds saved list_events pages (any file names). Files are
replayed in time order: Write/Edit tool calls, `cat > file <<'EOF'` heredocs,
simple `sed -i` fixes and small python str.replace fixes. Map PNGs are taken
from the images the runs looked at with the Read tool. Weekly quizzes become
content/quizzes/DATE/quiz.json: countries from the quiz map command, bonus
questions from the "Weekly quiz" post (never the answer key), with empty
choices for the sync to fill in.

Only commands that match a narrow allowlist are replayed, inside a scratch
folder; anything else is reported and skipped.
"""
import ast
import base64
import glob
import io
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
MNT = "/mnt/project-files"
TARGET = re.compile(
    r"/mnt/project-files/(briefings/[\w-]+\.md|geography/\d{4}-\d{2}-\d{2}/[\w.-]+\.(?:md|png)"
    r"|geography/quizzes/\d{4}-\d{2}-\d{2}/quiz\.png|history/(?:days/[\w-]+\.md|timeline\.md))"
)


def load_page(path):
    text = Path(path).read_text(encoding="utf-8", errors="replace")
    if text.lstrip().startswith("["):
        try:
            text = json.loads(text)[0]["text"]
        except (ValueError, KeyError, IndexError):
            pass
    i = text.find('{"ccr"')
    if i == -1:
        return []
    obj, _ = json.JSONDecoder().raw_decode(text[i:])
    return obj.get("ccr", {}).get("data", [])


def load_events(dirs):
    seen = {}
    for d in dirs:
        for f in sorted(glob.glob(os.path.join(d, "*"))):
            for e in load_page(f):
                kind = next((k for k in e if k != "created_at"), None)
                body = e.get(kind) or {}
                uid = body.get("uuid") or f"{f}:{len(seen)}"
                seen[uid] = (e.get("created_at", ""), kind, body)
    return sorted(seen.values(), key=lambda x: x[0])


def message_content(body):
    msg = body.get("internal_anthropic_catchall", {}).get("message") or body.get("message") or {}
    content = msg.get("content") if isinstance(msg, dict) else None
    return content if isinstance(content, list) else []


def sed_fix(cmd, scratch):
    """Apply a leading `sed -i SCRIPT FILE...` without a shell. True/False, or None if not one."""
    cd = None
    m = re.match(r"^\s*cd (\S+?)/?\s*&&\s*", cmd)
    if m:
        cd, cmd = m.group(1), cmd[m.end():]
    if not cmd.startswith("sed -i "):
        return None
    lex = shlex.shlex(cmd, posix=True, punctuation_chars=";&|<>")
    lex.whitespace_split = True
    tokens = []
    for tok in lex:
        if tok and set(tok) <= set(";&|<>"):
            break
        tokens.append(tok)
    if len(tokens) < 4 or tokens[:2] != ["sed", "-i"]:
        return None
    script, files = tokens[2], tokens[3:]
    if any(f.startswith("-") for f in files) or re.search(r"(^|;)\s*[0-9,$]*\s*[ewr]\b|\be\s*$", script):
        return False
    real = []
    for f in files:
        full = f if f.startswith("/") else os.path.join(cd or "", f)
        if not TARGET.search(full):
            return None  # not one of ours (e.g. a map tool fix): ignore quietly
        real.append(full.replace(MNT, scratch))
    if not all(os.path.exists(f) for f in real):
        return False
    return subprocess.run(["sed", "-i", "--sandbox", script, *real], capture_output=True).returncode == 0


ALLOWED_CALLS = {"open", "print", "len", "replace", "read", "write", "count"}
ALLOWED_NODES = (ast.Module, ast.Expr, ast.Assign, ast.Name, ast.Load, ast.Store, ast.Constant, ast.Call,
                 ast.Attribute, ast.Subscript, ast.Import, ast.alias, ast.Assert, ast.Compare, ast.In, ast.NotIn,
                 ast.Eq, ast.NotEq, ast.Gt, ast.GtE, ast.Lt, ast.LtE, ast.JoinedStr, ast.FormattedValue, ast.BinOp, ast.Add)


def py_fix(cmd, scratch):
    """Apply a small `python3 - <<'EOF'` str.replace fix. True/False, or None if not one."""
    m = re.search(r"(?:f=(\S+);\s*)?python3 - (?:\"\$f\" )?<<'EOF'\n(.*?)\nEOF", cmd, re.S)
    if not m or ".replace(" not in m.group(2):
        return None
    argv1, code = m.group(1), m.group(2)
    try:
        tree = ast.parse(code)
    except SyntaxError:
        return False
    paths = [n.value for n in ast.walk(tree) if isinstance(n, ast.Constant) and isinstance(n.value, str) and n.value.startswith(MNT)]
    if argv1:
        paths.append(argv1)
    if not paths or not all(TARGET.search(x) for x in paths):
        return None
    for n in ast.walk(tree):
        if not isinstance(n, ALLOWED_NODES):
            return False
        if isinstance(n, ast.Import) and any(a.name != "sys" for a in n.names):
            return False
        if isinstance(n, ast.Call):
            f = n.func
            name = f.id if isinstance(f, ast.Name) else f.attr if isinstance(f, ast.Attribute) else None
            if name not in ALLOWED_CALLS:
                return False
        if isinstance(n, ast.Attribute) and n.attr.startswith("_"):
            return False
    code = code.replace(MNT, scratch)
    target = argv1.replace(MNT, scratch) if argv1 else ""
    r = subprocess.run([sys.executable, "-I", "-c", code, target], capture_output=True, text=True, cwd=scratch)
    return r.returncode == 0


def replay(events, scratch):
    uses = {}
    skipped = []
    images = {}
    quiz_posts = {}
    quiz_countries = {}
    for ts, kind, body in events:
        for x in message_content(body):
            t = x.get("type")
            if t == "tool_use":
                uses[x.get("id")] = x
                name, inp = x.get("name"), x.get("input") or {}
                if name == "Write" and TARGET.search(inp.get("file_path", "")):
                    p = inp["file_path"].replace(MNT, scratch)
                    os.makedirs(os.path.dirname(p), exist_ok=True)
                    Path(p).write_text(inp.get("content", ""), encoding="utf-8")
                elif name == "Edit" and TARGET.search(inp.get("file_path", "")):
                    p = Path(inp["file_path"].replace(MNT, scratch))
                    if p.exists():
                        s = p.read_text(encoding="utf-8")
                        if inp.get("old_string") in s:
                            n = -1 if inp.get("replace_all") else 1
                            p.write_text(s.replace(inp["old_string"], inp.get("new_string", ""), n), encoding="utf-8")
                elif name == "Bash":
                    cmd = inp.get("command", "")
                    qm = re.search(r"quiz_map\.py --countries (.+?) --title", cmd)
                    qd = re.search(r"quizzes/(\d{4}-\d{2}-\d{2})", cmd)
                    if qm and qd:
                        try:
                            quiz_countries[qd.group(1)] = shlex.split(qm.group(1))
                        except ValueError:
                            pass
                    heredocs = re.findall(r"cat > (\S+) <<'EOF'\n(.*?)\nEOF", cmd, re.S)
                    wrote = False
                    for fp, text in heredocs:
                        if TARGET.search(fp):
                            p = fp.replace(MNT, scratch)
                            os.makedirs(os.path.dirname(p), exist_ok=True)
                            Path(p).write_text(text + "\n", encoding="utf-8")
                            wrote = True
                    if wrote:
                        continue
                    if "sed -i" not in cmd and ".replace(" not in cmd:
                        continue
                    ok = sed_fix(cmd, scratch)
                    if ok is None:
                        ok = py_fix(cmd, scratch)
                    if ok is False:
                        skipped.append((ts, cmd[:160]))
                elif name == "mcp__hearthbot__post_message":
                    text = inp.get("text", "")
                    if re.match(r"\s*\**Weekly quiz", text):
                        quiz_posts[ts[:10]] = text
            elif t == "tool_result":
                u = uses.get(x.get("tool_use_id"))
                if not u or u.get("name") != "Read":
                    continue
                fp = (u.get("input") or {}).get("file_path", "")
                if not TARGET.search(fp) or not fp.endswith(".png"):
                    continue
                parts = x.get("content")
                for y in parts if isinstance(parts, list) else []:
                    if y.get("type") == "image" and y.get("source", {}).get("data"):
                        images[fp] = base64.b64decode(y["source"]["data"])
    for fp, data in images.items():
        p = fp.replace(MNT, scratch)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        Path(p).write_bytes(data)
    return skipped, quiz_posts, quiz_countries


def small_png(data):
    try:
        from PIL import Image
    except ImportError:
        return data
    im = Image.open(io.BytesIO(data))
    w, h = im.size
    if w > 1100:
        im = im.resize((1100, int(h * 1100 / w)), Image.LANCZOS)
    if im.mode != "P":
        im = im.convert("RGB").convert("P", palette=Image.ADAPTIVE, colors=128)
    out = io.BytesIO()
    im.save(out, "PNG")
    return out.getvalue()


def quiz_json(date, text, countries):
    """Quiz data for the site. Bonus questions come without choices: the sync fills those in."""
    from datetime import date as _d
    y, m, d = map(int, date.split("-"))
    bonus = []
    for line in text.splitlines():
        mm = re.match(r"^\s*(?:- )?[A-E]\.\s+(.+)$", line)
        if mm:
            bonus.append({"q": mm.group(1).strip(), "choices": [], "answer": None, "explain": ""})
    return {
        "title": f"Geography quiz: week of {_d(y, m, d).strftime('%B %-d, %Y')}",
        "countries": countries,
        "notes": {},
        "bonus": bonus,
        "needs_choices": True,
    }


def install(scratch, quiz_posts, quiz_countries):
    changed = []

    def put(dest, data, binary=False):
        dest = Path(dest)
        old = dest.read_bytes() if dest.exists() else None
        new = data if binary else data.encode("utf-8")
        if old != new:
            dest.parent.mkdir(parents=True, exist_ok=True)
            dest.write_bytes(new)
            changed.append(str(dest.relative_to(ROOT)))

    s = Path(scratch)
    for p in sorted((s / "briefings").glob("*.md")):
        m = re.match(r"(\d{4}-\d{2}-\d{2})", p.name)
        if m:
            put(CONTENT / "news" / f"{m.group(1)}.md", p.read_text(encoding="utf-8"))
    for d in sorted((s / "geography").glob("[0-9]*")):
        for f in d.iterdir():
            if f.suffix == ".md" and f.name == "snippet.md":
                put(CONTENT / "geography" / d.name / f.name, f.read_text(encoding="utf-8"))
            elif f.suffix == ".png":
                dest = CONTENT / "geography" / d.name / f.name
                if not dest.exists():
                    put(dest, small_png(f.read_bytes()), binary=True)
    for date, countries in quiz_countries.items():
        dest = CONTENT / "quizzes" / date / "quiz.json"
        if not dest.exists():
            q = quiz_json(date, quiz_posts.get(date, ""), countries)
            put(dest, json.dumps(q, ensure_ascii=False, indent=2) + "\n")
    for p in sorted((s / "history" / "days").glob("*.md")):
        put(CONTENT / "history" / p.name, p.read_text(encoding="utf-8"))
    if (s / "history" / "timeline.md").exists():
        put(CONTENT / "timeline.md", (s / "history" / "timeline.md").read_text(encoding="utf-8"))
    return changed


def main(argv):
    if not argv:
        print(__doc__)
        return 2
    events = load_events(argv)
    scratch = tempfile.mkdtemp(prefix="daily-sync-")
    try:
        # Seed the scratch copy with what the repo already has, so a fix-up
        # whose original write is on an older page still applies.
        for p in (CONTENT / "news").glob("*.md"):
            dst = Path(scratch, "briefings", p.name)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(p, dst)
        for p in (CONTENT / "geography").glob("*/snippet.md"):
            dst = Path(scratch, "geography", p.parent.name, "snippet.md")
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(p, dst)
        for p in (CONTENT / "history").glob("*.md"):
            dst = Path(scratch, "history", "days", p.name)
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(p, dst)
        skipped, quiz_posts, quiz_countries = replay(events, scratch)
        changed = install(scratch, quiz_posts, quiz_countries)
    finally:
        shutil.rmtree(scratch, ignore_errors=True)
    print(f"{len(events)} events read, {len(changed)} files changed")
    for c in changed:
        print("  changed", c)
    for ts, cmd in skipped:
        print("  SKIPPED fix-up (check by hand):", ts, repr(cmd))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
