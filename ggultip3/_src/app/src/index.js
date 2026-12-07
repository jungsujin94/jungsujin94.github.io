// Instagram auto-DM: Cloudflare Worker (hachizip template)
// Receives Instagram comment webhooks, sends a private-reply DM per the rules
// you set on the settings page, and serves the password-protected settings API.

import PAGE from "./page.html";

const enc = new TextEncoder();

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });

    try {
      if (url.pathname.startsWith("/webhook")) {
        // The address itself is the key: only Meta is given the full callback URL.
        const want = env.WEBHOOK_KEY ? "/webhook/" + env.WEBHOOK_KEY : "/webhook";
        if (!safeEqual(url.pathname, want)) return new Response("Not found", { status: 404 });
        if (req.method === "GET") return verifyWebhook(url, env);
        if (req.method === "POST") return receiveWebhook(req, env, ctx);
      }
      if (url.pathname.startsWith("/api/")) {
        const res = await api(req, url, env);
        for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
        return res;
      }
      // The settings page itself (same origin as the API, so no CORS or extra hosting needed).
      if (url.pathname === "/" && req.method === "GET") {
        return new Response(PAGE.replaceAll("__IG_USERNAME__", esc(env.IG_USERNAME || "")), {
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "X-Frame-Options": "DENY",
            "X-Robots-Tag": "noindex, nofollow",
            "Referrer-Policy": "no-referrer",
            "Cache-Control": "no-cache",
          },
        });
      }
      // Public privacy notice. Meta asks for one when the app is switched to Live.
      if (url.pathname === "/privacy" && req.method === "GET") {
        return new Response(privacyPage(env), { headers: { "Content-Type": "text/html; charset=utf-8" } });
      }
      return new Response("Not found", { status: 404 });
    } catch (err) {
      console.error(err);
      return json({ error: "Server error" }, 500, cors);
    }
  },

  // Daily: refresh the token only for the older Instagram-Login token type.
  // Unified Login system-user tokens don't use this refresh endpoint.
  async scheduled(_event, env) {
    if (env.TOKEN_TYPE === "instagram_login") await refreshToken(env);
  },
};

/* ---------------- Webhook ---------------- */

function verifyWebhook(url, env) {
  const ok =
    url.searchParams.get("hub.mode") === "subscribe" &&
    url.searchParams.get("hub.verify_token") === env.VERIFY_TOKEN;
  return ok
    ? new Response(url.searchParams.get("hub.challenge"))
    : new Response("Forbidden", { status: 403 });
}

async function receiveWebhook(req, env, ctx) {
  const raw = await req.text();
  // Optional extra check, used only when an App secret was saved.
  const secret = (env.IG_APP_SECRET || "").trim();
  if (secret) {
    const sig = req.headers.get("x-hub-signature-256") || "";
    const expected = "sha256=" + toHex(await hmac(secret, raw));
    if (!safeEqual(sig, expected)) {
      // Shown in the activity list so a wrong App secret does not fail silently.
      ctx.waitUntil(log(env, { type: "error", detail: "Meta's signature didn't match. Re-save the App secret." }));
      return new Response("Bad signature", { status: 401 });
    }
  }

  const body = JSON.parse(raw);
  // Answer Meta right away; do the work in the background.
  ctx.waitUntil(handleEvents(body, env));
  return new Response("EVENT_RECEIVED");
}

async function handleEvents(body, env) {
  const rules = await getRules(env);
  for (const entry of body.entry || []) {
    // DM events: someone tapped the "팔로우했어요" button.
    for (const ev of entry.messaging || []) {
      try {
        await handleMessaging(ev, entry.id, rules, env);
      } catch (err) {
        await log(env, { type: "error", detail: "Follow check: " + String(err.message || err) });
      }
    }
    for (const change of entry.changes || []) {
      if (change.field !== "comments") continue;
      try {
        await handleComment(change.value, entry.id, rules, env, entry.time);
      } catch (err) {
        const v = change.value || {};
        await log(env, {
          type: "error", user: v.from?.username, mediaId: v.media?.id, text: v.text,
          detail: String(err.message || err),
        });
      }
    }
  }
}

async function handleComment(c, ownerId, rules, env, time) {
  const commentId = c.id;
  const from = c.from || {};
  const mediaId = c.media && c.media.id;
  if (!commentId || !mediaId) return;
  if (from.id === ownerId || from.username === env.IG_USERNAME) return; // our own comments

  const rule = rules.find((r) => r.mediaId === mediaId && r.enabled);
  if (!rule) return;
  // Never DM comments written before this auto-DM was set up.
  const at = time ? (time > 1e12 ? time : time * 1000) : Date.now();
  if (rule.createdAt && at < rule.createdAt) return;

  const text = c.text || "";
  if (!matchesKeywords(text, rule.keywords)) {
    await log(env, { type: "skipped", reason: "no keyword", user: from.username, mediaId, text });
    return;
  }

  // Each comment only once, and each person only once per reel.
  if (await env.KV.get(`done:${commentId}`)) return;
  const personKey = `sent:${mediaId}:${from.id}`;
  if (from.id && (await env.KV.get(personKey))) {
    await log(env, { type: "skipped", reason: "already sent to this person", user: from.username, mediaId, text });
    return;
  }
  await env.KV.put(`done:${commentId}`, "1", { expirationTtl: 60 * 60 * 24 * 30 });

  const token = await getToken(env);
  const igId = await getIgUserId(env, token);

  const recipient = { comment_id: commentId };
  const dm = rule.requireFollow
    ? await sendFollowAsk(env, token, igId, recipient, rule.followPrompt || DEFAULT_FOLLOW_PROMPT, mediaId)
    : await graph(env, `${igId}/messages`, token, {
        method: "POST",
        body: { recipient, message: { text: rule.message } },
      });
  if (dm.error) {
    await log(env, { type: "error", user: from.username, mediaId, text, detail: dm.error.message });
    return;
  }
  // In follow mode the link is only sent (and the person marked) once they pass the follow check.
  if (from.id && !rule.requireFollow) await env.KV.put(personKey, "1", { expirationTtl: 60 * 60 * 24 * 365 });

  let replied = false;
  if (rule.publicReply && rule.publicReply.trim()) {
    const r = await graph(env, `${commentId}/replies?message=${encodeURIComponent(rule.publicReply.trim())}`, token, {
      method: "POST",
    });
    replied = !r.error;
  }
  await log(env, { type: rule.requireFollow ? "asked" : "sent", user: from.username, mediaId, text, replied });
}

/* ---------------- Follow check ---------------- */

const DEFAULT_FOLLOW_PROMPT = "댓글 감사해요! 🙌\n팔로우하신 뒤 아래 '팔로우했어요' 버튼을 눌러주시면 바로 링크 보내드릴게요.\n(이미 팔로우 중이면 바로 눌러주세요)";
const NOT_FOLLOWING_MSG = "아직 팔로우가 확인되지 않았어요 🥲\n팔로우하신 뒤 아래 버튼을 다시 눌러주세요!";
const FOLLOW_BUTTON = "팔로우했어요 ✓";
const PAYLOAD_PREFIX = "follow_check:";

// A DM with a "팔로우했어요" button. Falls back to a quick-reply chip if the button template is refused.
async function sendFollowAsk(env, token, igId, recipient, text, mediaId) {
  const payload = PAYLOAD_PREFIX + mediaId;
  const user = (env.IG_USERNAME || "").replace(/[^a-zA-Z0-9._]/g, "");
  const buttons = [];
  if (user) buttons.push({ type: "web_url", url: `https://www.instagram.com/${user}/`, title: "프로필 보기" });
  buttons.push({ type: "postback", title: FOLLOW_BUTTON, payload });
  const send = (message) => graph(env, `${igId}/messages`, token, { method: "POST", body: { recipient, message } });

  const r = await send({
    attachment: { type: "template", payload: { template_type: "button", text: text.slice(0, 640), buttons } },
  });
  if (!r.error) return r;
  return send({ text: text.slice(0, 1000), quick_replies: [{ content_type: "text", title: FOLLOW_BUTTON, payload }] });
}

async function handleMessaging(ev, ownerId, rules, env) {
  if (ev.message?.is_echo) return;
  const senderId = ev.sender?.id;
  if (!senderId || senderId === ownerId) return;
  const payload = ev.postback?.payload || ev.message?.quick_reply?.payload || "";
  if (!payload.startsWith(PAYLOAD_PREFIX)) return;
  const mediaId = payload.slice(PAYLOAD_PREFIX.length);

  const rule = rules.find((r) => r.mediaId === mediaId && r.enabled);
  if (!rule) return;

  const token = await getToken(env);
  const igId = await getIgUserId(env, token);
  const profile = await graph(env, `${senderId}?fields=username,is_user_follow_business`, token);
  if (profile.error) {
    await log(env, { type: "error", mediaId, detail: "Couldn't check follow: " + profile.error.message });
    return;
  }
  const user = profile.username;

  if (!profile.is_user_follow_business) {
    await sendFollowAsk(env, token, igId, { id: senderId }, NOT_FOLLOWING_MSG, mediaId);
    await log(env, { type: "skipped", reason: "not following yet", user, mediaId });
    return;
  }

  // Tapping the button again after getting the link just re-sends it (they may have lost it).
  const dm = await graph(env, `${igId}/messages`, token, {
    method: "POST",
    body: { recipient: { id: senderId }, message: { text: rule.message } },
  });
  if (dm.error) {
    await log(env, { type: "error", user, mediaId, detail: dm.error.message });
    return;
  }
  const personKey = `sent:${mediaId}:${senderId}`;
  const again = !!(await env.KV.get(personKey));
  await env.KV.put(personKey, "1", { expirationTtl: 60 * 60 * 24 * 365 });
  await log(env, { type: "sent", user, mediaId, reason: again ? "re-sent after follow check" : "follow confirmed" });
}

function matchesKeywords(text, keywords) {
  const list = (keywords || []).map((k) => norm(k)).filter(Boolean);
  if (!list.length) return true; // no keywords = any comment
  const t = norm(text);
  return list.some((k) => t.includes(k));
}
const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, "");

/* ---------------- Settings API ---------------- */

async function api(req, url, env) {
  const path = url.pathname.slice(4); // strip "/api"

  if (path === "/login" && req.method === "POST") return login(req, env);

  if (!(await checkSession(req, env))) return json({ error: "Not logged in" }, 401);

  if (path === "/rules" && req.method === "GET") return json(await getRules(env));
  if (path === "/rules" && req.method === "PUT") {
    const rules = sanitizeRules(await req.json());
    await env.KV.put("rules", JSON.stringify(rules));
    return json(rules);
  }
  if (path === "/media" && req.method === "GET") {
    const token = await getToken(env);
    const igId = await getIgUserId(env, token);
    const fields = "id,caption,media_type,media_product_type,permalink,thumbnail_url,media_url,timestamp";
    const after = url.searchParams.get("after");
    const r = await graph(env, `${igId}/media?fields=${fields}&limit=24${after ? `&after=${encodeURIComponent(after)}` : ""}`, token);
    if (r.error) return json({ error: r.error.message }, 502);
    return json({ items: r.data || [], next: r.paging?.cursors?.after && r.paging?.next ? r.paging.cursors.after : null });
  }
  if (path === "/status" && req.method === "GET") {
    try {
      const token = await getToken(env);
      const account = await getIgAccount(env, token);
      // Make sure the account sends us comment + button-tap webhooks (safe to repeat).
      let subscribed = (await env.KV.get("subscribed")) === SUB_FIELDS;
      if (!subscribed) {
        const s = await graph(env, `${account.id}/subscribed_apps?subscribed_fields=${SUB_FIELDS}`, token, { method: "POST" });
        subscribed = !!s.success;
        if (subscribed) await env.KV.put("subscribed", SUB_FIELDS);
        else await log(env, { type: "error", detail: "Webhook subscribe failed: " + (s.error?.message || "unknown") });
      }
      return json({ connected: true, username: account.username, subscribed });
    } catch (err) {
      return json({ connected: false, username: null, error: String(err.message || err) });
    }
  }
  if (path === "/log" && req.method === "GET") {
    return json(JSON.parse((await env.KV.get("log")) || "[]"));
  }
  return json({ error: "Not found" }, 404);
}

const SUB_FIELDS = "comments,messages,messaging_postbacks";

function sanitizeRules(input) {
  if (!Array.isArray(input)) return [];
  return input.slice(0, 200).map((r) => ({
    mediaId: String(r.mediaId || ""),
    permalink: String(r.permalink || ""),
    caption: String(r.caption || "").slice(0, 200),
    keywords: (Array.isArray(r.keywords) ? r.keywords : []).map((k) => String(k).trim()).filter(Boolean).slice(0, 20),
    message: String(r.message || "").slice(0, 1000),
    publicReply: String(r.publicReply || "").slice(0, 300),
    requireFollow: !!r.requireFollow,
    followPrompt: String(r.followPrompt || "").slice(0, 600),
    enabled: !!r.enabled,
    createdAt: Number(r.createdAt) > 0 ? Number(r.createdAt) : Date.now(),
  })).filter((r) => r.mediaId && r.message);
}

/* ---------------- Login / sessions ---------------- */

const SESSION_DAYS = 30;

async function login(req, env) {
  const ip = req.headers.get("cf-connecting-ip") || "unknown";
  const key = `login:${ip}`;
  const tries = parseInt((await env.KV.get(key)) || "0", 10);
  if (tries >= 10) return json({ error: "Too many attempts. Try again in 15 minutes." }, 429);

  const { password } = await req.json().catch(() => ({}));
  const ok = typeof password === "string" &&
    safeEqual(toHex(await hmac("pw", password)), toHex(await hmac("pw", env.ADMIN_PASSWORD)));
  if (!ok) {
    await env.KV.put(key, String(tries + 1), { expirationTtl: 15 * 60 });
    return json({ error: "Wrong password" }, 401);
  }
  const payload = b64url(JSON.stringify({ exp: Date.now() + SESSION_DAYS * 864e5 }));
  const sig = b64url(await hmac(sessionKey(env), payload));
  return json({ token: `${payload}.${sig}` });
}

async function checkSession(req, env) {
  const auth = req.headers.get("authorization") || "";
  const [payload, sig] = auth.replace(/^Bearer\s+/i, "").split(".");
  if (!payload || !sig) return false;
  if (!safeEqual(sig, b64url(await hmac(sessionKey(env), payload)))) return false;
  try {
    return JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/"))).exp > Date.now();
  } catch {
    return false;
  }
}
// Changing the settings key logs out every session.
const sessionKey = (env) => `${env.ADMIN_PASSWORD}:${env.WEBHOOK_KEY || env.IG_APP_SECRET || ""}`;

/* ---------------- Instagram token ---------------- */

async function getToken(env) {
  const stored = JSON.parse((await env.KV.get("token")) || "null");
  if (stored?.token) return stored.token;
  await env.KV.put("token", JSON.stringify({ token: env.IG_TOKEN, refreshedAt: new Date().toISOString() }));
  return env.IG_TOKEN;
}

async function refreshToken(env) {
  const token = await getToken(env);
  const r = await fetch(
    `https://graph.instagram.com/refresh_access_token?grant_type=ig_refresh_token&access_token=${encodeURIComponent(token)}`
  ).then((res) => res.json());
  if (r.access_token) {
    await env.KV.put("token", JSON.stringify({ token: r.access_token, refreshedAt: new Date().toISOString() }));
  } else {
    await log(env, { type: "error", detail: "Token refresh failed: " + (r.error?.message || "unknown") });
  }
}

// The Instagram professional account this token manages (Unified Login: a system user token).
async function getIgAccount(env, token) {
  const cached = JSON.parse((await env.KV.get("ig_account")) || "null");
  if (cached?.id) return cached;
  const r = await graph(env, "me/assigned_instagram_accounts?fields=id,username", token);
  if (r.error) throw new Error(r.error.message);
  const list = r.data || [];
  const account = list.find((a) => a.username === env.IG_USERNAME) || list[0];
  if (!account) throw new Error("No Instagram account is connected to this token");
  await env.KV.put("ig_account", JSON.stringify(account));
  return account;
}
async function getIgUserId(env, token) {
  return (await getIgAccount(env, token)).id;
}

async function graph(env, path, token, { method = "GET", body } = {}) {
  const v = env.GRAPH_VERSION || "v27.0";
  const host = env.GRAPH_HOST || "graph.facebook.com";
  const res = await fetch(`https://${host}/${v}/${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return res.json().catch(() => ({ error: { message: `HTTP ${res.status}` } }));
}

/* ---------------- Activity log ---------------- */

async function log(env, item) {
  const list = JSON.parse((await env.KV.get("log")) || "[]");
  list.unshift({ at: new Date().toISOString(), ...item, text: item.text ? String(item.text).slice(0, 200) : undefined });
  await env.KV.put("log", JSON.stringify(list.slice(0, 100)));
}

async function getRules(env) {
  return JSON.parse((await env.KV.get("rules")) || "[]");
}

/* ---------------- Helpers ---------------- */

function corsHeaders(req, env) {
  const origin = req.headers.get("origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  return allowed.includes(origin)
    ? {
        "Access-Control-Allow-Origin": origin,
        "Access-Control-Allow-Methods": "GET, PUT, POST, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
        Vary: "Origin",
      }
    : {};
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

function privacyPage(env) {
  const u = esc(env.IG_USERNAME || "");
  return `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Privacy Policy</title><style>body{font-family:system-ui,sans-serif;max-width:640px;margin:40px auto;padding:0 16px;line-height:1.7;color:#1a1410}h1{font-size:22px}h2{font-size:16px;margin-top:28px}</style></head><body>
<h1>개인정보 처리방침 · Privacy Policy</h1>
<p>이 앱은 인스타그램 계정 @${u} 의 소유자가 자신의 계정에서만 사용하는 댓글 자동 답장 도구입니다.</p>
<h2>수집하는 정보</h2>
<p>@${u} 의 게시물에 댓글을 남기면, 인스타그램이 전달하는 댓글 내용, 댓글 ID, 작성자의 사용자 이름과 계정 ID를 받습니다. 팔로우 확인 버튼을 누르면, 그 계정이 @${u} 를 팔로우하는지 여부를 인스타그램에서 확인합니다. 그 외의 정보는 수집하지 않습니다.</p>
<h2>이용 목적과 보관</h2>
<p>댓글에 대한 DM 답장을 한 번 보내고, 같은 분께 중복으로 보내지 않기 위해서만 사용합니다. 최근 처리 기록 100건과 중복 방지 기록(최대 1년)만 보관하며, 제3자에게 제공하거나 판매하지 않습니다.</p>
<h2>삭제 요청</h2>
<p>기록 삭제를 원하면 인스타그램에서 @${u} 에게 DM으로 요청해 주세요.</p>
<h2>English</h2>
<p>This app is used only by the owner of the Instagram account @${u}, on that account. When you comment on a post by @${u}, the app receives the comment text, comment ID, and your username and account ID from Instagram. If you tap the follow-check button, it asks Instagram whether you follow @${u}. It uses them only to send one direct-message reply and to avoid sending duplicates. It keeps the last 100 activity records and de-duplication records for up to one year, and never shares or sells them. To request deletion, send a DM to @${u} on Instagram.</p>
</body></html>`;
}

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", ...headers },
  });
}

async function hmac(secret, data) {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

const toHex = (buf) => [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");

function b64url(input) {
  const bytes = typeof input === "string" ? enc.encode(input) : input;
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
