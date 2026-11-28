"""Assemble ../prompt-STORE.txt and ../index.html from curator.py, prompt.md and guide.html."""
import hashlib
import time
from html import escape
from pathlib import Path

SRC = Path(__file__).resolve().parent
OUT = SRC.parent

VARIANTS = {
    "ohouse": {
        "TITLE": "Build my 오늘의집 curator product page",
        "MY_LINKS": "my 오늘의집 (Ohouse) curator link for that product",
        "MENTIONS": "오늘의집 or 큐레이터",
        "MAKE_LINK": "make my curator link for that product on 오늘의집 the way I normally do",
        "MORE_LINKS": " (several products in one post)",
        "ALLOWED": "this page takes 오늘의집 links only, such as `https://ozip.me/...`",
        "SITES": "오늘의집",
        "EXAMPLE_LINK": "https://ozip.me/xxxxxxx?af",
        "SAME_NAME": "",
    },
    "coupang": {
        "TITLE": "Build my 쿠팡 파트너스 product page",
        "MY_LINKS": "my 쿠팡 파트너스 (Coupang Partners) link for that product",
        "MENTIONS": "쿠팡 or 쿠팡 파트너스",
        "MAKE_LINK": "make my 쿠팡 파트너스 link for that product the way I normally do (the short link from the Partners site or app)",
        "MORE_LINKS": " (several products in one post)",
        "ALLOWED": "this page takes 쿠팡 links only, such as `https://link.coupang.com/a/...`",
        "SITES": "쿠팡",
        "EXAMPLE_LINK": "https://link.coupang.com/a/xxxxxx",
        "SAME_NAME": "",
    },
    "naver": {
        "TITLE": "Build my 네이버 쇼핑 커넥트 product page",
        "MY_LINKS": "my 네이버 쇼핑 커넥트 (Naver Shopping Connect) link for that product",
        "MENTIONS": "네이버, 스마트스토어 or 쇼핑 커넥트",
        "MAKE_LINK": "make my 쇼핑 커넥트 link for that product the way I normally do",
        "MORE_LINKS": " (several products in one post)",
        "ALLOWED": "this page takes 네이버 links only, such as `https://naver.me/...`",
        "SITES": "네이버 (usually a 스마트스토어 or 브랜드스토어 page)",
        "EXAMPLE_LINK": "https://naver.me/xxxxxxxx",
        "SAME_NAME": "",
    },
    "mix": {
        "TITLE": "Build my product page for 오늘의집, 쿠팡 and 네이버 links",
        "MY_LINKS": "my own commission link for that product: an 오늘의집 curator link, a 쿠팡 파트너스 link or a 네이버 쇼핑 커넥트 link. One product can have a button for each store I have a link for",
        "MENTIONS": "오늘의집, 큐레이터, 쿠팡, 쿠팡 파트너스, 네이버, 스마트스토어 or 쇼핑 커넥트",
        "MAKE_LINK": "make my link for that product in whichever store I promote it through (오늘의집 큐레이터, 쿠팡 파트너스 or 네이버 쇼핑 커넥트) the way I normally do",
        "MORE_LINKS": ": several products in one post, or the same product in another store",
        "ALLOWED": "this page takes 오늘의집, 쿠팡 and 네이버 links",
        "SITES": "오늘의집, 쿠팡 or 네이버",
        "EXAMPLE_LINK": "https://ozip.me/xxxxxxx?af",
        "SAME_NAME": " When two links in the same post are the same product in different stores, give both entries exactly the same `name`; the page then shows one card with a price button per store.",
    },
}

code = (SRC / "curator.py").read_text(encoding="utf-8").strip()
body = "\n".join(line.rstrip() for line in code.splitlines()).strip()
fingerprint = hashlib.sha1(body.encode("utf-8")).hexdigest()[:12]

template = (SRC / "prompt.md").read_text(encoding="utf-8")
guide = (SRC / "guide.html").read_text(encoding="utf-8")
for store, words in VARIANTS.items():
    prompt = template.replace("{{STORE}}", store).replace("{{FINGERPRINT}}", fingerprint)
    for key, value in words.items():
        prompt = prompt.replace("{{%s}}" % key, value)
    prompt = prompt.replace("{{CODE}}", code)
    assert "{{" not in prompt.split("## curator.py")[0], store
    open(OUT / ("prompt-%s.txt" % store), "w", encoding="utf-8", newline="\n").write(prompt)
    guide = guide.replace("{{PROMPT_%s}}" % store.upper(), escape(prompt))

import re
COLORS = {"googlechrome": "#4285F4", "github": "#181717", "instagram": "#E4405F", "openai": "#0E1116", "claude": "#D97757"}
for name, color in COLORS.items():
    path = re.search(r'<path d="([^"]+)"', (SRC / "icons" / (name + ".svg")).read_text(encoding="utf-8")).group(1)
    guide = guide.replace("{{ICON_%s}}" % name, '<svg class="ic" viewBox="0 0 24 24" fill="%s" aria-hidden="true"><path d="%s"/></svg>' % (color, path))
assert "{{ICON_" not in guide
guide = guide.replace("{{DATE}}", time.strftime("%Y.%m.%d"))
open(OUT / "index.html", "w", encoding="utf-8", newline="\n").write(guide)
old = OUT / "prompt.txt"
if old.exists():
    old.unlink()
print("fingerprint", fingerprint, "| prompt", len(prompt), "chars")
