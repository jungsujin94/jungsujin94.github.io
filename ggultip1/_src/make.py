"""Assemble ../prompt.txt and ../index.html from curator.py, prompt.md and guide.html."""
import hashlib
import time
from html import escape
from pathlib import Path

SRC = Path(__file__).resolve().parent
OUT = SRC.parent

code = (SRC / "curator.py").read_text(encoding="utf-8").strip()
body = "\n".join(line.rstrip() for line in code.splitlines()).strip()
fingerprint = hashlib.sha1(body.encode("utf-8")).hexdigest()[:12]

prompt = (SRC / "prompt.md").read_text(encoding="utf-8")
prompt = prompt.replace("{{FINGERPRINT}}", fingerprint).replace("{{CODE}}", code)
open(OUT / "prompt.txt", "w", encoding="utf-8", newline="\n").write(prompt)

guide = (SRC / "guide.html").read_text(encoding="utf-8")
guide = guide.replace("{{PROMPT}}", escape(prompt)).replace("{{DATE}}", time.strftime("%Y.%m.%d"))
open(OUT / "index.html", "w", encoding="utf-8", newline="\n").write(guide)
print("fingerprint", fingerprint, "| prompt", len(prompt), "chars")
