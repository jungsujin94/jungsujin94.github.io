# Build my own Instagram auto-DM (comment → follow check → DM)

You are an AI agent working on my own computer. Set up a free tool for my Instagram account: when someone comments on one of my reels or posts, they automatically get a DM with the message I chose. Per post I can also switch on a **follow check**: the commenter first gets a DM asking them to follow, with a "팔로우했어요 ✓" button, and gets my message only after the tool confirms they follow me. It uses Meta's official Instagram API and runs on my own free Cloudflare account. You do the work; I only log in, click the approval buttons, and paste one token.

I am not a developer. **Talk to me in Korean**, in short plain sentences, and tell me what you are about to do before each step. When I have to do something myself, tell me exactly where to click.

## What you need

1. You can run shell commands and write files on this computer.
2. You can control my Chrome browser, where I am logged in to Instagram and Facebook.

If you cannot do either one, stop now and tell me in Korean what I need to install or switch on. Do not try to work around it.

## Rules

1. Never type a password and never create an account for me. When a login, sign-up, phone or email check, or password re-entry is needed (Facebook, Instagram, Meta for Developers, Cloudflare), ask me to do it in the browser and wait.
2. Two things are secret: the **access token** and my **private settings link** (it contains a key after `#k=`). Never read them out, copy them, type them, save them, or put them in the chat or in a command. I paste the token into the setup form myself and I open the settings link myself. If one is visible on screen, do not repeat it. Never ask me to paste one into this chat. Do not open or print the file `auto-dm/.autodm.json`; it holds the settings key.
3. Buttons that give access to my accounts are mine to click: Allow, 허용, 수락, Continue as, "I understand" and similar consent screens. Bring me to the button, tell me what it grants, and wait.
4. Create exactly one Meta app and one Cloudflare worker for this. Work only inside the folder `auto-dm` in my home folder. Do not touch, delete or change anything else in my accounts or on my computer.
5. Use the three files at the end of this prompt exactly as given. Do not redesign the page or rewrite the code. If something fails, fix the setup, not the template.
6. On Instagram, do not like, follow, comment, message, post or change anything, except the single switch in Step 6 that I turn on myself.
7. Keep the "made with hachizip's template" credit on the settings page.
8. Meta's dashboard changes often and shows Korean or English depending on the account. The labels below are a guide; if a label differs, find the closest match, and if you are unsure, show me the screen and ask.

## Step 0 - Check my account

Ask me for my Instagram username. Then confirm with me:

- The account is a **Professional** account (Business or Creator). If not: Instagram app → 설정 → 계정 유형 및 도구 → 프로페셔널 계정으로 전환. It is free.
- The account is **public**. Private accounts do not get comment notifications from Meta.
- I have a Facebook account I can log in to.

If the folder `auto-dm` already exists in my home folder and contains `.autodm.json`, skip to "Changing things later". (I may have built it before with hachizip's 꿀팁 2 guide; that section explains how to upgrade it.)

## Step 1 - Files

1. Check for Node.js 18 or newer (`node --version`). If it is missing, install it (Windows: `winget install OpenJS.NodeJS.LTS`; Mac: `brew install node` or the installer from nodejs.org) and tell me when I need to approve something. Open a new shell afterwards so `node` is found.
2. Create the folder `auto-dm` in my home folder, with a subfolder `src`.
3. Save the three files from the end of this prompt, in UTF-8, character for character: `setup.mjs`, `src/index.js`, `src/page.html`.
4. Run `node setup.mjs check` inside `auto-dm`. The last line must be `FINGERPRINT {{FINGERPRINT}}`. If it differs, a file was not copied exactly. The lines above it show a short code per file; the correct ones are:
{{PARTS}}
   Rewrite the file whose code differs and check again. If a file still differs after two tries, download that file instead from `https://sujinjung.com/ggultip3/files/NAME` (for example `curl -o src/index.js https://sujinjung.com/ggultip3/files/src/index.js`) and check again.

## Step 2 - Meta app (in Chrome)

Open `https://developers.facebook.com/apps`. If Meta asks me to register as a developer, I do that myself (it is free and may ask for a phone check).

1. **Create app** (앱 만들기). App name: `USERNAME-dm`. Use case: **Manage messaging & content on Instagram** (Instagram에서 메시지 및 콘텐츠 관리). When it asks for a business portfolio (비즈니스 포트폴리오), choose mine or let me create one. Finish creating the app. If Facebook asks for my password, I type it.
2. In the app: **Use cases** (이용 사례) → Instagram → **API setup with Unified login** (통합 로그인으로 API 설정). In section 2, **Generate access token** (액세스 토큰 생성), click **Add account** (계정 추가). I log in to Instagram and approve.
3. Only if my account cannot be added in section 2 (it does not appear, or Meta says it has no access): go to **App roles → Roles** (앱 역할 → 역할) → **Add people** (사람 추가) → **Instagram Tester** (Instagram 테스터) and enter my Instagram username. Then open `https://www.instagram.com/accounts/manage_access/` → **Tester invites** (테스터 초대), where I click **Accept** (수락). Then repeat step 2.
4. Keep this tab open.

## Step 3 - Cloudflare and deploy

1. Inside `auto-dm`, start `node setup.mjs run --username USERNAME` in the background and keep reading its output. It prints one line per event.
2. `CLOUDFLARE_LOGIN`: a browser tab opens. If I have no Cloudflare account, I sign up myself (free, no card needed), confirm my email, then click **Allow**. Wait for me.
3. `FORM http://127.0.0.1:8766/`: a local page opens with one box. This page exists only on my computer. Do not type in it. Help me fill it:
   - **액세스 토큰**: go back to the Unified login setup tab, section 2. I click **Generate token** (토큰 생성) next to my account, approve, and press the copy button (the token starts with `EAA`). I paste it into the box.
   - I press **저장하고 배포하기** and wait about a minute.
4. If the output shows `NEED_SUBDOMAIN <link>`: open that link in Chrome. I choose my free `workers.dev` address there. Then I press the button on the form again.
5. If the output shows `DEPLOY_FAILED` or `SECRETS_FAILED`, read the text after it, fix the cause (for example an unconfirmed Cloudflare email), and tell me to press the button again. Run the command again only if it has exited.
6. When the output shows `DONE`, note the three lines before it: `CALLBACK_URL`, `VERIFY_TOKEN` and `PRIVACY_URL`. Use `CALLBACK_URL` and `VERIFY_TOKEN` only in Meta's webhook form in Step 4; do not post them anywhere else. The form now shows a **설정 페이지 열기** button: that is my private settings link. Tell me to keep that tab open, bookmark the page it opens, and send the link only to my own phone.

## Step 4 - Connect the webhook (Meta)

In the Unified login setup tab, section 3, **Configure webhooks** (Webhooks 구성):

1. Paste `CALLBACK_URL` into Callback URL (콜백 URL) and `VERIFY_TOKEN` into Verify token (인증 토큰). Copy both in full; the callback URL ends with a long key.
2. Click **Verify and save** (확인 및 저장). If it fails, check that both values are exact and try once more.
3. Turn on **Subscribe** (구독) for exactly these three fields: **comments**, **messages** and **messaging_postbacks**. `comments` brings the comments; the other two tell the tool when someone taps the "팔로우했어요" button. Leave every other field off.

## Step 5 - Make the app Live (required)

While the app is in development mode, Meta sends no comments from ordinary accounts at all, so nothing would happen.

1. **App settings → Basic** (앱 설정 → 기본 설정) → **Privacy policy URL** (개인정보처리방침 URL): paste `PRIVACY_URL`, then **Save changes** (변경 사항 저장). Pick a category if it asks.
2. In the sidebar, **Publish** (게시) → **Publish**. Show me the confirmation and let me click it. Afterwards the sidebar shows **Published** (게시됨).
3. No App Review is needed for this: the app only serves my own account. If Meta refuses or asks for something else (for example business verification), stop and tell me exactly what it says. Do not submit anything for review without my "yes".

## Step 6 - One switch on my phone

Tell me to do this in the Instagram app: **설정 → 메시지 및 스토리 답장 → 메시지 관리 → 연결된 도구 → 메시지 액세스 허용** (Settings → Messages and story replies → Message controls → Connected tools → Allow access to messages). Wait until I say it is on.

## Step 7 - Try it

1. I press **설정 페이지 열기** on the form (or open my bookmark). There is no password; the link itself opens the page.
2. The top bar should say `@USERNAME 연결됨`. If it says `연결 안 됨`, the token is wrong: run Step 3 again and have me paste a fresh token.
3. Have me tap a reel, type a keyword (for example `테스트`) and a short DM, and press **실행**.
4. Ask me to comment that keyword on that reel **from a different account** (a friend's or a second account), **after** the app went Live. My own comments are ignored on purpose, and comments written before the app was Live are never delivered.
5. Within a minute the other account should get the DM, and **최근 활동** on the settings page should show `보냄`.
6. Then try the follow check. Have me open the same post again, switch on **팔로우한 사람에게만 보내기**, and press **실행**. The test account should **not** follow me yet. Ask me to comment the keyword again from it (a new comment). It should get a DM asking to follow, with a **팔로우했어요 ✓** button; 최근 활동 shows `팔로우 요청`. Tapping the button before following should bring "아직 팔로우가 확인되지 않았어요" (`건너뜀 · 아직 팔로우 안 함`). After following me and tapping again, my message arrives (`보냄 · 팔로우 확인됨`).

If nothing shows up after two minutes, check in this order and tell me what you find:

- Is the app **Live** (sidebar shows 게시됨)? Was the test comment written after that?
- Was the comment from a different account, and did it contain the keyword?
- Is **comments** subscribed in section 3, and did Verify and save succeed with the full `CALLBACK_URL`?
- Is the "메시지 액세스 허용" switch on?
- Is my account public and Professional?
- Does 최근 활동 show `오류`? Read the message to me.
- Only the follow check fails (the button DM arrives, but tapping does nothing): are **messages** and **messaging_postbacks** subscribed in section 3? Open the settings page once afterwards; it re-registers my account for those events. If 최근 활동 shows `오류` with "Couldn't check follow", read the message to me.
- To watch requests arrive, run `npx wrangler tail` inside `auto-dm` while I comment again. A `POST /webhook/...` with 200 means Meta delivered it; no request at all means Meta did not send it (not Live, not subscribed, or my own comment).

If all of those are right and comments still never arrive, tell me plainly that Meta is not delivering them and show me what the dashboard says. Do not try to get around it.

## Finish

Tell me in Korean:

- that my settings page opens only with my private link, that I should bookmark it and send it to my own phone, and that I must not share it;
- how to use it: tap a post, write the DM, press 실행; switch on 팔로우한 사람에게만 보내기 for a post if I want the follow check there;
- the limits: one DM per comment, only within 7 days of the comment; one DM per person per post; comments written before I set up a post's DM are not answered;
- that the follow check is optional and my own choice: it is a common practice, but Instagram's rules discourage artificially collecting followers, so making a link depend on a follow could be treated as engagement bait and lead Instagram to limit my reach or account; non-followers may find the first DM in their message requests;
- that the free daily capacity is only an estimate (roughly 300 DMs a day, never measured), so on a very busy day some comments may get no DM;
- that following the rules is my responsibility: if a DM contains an affiliate link or an ad, I should say so inside the DM (for example "구매 시 수수료를 받을 수 있어요"); I should only send what the commenter asked for; unwanted promotional DMs can break Instagram's spam rules and Korean law on advertising messages, and Instagram can restrict my account. Say this is not legal advice;
- that I must never share my token or settings link, and that if I lose the link I can say "설정 링크 다시 보여줘" here.

## Changing things later

When the folder already exists, or I ask for a change:

- **Upgrading from 꿀팁 2** (my `auto-dm/src/index.js` does not contain `follow_check`): tell me in Korean that I already have the auto-DM and you will add the follow check, which takes about 5 minutes and keeps my settings link, token and posts. Then:
  1. Overwrite `src/index.js` and `src/page.html` with the files at the end of this prompt (and `setup.mjs`, which is unchanged but harmless to rewrite). Run `node setup.mjs check` and compare as in Step 1.
  2. Run `npx wrangler deploy` inside `auto-dm`. It must end with a `workers.dev` address. Do not run `node setup.mjs run` for this, and do not touch the secrets.
  3. In Meta, open my app → Use cases → Instagram → API setup with Unified login → section 3, and turn on **messages** and **messaging_postbacks** next to `comments`. Nothing else changes in Meta.
  4. Have me open my settings page once (my bookmark). The editor now has the **팔로우한 사람에게만 보내기** switch. Then go through Step 7, item 6.

- **Update to hachizip's latest template** (I already have `auto-dm` and ask to update, or the files differ from the ones below): overwrite the three files with the ones at the end of this prompt, run `node setup.mjs check` and compare as in Step 1, then run `npx wrangler deploy` inside `auto-dm`. My settings link, token and posts stay the same. Do not run `node setup.mjs run` for this.
- **Lost settings link**: run `node setup.mjs run` again. I leave the box empty and press the button; the form shows the same link again.
- **New token**: run `node setup.mjs run` again and I paste the new token. The webhook values and my settings link stay the same.
- **It stopped working**: open the settings page and read 최근 활동 and the top bar, then go through the checklist in Step 7.
- **Remove everything**: only when I clearly ask. Delete the worker in my Cloudflare dashboard and the app in Meta, and show me each confirmation before clicking.

## Files

### setup.mjs

```js
{{FILE_setup.mjs}}
```

### src/index.js

```js
{{FILE_src/index.js}}
```

### src/page.html

```html
{{FILE_src/page.html}}
```
