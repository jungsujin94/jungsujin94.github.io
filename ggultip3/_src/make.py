"""Assemble ../prompt.txt, ../index.html and ../files/ from app/, prompt.md and guide.html."""
import hashlib
import re
import shutil
import time
from html import escape
from pathlib import Path

SRC = Path(__file__).resolve().parent
OUT = SRC.parent
FILES = ["setup.mjs", "src/index.js", "src/page.html"]


def body_of(name):
    text = (SRC / "app" / name).read_text(encoding="utf-8").lstrip("﻿")
    return "\n".join(line.rstrip() for line in re.split(r"\r?\n", text)).strip()


total = hashlib.sha1()
parts = []
prompt = (SRC / "prompt.md").read_text(encoding="utf-8")
for name in FILES:
    body = body_of(name)
    total.update((name + "\n" + body + "\n").encode("utf-8"))
    parts.append("   - `%s %s`" % (name, hashlib.sha1(body.encode("utf-8")).hexdigest()[:8]))
    assert "```" not in body, name
    prompt = prompt.replace("{{FILE_%s}}" % name, body)
    dest = OUT / "files" / name
    dest.parent.mkdir(parents=True, exist_ok=True)
    open(dest, "w", encoding="utf-8", newline="\n").write(body + "\n")
fingerprint = total.hexdigest()[:12]
prompt = prompt.replace("{{FINGERPRINT}}", fingerprint).replace("{{PARTS}}", "\n".join(parts))
assert "{{" not in prompt.split("## Files")[0]
open(OUT / "prompt.txt", "w", encoding="utf-8", newline="\n").write(prompt)

guide = (SRC / "guide.html").read_text(encoding="utf-8").replace("{{PROMPT}}", escape(prompt))
COLORS = {"googlechrome": "#4285F4", "instagram": "#E4405F", "openai": "#0E1116", "claude": "#D97757", "meta": "#0467DF", "cloudflare": "#F38020"}
for name, color in COLORS.items():
    path = re.search(r'<path d="([^"]+)"', (SRC / "icons" / (name + ".svg")).read_text(encoding="utf-8")).group(1)
    guide = guide.replace("{{ICON_%s}}" % name, '<svg class="ic" viewBox="0 0 24 24" fill="%s" aria-hidden="true"><path d="%s"/></svg>' % (color, path))
assert "{{ICON_" not in guide
guide = guide.replace("{{DATE}}", time.strftime("%Y.%m.%d"))
open(OUT / "index.html", "w", encoding="utf-8", newline="\n").write(guide)
print("fingerprint", fingerprint, "| prompt", len(prompt), "chars")
for p in parts:
    print(p.strip())
