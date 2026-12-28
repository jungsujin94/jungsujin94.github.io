// 사진과 크기(가로, 깊이, 높이 cm)로 가구를 입체로 만들어 방과 같은 각도에서 그립니다. 방은 모두 평행 투영이라 그림 한 장을 어디에나 놓을 수 있습니다.
const solid = (() => {
  const MAX = 28;
  const VS = `#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
  const FS = `#version 300 es
precision highp float;
uniform vec2 size, off; uniform float k, only; uniform mat2 inv; uniform vec3 dir, sun; uniform mat2 turn;
uniform int n; uniform vec4 C[${MAX}], H[${MAX}], F[${MAX}], T[${MAX}], S[${MAX}], K[${MAX}];
uniform sampler2D photo; out vec4 o;
// C: 가운데 + 둥근 정도, H: 절반 크기 + 볼록함, F/T: 앞면/윗면에 쓸 사진 칸, S: 옆면에 되풀이할 사진 칸, K: 색 + 되풀이 폭(cm)
float one(vec3 p, int i){
  vec3 q = p - C[i].xyz, h = H[i].xyz; float r = C[i].w, b = H[i].w;
  if (b > 0.) { vec3 u = clamp(q / h, -1., 1.); u *= u; float g = b * ((1.-u.x)*(1.-u.y) + (1.-u.x)*(1.-u.z) + (1.-u.y)*(1.-u.z)); h += vec3(0., g, g); }
  if (r < 0.) { float e = (length(q.xy/h.xy) - 1.)*min(h.x, h.y), f = abs(q.z) - h.z; return length(max(vec2(e, f), 0.)) + min(max(e, f), 0.); }
  vec3 d = abs(q) - h + r; return length(max(d, 0.)) + min(max(d.x, max(d.y, d.z)), 0.) - r;
}
float map(vec3 p){ float d = 1e5; for (int i = 0; i < n; i++) d = min(d, one(p, i)); return d; }
int which(vec3 p){ float d = 1e5; int w = 0; for (int i = 0; i < n; i++) { float e = one(p, i); if (e < d) { d = e; w = i; } } return w; }
float shade(vec3 p, vec3 l, float soft){ float s = 1., t = 1.5; for (int i = 0; i < 36; i++) { float d = map(p + l*t); s = min(s, .5 + .5*d/(soft*t)); if (s < 0. || t > 320.) break; t += clamp(abs(d), 1.2, 16.); } s = max(s, 0.); return s*s*(3. - 2.*s); }
float ao(vec3 p, vec3 m){ float a = 0., w = 1.; for (int i = 1; i < 6; i++) { float h = 3.*float(i); a += (h - map(p + m*h))*w/h; w *= .72; } return clamp(1. - .36*a, 0., 1.); }
vec3 pic(vec2 u, vec3 c){ vec4 t = textureLod(photo, u, 0.); return t.a > .01 ? mix(c, t.rgb/max(t.a, .01), smoothstep(.5, 1., t.a)) : c; }
vec3 patchy(vec2 q, vec4 s, float w, vec3 c){ if (s.z <= s.x) return c; float tall = w*(s.w - s.y)*float(textureSize(photo, 0).y)/((s.z - s.x)*float(textureSize(photo, 0).x)); vec2 m = abs(mod(q/vec2(w, tall), 2.) - 1.); return mix(pic(mix(s.xy, s.zw, m), c), c, .5); }
void main(){
  vec2 s = inv * ((vec2(gl_FragCoord.x, size.y - gl_FragCoord.y))/k - off);
  vec3 d = vec3(dir.xy*turn, dir.z), a = vec3(s*turn, 0.) - d*900., l = normalize(vec3(sun.xy*turn, sun.z));
  float t = 0.; bool hit = false; vec3 p;
  for (int i = 0; i < 150; i++) { p = a + d*t; float e = map(p); if (e < .06) { hit = true; break; } t += e*.85; if (p.z < -1. || t > 1900.) break; }
  if (only > .5) {   // 바닥 그림자
    vec3 g = vec3(s*turn, 0.); float near = 1. - smoothstep(0., 16., map(g + vec3(0, 0, 1.))), dark = 1. - shade(g + vec3(0, 0, .3), l, .16);
    o = vec4(vec3(.09, .045, .02), 1.)*clamp(.5*dark + .45*near*near, 0., .8); return;
  }
  if (!hit) { o = vec4(0.); return; }
  int w = which(p); vec2 e = vec2(.12, 0.);
  vec3 m = normalize(vec3(map(p+e.xyy)-map(p-e.xyy), map(p+e.yxy)-map(p-e.yxy), map(p+e.yyx)-map(p-e.yyx)));
  vec3 q = (p - C[w].xyz)/H[w].xyz*.5 + .5, b = pow(abs(m), vec3(5.)); b /= b.x + b.y + b.z; q = clamp(q, 0.004, .996);
  vec3 c = K[w].rgb, front = patchy(p.xz, S[w], K[w].a, c), top = patchy(p.xy, S[w], K[w].a, c), side = patchy(p.yz, S[w], K[w].a, c);
  if (F[w].z != F[w].x && m.y > 0.) front = pic(mix(F[w].xy, F[w].zw, vec2(q.x, 1. - q.z)), c);
  if (T[w].z != T[w].x) top = mix(top, pic(mix(T[w].xy, T[w].zw, vec2(q.x, q.y)), c), .8);
  vec3 col = side*b.x + front*b.y + top*b.z; col = pow(col, vec3(2.2));
  float lit = max(dot(m, l), 0.)*shade(p + m*.8, l, .1), sky = .5 + .5*m.z, occ = ao(p, m);
  col *= (.62 + .22*sky)*mix(.35, 1., occ)*vec3(1., .965, .92) + .5*lit*vec3(1., .94, .85);
  o = vec4(pow(clamp(col, 0., 1.), vec3(1./2.2)), 1.);
}`;
  let gl, U, dead = false;
  const cv = document.createElement('canvas');
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; });
  function init() {
    if (gl || dead) return gl;
    const g = cv.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true });
    if (!g) { dead = true; return null; }
    const pr = g.createProgram();
    for (const [t, s] of [[g.VERTEX_SHADER, VS], [g.FRAGMENT_SHADER, FS]]) { const x = g.createShader(t); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) console.warn(g.getShaderInfoLog(x)); g.attachShader(pr, x); }
    g.linkProgram(pr);
    if (!g.getProgramParameter(pr, g.LINK_STATUS)) { console.warn(g.getProgramInfoLog(pr)); if (!g.isContextLost()) dead = true; return null; }
    g.useProgram(pr); g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW);
    const at = g.getAttribLocation(pr, 'p'); g.enableVertexAttribArray(at); g.vertexAttribPointer(at, 2, g.FLOAT, false, 0, 0);
    g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    for (const [a, b] of [[g.TEXTURE_MIN_FILTER, g.LINEAR], [g.TEXTURE_MAG_FILTER, g.LINEAR], [g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, a, b);
    U = n => g.getUniformLocation(pr, n);
    return gl = g;
  }

  /* ---------- 모양 ---------- */
  // 앞에서 봤을 때 x 는 오른쪽, y 는 앞쪽(+), z 는 위쪽. 가운데 바닥이 (0,0,0)
  const SHAPES = {
    sofa:  { name: '소파', size: [220, 95, 78], opt: { arm: .085, armTop: .43, back: .46, seat: .61, seats: 3, leg: 2 } },
    bed:   { name: '침대', size: [150, 205, 95], opt: { a: [.5, .6], b: [.5, .12], leg: 0 } },
    chair: { name: '의자', size: [50, 55, 80], opt: { a: [.5, .3], b: [.2, .85], arms: 0 } },
    table: { name: '테이블·책상', size: [140, 70, 74], opt: { a: [.5, .15], b: [.1, .7], round: 0 } },
    cabinet: { name: '수납장·네모 가구', size: [100, 40, 100], opt: { leg: 0 } }
  };
  function average(tex, x, y, s = .04) {
    const c = document.createElement('canvas'); c.width = c.height = 8;
    const g = c.getContext('2d', { willReadFrequently: true }), W = tex.width, H = tex.height;
    g.drawImage(tex, (x - s) * W, (y - s) * H, 2 * s * W, 2 * s * H, 0, 0, 8, 8);
    const d = g.getImageData(0, 0, 8, 8).data; let r = [0, 0, 0], n = 0;
    for (let i = 0; i < 256; i += 4) if (d[i + 3] > 200) { n++; for (let k = 0; k < 3; k++) r[k] += d[i + k]; }
    return n ? r.map(v => v / n / 255) : null;
  }
  function parts(it) {
    const { w: W, d: D, h: H, tex } = it, o = { ...SHAPES[it.shape].opt, ...it.opt }, out = [];
    // 상자 하나: [왼, 오른], [뒤, 앞], [아래, 위]
    const add = (x, y, z, m = {}) => out.push({ c: [(x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2], h: [x, y, z].map(v => Math.max(.4, (v[1] - v[0]) / 2)), r: m.r ?? 1.5, puff: m.puff || 0, ...m });
    const stuff = ([x, y], cm, s = .05) => { const c = average(tex, x, y, s) || average(tex, .5, .5, .2) || [.7, .66, .6]; const r = s * Math.min(1, tex.height / tex.width); return { s: [x - r, y - s, x + r, y + s], col: c, cm }; };
    const legs = (mat, t, top, inset = 3) => { for (const x of [-1, 1]) for (const y of [-1, 1]) { const cx = x * (W / 2 - inset - t / 2), cy = y * (D / 2 - inset - t / 2); add([cx - t / 2, cx + t / 2], [cy - t / 2, cy + t / 2], [0, top], { ...mat, r: t * .3 }); } };
    if (it.shape === 'sofa') {
      const n = Math.max(1, Math.min(6, Math.round(o.seats))), leg = Math.min(o.leg, H * .3), up = v => Math.min(H - 6, leg + (1 - v) * H * 1.18), sh = Math.max(leg + 10, up(o.seat)), ah = Math.max(sh * .6, up(o.armTop));
      const aw = o.arm * W, L = -W / 2 + aw, iw = W - 2 * aw, bt = Math.max(14, Math.min(28, D * .23)), rear = -D / 2;
      const mid = [o.arm + (1 - 2 * o.arm) * .06, o.seat + .06, o.arm + (1 - 2 * o.arm) * .27, .95], skin = { col: average(tex, .5, (1 + o.seat) / 2, .08) || [.5, .4, .3], s: mid, cm: Math.max(20, (mid[2] - mid[0]) * W) };
      if (leg > 3) legs({ col: [.12, .1, .09], cm: 1 }, 4, leg + 1, 5);
      add([L - .5, L + iw + .5], [rear, rear + 9], [leg, H - 5], { ...skin, r: 3.5 });
      for (let i = 0; i < n; i++) {
        const x = [L + iw * i / n, L + iw * (i + 1) / n], u = [o.arm + (1 - 2 * o.arm) * i / n, o.arm + (1 - 2 * o.arm) * (i + 1) / n], g = .004;
        add([x[0] + .3, x[1] - .3], [rear + 7, D / 2 - 1.5], [leg, sh], { ...skin, r: 5, puff: 1, f: [u[0] + g, o.seat + .015, u[1] - g, .985], t: [u[0] + g, Math.min(o.back + .02, o.seat - .04), u[1] - g, o.seat - .005] });
        add([x[0] + .4, x[1] - .4], [rear + 6, rear + 6 + bt], [sh - 4, H], { ...skin, r: 6.5, puff: 1.3, f: [u[0] + (i ? g : .045), .045, u[1] - (i < n - 1 ? g : .045), o.back - .01] });
      }
      if (aw > 3) for (const e of [0, 1]) { const x = e ? [W / 2 - aw, W / 2] : [-W / 2, L]; add(x, [rear, D / 2], [leg, ah], { ...skin, r: Math.min(4, aw * .3), puff: .5, f: e ? [1 - o.arm + .006, o.armTop + .03, .99, .975] : [.012, o.armTop + .03, o.arm - .006, .975] }); }
    } else if (it.shape === 'bed') {
      const cloth = stuff(o.a, 40), wood = stuff(o.b, 45), pale = { col: cloth.col.map(v => .45 + v * .55), cm: 1 }, leg = Math.min(o.leg, 25), fr = Math.min(H * .4, 26) + leg, mh = Math.min(H - 4, fr + 20);
      if (leg > 2) legs({ col: wood.col, cm: 1 }, 5, leg + 1, 4);
      add([-W / 2, W / 2], [-D / 2, -D / 2 + 7], [leg, H], { ...wood, r: 2.5 });
      add([-W / 2, W / 2], [-D / 2 + 5, D / 2], [leg, fr], { ...wood, r: 2 });
      add([-W / 2 + 3, W / 2 - 3], [-D / 2 + 7, D / 2 - 3], [fr - 3, mh], { ...pale, r: 6 });
      add([-W / 2 - 1, W / 2 + 1], [-D / 2 + 62, D / 2 + 1], [fr - 8, mh + 4], { ...cloth, r: 6, puff: 1.5 });
      const p = W >= 120 ? 2 : 1, pw = Math.min(68, (W - 14) / p);
      for (let i = 0; i < p; i++) { const x = (i - (p - 1) / 2) * (pw + 3); add([x - pw / 2, x + pw / 2], [-D / 2 + 9, -D / 2 + 52], [mh - 2, mh + 11], { ...pale, r: 6, puff: 2 }); }
    } else if (it.shape === 'chair') {
      const seat = stuff(o.a, 25), leg = stuff(o.b, 12, .025), sh = Math.min(46, H * .58), t = Math.max(2.4, W * .06);
      legs({ col: leg.col, cm: 1 }, t, sh - 3, 1.5);
      add([-W / 2, W / 2], [-D / 2, D / 2], [sh - 6, sh], { ...seat, r: 2.8, puff: .7 });
      if (H > sh + 8) { add([-W / 2 + 1, W / 2 - 1], [-D / 2, -D / 2 + 5], [sh + (H - sh) * .22, H], { ...seat, r: 2.4, puff: .5 }); for (const x of [-1, 1]) add([x * (W / 2 - 2 - t / 2) - t / 2, x * (W / 2 - 2 - t / 2) + t / 2], [-D / 2 + 1, -D / 2 + 1 + t], [sh - 3, H - 5], { col: leg.col, cm: 1, r: t * .3 }); }
      if (o.arms) for (const x of [-1, 1]) { const c = x * (W / 2 - t / 2); add([c - t / 2, c + t / 2], [-D / 2, D / 2 - 5], [sh + 18, sh + 21], { col: leg.col, cm: 1, r: 1.2 }); add([c - t / 2, c + t / 2], [D / 2 - 5 - t, D / 2 - 5], [sh - 3, sh + 20], { col: leg.col, cm: 1, r: t * .3 }); }
    } else if (it.shape === 'table') {
      const top = stuff(o.a, 40), leg = stuff(o.b, 15, .025), t = Math.max(2.5, Math.min(6, Math.min(W, D) * .07));
      add([-W / 2, W / 2], [-D / 2, D / 2], [H - 3.5, H], { ...top, r: .9, disc: o.round ? 1 : 0 });
      legs({ col: leg.col, cm: 1 }, t, H - 3, o.round ? Math.min(W, D) * .17 : 2.5);
    } else {
      const leg = Math.min(o.leg || 0, H * .4), c = it.tone ? it.tone.map(v => v / 255) : average(tex, .5, .03, .03) || [.7, .66, .6];
      if (leg > 2) legs({ col: c.map(v => v * .55), cm: 1 }, 4, leg + 1, 3);
      add([-W / 2, W / 2], [-D / 2, D / 2], [leg, H], { col: c, cm: 1, r: .8, f: [0, 0, 1, 1] });
    }
    return out.slice(0, MAX);
  }

  // 방 하나의 그림 좌표 정보(spec)로 가구 그림과 그림자를 만듭니다. 기준점은 가구 바닥의 가운데
  const TURN = [[1, 0, 0, 1], [0, -1, 1, 0], [-1, 0, 0, -1], [0, 1, -1, 0]];   // 가구 (x, y) → 방 (x, y), 열 우선
  const kept = new WeakMap();
  function sprite(it, spec) {
    const [W, D, Hh] = spec.cm, vx = [(spec.R[0] - spec.B[0]) / W, (spec.R[1] - spec.B[1]) / W], vy = [(spec.L[0] - spec.B[0]) / D, (spec.L[1] - spec.B[1]) / D], vz = spec.up[0] / Hh;
    const rot = turnOf(it), key = JSON.stringify([it.shape, it.w, it.d, it.h, rot, it.opt, vx, vy, vz]), had = kept.get(it);
    if (had?.key === key && had.tex === it.tex) return had;
    const g = init();
    if (!g) return null;
    const list = parts(it), odd = rot % 2, ex = (odd ? it.d : it.w) / 2 + 4, ey = (odd ? it.w : it.d) / 2 + 4, pad = 46, SS = 2;
    const xs = [], ys = [];
    for (const x of [-ex - pad, ex + pad]) for (const y of [-ey - pad, ey + pad]) { xs.push(vx[0] * x + vy[0] * y); ys.push(vx[1] * x + vy[1] * y); }
    for (const x of [-ex, ex]) for (const y of [-ey, ey]) ys.push(vx[1] * x + vy[1] * y - vz * (it.h + 8));
    const l = Math.floor(Math.min(...xs)), t = Math.floor(Math.min(...ys)), w = Math.ceil(Math.max(...xs)) - l, h = Math.ceil(Math.max(...ys)) - t;
    const k = Math.min(SS, 3000 / Math.max(w, h));
    cv.width = Math.ceil(w * k); cv.height = Math.ceil(h * k); g.viewport(0, 0, cv.width, cv.height);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, it.tex);
    const det = vx[0] * vy[1] - vy[0] * vx[1];
    const c = (vx[1] + vy[1]) / vz, len = Math.hypot(1, 1, c);
    g.uniform2f(U('size'), cv.width, cv.height); g.uniform1f(U('k'), k); g.uniform2f(U('off'), -l, -t);
    g.uniformMatrix2fv(U('inv'), false, [vy[1] / det, -vx[1] / det, -vy[0] / det, vx[0] / det]);
    g.uniform3f(U('dir'), -1 / len, -1 / len, -c / len); g.uniform3f(U('sun'), .42, .5, .85); g.uniformMatrix2fv(U('turn'), false, TURN[rot]);
    const put = (name, fn) => g.uniform4fv(U(name), new Float32Array(list.flatMap(fn)));
    g.uniform1i(U('n'), list.length);
    put('C', p => [...p.c, p.disc ? -1 : Math.min(p.r, ...p.h)]); put('H', p => [...p.h, p.puff]); put('F', p => p.f || [0, 0, 0, 0]); put('T', p => p.t || [0, 0, 0, 0]); put('S', p => p.s || [0, 0, 0, 0]); put('K', p => [...p.col, p.cm || 1]);
    const shot = only => { g.uniform1f(U('only'), only); g.drawArrays(g.TRIANGLES, 0, 3); const o = document.createElement('canvas'); o.width = w; o.height = h; const q = o.getContext('2d'); q.imageSmoothingQuality = 'high'; q.drawImage(cv, 0, 0, w, h); return o; };
    const made = { key, tex: it.tex, x: l, y: t, shadow: shot(1), body: shot(0) };
    if (g.isContextLost()) return null;
    kept.set(it, made);
    return made;
  }
  const turnOf = it => ((it.rot ?? (it.side === 'L' ? 1 : 0)) % 4 + 4) % 4;
  return { SHAPES, sprite, turnOf, ok: () => !!init() };
})();
