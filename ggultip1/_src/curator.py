"""curator.py - Instagram-style product page for 오늘의집 / 쿠팡 / 네이버 links. Template by @hachizip.

  python curator.py check    print a fingerprint of this file
  python curator.py intake   open the link-entry page in the browser (writes links.json)
  python curator.py build    build index.html from profile.json, posts.json, links.json, products.json

Python standard library only.
"""
import hashlib
import json
import re
import shutil
import sys
import threading
import time
import urllib.request
import webbrowser
from html import escape
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent
PORT = 8765
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

STORES = {
    "ohouse": {"label": "오늘의집", "glyph": "오", "color": "#469DF5", "role": "오늘의집 큐레이터",
               "hosts": ("ozip.me", "ohou.se"), "example": "https://ozip.me/...",
               "line": "이 포스팅은 오늘의집 큐레이터 활동의 일환으로, 구매시 이에 따른 일정액의 수수료를 제공받습니다."},
    "coupang": {"label": "쿠팡", "glyph": "쿠", "color": "#E52528", "role": "쿠팡 파트너스",
                "hosts": ("coupang.com", "coupa.ng"), "example": "https://link.coupang.com/a/...",
                "line": "이 포스팅은 쿠팡 파트너스 활동의 일환으로, 이에 따른 일정액의 수수료를 제공받습니다."},
    "naver": {"label": "네이버", "glyph": "N", "color": "#03C75A", "role": "네이버 쇼핑 커넥트",
              "hosts": ("naver.me", "naver.com"), "example": "https://naver.me/...",
              "line": "이 포스팅은 네이버 쇼핑 커넥트 활동의 일환으로, 판매 발생 시 수수료를 제공받습니다."},
}
# page colours per mode: accent, deep accent (text and filled chips), background, two soft light blobs
THEMES = {
    "ohouse": ("#469DF5", "#1F6FD6", "#EAF2FD", "#BFDCFF", "#D8E6FF"),
    "coupang": ("#E52528", "#C01B1F", "#FCEEEC", "#FFC9C4", "#FFE1D2"),
    "naver": ("#03C75A", "#06883F", "#E9F7EE", "#B5EBCB", "#D6F3DC"),
    "mix": ("#3A3F47", "#23272E", "#EEF0F3", "#D3D8E0", "#E4E6EB"),
}


def load(name, default):
    path = ROOT / name
    if not path.exists():
        return default
    return json.loads(path.read_text(encoding="utf-8-sig"))


def save(name, data):
    (ROOT / name).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as res:
        return res.read()


def is_image(data):
    return data[:3] == b"\xff\xd8\xff" or data[:4] == b"\x89PNG" or data[8:12] == b"WEBP"


def store_of(link):
    """Which store a link belongs to: 'ohouse', 'coupang', 'naver' or ''."""
    host = (urlparse(link.strip()).hostname or "").lower()
    for key, store in STORES.items():
        if any(host == h or host.endswith("." + h) for h in store["hosts"]):
            return key
    return ""


def site_mode():
    mode = load("profile.json", {}).get("store", "mix")
    return mode if mode in THEMES else "mix"


def post_date(code):
    """An Instagram shortcode contains its upload time (shown here in Korean time)."""
    try:
        n = 0
        for ch in code[:11]:
            n = n * 64 + B64.index(ch)
        return time.strftime("%Y-%m-%d", time.gmtime(((n >> 23) + 1314220021721) / 1000 + 9 * 3600))
    except ValueError:
        return ""


def cover(code):
    """Cover image of a post, cached in cache/CODE.jpg. Returns the path or None."""
    dest = ROOT / "cache" / (code + ".jpg")
    if dest.exists():
        return dest
    try:
        data = fetch("https://www.instagram.com/p/%s/media/?size=l" % code)
        if not is_image(data):
            return None
        dest.parent.mkdir(exist_ok=True)
        dest.write_bytes(data)
        return dest
    except Exception:
        return None


def all_posts():
    posts = load("posts.json", [])
    for p in posts:
        p["kind"] = "p" if p.get("kind") == "p" else "reel"
        p["date"] = p.get("date") or post_date(p["code"])
    posts.sort(key=lambda p: p["date"], reverse=True)
    return posts


# ----------------------------------------------------------------- link-entry page

INTAKE_HTML = r"""<!DOCTYPE html>
<html lang="ko"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>내 링크 넣기</title>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Apple SD Gothic Neo','Malgun Gothic',sans-serif;
  font-size:15px;line-height:22px;color:#14171c;background:#eef0f3;word-break:keep-all;padding-bottom:110px}
main{max-width:760px;margin:0 auto;padding:28px 16px}
h1{font-size:24px;line-height:32px;margin-bottom:6px}
.lead{color:#5b6470;margin-bottom:16px}
.bar{margin-bottom:14px}
.bar label{display:inline-flex;align-items:center;gap:8px;cursor:pointer}
ul{list-style:none;display:flex;flex-direction:column;gap:10px}
li{display:grid;grid-template-columns:84px minmax(0,1fr);gap:14px;background:#fff;border:1px solid #dfe3e8;border-radius:12px;padding:10px}
li.done{border-color:#2f9461}
.cv{display:block;width:84px;height:120px;border-radius:8px;overflow:hidden;background:#e6e9ee}
.cv img{width:100%;height:100%;object-fit:cover;display:block}
.meta{font-weight:600;font-size:13px;color:#5b6470}
.cap{font-size:14px;line-height:20px;margin:2px 0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
.in{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;align-items:center;margin-top:6px}
input[type=url]{width:100%;font:inherit;padding:9px 12px;border:1px solid #c9ced6;border-radius:8px;background:#fbfcfd}
input[type=url]:focus{outline:2px solid #14171c;outline-offset:1px}
.tag{font-size:12px;font-weight:700;color:#fff;border-radius:999px;padding:2px 10px;white-space:nowrap}
.tag:empty{display:none}
.tag.bad{background:#b3261e}
.more{font:inherit;font-size:13px;font-weight:600;color:#5b6470;background:none;border:0;padding:6px 0 0;cursor:pointer}
footer{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #dfe3e8;padding:12px 16px}
footer div{max-width:760px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px}
#go{font:inherit;font-weight:700;color:#fff;background:#14171c;border:0;border-radius:10px;padding:13px 22px;cursor:pointer}
#go:disabled{opacity:.35;cursor:default}
.end{padding:80px 0;text-align:center}
.end h1{margin-bottom:10px}
</style></head><body>
<main id="main">
  <h1>내 링크 넣기</h1>
  <p class="lead" id="lead"></p>
  <p class="bar"><label><input type="checkbox" id="all"> 광고 표시가 없는 게시물도 보기</label></p>
  <ul id="list"></ul>
</main>
<footer><div><span id="count"></span><button id="go" disabled>웹사이트 만들기</button></div></footer>
<script>
const D = __DATA__;
const links = D.links || {};
const $ = id => document.getElementById(id);
const allowed = D.mode === 'mix' ? Object.keys(D.stores) : [D.mode];
const names = allowed.map(k => D.stores[k].label).join(' · ');
$('lead').textContent = '게시물에 나온 제품마다 내 ' + names + ' 링크를 붙여넣으세요. 비워 둔 게시물은 페이지에 나오지 않아요. 입력한 내용은 자동 저장됩니다.';

function storeOf(link) {
  let host = '';
  try { host = new URL(link).hostname.toLowerCase(); } catch (e) { return ''; }
  return Object.keys(D.stores).find(k => D.stores[k].hosts.some(h => host === h || host.endsWith('.' + h))) || '';
}
const ok = link => allowed.includes(storeOf(link));
function store(submitted) {
  return fetch('/save', {method: 'POST', body: JSON.stringify({links, submitted})});
}
function count() {
  const n = Object.values(links).reduce((a, v) => a + v.filter(ok).length, 0);
  $('count').textContent = n + '개 입력됨';
  $('go').disabled = n === 0;
}
function render() {
  const all = $('all').checked;
  $('list').innerHTML = '';
  D.posts.filter(p => all || p.ad || (links[p.code] || []).some(Boolean)).forEach(p => {
    const li = document.createElement('li');
    li.innerHTML = '<a class="cv" target="_blank" rel="noopener"><img loading="lazy" alt=""></a>' +
      '<div><p class="meta"></p><p class="cap"></p><span class="ins"></span><button class="more" type="button">+ 링크 하나 더 (다른 제품, 다른 스토어)</button></div>';
    li.querySelector('a').href = 'https://www.instagram.com/' + p.kind + '/' + p.code + '/';
    li.querySelector('img').src = '/cover/' + p.code;
    li.querySelector('.meta').textContent = (p.kind === 'p' ? '게시물' : '릴스') + ' · ' + p.date;
    li.querySelector('.cap').textContent = p.product || p.caption || '';
    const vals = links[p.code] = (links[p.code] || []).filter(Boolean);
    const mark = () => li.classList.toggle('done', vals.some(ok));
    const add = i => {
      const row = document.createElement('span');
      row.className = 'in';
      row.innerHTML = '<input type="url"><span class="tag"></span>';
      const input = row.querySelector('input'), tag = row.querySelector('.tag');
      input.placeholder = D.stores[allowed[0]].example;
      input.value = vals[i] || '';
      const show = () => {
        const s = storeOf(input.value.trim());
        tag.className = 'tag' + (input.value.trim() && !ok(input.value.trim()) ? ' bad' : '');
        tag.textContent = !input.value.trim() ? '' : ok(input.value.trim()) ? D.stores[s].label : names + ' 링크가 아니에요';
        tag.style.background = ok(input.value.trim()) ? D.stores[s].color : '';
      };
      input.addEventListener('input', () => { vals[i] = input.value.trim(); show(); mark(); count(); store(false); });
      show();
      li.querySelector('.ins').appendChild(row);
    };
    for (let i = 0; i < Math.max(1, vals.length); i++) add(i);
    li.querySelector('.more').addEventListener('click', () => add(li.querySelectorAll('input').length));
    mark();
    $('list').appendChild(li);
  });
  count();
}
$('all').addEventListener('change', render);
$('go').addEventListener('click', async () => {
  $('go').disabled = true;
  await store(true);
  $('main').innerHTML = '<div class="end"><h1>저장했어요</h1><p>AI 채팅창으로 돌아가 <b>"링크 다 넣었어"</b>라고 말해 주세요.</p></div>';
  document.querySelector('footer').remove();
});
render();
</script></body></html>
"""


def run_intake():
    posts = all_posts()
    if not posts:
        sys.exit("posts.json is missing or empty")
    saved = load("links.json", {})
    links = {k: ([v] if isinstance(v, str) else v) for k, v in saved.get("links", {}).items()}
    stores = {k: {f: v[f] for f in ("label", "color", "hosts", "example")} for k, v in STORES.items()}
    data = {"posts": posts, "links": links, "mode": site_mode(), "stores": stores}
    page = INTAKE_HTML.replace("__DATA__", json.dumps(data, ensure_ascii=False).replace("</", "<\\/"))

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def send(self, status, ctype, body):
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)

        def do_GET(self):
            if self.path == "/":
                return self.send(200, "text/html; charset=utf-8", page.encode("utf-8"))
            m = re.match(r"/cover/([A-Za-z0-9_-]+)$", self.path)
            path = cover(m.group(1)) if m else None
            if path:
                return self.send(200, "image/jpeg", path.read_bytes())
            self.send(404, "text/plain", b"not found")

        def do_POST(self):
            body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))).decode("utf-8"))
            save("links.json", {"submitted": bool(body.get("submitted")),
                                "links": {k: [x for x in v if x] for k, v in body.get("links", {}).items() if any(v)}})
            self.send(200, "application/json", b"{}")
            if body.get("submitted"):
                print("SUBMITTED - links.json saved", flush=True)
                threading.Thread(target=server.shutdown, daemon=True).start()

    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    url = "http://127.0.0.1:%d/" % PORT
    print("Link-entry page: " + url, flush=True)
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    server.serve_forever()


# ----------------------------------------------------------------- page

CSS = """
*, *::before, *::after { box-sizing: border-box; margin: 0; padding: 0; }
:root { --accent: __ACCENT__; --deep: __DEEP__; --bg: __BG__; --text: #0E1116; --text-2: #5B6470; --hair: rgba(15, 23, 42, .1);
  --ease: cubic-bezier(.22, 1, .36, 1);
  --display: 'Bricolage Grotesque', 'Pretendard Variable', Pretendard, system-ui, sans-serif;
  --body: 'Pretendard Variable', Pretendard, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif; }
[data-store="ohouse"] { --s: #469DF5; } [data-store="coupang"] { --s: #E52528; } [data-store="naver"] { --s: #03C75A; }
body { font-family: var(--body); font-size: 14px; line-height: 18px; color: var(--text); background: var(--bg); word-break: keep-all; overflow-wrap: break-word; overflow-x: hidden; -webkit-font-smoothing: antialiased; }
/* soft drifting light for the glass to refract */
.backdrop { position: fixed; inset: 0; z-index: -1; overflow: hidden; background: linear-gradient(180deg, #fff 0%, var(--bg) 46%); }
.orb { position: absolute; border-radius: 50%; filter: blur(70px); opacity: .8; will-change: transform; }
.orb-a { width: 46vmax; height: 46vmax; left: -12vmax; top: -14vmax; background: __BLOB1__; animation: drift-a 26s ease-in-out infinite alternate; }
.orb-b { width: 40vmax; height: 40vmax; right: -10vmax; top: 10vmax; background: __BLOB2__; animation: drift-b 32s ease-in-out infinite alternate; }
.orb-c { width: 38vmax; height: 38vmax; left: 20vmax; bottom: -16vmax; background: __BLOB1__; opacity: .6; animation: drift-c 30s ease-in-out infinite alternate; }
@keyframes drift-a { to { transform: translate3d(9vmax, 7vmax, 0) scale(1.12); } }
@keyframes drift-b { to { transform: translate3d(-8vmax, 10vmax, 0) scale(.92); } }
@keyframes drift-c { to { transform: translate3d(10vmax, -8vmax, 0) scale(1.1); } }
:focus-visible { outline: 2px solid var(--deep); outline-offset: 2px; }
/* liquid glass */
.glass { position: relative; background: linear-gradient(135deg, rgba(255, 255, 255, .68) 0%, rgba(255, 255, 255, .38) 100%);
  -webkit-backdrop-filter: blur(22px) saturate(170%); backdrop-filter: blur(22px) saturate(170%); border: 1px solid rgba(255, 255, 255, .74);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .95), inset 0 -1px 0 rgba(255, 255, 255, .3), inset 1px 0 0 rgba(255, 255, 255, .35), 0 1px 2px rgba(15, 23, 42, .04), 0 22px 44px -22px rgba(15, 23, 42, .22); }
.glass::after { content: ''; position: absolute; inset: 0; border-radius: inherit; pointer-events: none; opacity: 0; transition: opacity .4s ease;
  background: radial-gradient(320px circle at var(--mx, 50%) var(--my, 0%), rgba(255, 255, 255, .6), transparent 55%); }
.glass:hover::after { opacity: 1; }
.glass > * { position: relative; z-index: 1; }
.top-in { max-width: 935px; margin: 0 auto; padding: 36px 20px 32px; display: flex; align-items: center; gap: 56px; }
.avatar { flex: none; width: 150px; height: 150px; margin-left: 36px; border-radius: 50%; padding: 5px; background: linear-gradient(135deg, rgba(255, 255, 255, .9), rgba(255, 255, 255, .45)); border: 1px solid rgba(255, 255, 255, .8); box-shadow: 0 0 0 3px #DBDFE4, 0 22px 44px -20px rgba(15, 23, 42, .3); }
.avatar img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
h1 { font-family: var(--display); font-size: 30px; line-height: 34px; font-weight: 700; letter-spacing: -.03em; margin-bottom: 12px; }
.roles { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.role { display: inline-flex; align-items: center; gap: 6px; padding: 4px 12px 4px 5px; border-radius: 999px; font-size: 14px; line-height: 18px; font-weight: 600; }
.role svg { width: 22px; height: 22px; flex: none; }
.bio-name { font-size: 16px; line-height: 20px; margin-bottom: 12px; }
.stats { font-size: 16px; line-height: 20px; margin-bottom: 14px; }
.stats b { font-weight: 600; }
.handle { display: inline-flex; align-items: center; gap: 6px; font-size: 16px; line-height: 20px; font-weight: 600; color: var(--deep); text-decoration: none; }
.handle svg { width: 18px; height: 18px; }
.handle:hover { text-decoration: underline; }
.wrap { max-width: 935px; margin: 0 auto; padding: 0 20px 40px; }
.types { display: flex; justify-content: center; gap: 72px; border-bottom: 1px solid var(--hair); }
.type { display: flex; align-items: center; gap: 7px; font: inherit; font-weight: 600; color: var(--text-2); background: none; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; padding: 14px 6px 12px; cursor: pointer; }
.type svg { width: 22px; height: 22px; }
.type i { font-style: normal; font-weight: 400; }
.type.active { color: var(--text); border-bottom-color: var(--text); }
.disclosure { font-size: 12px; line-height: 16px; color: var(--text-2); padding: 14px 0 6px; }
.disclosure span { display: block; }
.tabs { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 0 4px; }
.tab { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-weight: 600; color: var(--text); border-radius: 999px; padding: 7px 15px; cursor: pointer; flex-shrink: 0; }
.tab span { font-weight: 400; color: var(--text-2); }
.tab { transition: transform .4s var(--ease); }
.tab:hover { transform: translateY(-1px); }
.tab.active { background: linear-gradient(180deg, var(--accent), var(--deep)); border-color: rgba(255, 255, 255, .25); color: #fff; box-shadow: inset 0 1px 0 rgba(255, 255, 255, .35), 0 10px 22px -10px var(--deep); }
.tab.active span { color: rgba(255, 255, 255, .8); }
.tab.hidden { display: none; }
.gap { width: 1px; height: 20px; background: var(--hair); margin: 0 4px; flex: none; }
.sg { width: 18px; height: 18px; border-radius: 6px; background: var(--s); color: #fff; font-size: 11px; line-height: 18px; font-weight: 800; font-style: normal; text-align: center; flex: none; }
.feed { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px 20px; padding-top: 14px; }
.pick { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.pick.hidden { display: none; }
.reel { position: relative; aspect-ratio: 9 / 16; border: 0; border-radius: 14px; overflow: hidden; background: rgba(255, 255, 255, .5); cursor: pointer; display: flex; align-items: center; justify-content: center; box-shadow: 0 22px 44px -22px rgba(15, 23, 42, .35); transition: transform .5s var(--ease), box-shadow .5s var(--ease); }
.reel:hover { transform: translateY(-4px); box-shadow: 0 34px 60px -26px rgba(15, 23, 42, .45); }
.reel[data-kind="p"] { aspect-ratio: 4 / 5; }
.reel > img { width: 100%; height: 100%; object-fit: cover; display: block; }
.play { position: absolute; width: 48px; height: 48px; border-radius: 50%; display: flex; align-items: center; justify-content: center; transition: scale .15s ease;
  background: rgba(255, 255, 255, .28); -webkit-backdrop-filter: blur(10px) saturate(160%); backdrop-filter: blur(10px) saturate(160%); border: 1px solid rgba(255, 255, 255, .6); }
.play::before { content: ''; margin-left: 4px; border-style: solid; border-width: 8px 0 8px 14px; border-color: transparent transparent transparent #fff; }
.reel:hover .play { scale: 1.08; }
.stack { position: absolute; top: 10px; right: 10px; width: 18px; height: 18px; border: 2px solid #fff; border-radius: 4px; box-shadow: -4px 4px 0 -2px rgba(0, 0, 0, .35), -4px 4px 0 0 #fff; }
.buy { display: grid; grid-template-columns: 56px minmax(0, 1fr); gap: 8px 12px; align-items: center; padding: 8px; border-radius: 16px; }
.buy-thumb { width: 56px; height: 56px; border-radius: 10px; background: #fff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.buy-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.buy-thumb.fit img { width: 86%; height: 86%; object-fit: contain; }
.buy-name { font-size: 13px; line-height: 17px; font-weight: 600; color: var(--text); text-decoration: none; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.stores { grid-column: 1 / -1; display: flex; flex-direction: column; gap: 5px; }
.store { display: flex; align-items: center; gap: 7px; padding: 7px 10px 7px 8px; border-radius: 12px; background: linear-gradient(135deg, rgba(255, 255, 255, .85), rgba(255, 255, 255, .5)); border: 1px solid rgba(255, 255, 255, .85); box-shadow: inset 0 1px 0 #fff, 0 8px 18px -12px rgba(15, 23, 42, .3); color: var(--text); text-decoration: none; transition: transform .4s var(--ease), border-color .2s ease; }
.store:hover { border-color: var(--s); transform: translateY(-2px); }
.store b { font-size: 15px; line-height: 20px; font-weight: 700; }
.store span { font-size: 12px; color: var(--text-2); }
.store::after { content: '\\203A'; margin-left: auto; font-size: 18px; line-height: 18px; color: var(--s); }
.empty { padding: 40px 0; color: var(--text-2); }
.credit { max-width: 935px; margin: 0 auto; padding: 0 20px 32px; font-size: 12px; line-height: 16px; color: var(--text-2); text-align: center; }
.credit a { color: inherit; font-weight: 600; }
.modal { position: fixed; inset: 0; z-index: 10; background: rgba(10, 14, 20, .55); -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); display: none; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 56px 12px 14px; }
.modal.open { display: flex; }
.player { width: min(100%, 400px); flex: 1; min-height: 0; max-height: 760px; border: 0; border-radius: 14px; background: #fff; }
.modal .buy { width: min(100%, 400px); flex: none; background: rgba(255, 255, 255, .94); }
.close { position: absolute; top: 8px; right: 10px; width: 40px; height: 40px; border: 0; background: none; color: #fff; font-size: 24px; cursor: pointer; }
@media (max-width: 640px) {
  .top-in { padding: 20px 16px; gap: 20px; }
  .avatar { width: 84px; height: 84px; margin-left: 0; padding: 3px; box-shadow: 0 0 0 2px #DBDFE4, 0 14px 28px -14px rgba(15, 23, 42, .3); }
  h1 { font-size: 21px; line-height: 25px; margin-bottom: 6px; }
  .bio-name, .stats, .handle { font-size: 14px; line-height: 18px; }
  .roles { gap: 4px; margin-bottom: 8px; }
  .role { font-size: 12px; padding: 3px 9px 3px 4px; gap: 4px; }
  .role svg { width: 18px; height: 18px; }
  .bio-name { margin-bottom: 6px; }
  .stats { margin-bottom: 8px; }
  .handle svg { width: 16px; height: 16px; }
  .wrap { padding: 0 8px 32px; }
  .types { gap: 0; margin: 0 -8px; }
  .type { flex: 1; justify-content: center; padding: 12px 6px 10px; }
  .disclosure { padding-left: 8px; padding-right: 8px; }
  .tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: 0 -8px; padding: 10px 16px 8px; }
  .tabs::-webkit-scrollbar { display: none; }
  .feed { gap: 16px 6px; padding-top: 6px; }
  .pick { gap: 6px; }
  .reel { border-radius: 10px; }
  .play { width: 36px; height: 36px; }
  .play::before { margin-left: 3px; border-width: 6px 0 6px 11px; }
  .buy { grid-template-columns: 32px minmax(0, 1fr); gap: 6px; padding: 6px; border-radius: 12px; }
  .buy-thumb { width: 32px; height: 32px; border-radius: 7px; }
  .buy-name { font-size: 11px; line-height: 14px; }
  .stores { gap: 4px; }
  .store { gap: 4px; padding: 5px 6px; border-radius: 8px; }
  .store b { font-size: 12px; line-height: 16px; }
  .store span { display: none; }
  .store::after { font-size: 14px; }
  .sg { width: 15px; height: 15px; line-height: 15px; font-size: 9px; border-radius: 5px; }
  .modal .buy { grid-template-columns: 52px minmax(0, 1fr); gap: 8px 10px; padding: 8px; }
  .modal .buy-thumb { width: 52px; height: 52px; }
  .modal .buy-name { font-size: 13px; line-height: 17px; }
  .modal .store { padding: 7px 10px 7px 8px; gap: 7px; }
  .modal .store b { font-size: 15px; line-height: 20px; }
  .modal .store span { display: inline; }
  .modal .sg { width: 18px; height: 18px; line-height: 18px; font-size: 11px; }
}
@media (prefers-reduced-motion: reduce) { *, *::after { transition: none !important; animation: none !important; } }
"""

JS = """
const modal = document.getElementById('modal');
const player = document.getElementById('player');
function closeModal() { modal.classList.remove('open'); player.src = 'about:blank'; }
document.querySelectorAll('.reel').forEach(reel => {
  reel.addEventListener('click', () => {
    player.src = 'https://www.instagram.com/' + reel.dataset.kind + '/' + reel.dataset.code + '/embed/';
    document.getElementById('m-buy').innerHTML = reel.parentNode.querySelector('.buy').innerHTML;
    modal.classList.add('open');
  });
});
document.getElementById('close').addEventListener('click', closeModal);
modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
const view = { type: (document.querySelector('.type.active') || {dataset: {}}).dataset.type, store: 'all', cat: 'all' };
const fits = (p, key, v) => v === 'all' || (key === 'store' ? p.dataset.stores.split(' ').includes(v) : p.dataset.category === v);
function applyView() {
  const picks = [...document.querySelectorAll('.pick')];
  const ofType = picks.filter(p => p.dataset.type === view.type);
  document.querySelectorAll('.tab').forEach(t => {
    const key = t.dataset.key, v = t.dataset.filter;
    const n = ofType.filter(p => fits(p, key, v)).length;
    t.querySelector('span').textContent = n;
    t.classList.toggle('hidden', v !== 'all' && n === 0);
    if (view[key] === v && n === 0) view[key] = 'all';
  });
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', view[t.dataset.key] === t.dataset.filter));
  document.querySelectorAll('.type').forEach(t => t.classList.toggle('active', t.dataset.type === view.type));
  picks.forEach(p => p.classList.toggle('hidden',
    !(p.dataset.type === view.type && fits(p, 'store', view.store) && fits(p, 'cat', view.cat))));
  document.getElementById('none').hidden = ofType.length > 0;
}
document.querySelectorAll('.type').forEach(t => t.addEventListener('click', () => { view.type = t.dataset.type; view.store = view.cat = 'all'; applyView(); }));
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => { view[t.dataset.key] = t.dataset.filter; applyView(); }));
applyView();
document.addEventListener('pointermove', e => {
  const g = e.target.closest && e.target.closest('.glass');
  if (!g) return;
  const r = g.getBoundingClientRect();
  g.style.setProperty('--mx', (e.clientX - r.left) + 'px');
  g.style.setProperty('--my', (e.clientY - r.top) + 'px');
}, { passive: true });
"""

ICON_ROLE = ('<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 1.8l2.5 1.9 3.1-.3 1.2 2.9 2.9 1.2-.3 3.1L23.3 13l-1.9 2.4.3 3.1-2.9 1.2-1.2 2.9-3.1-.3L12 24.2l-2.5-1.9-3.1.3-1.2-2.9-2.9-1.2.3-3.1L.7 13l1.9-2.4-.3-3.1 2.9-1.2 1.2-2.9 3.1.3z" '
             'transform="translate(1.2 0.6) scale(.9)" fill="%s"/><path d="M8.2 12.6l2.7 2.7 5-5.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>')
ICON_POSTS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>'
ICON_REELS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8.5h18M8 3l3 5.5M14 3l3 5.5"/><path d="M10 12.2v5l4.5-2.5z" fill="currentColor" stroke="none"/></svg>'
ICON_IG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>'

PAGE = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>__USER__ products</title>
<meta name="description" content="__USER__ 인스타그램에 나온 제품을 바로 확인하세요.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600..800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">
<style>__CSS__</style>
</head>
<body>
<div class="backdrop" aria-hidden="true"><i class="orb orb-a"></i><i class="orb orb-b"></i><i class="orb orb-c"></i></div>
<header class="top"><div class="top-in">
  <span class="avatar"><img src="__AVATAR__" alt="__USER__ 프로필 사진"></span>
  <div>
    <h1>__USER__ products</h1>
    <p class="roles">__ROLES__</p>
    <p class="bio-name">__NAME__</p>
    <p class="stats"><b>__COUNT__</b> products</p>
    <a class="handle" href="https://www.instagram.com/__USER__/" target="_blank" rel="noopener">__ICON_IG____USER__</a>
  </div>
</div></header>
<main class="wrap">
  <nav class="types">__TYPES__</nav>
  <p class="disclosure">__LINES__</p>
  __TABS__
  <div class="feed">
__FEED__
  </div>
  <p class="empty" id="none" hidden>아직 올라온 제품이 없어요.</p>
</main>
<p class="credit">made with <a href="https://www.instagram.com/hachizip/" target="_blank" rel="noopener">hachizip</a>'s template</p>
<div class="modal" id="modal">
  <button class="close" id="close" aria-label="닫기">&#10005;</button>
  <iframe class="player" id="player" title="인스타그램 게시물" allow="autoplay; encrypted-media; fullscreen" src="about:blank"></iframe>
  <div class="buy glass" id="m-buy"></div>
</div>
<script>__JS__</script>
</body>
</html>
"""


def render(user, name, avatar, tiles, mode):
    """tiles: [{kind, code, cover, name, thumb, fit, category, stores: [{store, link, price}]}], newest first."""
    used = [k for k in STORES if any(s["store"] == k for t in tiles for s in t["stores"])] or \
           [mode if mode in STORES else "ohouse"]
    many = len(used) > 1

    def pick(t):
        e = lambda v: escape(str(v), quote=True)
        first = e(t["stores"][0]["link"])
        mark = '<span class="play"></span>' if t["kind"] == "reel" else '<span class="stack"></span>'
        thumb = '<img src="%s" alt="" loading="lazy">' % e(t["thumb"]) if t.get("thumb") else ""
        rows = "".join(
            '<a class="store" data-store="%s" href="%s" target="_blank" rel="noopener sponsored" aria-label="%s %s에서 보기 %s">'
            '<i class="sg">%s</i><b>%s</b>%s</a>' % (
                s["store"], e(s["link"]), e(t["name"]), STORES[s["store"]]["label"], e(s.get("price", "")),
                STORES[s["store"]]["glyph"], e(s.get("price", "")) or "보러 가기",
                "<span>%s</span>" % STORES[s["store"]]["label"] if many else "")
            for s in t["stores"])
        return ('    <article class="pick" data-type="%s" data-category="%s" data-stores="%s">\n'
                '      <button class="reel" data-kind="%s" data-code="%s" aria-label="%s"><img src="%s" alt="" loading="lazy">%s</button>\n'
                '      <div class="buy glass"><a class="buy-thumb%s" href="%s" target="_blank" rel="noopener sponsored" tabindex="-1" aria-hidden="true">%s</a>'
                '<a class="buy-name" href="%s" target="_blank" rel="noopener sponsored">%s</a><div class="stores">%s</div></div>\n'
                '    </article>') % (
            t["kind"], e(t["category"]), " ".join(s["store"] for s in t["stores"]), t["kind"], e(t["code"]), e(t["name"]),
            e(t["cover"]), mark, " fit" if t.get("fit") else "", first, thumb, first, e(t["name"]), rows)

    n_post = sum(1 for t in tiles if t["kind"] == "p")
    n_reel = len(tiles) - n_post
    first_type = "p" if n_post > n_reel else "reel"

    def type_tab(kind, icon, label, n):
        return '<button class="type%s" data-type="%s" aria-label="%s %d개">%s<span>%s</span><i>%d</i></button>' % (
            " active" if kind == first_type else "", kind, label, n, icon, label, n)

    def chip(key, value, label, n, active=False, store=""):
        glyph = '<i class="sg" data-store="%s">%s</i>' % (store, STORES[store]["glyph"]) if store else ""
        return '<button class="tab glass%s" data-key="%s" data-filter="%s">%s%s <span>%d</span></button>' % (
            " active" if active else "", key, escape(value, quote=True), glyph, escape(label), n)

    cats = {}
    for t in tiles:
        cats[t["category"]] = cats.get(t["category"], 0) + 1
    chips = []
    if many:
        chips.append(chip("store", "all", "전체", len(tiles), True))
        chips += [chip("store", k, STORES[k]["label"], 0, store=k) for k in used]
    if len(tiles) >= 8 and len(cats) > 1:
        if chips:
            chips.append('<span class="gap"></span>')
        chips.append(chip("cat", "all", "모든 종류" if many else "전체", len(tiles), True))
        chips += [chip("cat", c, c, n) for c, n in sorted(cats.items(), key=lambda x: -x[1])]
    tabs = '<div class="tabs">%s</div>' % "".join(chips) if chips else ""

    accent, deep, bg, blob1, blob2 = THEMES[mode if mode in THEMES else "mix"]
    css = CSS
    for key, value in (("__ACCENT__", accent), ("__DEEP__", deep), ("__BG__", bg), ("__BLOB1__", blob1), ("__BLOB2__", blob2)):
        css = css.replace(key, value)
    html = PAGE
    for key, value in {
        "__CSS__": css, "__JS__": JS, "__FEED__": "\n".join(pick(t) for t in tiles), "__TABS__": tabs,
        "__TYPES__": type_tab("p", ICON_POSTS, "게시물", n_post) + type_tab("reel", ICON_REELS, "릴스", n_reel),
        "__ROLES__": "".join('<span class="role glass">%s%s</span>' % (ICON_ROLE % STORES[k]["color"], STORES[k]["role"]) for k in used),
        "__LINES__": "".join("<span>%s</span>" % STORES[k]["line"] for k in used),
        "__ICON_IG__": ICON_IG, "__COUNT__": str(len({t["name"] for t in tiles})), "__AVATAR__": escape(avatar, quote=True),
        "__NAME__": escape(name), "__USER__": escape(user, quote=True),
    }.items():
        html = html.replace(key, value)
    return html


def local_image(url, dest):
    """Download an image next to the page. Returns a relative path, or the URL itself if that fails."""
    if dest.exists():
        return dest.relative_to(ROOT).as_posix()
    try:
        data = fetch(url)
        if not is_image(data):
            raise ValueError
        dest.parent.mkdir(exist_ok=True)
        dest.write_bytes(data)
        return dest.relative_to(ROOT).as_posix()
    except Exception:
        return url


def run_build():
    profile = load("profile.json", {})
    user = profile.get("username", "").strip().lstrip("@")
    if not user:
        sys.exit("profile.json needs a username")
    mode = site_mode()
    allowed = list(STORES) if mode == "mix" else [mode]
    links = load("links.json", {}).get("links", {})
    products = load("products.json", {})
    problems, tiles, seen = [], [], set()

    for post in all_posts():
        value = links.get(post["code"]) or []
        group = {}                                  # product name -> tile; same name = same product in another store
        for link in ([value] if isinstance(value, str) else value):
            link = link.strip()
            if not link:
                continue
            store = store_of(link)
            if store not in allowed:
                problems.append("SKIPPED link %s (post %s): not a %s link" % (link, post["code"], "/".join(allowed)))
                continue
            prod = products.get(link) or {}
            if not prod.get("name"):
                problems.append("NO PRODUCT INFO in products.json for link %s (post %s)" % (link, post["code"]))
                continue
            name = prod["name"].strip()
            if name in group:
                if store not in [s["store"] for s in group[name]["stores"]]:
                    group[name]["stores"].append({"store": store, "link": link, "price": prod.get("price", "")})
                continue
            if (name, post["kind"]) in seen:        # one tile per product per format, newest first
                continue
            src = cover(post["code"])
            if not src:
                problems.append("NO COVER for post %s - save one as cache/%s.jpg" % (post["code"], post["code"]))
                continue
            (ROOT / "covers").mkdir(exist_ok=True)
            shutil.copyfile(src, ROOT / "covers" / src.name)
            thumb = prod.get("image") or ""
            if not thumb and prod.get("image_url"):
                key = re.sub(r"[^A-Za-z0-9]+", "-", link.split("?")[0].rstrip("/").split("/")[-1]) or post["code"]
                url = prod["image_url"]
                if url.startswith("//"):
                    url = "https:" + url
                if "ohousecdn.com" in url and "?" not in url:
                    url += "?w=480"                 # a small version is enough for the button
                thumb = local_image(url, ROOT / "products" / (store + "-" + key + ".jpg"))
            group[name] = {"kind": post["kind"], "code": post["code"], "cover": "covers/" + src.name, "name": name,
                           "thumb": thumb, "category": prod.get("category") or "기타",
                           "stores": [{"store": store, "link": link, "price": prod.get("price", "")}]}
        for name, tile in group.items():
            seen.add((name, post["kind"]))
            tiles.append(tile)

    avatar = "images/profile.jpg"
    if not (ROOT / avatar).exists() and profile.get("avatar_url"):
        local_image(profile["avatar_url"], ROOT / avatar)
    if not (ROOT / avatar).exists():
        problems.append("NO PROFILE PHOTO - save it as images/profile.jpg")

    (ROOT / "index.html").write_text(render(user, profile.get("name", ""), avatar, tiles, mode), encoding="utf-8")
    (ROOT / ".nojekyll").write_text("", encoding="utf-8")
    (ROOT / ".gitignore").write_text("cache/\n__pycache__/\n", encoding="utf-8")
    n_post = sum(1 for t in tiles if t["kind"] == "p")
    print("BUILT index.html (%s): %d tiles (%d posts, %d reels), %d products" % (
        mode, len(tiles), n_post, len(tiles) - n_post, len({t["name"] for t in tiles})))
    for line in problems:
        print(line)


def run_check():
    text = Path(__file__).read_text(encoding="utf-8")
    body = "\n".join(line.rstrip() for line in text.splitlines()).strip()
    print("FINGERPRINT " + hashlib.sha1(body.encode("utf-8")).hexdigest()[:12])


if __name__ == "__main__":
    command = sys.argv[1] if len(sys.argv) > 1 else ""
    if command == "intake":
        run_intake()
    elif command == "build":
        run_build()
    elif command == "check":
        run_check()
    else:
        print(__doc__)
