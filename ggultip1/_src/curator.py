"""curator.py - Instagram-style product page for an 오늘의집 curator. Template by @hachizip.

  python curator.py check    print a fingerprint of this file
  python curator.py intake   open the link-entry page in the browser (writes links.json)
  python curator.py build    build index.html from profile.json, posts.json, links.json, products.json

Python standard library only.
"""
import colorsys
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

ROOT = Path(__file__).resolve().parent
PORT = 8765
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/126.0 Safari/537.36")
B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
DEFAULT_THEME = {"h": 32, "s": 0.45}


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
<title>큐레이터 링크 넣기</title>
<style>
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Apple SD Gothic Neo','Malgun Gothic',sans-serif;
  font-size:15px;line-height:22px;color:#1d1b18;background:#f4efe8;word-break:keep-all;padding-bottom:110px}
main{max-width:760px;margin:0 auto;padding:28px 16px}
h1{font-size:24px;line-height:32px;margin-bottom:6px}
.lead{color:#6b6257;margin-bottom:18px}
.bar{display:flex;flex-wrap:wrap;gap:10px 18px;align-items:center;margin-bottom:14px}
.bar label{display:flex;align-items:center;gap:8px;cursor:pointer}
.sw{display:inline-flex;align-items:center;gap:8px;padding:6px 12px 6px 6px;border-radius:999px;border:1px solid #d9cfc2}
.sw i{width:22px;height:22px;border-radius:50%;display:block}
input[type=color]{width:34px;height:30px;border:0;background:none;padding:0;cursor:pointer}
ul{list-style:none;display:flex;flex-direction:column;gap:10px}
.more{font:inherit;font-size:13px;font-weight:600;color:#6b6257;background:none;border:0;padding:6px 0 0;cursor:pointer}
li{display:grid;grid-template-columns:84px minmax(0,1fr);gap:14px;background:#fff;border:1px solid #e2d9cd;border-radius:12px;padding:10px}
li.done{border-color:#3d8b5f}
.cv{display:block;width:84px;height:120px;border-radius:8px;overflow:hidden;background:#eee6da}
.cv img{width:100%;height:100%;object-fit:cover;display:block}
.meta{font-weight:600;font-size:13px;color:#6b6257}
.cap{font-size:14px;line-height:20px;margin:2px 0;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
input[type=url]{display:block;margin-top:6px;width:100%;font:inherit;padding:9px 12px;border:1px solid #cfc4b5;border-radius:8px;background:#fffdf9}
input[type=url]:focus{outline:2px solid #1d1b18;outline-offset:1px}
footer{position:fixed;left:0;right:0;bottom:0;background:#fff;border-top:1px solid #e2d9cd;padding:12px 16px}
footer div{max-width:760px;margin:0 auto;display:flex;align-items:center;justify-content:space-between;gap:12px}
button{font:inherit;font-weight:700;color:#fff;background:#1d1b18;border:0;border-radius:10px;padding:13px 22px;cursor:pointer}
button:disabled{opacity:.35;cursor:default}
.end{padding:80px 0;text-align:center}
.end h1{margin-bottom:10px}
</style></head><body>
<main id="main">
  <h1>큐레이터 링크 넣기</h1>
  <p class="lead">게시물에 나온 제품마다 오늘의집에서 만든 내 큐레이터 링크를 붙여넣으세요. 비워 둔 게시물은 페이지에 나오지 않아요. 입력한 내용은 자동 저장됩니다.</p>
  <div class="bar">
    <label><input type="checkbox" id="all"> 광고 표시가 없는 게시물도 보기</label>
    <span class="sw" id="sw"><i id="sw-bg"></i><i id="sw-brand"></i>내 피드 색</span>
    <label>바꾸기 <input type="color" id="pick"></label>
  </div>
  <ul id="list"></ul>
</main>
<footer><div><span id="count"></span><button id="go" disabled>웹사이트 만들기</button></div></footer>
<script>
const D = __DATA__;
const links = D.links || {};
let theme = D.theme;
const $ = id => document.getElementById(id);

function hsl2hex(h, s, l) {
  const a = s * Math.min(l, 1 - l);
  const f = n => { const k = (n + h / 30) % 12; const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(255 * c).toString(16).padStart(2, '0'); };
  return '#' + f(0) + f(8) + f(4);
}
function rgb2hsl(r, g, b) {
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn;
  if (!d) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [(h * 60 + 360) % 360, s, l];
}
function showTheme() {
  if (!theme) return;
  $('sw-bg').style.background = hsl2hex(theme.h, theme.s, .85);
  $('sw-brand').style.background = hsl2hex(theme.h, theme.s, .46);
  $('pick').value = hsl2hex(theme.h, theme.s, .46);
}
// The colour that appears most across the covers becomes the page theme.
function feedTheme() {
  const bins = new Array(36).fill(0); let chroma = 0, n = 0;
  const c = document.createElement('canvas'); c.width = c.height = 24;
  const x = c.getContext('2d', {willReadFrequently: true});
  document.querySelectorAll('.cv img').forEach(img => {
    if (!img.complete || !img.naturalWidth) return;
    x.drawImage(img, 0, 0, 24, 24);
    const d = x.getImageData(0, 0, 24, 24).data;
    for (let i = 0; i < d.length; i += 4) {
      const [h, s, l] = rgb2hsl(d[i], d[i + 1], d[i + 2]);
      const w = s * (1 - Math.abs(2 * l - 1));
      bins[Math.floor(h / 10) % 36] += w; chroma += w; n++;
    }
  });
  if (!n) return;
  let best = 0, top = -1;
  for (let i = 0; i < 36; i++) {
    const v = bins[(i + 35) % 36] + 2 * bins[i] + bins[(i + 1) % 36];
    if (v > top) { top = v; best = i; }
  }
  const l = bins[(best + 35) % 36], m = bins[best], r = bins[(best + 1) % 36];
  const h = (best * 10 + 5 + 10 * (r - l) / (l + m + r || 1) + 360) % 360;
  theme = {h: Math.round(h), s: Math.round(Math.max(.08, Math.min(.55, chroma / n * 3.5)) * 100) / 100};
  showTheme(); store(false);
}
function store(submitted) {
  return fetch('/save', {method: 'POST', body: JSON.stringify({links, theme, submitted})});
}
function count() {
  const n = Object.values(links).reduce((a, v) => a + v.filter(Boolean).length, 0);
  $('count').textContent = n + '개 입력됨';
  $('go').disabled = n === 0;
}
function render() {
  const all = $('all').checked;
  $('list').innerHTML = '';
  D.posts.filter(p => all || p.ad || (links[p.code] || []).some(Boolean)).forEach(p => {
    const li = document.createElement('li');
    const kind = p.kind === 'p' ? '게시물' : '릴스';
    li.innerHTML = '<a class="cv" target="_blank" rel="noopener"><img loading="lazy" alt=""></a>' +
      '<div><p class="meta"></p><p class="cap"></p><span class="ins"></span><button class="more" type="button">+ 이 게시물에 제품 하나 더</button></div>';
    li.querySelector('a').href = 'https://www.instagram.com/' + p.kind + '/' + p.code + '/';
    li.querySelector('img').src = '/cover/' + p.code;
    li.querySelector('.meta').textContent = kind + ' · ' + p.date;
    li.querySelector('.cap').textContent = p.product || p.caption || '';
    const vals = links[p.code] = (links[p.code] || []).filter(Boolean);
    const mark = () => li.classList.toggle('done', vals.some(Boolean));
    const add = i => {
      const input = document.createElement('input');
      input.type = 'url'; input.placeholder = 'https://ozip.me/...'; input.value = vals[i] || '';
      input.addEventListener('input', () => { vals[i] = input.value.trim(); mark(); count(); store(false); });
      li.querySelector('.ins').appendChild(input);
    };
    for (let i = 0; i < Math.max(1, vals.length); i++) add(i);
    li.querySelector('.more').addEventListener('click', () => add(li.querySelectorAll('input').length));
    mark();
    $('list').appendChild(li);
  });
  count();
}
$('all').addEventListener('change', render);
$('pick').addEventListener('input', e => {
  const v = e.target.value;
  const [h, s] = rgb2hsl(parseInt(v.slice(1, 3), 16), parseInt(v.slice(3, 5), 16), parseInt(v.slice(5, 7), 16));
  theme = {h: Math.round(h), s: Math.round(Math.min(.55, s) * 100) / 100};
  showTheme(); store(false);
});
$('go').addEventListener('click', async () => {
  $('go').disabled = true;
  await store(true);
  $('main').innerHTML = '<div class="end"><h1>저장했어요</h1><p>AI 채팅창으로 돌아가 <b>"링크 다 넣었어"</b>라고 말해 주세요.</p></div>';
  document.querySelector('footer').remove();
});
render(); showTheme();
if (!theme) window.addEventListener('load', () => setTimeout(feedTheme, 4000));
</script></body></html>
"""


def run_intake():
    posts = all_posts()
    if not posts:
        sys.exit("posts.json is missing or empty")
    saved = load("links.json", {})
    links = {k: ([v] if isinstance(v, str) else v) for k, v in saved.get("links", {}).items()}
    data = {"posts": posts, "links": links, "theme": saved.get("theme")}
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
            save("links.json", {"submitted": bool(body.get("submitted")), "theme": body.get("theme"),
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
:root { --bg: __BG__; --card: __CARD__; --text: #000; --text-2: __TEXT2__; --line: __LINE__;
  --brand: __BRAND__; --brand-deep: __DEEP__; --tint: __TINT__; --chip: __CHIP__; }
body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif;
  font-size: 14px; line-height: 18px; color: var(--text); background: var(--bg); word-break: keep-all; overflow-wrap: break-word; -webkit-font-smoothing: antialiased; }
:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
.top-in { max-width: 935px; margin: 0 auto; padding: 36px 20px 32px; display: flex; align-items: center; gap: 56px; }
.avatar { flex: none; width: 150px; height: 150px; margin-left: 36px; border-radius: 50%; padding: 4px; background: var(--bg); box-shadow: 0 0 0 3px #DBDFE4; }
.avatar img { width: 100%; height: 100%; border-radius: 50%; object-fit: cover; display: block; }
h1 { font-size: 28px; line-height: 32px; font-weight: 700; margin-bottom: 12px; }
.role { display: inline-flex; align-items: center; gap: 6px; margin-bottom: 12px; padding: 4px 12px 4px 5px; border-radius: 999px; background: var(--card); font-size: 14px; line-height: 18px; font-weight: 600; }
.role svg { width: 22px; height: 22px; flex: none; }
.bio-name { font-size: 16px; line-height: 20px; margin-bottom: 12px; }
.stats { font-size: 16px; line-height: 20px; margin-bottom: 14px; }
.stats b { font-weight: 600; }
.handle { display: inline-flex; align-items: center; gap: 6px; font-size: 16px; line-height: 20px; font-weight: 600; color: var(--brand-deep); text-decoration: none; }
.handle svg { width: 18px; height: 18px; }
.handle:hover { text-decoration: underline; }
.wrap { max-width: 935px; margin: 0 auto; padding: 0 20px 40px; }
.types { display: flex; justify-content: center; gap: 72px; border-bottom: 1px solid var(--line); }
.type { display: flex; align-items: center; gap: 7px; font: inherit; font-weight: 600; color: var(--text-2); background: none; border: 0; border-bottom: 2px solid transparent; margin-bottom: -1px; padding: 14px 6px 12px; cursor: pointer; }
.type svg { width: 22px; height: 22px; }
.type i { font-style: normal; font-weight: 400; }
.type.active { color: var(--text); border-bottom-color: var(--text); }
.disclosure { font-size: 12px; line-height: 16px; color: var(--text-2); padding: 14px 0 6px; }
.tabs { display: flex; flex-wrap: wrap; gap: 8px; padding: 10px 0 4px; }
.tab { font: inherit; font-weight: 600; color: var(--text); background: var(--chip); border: 0; border-radius: 8px; padding: 7px 16px; cursor: pointer; flex-shrink: 0; }
.tab span { font-weight: 400; color: var(--text-2); margin-left: 2px; }
.tab.active { background: var(--brand); color: #fff; }
.tab.active span { color: rgba(255,255,255,.8); }
.tab.hidden { display: none; }
.feed { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px 20px; padding-top: 14px; }
.pick { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.pick.hidden { display: none; }
.reel { position: relative; aspect-ratio: 9 / 16; border: 0; border-radius: 8px; overflow: hidden; background: var(--tint); cursor: pointer; display: flex; align-items: center; justify-content: center; }
.reel[data-kind="p"] { aspect-ratio: 4 / 5; }
.reel > img { width: 100%; height: 100%; object-fit: cover; display: block; }
.play { position: absolute; width: 48px; height: 48px; border-radius: 50%; background: var(--brand); display: flex; align-items: center; justify-content: center; transition: scale .15s ease; }
.play::before { content: ''; margin-left: 4px; border-style: solid; border-width: 8px 0 8px 14px; border-color: transparent transparent transparent #fff; }
.reel:hover .play { scale: 1.08; }
.stack { position: absolute; top: 10px; right: 10px; width: 18px; height: 18px; border: 2px solid #fff; border-radius: 4px; box-shadow: -4px 4px 0 -2px var(--brand), -4px 4px 0 0 #fff; }
.buy { display: grid; grid-template-columns: 60px minmax(0, 1fr); column-gap: 12px; align-items: center; min-height: 78px; padding: 8px 12px 8px 8px; background: var(--card); border: 1px solid var(--line); border-radius: 10px; color: var(--text); text-decoration: none; transition: border-color .15s ease, box-shadow .15s ease; }
.buy:hover { border-color: var(--brand); box-shadow: 0 2px 10px rgba(0, 0, 0, .12); }
.buy-thumb { width: 60px; height: 60px; border-radius: 8px; background: #fff; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.buy-thumb img { width: 100%; height: 100%; object-fit: cover; display: block; }
.buy-text { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.buy-name { font-size: 13px; line-height: 17px; font-weight: 600; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
.buy-price { display: flex; align-items: center; gap: 6px; }
.buy-price svg { width: 17px; height: 17px; flex: none; display: block; }
.buy-price b { font-size: 16px; line-height: 20px; font-weight: 700; }
.buy-price::after { content: '\\203A'; margin-left: auto; font-size: 20px; line-height: 20px; color: var(--brand); }
.empty { padding: 40px 0; color: var(--text-2); }
.credit { max-width: 935px; margin: 0 auto; padding: 0 20px 32px; font-size: 12px; line-height: 16px; color: var(--text-2); text-align: center; }
.credit a { color: inherit; font-weight: 600; }
.modal { position: fixed; inset: 0; z-index: 10; background: rgba(0,0,0,.72); display: none; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 56px 12px 14px; }
.modal.open { display: flex; }
.player { width: min(100%, 400px); flex: 1; min-height: 0; max-height: 760px; border: 0; border-radius: 8px; background: #fff; }
.modal .buy { width: min(100%, 400px); flex: none; }
.close { position: absolute; top: 8px; right: 10px; width: 40px; height: 40px; border: 0; background: none; color: #fff; font-size: 24px; cursor: pointer; }
@media (max-width: 640px) {
  .top-in { padding: 20px 16px; gap: 20px; }
  .avatar { width: 84px; height: 84px; margin-left: 0; padding: 3px; box-shadow: 0 0 0 2px #DBDFE4; }
  h1 { font-size: 20px; line-height: 24px; margin-bottom: 6px; }
  .bio-name, .stats, .handle { font-size: 14px; line-height: 18px; }
  .role { font-size: 13px; margin-bottom: 8px; padding: 3px 10px 3px 4px; }
  .role svg { width: 20px; height: 20px; }
  .bio-name { margin-bottom: 6px; }
  .stats { margin-bottom: 8px; }
  .handle svg { width: 16px; height: 16px; }
  .wrap { padding: 0 8px 32px; }
  .types { gap: 0; margin: 0 -8px; }
  .type { flex: 1; justify-content: center; padding: 12px 6px 10px; }
  .disclosure { padding-left: 8px; padding-right: 8px; }
  .tabs { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; margin: 0 -8px; padding: 10px 16px 4px; }
  .tabs::-webkit-scrollbar { display: none; }
  .feed { gap: 16px 6px; padding-top: 10px; }
  .pick { gap: 6px; }
  .reel { border-radius: 6px; }
  .play { width: 36px; height: 36px; }
  .play::before { margin-left: 3px; border-width: 6px 0 6px 11px; }
  .buy { grid-template-columns: 34px minmax(0, 1fr); column-gap: 6px; min-height: 0; padding: 6px; border-radius: 8px; align-items: start; }
  .buy-thumb { width: 34px; height: 34px; border-radius: 6px; }
  .buy-text { display: contents; }
  .buy-name { font-size: 11px; line-height: 14px; align-self: center; }
  .buy-price { grid-column: 1 / -1; margin-top: 5px; gap: 4px; }
  .buy-price svg { width: 13px; height: 13px; }
  .buy-price b { font-size: 12px; line-height: 16px; }
  .buy-price::after { display: none; }
  .modal .buy { grid-template-columns: 52px minmax(0, 1fr); column-gap: 10px; padding: 8px 12px 8px 8px; align-items: center; }
  .modal .buy-thumb { width: 52px; height: 52px; }
  .modal .buy-text { display: flex; gap: 4px; }
  .modal .buy-name { font-size: 13px; line-height: 17px; align-self: auto; }
  .modal .buy-price { grid-column: auto; margin-top: 0; }
  .modal .buy-price svg { width: 16px; height: 16px; }
  .modal .buy-price b { font-size: 15px; line-height: 19px; }
}
"""

JS = """
const modal = document.getElementById('modal');
const player = document.getElementById('player');
function closeModal() { modal.classList.remove('open'); player.src = 'about:blank'; }
document.querySelectorAll('.reel').forEach(reel => {
  reel.addEventListener('click', () => {
    const d = reel.dataset;
    player.src = 'https://www.instagram.com/' + d.kind + '/' + d.code + '/embed/';
    document.getElementById('m-buy').href = d.link;
    document.getElementById('m-price').textContent = d.price;
    document.getElementById('m-name').textContent = d.name;
    document.getElementById('m-img').src = d.thumb;
    modal.classList.add('open');
  });
});
document.getElementById('close').addEventListener('click', closeModal);
modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
const view = { type: (document.querySelector('.type.active') || {dataset: {}}).dataset.type, cat: 'all' };
function applyView() {
  const picks = [...document.querySelectorAll('.pick')];
  const ofType = picks.filter(p => p.dataset.type === view.type);
  document.querySelectorAll('.tab').forEach(t => {
    const f = t.dataset.filter;
    const n = f === 'all' ? ofType.length : ofType.filter(p => p.dataset.category === f).length;
    t.querySelector('span').textContent = n;
    t.classList.toggle('hidden', f !== 'all' && n === 0);
    if (f === view.cat && n === 0) view.cat = 'all';
  });
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.filter === view.cat));
  document.querySelectorAll('.type').forEach(t => t.classList.toggle('active', t.dataset.type === view.type));
  picks.forEach(p => p.classList.toggle('hidden',
    !(p.dataset.type === view.type && (view.cat === 'all' || p.dataset.category === view.cat))));
  document.getElementById('none').hidden = ofType.length > 0;
}
document.querySelectorAll('.type').forEach(t => t.addEventListener('click', () => { view.type = t.dataset.type; view.cat = 'all'; applyView(); }));
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => { view.cat = t.dataset.filter; applyView(); }));
applyView();
"""

HOUSE = '<path d="M12 2.2c.7 0 1.4.25 1.95.7l6.3 5.2c.7.57 1.1 1.42 1.1 2.32v7.38a3.2 3.2 0 0 1-3.2 3.2H5.85a3.2 3.2 0 0 1-3.2-3.2v-7.38c0-.9.4-1.75 1.1-2.32l6.3-5.2c.55-.45 1.25-.7 1.95-.7z" fill="#469DF5"/>'
ICON_ROLE = '<svg viewBox="0 0 24 24" aria-hidden="true">' + HOUSE + '<path d="M8.2 12.9l2.7 2.7 5-5.3" fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>'
ICON_PRICE = '<svg viewBox="0 0 24 24" role="img" aria-label="오늘의집">' + HOUSE + '</svg>'
ICON_POSTS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="1.5"/><path d="M9 3v18M15 3v18M3 9h18M3 15h18"/></svg>'
ICON_REELS = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><path d="M3 8.5h18M8 3l3 5.5M14 3l3 5.5"/><path d="M10 12.2v5l4.5-2.5z" fill="currentColor" stroke="none"/></svg>'
ICON_IG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none"/></svg>'

PAGE = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>__USER__ products</title>
<meta name="description" content="__USER__ 인스타그램에 나온 제품을 오늘의집에서 바로 확인하세요.">
<style>__CSS__</style>
</head>
<body>
<header class="top"><div class="top-in">
  <span class="avatar"><img src="__AVATAR__" alt="__USER__ 프로필 사진"></span>
  <div>
    <h1>__USER__ products</h1>
    <p class="role">__ICON_ROLE__오늘의집 큐레이터</p>
    <p class="bio-name">__NAME__</p>
    <p class="stats"><b>__COUNT__</b> products</p>
    <a class="handle" href="https://www.instagram.com/__USER__/" target="_blank" rel="noopener">__ICON_IG____USER__</a>
  </div>
</div></header>
<main class="wrap">
  <nav class="types">__TYPES__</nav>
  <p class="disclosure">이 포스팅은 오늘의집 큐레이터 활동의 일환으로, 구매시 이에 따른 일정액의 수수료를 제공받습니다.</p>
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
  <a class="buy" id="m-buy" href="#" target="_blank" rel="noopener sponsored">
    <span class="buy-thumb"><img id="m-img" src="" alt=""></span>
    <span class="buy-text"><span class="buy-name" id="m-name"></span><span class="buy-price">__ICON_PRICE__<b id="m-price"></b></span></span>
  </a>
</div>
<script>__JS__</script>
</body>
</html>
"""


def palette(theme):
    h = (theme.get("h", 32) % 360) / 360
    s = max(0.0, min(0.55, float(theme.get("s", 0.45))))

    def c(sat, light):
        r, g, b = colorsys.hls_to_rgb(h, light, max(0.0, min(1.0, sat)))
        return "#%02X%02X%02X" % (round(r * 255), round(g * 255), round(b * 255))

    return {"__BG__": c(s, .85), "__CARD__": c(s * 2, .97), "__TEXT2__": c(s * .4, .38), "__LINE__": c(s * .77, .75),
            "__BRAND__": c(s, .46), "__DEEP__": c(s * .83, .38), "__TINT__": c(s * .6, .94), "__CHIP__": c(s * .85, .79)}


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
    saved = load("links.json", {})
    links = saved.get("links", {})
    products = load("products.json", {})
    problems, tiles, seen = [], [], set()

    for post in all_posts():
        value = links.get(post["code"]) or []
        for link in ([value] if isinstance(value, str) else value):
            link = link.strip()
            prod = products.get(link) or {}
            if not link or (link, post["kind"]) in seen:    # one tile per product per format, newest first
                continue
            if not prod.get("name"):
                problems.append("NO PRODUCT INFO in products.json for link %s (post %s)" % (link, post["code"]))
                continue
            src = cover(post["code"])
            if not src:
                problems.append("NO COVER for post %s - save one as cache/%s.jpg" % (post["code"], post["code"]))
                continue
            seen.add((link, post["kind"]))
            (ROOT / "covers").mkdir(exist_ok=True)
            shutil.copyfile(src, ROOT / "covers" / src.name)
            thumb = prod.get("image") or ""
            if not thumb and prod.get("image_url"):
                key = re.sub(r"[^A-Za-z0-9]+", "-", link.split("?")[0].rstrip("/").split("/")[-1]) or post["code"]
                url = prod["image_url"]
                if "ohousecdn.com" in url and "?" not in url:
                    url += "?w=480"                     # a small version is enough for the button
                thumb = local_image(url, ROOT / "products" / (key + ".jpg"))
            tiles.append({"kind": post["kind"], "code": post["code"], "cover": "covers/" + src.name, "link": link,
                          "name": prod["name"], "price": prod.get("price", ""), "thumb": thumb,
                          "category": prod.get("category") or "기타"})

    avatar = "images/profile.jpg"
    if not (ROOT / avatar).exists() and profile.get("avatar_url"):
        local_image(profile["avatar_url"], ROOT / avatar)
    if not (ROOT / avatar).exists():
        problems.append("NO PROFILE PHOTO - save it as images/profile.jpg")

    def pick(t):
        e = {k: escape(str(v), quote=True) for k, v in t.items()}
        mark = '<span class="play"></span>' if t["kind"] == "reel" else '<span class="stack"></span>'
        thumb = '<img src="%s" alt="" loading="lazy">' % e["thumb"] if t["thumb"] else ""
        return ('    <article class="pick" data-type="{kind}" data-category="{category}">\n'
                '      <button class="reel" data-kind="{kind}" data-code="{code}" data-link="{link}" data-price="{price}" data-name="{name}" data-thumb="{thumb}" aria-label="{name}">'
                '<img src="{cover}" alt="" loading="lazy">' + mark + '</button>\n'
                '      <a class="buy" href="{link}" target="_blank" rel="noopener sponsored" aria-label="{name} 오늘의집에서 보기 {price}">'
                '<span class="buy-thumb">' + thumb + '</span><span class="buy-text"><span class="buy-name">{name}</span>'
                '<span class="buy-price">' + ICON_PRICE + '<b>{price}</b></span></span></a>\n'
                '    </article>').format(**e)

    n_post = sum(1 for t in tiles if t["kind"] == "p")
    n_reel = len(tiles) - n_post
    first = "p" if n_post > n_reel else "reel"

    def type_tab(kind, icon, label, n):
        return '<button class="type%s" data-type="%s" aria-label="%s %d개">%s<span>%s</span><i>%d</i></button>' % (
            " active" if kind == first else "", kind, label, n, icon, label, n)

    cats = {}
    for t in tiles:
        cats[t["category"]] = cats.get(t["category"], 0) + 1
    tabs = ""
    if len(tiles) >= 8 and len(cats) > 1:
        tabs = '<div class="tabs"><button class="tab active" data-filter="all">전체 <span>%d</span></button>' % len(tiles)
        tabs += "".join('<button class="tab" data-filter="%s">%s <span>%d</span></button>' % (escape(c, quote=True), escape(c), n)
                        for c, n in sorted(cats.items(), key=lambda x: -x[1]))
        tabs += "</div>"

    css = CSS
    for key, value in palette(saved.get("theme") or DEFAULT_THEME).items():
        css = css.replace(key, value)
    html = PAGE
    for key, value in {
        "__CSS__": css, "__JS__": JS, "__FEED__": "\n".join(pick(t) for t in tiles), "__TABS__": tabs,
        "__TYPES__": type_tab("p", ICON_POSTS, "게시물", n_post) + type_tab("reel", ICON_REELS, "릴스", n_reel),
        "__ICON_ROLE__": ICON_ROLE, "__ICON_IG__": ICON_IG, "__ICON_PRICE__": ICON_PRICE,
        "__COUNT__": str(len({t["link"] for t in tiles})), "__AVATAR__": avatar,
        "__NAME__": escape(profile.get("name", "")), "__USER__": escape(user, quote=True),
    }.items():
        html = html.replace(key, value)
    (ROOT / "index.html").write_text(html, encoding="utf-8")
    (ROOT / ".nojekyll").write_text("", encoding="utf-8")
    (ROOT / ".gitignore").write_text("cache/\n__pycache__/\n", encoding="utf-8")

    print("BUILT index.html: %d tiles (%d posts, %d reels), %d products" % (len(tiles), n_post, n_reel, len({t["link"] for t in tiles})))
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
