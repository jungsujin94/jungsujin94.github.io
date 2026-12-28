// 내 제품 놓아보기: 상품 링크와 사진을 받아 입체 방 안에 놓습니다.
// 방의 바닥 네 모서리와 실제 크기(cm)는 space.json 에 있습니다. 놓은 제품은 이 브라우저에만 저장됩니다.
const placing = (() => {
  const KINDS = { sofa: '소파', bed: '침대', table: '테이블·책상', chair: '의자', box: '수납장·네모 가구', floor: '러그·매트', wall: '벽에 거는 것', stand: '조명·식물·소품' };
  const block = it => it.kind === 'box' || it.kind === 'solid';   // 크기로 입체를 만드는 가구 (solid.js)
  const span2 = it => solid.turnOf(it) % 2 ? [it.d, it.w] : [it.w, it.d];   // 방의 x, y 방향으로 차지하는 폭
  const SIZE = { floor: 200, wall: 60, box: 100, stand: 80 };   // 기본 가로 (stand 는 높이)
  let spaces = {}, catalog = {}, items = [], now = null, selected = null, version = 0;

  /* ---------- 저장 ---------- */
  const db = new Promise((ok, no) => {
    const r = indexedDB.open('dh-mine', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('items', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
  db.catch(() => {});
  const run = (mode, fn) => db.then(d => new Promise((ok, no) => {
    const t = d.transaction('items', mode), q = fn(t.objectStore('items'));
    t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error);
  }));
  const save = it => { if (self.mineStore) return self.mineStore.put(it); const { tex, ...rest } = it; return run('readwrite', s => s.put(rest)).catch(e => { console.warn(e); return 'fail'; }); };
  const forget = it => self.mineStore ? self.mineStore.del(it) : run('readwrite', s => s.delete(it.id)).catch(e => console.warn(e));
  const toBlob = c => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('toBlob')), 'image/png'));
  async function toCanvas(src, max = 1000) {
    const url = URL.createObjectURL(src), img = new Image();
    try {
      img.src = url;
      await img.decode();
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = el('canvas', { width: Math.max(1, Math.round(img.naturalWidth * k)), height: Math.max(1, Math.round(img.naturalHeight * k)) });
      const g = c.getContext('2d', { willReadFrequently: true });
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      return c;
    } finally { URL.revokeObjectURL(url); }
  }

  const start = () => Promise.all([
    fetch('space.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('space ' + r.status); return r.json(); }).then(d => { spaces = d; }),
    fetch('catalog.json').then(r => r.json()).then(d => { catalog = d; }).catch(e => console.warn(e))
  ]).then(() => {
    (self.mineStore ? self.mineStore.all() : run('readonly', s => s.getAll())).then(async all => {
      for (const it of all) { try { it.tex = await toCanvas(it.blob); if (it.kind === 'box') it.shape ||= 'cabinet'; items.push(it); } catch (e) { console.warn(e); } }
      if (all.length) now?.full();
    }).catch(e => { console.warn(e); self.mineStore?.warn('놓아둔 제품을 불러오지 못했어요. 새로고침해 주세요.'); });
  });

  /* ---------- 방 좌표 (cm) ↔ 그림 좌표 (px) ---------- */
  // 네모 네 모서리 (0,0)(1,0)(1,1)(0,1) → 그림 위 네 점
  function homography(p) {
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
    const dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3;
    const D = dx1 * dy2 - dx2 * dy1 || 1e-9, g = (sx * dy2 - dx2 * sy) / D, h = (dx1 * sy - sx * dy1) / D;
    return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
  }
  const apply = (m, u, v) => { const w = m[6] * u + m[7] * v + m[8]; return [(m[0] * u + m[1] * v + m[2]) / w, (m[3] * u + m[4] * v + m[5]) / w]; };
  function invert(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    return [e * i - f * h, c * h - b * i, b * f - c * e, f * g - d * i, a * i - c * g, c * d - a * f, d * h - e * g, b * g - a * h, a * e - b * d];
  }
  // x: 뒤 모서리에서 오른쪽 벽을 따라, y: 왼쪽 벽을 따라, z: 위로
  function geometry(s) {
    const [W, D, H] = s.cm, m = homography([s.B, s.R, s.F, s.L]), inv = invert(m), [ub, ur, ul] = s.up;
    const scale = (x, y) => { const u = x / W, v = y / D; return (ub + (ur - ub) * u + (ul - ub) * v) / H; };
    const P = (x, y, z = 0) => { const p = apply(m, x / W, y / D); return [p[0], p[1] - z * scale(x, y)]; };
    const floorAt = (px, py) => { const [u, v] = apply(inv, px, py); return [u * W, v * D]; };
    return { W, D, H, P, scale, floorAt };
  }
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, Math.max(lo, hi)));

  // 제품의 각 면을 그림 좌표로 바꾸는 함수
  function faces(it, G) {
    const { x, y, w, h } = it;
    if (it.kind === 'floor') {
      const a = (it.turn || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
      return { main: (u, v) => { const p = (u - .5) * w, q = (v - .5) * h; return G.P(x + p * c - q * s, y + p * s + q * c); } };
    }
    if (it.kind === 'wall') {
      return { main: it.side === 'L'
        ? (u, v) => G.P(0, y - (u - .5) * w, it.z + (.5 - v) * h)
        : (u, v) => G.P(x + (u - .5) * w, 0, it.z + (.5 - v) * h) };
    }
    if (block(it)) {
      const [a, b] = span2(it), up = it.lift || 0;
      return {
        main: (u, v) => G.P(x + (u - .5) * a, y + b / 2, up + (1 - v) * h),
        side: (u, v) => G.P(x + a / 2, y - (u - .5) * b, up + (1 - v) * h),
        top: (u, v) => G.P(x + (u - .5) * a, y + (v - .5) * b, up + h),
        base: (u, v) => G.P(x + (u - .5) * a, y + (v - .5) * b)
      };
    }
    const [px, py] = G.P(x, y, it.lift || 0), k = G.scale(x, y);
    return { main: (u, v) => [px + (it.flip ? .5 - u : u - .5) * w * k, py - (1 - v) * h * k] };
  }
  const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const quad = f => CORNERS.map(([u, v]) => f(u, v));
  function trace(g, pts) { g.beginPath(); pts.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.closePath(); }

  // 사진을 원근에 맞춰 붙입니다 (작은 삼각형으로 나눠서)
  function drape(g, tex, f, n) {
    const W = tex.width, H = tex.height;
    const tri = (a, b, c) => {
      const [A, B, C] = [a, b, c].map(([u, v]) => f(u, v));
      const mx = (A[0] + B[0] + C[0]) / 3, my = (A[1] + B[1] + C[1]) / 3;
      const out = ([x, y]) => { const l = Math.hypot(x - mx, y - my) || 1; return [x + (x - mx) / l * .9, y + (y - my) / l * .9]; };   // 이음새가 안 보이게
      const [x0, y0, x1, y1, x2, y2] = [a[0] * W, a[1] * H, b[0] * W, b[1] * H, c[0] * W, c[1] * H];
      const D = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
      const sx = i => ((B[i] - A[i]) * (y2 - y0) - (C[i] - A[i]) * (y1 - y0)) / D, sy = i => ((C[i] - A[i]) * (x1 - x0) - (B[i] - A[i]) * (x2 - x0)) / D;
      g.save();
      trace(g, [out(A), out(B), out(C)]);
      g.clip();
      g.transform(sx(0), sx(1), sy(0), sy(1), A[0] - sx(0) * x0 - sy(0) * y0, A[1] - sx(1) * x0 - sy(1) * y0);
      g.drawImage(tex, 0, 0);
      g.restore();
    };
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a = [i / n, j / n], b = [(i + 1) / n, j / n], c = [(i + 1) / n, (j + 1) / n], d = [i / n, (j + 1) / n];
      tri(a, b, c); tri(a, c, d);
    }
  }
  // 흐린 그림자: 모양은 화면 밖에 그리고 그림자만 남깁니다
  function shadow(g, draw, blur, dx, dy, alpha) {
    const OFF = 6000;
    g.save();
    g.shadowColor = `rgba(24, 14, 8, ${alpha})`; g.shadowBlur = blur; g.shadowOffsetX = OFF + dx; g.shadowOffsetY = dy;
    g.fillStyle = '#000';
    g.translate(-OFF, 0);
    draw(g);
    g.restore();
  }

  const depth = (it, G) => it.kind === 'floor' ? 1 : it.kind === 'wall' ? 0 : it.front || it.lift > 0 ? 1e6 : G.P(it.x, it.y)[1];

  /* ---------- 방에 그리기 ---------- */
  function mount({ photo, room, box, outer, map, hits, under }) {
    const spec = spaces[room.id];
    if (!spec || !photo.iso) { now = null; return; }
    const W = photo.width, H = photo.height, G = geometry(spec);
    const canvas = el('canvas', { className: 'mine', width: W, height: H });
    box.querySelector('img').after(canvas);
    const work = el('canvas', { width: W, height: H });
    const probe = work.getContext('2d');

    // 이미 있는 물건들: 앞뒤 순서를 정해서, 새 제품이 뒤로 들어갈 수 있게 합니다
    const solids = photo.spots.map((s, i) => {
      const [l, t, r, b] = s.box ? [s.box[0] * W / 100, s.box[1] * H / 100, s.box[2] * W / 100, s.box[3] * H / 100] : bounds(s.path);
      return { path: new Path2D(s.path), flat: spec.flat.includes(s.product), d: b - .23 * (r - l), foot: [(l + r) / 2, b - 6], node: hits.children[i] };
    });
    for (const [d, ...n] of spec.extra) {
      const path = new Path2D();
      for (let i = 0; i < n.length; i += 2) path[i ? 'lineTo' : 'moveTo'](n[i], n[i + 1]);
      path.closePath();
      solids.push({ path, d, extra: true });
    }
    for (const s of solids) if (!s.flat && s.foot) for (const o of solids)
      if (o !== s && !o.flat && o.d > s.d && probe.isPointInPath(o.path, ...s.foot, 'evenodd')) s.d = o.d;   // 다른 가구 위에 놓인 물건
    for (const s of solids) if (s.flat) s.d = 0;

    const ground = new Path2D('M' + [spec.B, spec.R, spec.F, spec.L].map(p => p.join(' ')).join('L') + 'Z');
    const onFloor = (t, draw, ...how) => { shadow(t, draw, ...how); t.globalCompositeOperation = 'destination-in'; t.fill(ground); t.globalCompositeOperation = 'source-over'; };
    const stage = { room, G, spec, canvas, box, outer, map, hits, W, H, solids };
    function paint(fast) {
      const g = canvas.getContext('2d'), t = work.getContext('2d');
      g.clearRect(0, 0, W, H);
      version++;
      const list = items.filter(it => it.room === room.id).sort((a, b) => depth(a, G) - depth(b, G) || a.id - b.id);
      for (const it of list) {
        const F = faces(it, G), d = depth(it, G), before = solids.filter(s => !s.flat && s.d > d);
        t.clearRect(0, 0, W, H);
        t.imageSmoothingQuality = 'high';
        if (it.kind === 'floor') {
          drape(t, it.tex, F.main, 6);
          if (!fast) {
            t.globalCompositeOperation = 'source-atop';
            for (const s of before) shadow(t, c => c.fill(s.path, 'evenodd'), 26, 5, 12, .3);
            t.globalCompositeOperation = 'destination-over';
            shadow(t, c => { trace(c, quad(F.main)); c.fill(); }, 6, 0, 3, it.cut ? 0 : .4);
            t.globalCompositeOperation = 'source-over';
          }
          t.globalCompositeOperation = 'destination-in'; t.fill(ground); t.globalCompositeOperation = 'source-over';   // 바닥 밖으로 나가지 않게
        } else if (it.kind === 'wall') {
          if (!fast && !it.cut) shadow(t, c => { trace(c, quad(F.main)); c.fill(); }, 14, 5, 8, .4);
          drape(t, it.tex, F.main, 4);
        } else if (block(it)) {
          const s = solid.sprite(it, spec), [px, py] = G.P(it.x, it.y);
          if (s) {
            if (!it.lift) { t.drawImage(s.shadow, px + s.x, py + s.y); t.globalCompositeOperation = 'destination-in'; t.fill(ground); t.globalCompositeOperation = 'source-over'; }
            t.drawImage(s.body, px + s.x, py + s.y - (it.lift || 0) * G.scale(it.x, it.y));
          } else {   // 입체를 그릴 수 없는 브라우저: 네모 상자로
            const c = it.tone ||= tone(it.tex), r = solid.turnOf(it);
            if (!it.lift) onFloor(t, q => { trace(q, quad(F.base)); q.fill(); }, 24, 4, 8, .5);
            for (const [f, k] of [[F.main, .9], [F.side, .76], [F.top, 1.08]]) { t.fillStyle = `rgb(${c.map(v => Math.min(255, Math.round(v * k)))})`; trace(t, quad(f)); t.fill(); }
            if (r < 2) drape(t, it.tex, r ? F.side : F.main, 5);
          }
        } else {
          if (!it.lift) {
            const r = Math.min(it.w * .34, 45), pts = Array.from({ length: 24 }, (_, i) => G.P(it.x + r * (Math.cos(i * Math.PI / 12) - .45), it.y + r * (Math.sin(i * Math.PI / 12) - .45)));   // 그림자가 발밑에 붙도록
            onFloor(t, c => { trace(c, pts); c.fill(); }, 14, 0, 0, .5);
          }
          const [a, , c, e] = quad(F.main);
          t.save();
          if (it.flip) { t.translate(a[0], a[1]); t.scale(-1, 1); t.drawImage(it.tex, 0, 0, a[0] - c[0], e[1] - a[1]); }
          else t.drawImage(it.tex, a[0], a[1], c[0] - a[0], c[1] - a[1]);
          t.restore();
        }
        t.globalCompositeOperation = 'destination-out';
        for (const s of before) t.fill(s.path, 'evenodd');
        t.globalCompositeOperation = 'source-over';
        g.drawImage(work, 0, 0);
      }
      return list;
    }
    let raf = 0;
    stage.fast = () => { raf ||= requestAnimationFrame(() => { raf = 0; paint(true); outline(); }); };
    stage.full = () => {
      cancelAnimationFrame(raf); raf = 0;
      const list = paint();
      // 누르는 자리도 같은 앞뒤 순서로 넣습니다
      const live = new Set(list.map(it => String(it.id)));
      for (const n of [...hits.querySelectorAll('.placed')]) if (!live.has(n.dataset.id)) n.remove();
      const order = solids.filter(s => s.node);
      order.sort((a, b) => a.d - b.d).forEach(s => hits.append(s.node));
      for (const it of list) {
        const n = hits.querySelector(`[data-id="${it.id}"]`) || handle(it, stage), d = depth(it, G);
        const next = order.find(s => !s.flat && s.d > d);
        next ? hits.insertBefore(n, next.node) : hits.append(n);
      }
      outline();
    };
    function outline() {
      for (const n of hits.querySelectorAll('.placed')) {
        const it = items.find(i => String(i.id) === n.dataset.id);
        if (!it) continue;
        const F = faces(it, G);
        n.setAttribute('d', [F.main, F.side, F.top].filter(Boolean).map(f => 'M' + quad(f).map(p => p.map(v => v.toFixed(1)).join(' ')).join('L') + 'Z').join(''));
        n.classList.toggle('on', selected === it);
        n.setAttribute('aria-label', it.name);
      }
    }
    now = stage;
    const btn = el('button', { type: 'button', className: 'snap add', textContent: '+ 내 제품 놓아보기', onclick: () => openAdder() });
    under.prepend(btn);
    select(null);
    stage.full();
  }
  function bounds(d) {
    const n = svg('path', { d }), s = svg('svg', { width: 0, height: 0, style: 'position:absolute' }, n);
    document.body.append(s);
    const b = n.getBBox();
    s.remove();
    return [b.x, b.y, b.x + b.width, b.y + b.height];
  }

  /* ---------- 옮기기 ---------- */
  function handle(it, st) {
    const n = svg('path', { class: 'placed', 'data-id': it.id, tabindex: 0, role: 'button' });
    const at = e => { const r = st.box.getBoundingClientRect(); return [(e.clientX - r.left) * st.W / r.width, (e.clientY - r.top) * st.H / r.height]; };
    let grab = null;
    const spot = () => it.kind === 'wall' ? (it.side === 'L' ? st.G.P(0, it.y, it.z) : st.G.P(it.x, 0, it.z)) : st.G.P(it.x, it.y, it.lift || 0);
    n.addEventListener('pointerdown', e => {
      if (e.button) return;
      e.preventDefault();
      closeCurrent();
      const p = at(e), s = spot();
      grab = [p[0] - s[0], p[1] - s[1]];
      n.setPointerCapture(e.pointerId);
      select(it);
      sound.play(it.kind === 'floor' ? 'fabric' : 'wood', .4);
    });
    n.addEventListener('pointermove', e => {
      if (!grab) return;
      const p = at(e);
      moveTo(it, st, p[0] - grab[0], p[1] - grab[1]);
      st.fast();
    });
    const drop = () => { if (!grab) return; grab = null; st.full(); n.classList.add('on'); save(it); };
    n.addEventListener('pointerup', drop);
    n.addEventListener('pointercancel', drop);
    n.addEventListener('focus', () => { if (n.matches(':focus-visible')) select(it); });
    n.addEventListener('keydown', e => {
      const step = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); remove(it); return; }
      if (!step) return;
      e.preventDefault();
      const s = spot();
      moveTo(it, st, s[0] + step[0], s[1] + step[1]);
      st.full(); n.focus(); save(it);
    });
    return n;
  }
  function moveTo(it, st, px, py) {
    const G = st.G;
    if (it.kind === 'wall') {
      it.side = px < st.spec.B[0] ? 'L' : 'R';
      const len = it.side === 'L' ? G.D : G.W, at = t => it.side === 'L' ? G.P(0, t) : G.P(t, 0);
      let lo = 0, hi = len;
      const grows = at(len)[0] > at(0)[0];
      for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; (at(m)[0] < px) === grows ? lo = m : hi = m; }
      const max = it.side === 'L' && st.spec.left ? st.spec.left : len, t = clamp(lo, it.w / 2, max - it.w / 2);
      it[it.side === 'L' ? 'y' : 'x'] = t;
      it.z = clamp((at(t)[1] - py) / G.scale(...(it.side === 'L' ? [0, t] : [t, 0])), it.h / 2, G.H - it.h / 2);
      return;
    }
    if (it.lift) py += it.lift * G.scale(it.x, it.y);
    const [x, y] = G.floorAt(px, py);
    let a = 0, b = 0;
    if (block(it)) [a, b] = span2(it).map(v => v / 2);
    if (it.kind === 'floor') {
      const t = (it.turn || 0) * Math.PI / 180, c = Math.abs(Math.cos(t)), s = Math.abs(Math.sin(t));
      a = Math.min((it.w * c + it.h * s) / 2, G.W / 2); b = Math.min((it.w * s + it.h * c) / 2, G.D / 2);
    }
    it.x = clamp(x, a, G.W - a); it.y = clamp(y, b, G.D - b);
  }
  function settle(it) {   // 크기나 방이 바뀐 뒤 방 안으로 다시 맞춥니다
    if (!now || it.room !== now.room.id) return;
    const G = now.G, s = it.kind === 'wall' ? (it.side === 'L' ? G.P(0, it.y, it.z) : G.P(it.x, 0, it.z)) : G.P(it.x, it.y, it.lift || 0);
    moveTo(it, now, ...s);
  }
  function home(it) {
    const G = geometry(spaces[it.room]);
    Object.assign(it, { x: G.W * .55, y: G.D * .55 });
    if (it.kind === 'wall') Object.assign(it, { side: 'R', x: G.W * .5, z: 150 });
  }

  /* ---------- 고른 제품 도구 ---------- */
  const bar = Object.assign(document.createElement('section'), { className: 'tool', hidden: true });
  bar.setAttribute('aria-label', '고른 제품');
  const chip = (text, onclick, extra = {}) => el('button', { type: 'button', className: 'chip', textContent: text, onclick, ...extra });
  const change = (it, fn) => { fn(); settle(it); now?.full(); save(it); };
  function number(text, it, key) {
    const i = el('input', { type: 'number', min: 1, max: 600, value: Math.round(it[key]), inputMode: 'numeric' });
    i.addEventListener('change', () => {
      const v = clamp(+i.value || it[key], 1, 600);
      change(it, () => {
        if (it.kind === 'stand') { const k = v / it[key]; it.w *= k; it.h *= k; } else it[key] = v;
      });
      select(it);
    });
    return el('label', { className: 'num' }, text, i, 'cm');
  }
  function range(text, it, key, max, step) {
    const i = el('input', { type: 'range', min: 0, max, step, value: it[key] || 0 });
    i.addEventListener('input', () => { it[key] = +i.value; now.fast(); });
    i.addEventListener('change', () => change(it, () => { it[key] = +i.value; }));
    return el('label', { className: 'num' }, text, i);
  }
  function select(it) {
    selected = it;
    for (const n of now ? now.hits.querySelectorAll('.placed') : []) n.classList.toggle('on', !!it && n.dataset.id === String(it.id));
    if (!it) { bar.hidden = true; bar.remove(); return; }
    const head = el('header', {}, el('div', {}, el('p', { className: 'name', textContent: it.name }), ...(it.price ? [el('p', { className: 'price', textContent: it.price })] : [])));
    if (/^https:\/\//.test(it.url || '')) head.append(el('a', { className: 'chip main', href: it.url, target: '_blank', rel: 'noopener', textContent: '상품 보기' }));
    const sizes = el('div', { className: 'row' }), acts = el('div', { className: 'row' });
    if (block(it)) sizes.append(number('가로', it, 'w'), number('깊이', it, 'd'), number('높이', it, 'h'));
    else sizes.append(number('가로', it, 'w'), number(it.kind === 'stand' ? '높이' : '세로', it, 'h'));
    if (it.kind === 'floor') sizes.append(range('돌리기', it, 'turn', 359, 1));
    if (it.kind === 'stand' || block(it)) sizes.append(range('띄우기', it, 'lift', 200, 1));
    if (it.kind === 'floor') acts.append(chip('90° 돌리기', () => { change(it, () => { it.turn = ((it.turn || 0) + 90) % 360; }); select(it); }));
    if (block(it)) acts.append(chip('90° 돌리기', () => change(it, () => { it.rot = (solid.turnOf(it) + 1) % 4; })));
    if (block(it)) acts.append(chip('모양 맞추기', () => adjust(it)));
    if (block(it) || it.kind === 'stand') {   // 사진으로 세운 것도 언제든 입체로 바꿀 수 있습니다
      const cur = it.kind === 'stand' ? 'stand' : it.shape, sel = el('select', {}, ...[['stand', '사진 그대로'], ...Object.entries(solid.SHAPES).map(([k, s]) => [k, s.name])].map(([value, textContent]) => el('option', { value, textContent, selected: value === cur })));
      sel.addEventListener('change', () => { change(it, () => reshape(it, sel.value)); select(it); if (sel.value !== 'stand') adjust(it); });
      acts.append(el('label', { className: 'num' }, '모양', sel));
    }
    if (it.kind === 'stand') acts.append(chip('좌우 뒤집기', () => change(it, () => { it.flip = !it.flip; })));
    if (it.kind === 'stand' || block(it)) {
      const b = chip('맨 앞에 두기', () => { change(it, () => { it.front = !it.front; }); b.setAttribute('aria-pressed', !!it.front); });
      b.setAttribute('aria-pressed', !!it.front);
      acts.append(b);
    }
    const move = el('select', {}, ...data.rooms.filter(r => spaces[r.id] && r.photos.length).map(r => el('option', { value: r.id, textContent: r.name, selected: r.id === it.room })));
    move.addEventListener('change', () => { it.room = move.value; home(it); save(it); location.hash = it.room; });
    acts.append(el('label', { className: 'num' }, '방', move), chip('빼기', () => remove(it)), chip('완료', () => select(null)));
    bar.replaceChildren(head, sizes, acts);
    bar.hidden = false;
    now.outer.append(bar);
    bar.classList.toggle('side', (now.outer.offsetWidth - now.box.offsetWidth) / 2 >= 256);   // 옆이 비어 있으면 방을 가리지 않게 옆에
  }
  function reshape(it, shape) {
    if (shape === 'stand') { Object.assign(it, { kind: 'stand', w: it.h * it.tex.width / it.tex.height }); return; }
    if (!block(it)) it.d = solid.SHAPES[shape].size[1];
    Object.assign(it, { kind: shape === 'cabinet' ? 'box' : 'solid', shape, rot: it.rot || 0, opt: {} });
  }
  // 사진의 어느 부분이 가구의 어디인지 맞추는 칸 (움직일 때마다 입체 미리보기가 바뀝니다)
  const LINES = { arm: ['팔걸이 안쪽', .85, 'x'], armTop: ['팔걸이 윗선', .05, 'y'], back: ['등받이 아래', .33, 'y'], seat: ['좌석 앞선', .66, 'y'] };
  const SPOTS = { bed: { a: '이불', b: '프레임' }, chair: { a: '좌판', b: '다리' }, table: { a: '상판', b: '다리' } };
  function tuner(m, done) {
    m.opt = { ...structuredClone(solid.SHAPES[m.shape].opt), ...m.opt };
    const view = el('canvas', { className: 'view' }), root = el('div'), photo = el('canvas', { width: m.tex.width, height: m.tex.height });
    photo.getContext('2d').drawImage(m.tex, 0, 0);
    const spec = now ? now.spec : Object.values(spaces)[0];
    let raf = 0;
    const show = () => { raf = 0; const s = solid.sprite(m, spec); if (!s) return; view.width = s.body.width; view.height = s.body.height; const g = view.getContext('2d'); g.drawImage(s.shadow, 0, 0); g.drawImage(s.body, 0, 0); };
    const touch = () => { raf ||= requestAnimationFrame(show); done?.(); };
    const crop = el('div', { className: 'crop' }, photo), over = svg('svg', { viewBox: '0 0 1 1', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
    crop.append(over);
    const handle = (label, get, set) => {
      const k = el('div', { className: 'knob' }, el('span', { textContent: label })), line = svg('line'); over.append(line);
      const put = () => { const [x, y, axis] = get(); k.style.left = x * 100 + '%'; k.style.top = y * 100 + '%'; if (axis) for (const [n, v] of Object.entries(axis === 'x' ? { x1: x, x2: x, y1: 0, y2: 1 } : { x1: 0, x2: 1, y1: y, y2: y })) line.setAttribute(n, v); };
      k.addEventListener('pointerdown', e => k.setPointerCapture(e.pointerId));
      k.addEventListener('pointermove', e => { if (!k.hasPointerCapture(e.pointerId)) return; const r = photo.getBoundingClientRect(); set(clamp((e.clientX - r.left) / r.width, .01, .99), clamp((e.clientY - r.top) / r.height, .01, .99)); put(); touch(); });
      put(); crop.append(k);
    };
    if (m.shape === 'sofa') for (const [key, [label, at, axis]] of Object.entries(LINES)) handle(label, () => axis === 'x' ? [m.opt[key], at, axis] : [at, m.opt[key], axis], (x, y) => {
      m.opt[key] = key === 'arm' ? Math.min(x, .4) : key === 'back' ? Math.min(y, m.opt.seat - .03) : key === 'seat' ? Math.max(y, m.opt.back + .03) : y;
    });
    for (const [key, label] of Object.entries(SPOTS[m.shape] || {})) handle(label, () => m.opt[key], (x, y) => { m.opt[key] = [x, y]; });
    const row = el('div', { className: 'row' });
    const num = (text, key, min, max, unit) => { const i = el('input', { type: 'number', min, max, value: m.opt[key], inputMode: 'numeric', oninput: () => { m.opt[key] = clamp(+i.value || min, min, max); touch(); } }); row.append(el('label', { className: 'num' }, text, i, unit)); };
    const tick = (text, key) => { const i = el('input', { type: 'checkbox', checked: !!m.opt[key], onchange: () => { m.opt[key] = i.checked ? 1 : 0; touch(); } }); row.append(el('label', { className: 'num' }, i, text)); };
    if (m.shape === 'sofa') num('좌석', 'seats', 1, 6, '칸');
    if ('leg' in m.opt) num('다리 높이', 'leg', 0, 40, 'cm');
    if (m.shape === 'chair') tick('팔걸이 있음', 'arms');
    if (m.shape === 'table') tick('둥근 상판', 'round');
    root.append(view, el('p', { className: 'say', textContent: m.shape === 'sofa' ? '선을 사진 속 소파에 맞춰 주세요. 위 그림이 바로 바뀌어요.' : SPOTS[m.shape] ? '점을 옮겨 그 부분의 색과 무늬를 골라 주세요.' : '크기는 방에 놓은 뒤에도 바꿀 수 있어요.' }), ...(m.shape === 'cabinet' ? [] : [crop]), row);
    show();
    return root;
  }
  function adjust(it) {
    const d = el('dialog', { className: 'adder' }), m = { ...it, opt: { ...it.opt }, rot: solid.turnOf(it) };
    d.setAttribute('aria-label', '모양 맞추기');
    d.append(chip('닫기', () => d.close(), { className: 'chip x' }), el('h2', { textContent: `${solid.SHAPES[it.shape].name} 모양 맞추기` }), tuner(m), el('div', { className: 'row' }, chip('적용', () => { change(it, () => { it.opt = m.opt; }); d.close(); }, { className: 'chip main' })));
    d.addEventListener('close', () => d.remove());
    document.body.append(d); d.showModal();
  }
  function remove(it) {
    items = items.filter(i => i !== it);
    forget(it);
    select(null);
    now?.full();
    sound.play('paper', .5);
  }
  document.addEventListener('pointerdown', e => { if (selected && !e.target.closest('.placed, .tool, .adder, .snap, .audio')) select(null); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && selected && !document.querySelector('dialog[open]')) select(null); });

  /* ---------- 사진 다듬기 ---------- */
  // 가장자리 색이 고르면 배경을 지웁니다. 장면 사진이면 그대로 둡니다.
  function cutout(src) {
    const W = src.width, H = src.height, c = el('canvas', { width: W, height: H }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(src, 0, 0);
    const im = g.getImageData(0, 0, W, H), d = im.data, edge = [];
    for (let x = 0; x < W; x++) edge.push(x, (H - 1) * W + x);
    for (let y = 0; y < H; y++) edge.push(y * W, y * W + W - 1);
    if (edge.filter(i => d[i * 4 + 3] < 20).length > edge.length * .3) return { canvas: c, cut: true };   // 이미 배경이 없는 사진
    const mid = k => { const v = edge.map(i => d[i * 4 + k]).sort((a, b) => a - b); return v[v.length >> 1]; };
    const bg = [mid(0), mid(1), mid(2)];
    const off = i => Math.max(Math.abs(d[i * 4] - bg[0]), Math.abs(d[i * 4 + 1] - bg[1]), Math.abs(d[i * 4 + 2] - bg[2]));
    if (edge.filter(i => off(i) < 16).length < edge.length * .82) return { canvas: c, cut: false };
    const seen = new Uint8Array(W * H), todo = edge.filter(i => off(i) < 20);
    todo.forEach(i => { seen[i] = 1; });
    while (todo.length) {
      const i = todo.pop(), x = i % W;
      for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < W * H && !seen[j] && off(j) < 20) { seen[j] = 1; todo.push(j); }
    }
    let kept = 0;
    for (let i = 0; i < W * H; i++) {
      if (seen[i]) { d[i * 4 + 3] = 0; continue; }
      kept++;
      const x = i % W;
      if ((x && seen[i - 1]) || (x < W - 1 && seen[i + 1]) || seen[i - W] || seen[i + W]) d[i * 4 + 3] = 130;
    }
    if (kept < W * H * .02) return { canvas: src, cut: false };
    g.putImageData(im, 0, 0);
    return { canvas: c, cut: true };
  }
  function box4(c) {   // 남은 부분을 감싸는 네모 (0~1)
    const { width: W, height: H } = c, d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    let l = W, t = H, r = 0, b = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] > 40) { l = Math.min(l, x); r = Math.max(r, x + 1); t = Math.min(t, y); b = Math.max(b, y + 1); }
    return r > l ? [l / W, t / H, r / W, b / H] : [0, 0, 1, 1];
  }
  // 네 귀퉁이가 모두 비어 있으면 둥근 제품, 아니면 네모난 제품입니다
  function rounded(c) {
    const { width: W, height: H } = c, [l, t, r, b] = box4(c), d = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const pw = (r - l) * .07, ph = (b - t) * .07;
    return [[l, t], [r - pw, t], [l, b - ph], [r - pw, b - ph]].every(([x, y]) => {
      let n = 0, gone = 0;
      for (let v = Math.floor(y * H); v < (y + ph) * H && v < H; v++) for (let u = Math.floor(x * W); u < (x + pw) * W && u < W; u++) { n++; if (d[(v * W + u) * 4 + 3] < 40) gone++; }
      return gone > n * .6;
    });
  }
  const rect = ([l, t, r, b]) => [[l, t], [r, t], [r, b], [l, b]];
  // 네 모서리로 고른 부분을 반듯하게 폅니다
  function flatten(src, pts, ratio) {
    const side = 900, w = Math.round(ratio >= 1 ? side : side * ratio), h = Math.round(ratio >= 1 ? side / ratio : side);
    const W = src.width, H = src.height, s = src.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
    const m = homography(pts.map(([x, y]) => [x * W, y * H])), out = el('canvas', { width: Math.max(8, w), height: Math.max(8, h) }), g = out.getContext('2d', { willReadFrequently: true });
    const im = g.createImageData(out.width, out.height), o = im.data;
    for (let y = 0, k = 0; y < out.height; y++) for (let x = 0; x < out.width; x++, k += 4) {
      const p = apply(m, (x + .5) / out.width, (y + .5) / out.height), fx = clamp(p[0] - .5, 0, W - 1.001), fy = clamp(p[1] - .5, 0, H - 1.001), ix = fx | 0, iy = fy | 0, ax = fx - ix, ay = fy - iy, i = (iy * W + ix) * 4;
      let a = 0, c0 = 0, c1 = 0, c2 = 0;
      for (const [j, q] of [[i, (1 - ax) * (1 - ay)], [i + 4, ax * (1 - ay)], [i + W * 4, (1 - ax) * ay], [i + W * 4 + 4, ax * ay]]) { const z = s[j + 3] * q; a += z; c0 += s[j] * z; c1 += s[j + 1] * z; c2 += s[j + 2] * z; }
      if (a) { o[k] = c0 / a; o[k + 1] = c1 / a; o[k + 2] = c2 / a; o[k + 3] = a; }
    }
    g.putImageData(im, 0, 0);
    return out;
  }
  function lasso(src, pts) {   // 점을 찍어 둘러싼 부분만 남기고, 딱 맞게 자릅니다
    const c = el('canvas', { width: src.width, height: src.height }), g = c.getContext('2d', { willReadFrequently: true });
    if (pts.length > 2) { trace(g, pts.map(([x, y]) => [x * c.width, y * c.height])); g.clip(); }
    g.drawImage(src, 0, 0);
    const [l, t, r, b] = box4(c), w = Math.max(1, Math.round((r - l) * c.width)), h = Math.max(1, Math.round((b - t) * c.height));
    const o = el('canvas', { width: w, height: h });
    o.getContext('2d').drawImage(c, -Math.round(l * c.width), -Math.round(t * c.height));
    return o;
  }
  function tone(tex) {   // 옆면과 윗면에 쓸 색: 위쪽 가장자리의 평균
    const c = el('canvas', { width: 20, height: 20 }), g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(tex, 0, 0, 20, 20);
    const d = g.getImageData(0, 0, 20, 20).data, s = [0, 0, 0];
    let n = 0;
    for (let y = 0; y < 20; y++) for (let x = 0; x < 20; x++) if ((y < 2 || x < 2 || x > 17) && d[(y * 20 + x) * 4 + 3] > 200) { n++; for (let k = 0; k < 3; k++) s[k] += d[(y * 20 + x) * 4 + k]; }
    return n ? s.map(v => v / n) : [190, 180, 165];
  }

  /* ---------- 제품 넣는 창 ---------- */
  // 같은 상품인지 주소의 상품 번호로 확인합니다
  const goods = u => (String(u).match(/(?:goods|productions)\/(\d+)/) || [])[1];
  function known(link) {
    const id = goods(link), bare = link.split('?')[0];
    return Object.values(catalog).find(p => p.url && p.image && (id ? goods(p.url) === id : p.url.split('?')[0] === bare));
  }
  const tall = p => p.tall || SIZE.stand;   // homeproducts 방 그림에서 잰 높이(cm)
  const guess = name => /러그|카페트|카펫|매트(?!리스)|rug/i.test(name) ? 'floor' : /포스터|액자|벽시계|거울|벽걸이/.test(name) ? 'wall' : /수납장|서랍장|책장|옷장|선반장|장식장|협탁|거실장|냉장고/.test(name) ? 'box' : /테이블|책상|식탁/.test(name) ? 'table' : /소파|쇼파|sofa/i.test(name) ? 'sofa' : /침대/.test(name) ? 'bed' : 'stand';
  const sizeIn = name => { const m = String(name).match(/(\d{2,4})\s*(?:cm)?\s*[x×*X]\s*(\d{2,4})\s*(mm)?/); if (!m) return null; const k = m[3] || +m[1] > 600 || +m[2] > 600 ? .1 : 1; return [m[1] * k, m[2] * k]; };

  // 상품 페이지에서 누르는 북마크: 그 페이지의 사진, 이름, 가격을 이 페이지로 보냅니다
  const bookmark = () => 'javascript:' + encodeURIComponent(`(async()=>{const O=${JSON.stringify(location.origin)},w=open(O+${JSON.stringify(location.pathname)}+'?add','_blank');if(!w){alert('팝업을 허용한 뒤 다시 눌러 주세요.');return}` +
    `const q=s=>(document.querySelector('meta[property="'+s+'"]')||{}).content||'';const u=[...new Set([q('og:image'),...[...document.images].filter(i=>{const r=i.getBoundingClientRect();return i.naturalWidth>=300&&r.width>=200&&r.top+scrollY<1000}).map(i=>i.currentSrc||i.src)].filter(Boolean).map(s=>new URL(s,location.href).href))].filter((s,i,a)=>a.findIndex(t=>t.split('?')[0]===s.split('?')[0])===i).slice(0,8);` +
    `const pics=(await Promise.all(u.map(s=>fetch(s,{credentials:'omit',cache:'no-store'}).then(r=>r.ok?r.blob():null).catch(()=>null)))).filter(b=>b&&b.type.startsWith('image/'));` +
    `const n=+q('product:price:amount'),m=document.body.innerText.slice(0,6000).match(/\\d{1,3}(?:,\\d{3})+\\s*원/);const msg={hp:'item',name:(q('og:title')||document.title).split(' | ')[0],price:n?n.toLocaleString('ko-KR')+'원':m?m[0].replace(/\\s/g,''):'',url:location.origin+location.pathname,pics};` +
    `const say=()=>w.postMessage(msg,O);addEventListener('message',e=>{if(e.source===w&&e.origin===O&&e.data==='hp-ready')say()});say()})()`);

  function openAdder(start = {}) {
    const cur = { name: '', price: '', url: '', pics: [], ...start };
    let kind = null, photo = null, pts = [], preset = false, busy = 0;
    const d = el('dialog', { className: 'adder' }), body = el('div');
    d.setAttribute('aria-label', '내 제품 놓아보기');
    d.append(chip('닫기', () => d.close(), { className: 'chip x' }), body);
    d.addEventListener('close', () => { removeEventListener('paste', onPaste); d.remove(); });
    document.body.append(d);
    const say = el('p', { className: 'say' });
    say.setAttribute('role', 'status');
    const tell = (t, bad) => { say.textContent = t; say.classList.toggle('bad', !!bad); };

    async function take(files) {
      const pics = [...files].filter(f => f.type.startsWith('image/'));
      if (!pics.length) { tell('사진 파일이 아니에요. 상품 사진을 복사하거나 저장해서 넣어 주세요.', true); return; }
      cur.pics = pics; preset = false;
      await pick(0);
    }
    async function pick(i) {
      const mine = ++busy;
      try {
        const c = await toCanvas(cur.pics[i]);
        if (mine !== busy) return;
        const k = cutout(c);
        photo = { i, raw: c, clean: k.canvas, clear: k.cut, fits: k.cut && k.canvas !== c, choice: null, canvas: k.canvas, cut: k.cut };
        edit();
      } catch (e) { console.warn(e); tell('이 사진은 열 수 없어요. 다른 사진을 넣어 주세요.', true); }
    }
    async function checkLink(v) {
      cur.url = v = v.trim();
      if (!v) { tell(''); return; }
      if (!/^https?:\/\/\S+\.\S+/.test(v)) { tell('https:// 로 시작하는 상품 링크를 넣어 주세요.', true); return; }
      const p = known(v);
      if (!p) { tell('링크를 넣었어요. 이제 상품 사진을 넣어 주세요.'); return; }
      Object.assign(cur, { name: p.name, price: p.price || '', url: p.url });
      if (guess(p.name) === 'floor') { tell(`${p.name}, 이름과 가격을 가져왔어요. 무늬가 잘 보이는 사진을 넣어 주세요.`); return; }
      try {
        const r = await fetch(p.image);
        if (!r.ok) throw new Error(r.status);
        cur.pics = [await r.blob()]; preset = tall(p); kind = guess(p.name);
        await pick(0);
      } catch (e) { console.warn(e); tell('제품을 찾았지만 사진을 불러오지 못했어요. 사진을 넣어 주세요.', true); }
    }
    function onPaste(e) {
      const files = [...(e.clipboardData?.files || [])];
      if (files.length) { e.preventDefault(); take(files); }
    }
    addEventListener('paste', onPaste);

    function ask() {
      const link = el('input', { type: 'url', placeholder: 'https://store.ohou.se/goods/...', value: cur.url });
      link.addEventListener('input', () => checkLink(link.value));
      const file = el('input', { type: 'file', accept: 'image/*', multiple: true, hidden: true, onchange: () => take(file.files) });
      const drop = el('button', { type: 'button', className: 'drop', onclick: () => file.click() }, '상품 사진 넣기', el('small', { className: 'mouse', textContent: '상품 사진에서 오른쪽 클릭, 이미지 복사 후 Ctrl+V. 끌어다 놓거나 눌러서 골라도 돼요.' }), el('small', { className: 'touch', textContent: '저장해 둔 상품 사진이나 캡처를 골라 주세요.' }));
      drop.addEventListener('dragover', e => { e.preventDefault(); drop.classList.add('over'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('over'));
      drop.addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files); });
      const mark = el('a', { className: 'chip main', href: bookmark(), textContent: '드림홈에 놓기', onclick: e => { e.preventDefault(); tell('누르지 말고 북마크바로 끌어다 놓아 주세요.'); } });
      body.replaceChildren(el('h2', { textContent: '내 제품 놓아보기' }), el('label', { className: 'wide' }, '상품 링크', link), drop, file, say,
        ...(self !== top ? [] : [el('details', { open: true }, el('summary', { textContent: '클릭 한 번으로 가져오기' }), el('ol', {},
          el('li', {}, '이 버튼을 북마크바로 끌어다 놓으세요. ', mark),
          el('li', { textContent: '오늘의집 상품 페이지에서 그 북마크를 누르세요.' }),
          el('li', { textContent: '사진, 이름, 가격이 담긴 채로 이 창이 다시 열려요.' })))]));
    }

    function edit() {
      kind ||= guess(cur.name);
      const shape = solid.SHAPES[kind] && kind !== 'box' ? kind : null, whole = shape && shape !== 'sofa';   // whole: 사진 전체에서 색만 고릅니다
      const flat = kind !== 'stand' && !whole;
      // 네모난 러그, 액자, 수납장은 모서리만 맞추면 되므로 배경을 지우지 않습니다. 흰 제품이 배경으로 잘못 지워지는 일을 막습니다
      const square = flat && !shape, wipe = photo.fits ? photo.choice ?? !(square && !rounded(photo.clean)) : photo.clear;
      photo.canvas = wipe ? photo.clean : photo.raw; photo.cut = wipe;
      const [bl, bt, br, bb] = photo.clear ? box4(photo.clean) : [.12, .12, .88, .88], inset = photo.fits && !wipe ? .005 : 0;
      pts = flat ? rect([bl + inset, bt + inset, br - inset, bb - inset]) : [];
      const known = shape ? null : sizeIn(cur.name);
      const span = () => { const [a, b, c, e] = pts.map(([x, y]) => [x * photo.canvas.width, y * photo.canvas.height]); const L = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1]); return (L(a, b) + L(e, c)) / Math.max(1, L(a, e) + L(b, c)); };
      const size = shape ? Object.fromEntries(['w', 'd', 'h'].map((k, i) => [k, solid.SHAPES[shape].size[i]])) : flat ? { w: known ? known[0] : SIZE[kind], h: 0, d: 40 } : { h: preset || SIZE.stand };
      if (flat && !shape) size.h = known ? known[1] : Math.round(size.w / span());
      let typed = !!known || !!shape;

      const kinds = el('div', { className: 'row' }, ...Object.entries(KINDS).map(([k, t]) => { const b = chip(t, () => { kind = k; preset = false; edit(); }); b.setAttribute('aria-pressed', k === kind); return b; }));
      const pics = el('div', { className: 'pics' });
      if (cur.pics.length > 1) cur.pics.forEach((p, i) => {
        const url = URL.createObjectURL(p), b = el('button', { type: 'button', onclick: () => pick(i) }, el('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }));
        b.setAttribute('aria-label', `사진 ${i + 1}`); b.setAttribute('aria-pressed', i === photo.i);
        pics.append(b);
      });
      const crop = el('div', { className: 'crop' }, photo.canvas), over = svg('svg', { viewBox: '0 0 1 1', preserveAspectRatio: 'none', 'aria-hidden': 'true' }), poly = svg('polygon');
      over.append(poly); crop.append(over);
      const inputs = {};
      const draw = () => poly.setAttribute('points', pts.map(p => p.join()).join(' '));
      const where = e => { const r = photo.canvas.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)]; };
      function knob(i) {
        const k = el('div', { className: 'knob' });
        const put = () => { k.style.left = pts[i][0] * 100 + '%'; k.style.top = pts[i][1] * 100 + '%'; };
        k.addEventListener('pointerdown', e => { e.stopPropagation(); k.setPointerCapture(e.pointerId); });
        k.addEventListener('pointermove', e => {
          if (!k.hasPointerCapture(e.pointerId)) return;
          pts[i] = where(e); put(); draw();
          if (flat && !typed) { size.h = Math.max(1, Math.round(size.w / span())); inputs.h.value = size.h; }
        });
        put(); crop.append(k);
      }
      if (flat) pts.forEach((_, i) => knob(i));
      else if (!whole) crop.addEventListener('pointerdown', e => { pts.push(where(e)); knob(pts.length - 1); draw(); });
      draw();
      const help = shape === 'sofa' ? '점 네 개를 소파의 네 귀퉁이에 맞추고, 상품 페이지에 적힌 크기를 넣어 주세요.' : whole ? '상품 페이지에 적힌 크기를 넣고 다음을 눌러 주세요.' : flat ? '점 네 개를 제품의 네 모서리에 맞춰 주세요. 비스듬히 찍힌 사진도 반듯하게 펴져요.' : photo.cut ? '배경을 지웠어요. 필요 없는 부분이 남았으면 제품 둘레를 따라 점을 찍어 주세요.' : '제품 둘레를 따라 점을 찍으면 그 안쪽만 남아요.';
      const field = (t, k) => { const i = inputs[k] = el('input', { type: 'number', min: 1, max: 600, value: size[k], inputMode: 'numeric', oninput: () => { size[k] = +i.value; typed = k === 'h' || typed; if (k === 'w' && flat && !typed) { size.h = Math.max(1, Math.round(size.w / span())); inputs.h.value = size.h; } } }); return el('label', { className: 'num' }, t, i, 'cm'); };
      const sizes = el('div', { className: 'row' }, ...(shape || kind === 'box' ? [field('가로', 'w'), field('깊이', 'd'), field('높이', 'h')] : flat ? [field('가로', 'w'), field('세로', 'h')] : [field('높이', 'h')]));
      const name = el('input', { type: 'text', value: cur.name, placeholder: '제품 이름', oninput: () => { cur.name = name.value; } });
      const go = chip(shape ? '다음' : '방에 놓기', async () => {
        if (Object.values(size).some(v => !(v >= 1 && v <= 600))) { tell('크기는 1에서 600cm 사이로 넣어 주세요.', true); return; }
        if (!flat && !whole && !photo.cut && pts.length < 3) { tell('배경이 있는 사진이에요. 제품 둘레에 점을 세 개 이상 찍어 주세요.', true); return; }
        go.disabled = true;
        try {
          // 가로로 찍힌 러그에 세로로 긴 크기를 넣었으면 (또는 반대) 무늬가 눌리지 않게 사진을 돌립니다
          if (kind === 'floor' && (span() > 1.15 && size.w < size.h * .87 || span() < .87 && size.w > size.h * 1.15)) pts = [pts[3], pts[0], pts[1], pts[2]];
          const tex = whole ? photo.canvas : flat ? flatten(photo.canvas, pts, shape ? span() : size.w / size.h) : lasso(photo.canvas, pts);
          const extra = shape ? { kind: 'solid', shape, rot: 0, opt: {} } : kind === 'box' ? { shape: 'cabinet', rot: 0, opt: {} } : {};
          if (shape) await new Promise(ok => {   // 입체 모양을 맞추는 단계
            const m = { ...size, ...extra, tex };
            tell('');
            body.replaceChildren(el('h2', { textContent: '입체 모양 맞추기' }), tuner(m, () => { extra.opt = m.opt; }), el('div', { className: 'row' }, chip('방에 놓기', ok, { className: 'chip main' }), chip('이전', () => edit())));
          });
          if (!d.open) return;
          const it = { id: Date.now(), room: now ? now.room.id : 'living', kind, name: cur.name.trim() || '내 제품', price: cur.price, url: cur.url, cut: photo.cut, w: size.w || size.h * tex.width / tex.height, h: size.h, d: size.d, side: 'R', turn: 0, lift: 0, ...extra, blob: await toBlob(tex), tex };
          if (kind === 'box') it.tone = tone(tex);
          home(it);
          items.push(it);
          settle(it);
          d.close();
          if (now) { now.full(); select(it); now.box.scrollIntoView({ block: 'center', behavior: calm.matches ? 'auto' : 'smooth' }); } else location.hash = it.room;
          sound.play(kind === 'floor' ? 'fabric' : 'wood', .6);
          save(it);
        } catch (e) { console.warn(e); go.disabled = false; tell('사진을 다듬지 못했어요. 다른 사진으로 해 주세요.', true); }
      }, { className: 'chip main' });
      tell('');
      body.replaceChildren(el('h2', { textContent: '제품 다듬기' }), pics, kinds, el('p', { className: 'say', textContent: preset ? '방 그림에 있던 제품이라 바로 놓을 수 있어요.' : help }), crop, ...(photo.fits ? [el('div', { className: 'row' }, el('label', { className: 'num' }, el('input', { type: 'checkbox', checked: wipe, onchange: e => { photo.choice = e.target.checked; edit(); } }), '배경 지우기 (제품까지 지워졌으면 꺼 주세요)'))] : []), sizes, el('label', { className: 'wide' }, '이름', name), say,
        el('div', { className: 'row' }, go, ...(!flat ? [chip('점 지우기', () => edit())] : []), chip('다른 사진 넣기', () => { kind = null; ask(); })));
    }
    ask();
    d.showModal();
    if (cur.pics.length) pick(0);
    else if (cur.url) tell('이름과 링크를 가져왔어요. 이 쇼핑몰은 사진을 보내주지 않아서 직접 넣어야 해요.');
  }

  // 북마크로 열렸을 때: 상품 페이지가 보내는 내용을 받습니다
  function receive() {
    if (!new URLSearchParams(location.search).has('add')) return;
    history.replaceState(null, '', location.pathname + location.hash);
    const from = window.opener;
    if (!from) { openAdder(); return; }
    let got = false;
    addEventListener('message', e => {
      const m = e.data;
      if (got || e.source !== from || !m || m.hp !== 'item') return;
      got = true;
      const text = (v, n) => typeof v === 'string' ? v.slice(0, n) : '';
      openAdder({ name: text(m.name, 120), price: text(m.price, 30), url: /^https:\/\//.test(m.url) ? text(m.url, 600) : '', pics: Array.isArray(m.pics) ? m.pics.filter(b => b instanceof Blob).slice(0, 8) : [] });
    });
    let n = 0;
    const t = setInterval(() => { if (got || ++n > 40) { clearInterval(t); if (!got) openAdder(); return; } from.postMessage('hp-ready', '*'); }, 250);
  }

  return { start, mount, receive, version: () => version, canvas: () => now?.canvas, bookmark };
})();
