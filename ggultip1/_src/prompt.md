# {{TITLE}}

You are an AI agent working on my own computer. Build me a public web page that shows my Instagram posts and reels that promote products. Each product gets a button that opens {{MY_LINKS}}. You do the work; I only log in, paste my links, and approve things.

I am not a developer. **Talk to me in Korean**, in short plain sentences, and tell me what you are about to do before each step.

## What you need

1. You can run shell commands and write files on this computer.
2. You can control my Chrome browser, where I am already logged in to Instagram and GitHub.

If you cannot do either one, stop now and tell me in Korean what I need to install or switch on. Do not try to work around it.

## Rules

1. Never type a password and never create an account for me. When a login or sign-up is needed, ask me to do it in the browser and wait.
2. Instagram is read-only. Read only my own profile. Do not like, follow, comment, message, post or change anything. Scroll at a human pace. If Instagram shows a login wall, a security check or a "try again later" message, stop and tell me.
3. Show me a preview and get my "yes" before you publish anything for the first time.
4. Work only inside the folder `curator-page` in my home folder and the one GitHub repository you create for this page. Do not touch, delete or overwrite anything else.
5. Use `curator.py` exactly as given at the end of this prompt. Do not redesign the page, rename files or rewrite the script. If something fails, fix the data or the setup, not the template.
6. Do not invent products, prices or links. Use only the links I paste.
7. Keep the commission disclosure lines and the "made with hachizip's template" credit on the page.

## Step 0 - Start

Ask me for my Instagram username. If the folder `curator-page` already exists in my home folder and has a `posts.json`, skip to "Updating later".

## Step 1 - Set up

1. Check for Python 3.8 or newer (`python --version`, or `python3 --version` on a Mac). If it is missing, install it (Windows: `winget install Python.Python.3.12`; Mac: `xcode-select --install` or the installer from python.org) and tell me when I need to approve something.
2. Create the folder `curator-page` in my home folder and work there.
3. Save the code from the "curator.py" section at the end of this prompt as `curator.py`, in UTF-8, character for character.
4. Run `python curator.py check`. It must print `FINGERPRINT {{FINGERPRINT}}`. If the value is different, the file was not copied exactly: write it again and re-check before going on.

## Step 2 - Read my Instagram

Open `https://www.instagram.com/USERNAME/` in my Chrome and make sure my profile is showing.

1. Write `profile.json`. Keep `"store"` exactly as written here; it sets the look of the page:
   `{"username": "...", "name": "the display name shown in bold on my profile", "avatar_url": "address of my profile photo", "store": "{{STORE}}"}`
2. Collect every post and reel. Scroll the grid slowly to the very end and gather links as you go (the grid drops old rows while you scroll, so do not wait until the end to collect). Post links contain `/p/CODE/`, reel links contain `/reel/CODE/`. Look at the Reels tab too, and remove duplicates.
3. Read the caption of each one. A reliable way: from a tab that is on instagram.com, fetch `/p/CODE/` and read the `og:description` or `og:title` meta tag of the returned page; the caption is the quoted text. Opening each post also works. Go in small batches with pauses.
4. Set `"ad": true` when the post promotes a product: for example it has #광고, #협찬, #제품제공, #제품협찬, #유료광고, #ad, #sponsored, a paid-partnership label, mentions {{MENTIONS}}, or clearly recommends a specific product someone could buy. When unsure, use `true`; I can leave it blank later.
5. For ad posts, add `"product"`: your short Korean guess of the brand and product name, to help me find it in the store. For a post with several products, list them with commas.
6. Write `posts.json` as a list:
   `[{"code": "CODE", "kind": "p" or "reel", "caption": "first 300 characters", "ad": true, "product": "..."}]`
7. Tell me how many posts you found and how many look like product posts.

## Step 3 - I paste my links

Start `python curator.py intake` in the background. It opens `http://127.0.0.1:8765/` in my browser and keeps running until I press the button there.

Tell me, in Korean, to do this:

- For each post, {{MAKE_LINK}}, copy it, and paste it into the box.
- Press "+ 링크 하나 더" when a post needs more than one link{{MORE_LINKS}}.
- Leave a post blank to keep it off the page. Tick "광고 표시가 없는 게시물도 보기" if a post is missing.
- A coloured tag appears next to each link I paste. A red tag means the link does not belong on this page ({{ALLOWED}}).
- Press "웹사이트 만들기", then come back and tell you.

Wait for me. I am done when `links.json` contains `"submitted": true` (the command also prints `SUBMITTED` and exits).

## Step 4 - Product details

For every different link in `links.json`, open it in my Chrome. It leads to a product page on {{SITES}}. Wait for the page to load, then read the product name, the selling price and the main photo. If you can run JavaScript in the page, this gives you a starting point:

```js
(() => {
  const meta = k => (document.querySelector('meta[property="' + k + '"], meta[name="' + k + '"]') || {}).content || '';
  let price = '';
  document.querySelectorAll('script[type="application/ld+json"]').forEach(s => {
    try { [].concat(JSON.parse(s.textContent)).forEach(d => { const o = [].concat(d.offers || [])[0] || {}; const v = o.price || o.lowPrice; if (v && !price) price = String(v); }); } catch (e) {}
  });
  if (!price) price = meta('product:price:amount');
  const n = parseInt(String(price).replace(/[^\d]/g, ''), 10);
  let image = meta('og:image').split('?')[0];
  if (image.startsWith('//')) image = 'https:' + image;
  return JSON.stringify({ name: meta('og:title'), image_url: image, price: n ? n.toLocaleString('en-US') + '원' : '' });
})()
```

The price from this snippet is only a hint and is sometimes wrong. Always compare it with the main selling price shown on the page, and use the one a shopper sees.

Write `products.json` as an object keyed by the exact link text I pasted:

```json
{
  "{{EXAMPLE_LINK}}": {
    "name": "모션데스크 프리미엄 1800",
    "price": "864,000원",
    "category": "테이블",
    "image_url": "https://..."
  }
}
```

- `name`: a short Korean name a shopper would use, 28 characters or fewer. Drop the store name, model codes and option text.{{SAME_NAME}}
- `price`: digits with commas followed by 원, as shown on the page.
- `category`: one short Korean word for the kind of product, such as 소파, 의자, 테이블, 수납, 침대, 조명, 러그, 패브릭, 주방, 가전, 욕실, 뷰티, 패션, 식품, 육아, 반려동물, 소품, 기타. Use as few different categories as you can.
- If a link does not open a product page, do not guess. Tell me which post it belongs to and leave it out.

## Step 5 - Build and preview

1. Run `python curator.py build`. It writes `index.html` and prints a summary. Fix every line it prints that starts with `NO` or `SKIPPED` and build again; if a link was skipped because it is from another store, tell me.
2. Open `index.html` in Chrome and check it: my profile photo and name at the top, the 게시물 / 릴스 tabs, a cover and a card for every product, and each price button pointing to my link. (The Instagram pop-up may only play after the page is published.)
3. Show me the page and ask if I want to publish it.

## Step 6 - Publish with GitHub Pages

Goal: a public GitHub repository holding the contents of `curator-page` (without the `cache` folder), served by GitHub Pages from the `main` branch, root folder.

1. Ask me to log in to GitHub in Chrome. If I have no account, I will sign up myself, including the email check. Then get my GitHub username (GHUSER).
2. Pick the repository name. If I do not already have a repository called `GHUSER.github.io`, use that name; my page address will be `https://GHUSER.github.io/`. Otherwise use `products`; the address will be `https://GHUSER.github.io/products/`.
3. Publish with the first method that works:
   - **A. GitHub CLI.** Install it if missing (Windows: `winget install GitHub.cli`; Mac: `brew install gh`). Run `gh auth login --web --git-protocol https`; I will enter the one-time code in the browser myself. Then `git init -b main`, set the identity below, commit everything, and run `gh repo create NAME --public --source . --push`. Turn Pages on with `gh api -X POST repos/GHUSER/NAME/pages -f "source[branch]=main" -f "source[path]=/"` (an "already exists" answer is fine).
   - **B. git and Chrome.** Create the public repository at `https://github.com/new` in Chrome (no README). Commit and `git push`; a GitHub sign-in window will appear for me to approve. Turn Pages on in the repository's Settings > Pages > "Deploy from a branch" > `main` / root.
   - **C. No git.** Create the repository in Chrome and upload `index.html`, `.nojekyll` and the `covers`, `products` and `images` folders with "uploading an existing file". Then turn Pages on as in B.
4. Git identity, set for this repository only, so my email stays private: `user.name` = GHUSER, `user.email` = `GHUSER@users.noreply.github.com`.
5. Wait until the address shows the page (it can take a few minutes). Open it in Chrome, click one cover to check that the Instagram pop-up plays, and click one price button to check that it opens my link.

## Finish

Tell me in Korean:

- my page address, and that I can put it in my Instagram bio;
- how many products are on it, and anything you had to leave out;
- that to add new posts later I only need to open this same chat or folder and say "새 게시물 추가해줘".

## Updating later

When the folder already exists or I ask to add new posts: scan my profile again and append only posts whose code is not in `posts.json`; run the intake step again (my earlier links are kept); get details for new links; build; show me what changed; then commit and push to the same repository.

## curator.py

```python
{{CODE}}
```
