#!/usr/bin/env node
// Instagram auto-DM: setup helper (hachizip template).
//   node setup.mjs check                  prints FINGERPRINT of the three template files
//   node setup.mjs run --username NAME    Cloudflare login, storage, a local form for the two keys, deploy
// Safe to run again: storage, the verify token and earlier keys are kept.

import { spawnSync, spawn } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { fileURLToPath } from "node:url";
import http from "node:http";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const at = (p) => ROOT + p;
const FILES = ["setup.mjs", "src/index.js", "src/page.html"];
const PORT = 8766;
const isWin = process.platform === "win32";

/* ---------------- check ---------------- */

function fingerprint() {
  const h = createHash("sha1");
  const parts = [];
  for (const f of FILES) {
    if (!existsSync(at(f))) { parts.push(f + " MISSING"); continue; }
    const body = readFileSync(at(f), "utf8").replace(/^﻿/, "").split(/\r?\n/).map((l) => l.trimEnd()).join("\n").trim();
    h.update(f + "\n" + body + "\n");
    parts.push(f + " " + createHash("sha1").update(body).digest("hex").slice(0, 8));
  }
  return { all: h.digest("hex").slice(0, 12), parts };
}

/* ---------------- helpers ---------------- */

function say(line) { process.stdout.write(line + "\n"); }
function fail(msg) { say("FAILED " + msg); process.exit(1); }

function run(cmd, args, { input, quiet } = {}) {
  const r = spawnSync(isWin ? cmd + ".cmd" : cmd, args, {
    cwd: ROOT, input, encoding: "utf8", shell: isWin,
    stdio: quiet || input !== undefined ? ["pipe", "pipe", "pipe"] : "inherit",
  });
  return { ok: r.status === 0, out: (r.stdout || "") + (r.stderr || "") };
}
const wrangler = (args, opts) => run("npx", ["wrangler", ...args], opts);

function openBrowser(url) {
  const c = isWin ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
  try { spawn(c[0], c[1], { stdio: "ignore", detached: true }).unref(); } catch {}
}

const PACKAGE = {
  name: "auto-dm", private: true, type: "module",
  scripts: { setup: "node setup.mjs run", deploy: "wrangler deploy" },
  devDependencies: { wrangler: "^4.0.0" },
};

const tomlFor = (name, username, kvId) => `name = "${name}"
main = "src/index.js"
compatibility_date = "2026-11-01"

[vars]
IG_USERNAME = "${username}"
GRAPH_VERSION = "v27.0"
GRAPH_HOST = "graph.facebook.com"

[[kv_namespaces]]
binding = "KV"
id = "${kvId}"

# The settings page (src/page.html) is bundled into the worker as text.
[[rules]]
type = "Text"
globs = ["**/*.html"]
fallthrough = true
`;

/* ---------------- the local form ---------------- */

const FORM = `<!DOCTYPE html><html lang="ko"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>자동 DM 설정</title>
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','Apple SD Gothic Neo','Malgun Gothic',sans-serif;font-size:15px;line-height:24px;color:#1A1410;background:#F7EEE4;word-break:keep-all;padding:32px 16px}
main{max-width:520px;margin:0 auto;background:rgba(255,255,255,.8);border:1px solid #fff;border-radius:28px;padding:30px 26px;box-shadow:0 22px 44px -22px rgba(60,35,15,.3)}
h1{font-size:26px;line-height:34px;letter-spacing:-.03em;margin-bottom:6px}
p{color:#6E6158}
label{display:block;font-weight:700;margin:22px 0 4px}
.hint{font-size:13px;line-height:20px;color:#6E6158;margin-bottom:8px}
input{width:100%;font:inherit;border:1px solid #E7D9CB;border-radius:14px;padding:12px 14px;background:#fff}
input:focus{outline:none;border-color:#C98A55;box-shadow:0 0 0 4px rgba(201,138,85,.18)}
button{font:inherit;font-weight:700;color:#fff;border:0;border-radius:999px;padding:13px 22px;cursor:pointer;background:linear-gradient(180deg,#C98A55,#9E5F2C)}
button:disabled{opacity:.5;cursor:default}
#go{width:100%;margin-top:26px}
.err{color:#C4372B;font-size:14px;margin-top:12px;min-height:22px;white-space:pre-wrap}
.row{display:flex;gap:8px;align-items:center;margin-top:6px}
.row code{flex:1;min-width:0;overflow-wrap:anywhere;font-family:ui-monospace,Consolas,monospace;font-size:13px;line-height:20px;background:#fff;border:1px solid #E7D9CB;border-radius:12px;padding:9px 12px}
.row button{padding:8px 14px;font-size:13px;flex:none}
.row a{flex:1}.row a button{width:100%;padding:12px}
[hidden]{display:none}
</style></head><body><main>
<form id="f">
  <h1>자동 DM 설정 💌</h1>
  <p>두 가지만 붙여넣으면 돼요. 입력한 값은 내 Cloudflare 계정에만 저장돼요.</p>
  <label for="s">1. 앱 시크릿 코드</label>
  <div class="hint">Meta 앱 → 앱 설정 → 기본 설정 → 앱 시크릿 코드 → 표시</div>
  <input id="s" type="password" autocomplete="off" placeholder="__KEEP__">
  <label for="t">2. 액세스 토큰</label>
  <div class="hint">Meta 앱 → Instagram API 설정(통합 로그인) → 2번 액세스 토큰 생성 → 토큰 생성. EAA로 시작해요.</div>
  <input id="t" type="password" autocomplete="off" placeholder="__KEEP__">
  <button id="go" type="submit">저장하고 배포하기</button>
  <div class="err" id="e"></div>
</form>
<div id="done" hidden>
  <h1>완료됐어요 ✅</h1>
  <p>아래 버튼으로 내 설정 페이지를 열고, Claude 대화로 돌아가서 "다 했어"라고 말해 주세요.</p>
  <label>내 설정 페이지 (나만 아는 링크)</label>
  <div class="hint">이 링크를 아는 사람은 내 자동 DM을 바꿀 수 있어요. 공유하지 말고, 즐겨찾기에 넣거나 내 휴대폰으로만 보내 두세요.</div>
  <div class="row"><a id="open" target="_blank" rel="noopener"><button type="button">설정 페이지 열기</button></a><button type="button" id="copyLink">링크 복사</button></div>
  <label>콜백 URL</label><div class="row"><code id="c"></code><button type="button" data-c="c">복사</button></div>
  <label>인증 토큰</label><div class="row"><code id="v"></code><button type="button" data-c="v">복사</button></div>
</div>
</main>
<script>
var $ = function (id) { return document.getElementById(id); };
$("f").addEventListener("submit", function (ev) {
  ev.preventDefault();
  $("e").textContent = "";
  $("go").disabled = true;
  $("go").textContent = "배포하는 중… (1분쯤 걸려요)";
  fetch("/submit", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ appSecret: $("s").value.trim(), token: $("t").value.trim() }) })
    .then(function (r) { return r.json(); })
    .then(function (d) {
      if (d.error) throw new Error(d.error);
      $("open").href = d.settingsLink; $("c").textContent = d.callbackUrl; $("v").textContent = d.verifyToken;
      $("copyLink").onclick = function () { navigator.clipboard.writeText(d.settingsLink); $("copyLink").textContent = "복사됨"; };
      $("f").hidden = true; $("done").hidden = false;
    })
    .catch(function (err) {
      $("e").textContent = err.message || "실패했어요. 다시 시도해 주세요.";
      $("go").disabled = false; $("go").textContent = "저장하고 배포하기";
    });
});
document.querySelectorAll("[data-c]").forEach(function (b) {
  b.addEventListener("click", function () {
    navigator.clipboard.writeText($(b.dataset.c).textContent);
    b.textContent = "복사됨"; setTimeout(function () { b.textContent = "복사"; }, 1500);
  });
});
</script></body></html>`;

function validate(v, again) {
  if (!again || v.appSecret) {
    if (!/^[0-9a-zA-Z]{16,64}$/.test(v.appSecret)) return "앱 시크릿 코드를 다시 확인해 주세요. 공백 없이 붙여넣어야 해요.";
  }
  if (!again || v.token) {
    if (!v.token.startsWith("EAA")) return "액세스 토큰은 EAA로 시작해야 해요. 통합 로그인 설정 2번의 '토큰 생성'에서 복사해 주세요.";
    if (/\s/.test(v.token)) return "액세스 토큰에 공백이 들어 있어요.";
  }
  return "";
}

/* ---------------- run ---------------- */

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);

  if (cmd === "check") {
    const f = fingerprint();
    for (const p of f.parts) say(p);
    say("FINGERPRINT " + f.all);
    return;
  }
  if (cmd !== "run") { say("Usage: node setup.mjs check | node setup.mjs run --username NAME"); process.exit(1); }

  const statePath = at(".autodm.json");
  const state = existsSync(statePath) ? JSON.parse(readFileSync(statePath, "utf8")) : {};
  const i = rest.indexOf("--username");
  const username = String(i >= 0 ? rest[i + 1] || "" : state.username || "").replace(/^@/, "").toLowerCase();
  if (!/^[a-z0-9._]{1,30}$/.test(username)) fail("Pass the Instagram username: node setup.mjs run --username NAME");
  const name = (username.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "my") + "-dm";

  // 1. Tools
  say("STEP 1/5 tools");
  if (!existsSync(at("package.json"))) writeFileSync(at("package.json"), JSON.stringify(PACKAGE, null, 2) + "\n");
  if (!existsSync(at("node_modules/wrangler"))) {
    if (!run("npm", ["install", "--no-fund", "--no-audit"]).ok) fail("npm install failed. Check the internet connection and Node.js 18+.");
  }

  // 2. Cloudflare login (the browser opens; the account owner clicks Allow)
  say("STEP 2/5 cloudflare");
  const loggedIn = () => /You are logged in/i.test(wrangler(["whoami"], { quiet: true }).out);
  if (!loggedIn()) {
    say("CLOUDFLARE_LOGIN a browser window is opening: sign up or log in, then click Allow");
    wrangler(["login"]);
    if (!loggedIn()) fail("Cloudflare login did not finish. Run the same command again.");
  }

  // 3. Storage
  say("STEP 3/5 storage");
  let spaces = [];
  const list = wrangler(["kv", "namespace", "list"], { quiet: true }).out;
  try { spaces = JSON.parse(list.slice(list.indexOf("["), list.lastIndexOf("]") + 1)); } catch {}
  let kvId = spaces.some((n) => n.id === state.kvId) ? state.kvId : (spaces.find((n) => n.title === name + "-kv") || {}).id;
  if (!kvId) {
    const r = wrangler(["kv", "namespace", "create", name + "-kv"], { quiet: true });
    kvId = (r.out.match(/"?id"?\s*[:=]\s*"([0-9a-f]{32})"/) || [])[1];
    if (!kvId) fail("Could not create storage:\n" + r.out.slice(-1500));
  }
  const verifyToken = state.verifyToken || randomBytes(12).toString("hex");
  // The settings page opens with a private link that carries this key, so there is no password to remember.
  const adminKey = state.adminKey || randomBytes(16).toString("hex");
  writeFileSync(at("wrangler.toml"), tomlFor(name, username, kvId));
  const save = (extra) => writeFileSync(statePath, JSON.stringify({ username, kvId, verifyToken, adminKey, ...extra }, null, 2) + "\n");
  save({ url: state.url, deployed: !!state.deployed });

  // 4. Keys: typed by the account owner into a page that only this computer can open
  say("STEP 4/5 keys");
  const again = !!state.deployed;
  const page = FORM.replaceAll("__KEEP__", again ? "비워 두면 전에 넣은 값을 그대로 써요" : "");
  let busy = false;

  const server = http.createServer((req, res) => {
    const host = String(req.headers.host || "");
    if (host !== "127.0.0.1:" + PORT && host !== "localhost:" + PORT) { res.writeHead(403); return res.end(); }
    if (req.method === "GET" && req.url === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
      return res.end(page);
    }
    if (req.method === "POST" && req.url === "/submit" && /application\/json/.test(req.headers["content-type"] || "")) {
      let raw = "";
      req.on("data", (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
      req.on("end", () => {
        const reply = (obj) => { res.writeHead(200, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
        if (busy) return reply({ error: "이미 배포하는 중이에요. 잠시만 기다려 주세요." });
        let v;
        try { v = JSON.parse(raw); } catch { return reply({ error: "다시 시도해 주세요." }); }
        v = { appSecret: String(v.appSecret || ""), token: String(v.token || "") };
        const problem = validate(v, again);
        if (problem) return reply({ error: problem });
        busy = true;
        // 5. Deploy, then attach the keys (the worker must exist first)
        say("STEP 5/5 deploy");
        const d = wrangler(["deploy"], { quiet: true });
        if (!d.ok) {
          busy = false;
          const link = (d.out.match(/https:\/\/dash\.cloudflare\.com\/[^\s"']*workers\/onboarding/) || [])[0];
          if (link) { say("NEED_SUBDOMAIN " + link); return reply({ error: "Cloudflare에서 workers.dev 주소를 먼저 정해야 해요. Claude가 열어 주는 페이지에서 주소를 정한 뒤, 이 버튼을 다시 눌러 주세요." }); }
          say("DEPLOY_FAILED\n" + d.out.slice(-2000));
          return reply({ error: "배포에 실패했어요. Claude 대화로 돌아가서 알려 주세요." });
        }
        const url = (d.out.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i) || [])[0] || state.url;
        const secrets = { VERIFY_TOKEN: verifyToken, ADMIN_PASSWORD: adminKey };
        if (v.appSecret) secrets.IG_APP_SECRET = v.appSecret;
        if (v.token) secrets.IG_TOKEN = v.token;
        const s = wrangler(["secret", "bulk"], { input: JSON.stringify(secrets) });
        if (!s.ok || !url) {
          busy = false;
          say("SECRETS_FAILED\n" + s.out.replace(/EAA[0-9A-Za-z]+/g, "EAA…").slice(-1500));
          return reply({ error: "키를 저장하지 못했어요. Claude 대화로 돌아가서 알려 주세요." });
        }
        save({ url, deployed: true });
        reply({ settingsLink: url + "/#k=" + adminKey, callbackUrl: url + "/webhook", verifyToken });
        say("CALLBACK_URL " + url + "/webhook");
        say("VERIFY_TOKEN " + verifyToken);
        say("PRIVACY_URL " + url + "/privacy");
        say("DONE");
        setTimeout(() => process.exit(0), 1500);
      });
      return;
    }
    res.writeHead(404); res.end();
  });
  server.on("error", (err) => fail("Could not open the form on port " + PORT + ": " + err.message));
  server.listen(PORT, "127.0.0.1", () => {
    const url = "http://127.0.0.1:" + PORT + "/";
    say("FORM " + url);
    if (!process.env.AUTODM_NO_BROWSER) openBrowser(url);
  });
}

main();
