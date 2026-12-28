# Deploy Bwenge Trader to trader.bwenge.space

The trader is a small Node server (`apps/server`) that serves the web app and streams live prices (no data account, no key). It runs next to the main Bwenge app on the same VPS, on its own port (**5180**), under PM2 as `bwenge-trader`. Deploying the main site does not touch it and the reverse.

## Fastest way: one script

After the DNS record exists (step 1 below), SSH into the server and run, from the repository folder:

```bash
git pull && bash bwenge-trader/deploy/setup-vps.sh
```

It checks Node and DNS, installs and builds, asks for a site password and an alert email at the prompt, makes the push keys, sets up HTTPS with **Caddy** (if the server has it, as nexus-1 does) or nginx plus certbot, runs the app as a **systemd** service called `bwenge-trader`, and checks it. Use `SKIP_PROXY=1` if a Cloudflare Tunnel publishes the site, or `USE_PM2=1` to use PM2 instead of systemd. Check it later with `systemctl status bwenge-trader` and `journalctl -u bwenge-trader -n 50`. Later updates only need the **Deploy trader** workflow. The manual steps are below if you prefer them.

## Set up the AI, emails and brokers

```bash
bash bwenge-trader/deploy/setup.sh
```

It asks only for what is missing (admin sign-in, emails, cTrader, the main AI), hides keys while they are typed, asks Resend and Anthropic whether theirs work, restarts, and shows what works. If the site does not start, the old settings come back. `setup.sh check` asks nothing and changes nothing.

## One-time setup (on the VPS, over SSH)

1. **DNS:** add an `A` record `trader` for `bwenge.space` pointing to the VPS address (same as `www`). If the site is behind Cloudflare, add it there.
2. **Server file** `~/<app folder>/bwenge-trader/.env` (never committed):
   ```
   TRADER_PASSWORD=choose_a_long_password     # recommended: a sign-in page; the session lasts 30 days
   ```
   Live prices need nothing here. Without `TRADER_PASSWORD` the page is public (it only shows analysis).
3. **Web server (nginx):** `sudo cp bwenge-trader/deploy/nginx-trader.conf /etc/nginx/conf.d/trader.bwenge.space.conf`, then `sudo certbot --nginx -d trader.bwenge.space`, then `sudo nginx -t && sudo systemctl reload nginx`.
   *If you use a Cloudflare Tunnel instead of nginx:* add a public hostname `trader.bwenge.space` pointing to `http://localhost:5180` in the Cloudflare dashboard, and skip step 3.
4. **Alerts (optional but the point of the server):** run `pnpm vapid` once (on your computer or the VPS) and add `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` and `VAPID_SUBJECT=mailto:you@yourdomain` to `.env`. For email add `ALERT_EMAIL_TO=you@example.com` and either `RESEND_API_KEY=...` or the `SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS` you already use for Bwenge. Set `PUBLIC_URL=https://trader.bwenge.space`. Restart is done by the deploy.
5. Node 20 or newer must be on the VPS (`node -v`); PM2 is already used by the main app.

## Moving to fidxtrade.com

You need to own the domain first. Then:

1. **DNS:** add an `A` record for `fidxtrade.com`, and one for `www`, both pointing to the server's address. Wait a few minutes.
2. **The trader:** `git pull && DOMAIN=fidxtrade.com bash bwenge-trader/deploy/setup-vps.sh`. It gets the certificate and changes `PUBLIC_URL` in `.env` (the old file is kept). trader.bwenge.space keeps working and sends people to the new address. MetaTrader add-ons set up earlier keep syncing.
3. **Sign-in:** set `TRADER_URL=https://fidxtrade.com` in the main site's `.env` and restart it.
4. **Emails:** add `fidxtrade.com` in Resend and the DNS records it shows. Until it is verified, emails still go out from trader@bwenge.space.

Drawings and settings kept only in a browser stay with the old address.

## Every deploy

GitHub, **Actions, "Deploy trader", Run workflow**, ref `main`. It uses the same repository secrets as the main "Deploy" workflow (`DEPLOY_HOST`, `DEPLOY_USER`, `DEPLOY_SSH_KEY`, `DEPLOY_KNOWN_HOSTS`, `DEPLOY_PATH`). It pulls the ref, installs, builds the web app and the server, reloads PM2 and checks `https://trader.bwenge.space/healthz`. Optional secret `TRADER_HEALTH_URL` overrides that address.

## Check it

* `curl https://trader.bwenge.space/healthz` returns `{"ok":true}`.
* `pm2 logs bwenge-trader` shows `live data: 45 markets from public feeds`.
* Open the site and press the live icon (broadcast waves). It is greyed out only with `LIVE_DATA=off`. The server must be able to reach `api.hyperliquid.xyz` (HTTPS and WebSocket).

## AI analyst

Add `ANTHROPIC_API_KEY=...` to `bwenge-trader/.env` (the same key your main Bwenge app uses works) and restart `systemctl restart bwenge-trader`. The log then shows `AI analyst: on`. Copy it from the main app without typing it:

```bash
grep '^ANTHROPIC_API_KEY=' /opt/nexus/.env >> /opt/nexus/bwenge-trader/.env && systemctl restart bwenge-trader
```

## Lite, the free AI on this server

```bash
bash bwenge-trader/deploy/setup-lite.sh
```

Run it after `setup-vps.sh`. It needs 9.5 GB of free memory for the 4B model (4.2 GB for the 2B, picked by itself when there is less) and 6 GB of disk. With less than that it stops and changes nothing. `systemctl status fidx-lite` shows it; `bash bwenge-trader/deploy/setup-lite.sh off` switches it off. More in the main README.

## Alerts

The server keeps watching even when no browser is open. When a candle closes it runs the engine and sends, once each: **a new signal**, **price reached the entry**, **target hit**, **stop hit** (set `ALERT_EVENTS` to change; `expired` is off by default). Each alert has direction, entry, stop, targets, reward:risk and a chart picture. Channels: web push to every device that pressed the bell icon, and email.

* On your phone open https://trader.bwenge.space in Chrome (Android) or Safari (iPhone: first *Share, Add to Home Screen*, then open it from the icon), press the **bell**, allow notifications, then the **lightning** icon sends a test.
* The server remembers what it sent (`bwenge-trader/data/server-state.json`, back it up if you like), so a restart never repeats an alert; a failed send is retried up to three times.
* A fresh start only learns recent history. It does not alert about old signals.
* Logs: `pm2 logs bwenge-trader` shows `alerts: scanner on  push: on  email: on`.

## Safety

* The data key never reaches the browser; the server asks the vendor at most once per candle per timeframe, however many people visit, and serves the last good data if the vendor is down.
* `/api` routes are rate limited per visitor. Security headers and a strict content policy are on every response.
* The server never holds broker passwords. Orders start only from a confirmed ticket or from the owner's bot, and only the MetaTrader add-on sends them (`pnpm run ci` enforces this).

## Everyone with a Bwenge account, paying with Bwenge credits

On the server, put the **same** 32+ character `TRADER_SSO_SECRET` in `/opt/nexus/.env` (main app) and `/opt/nexus/bwenge-trader/.env`. Leave `TRADER_ALLOWED_EMAILS` empty to let every Bwenge account in (or list emails to limit it). Each AI answer is checked against, and charged to, that user's plan and credits on the main site (`/api/internal/trader/*`, reachable only with a key derived from the secret). Set `TRADER_BILLING=off` to turn charging off, and `BWENGE_INTERNAL_URL` to the main app's own address (on the same machine: `http://127.0.0.1:5000`; the public address may redirect, which breaks the check). If the main site cannot be reached, the AI stays off instead of being free.

## Quick broker sign-in (cTrader)

People at a broker with cTrader sign in on cTrader's own page and their account appears. No file, no computer, works on a phone. You set it up once:

1. Sign in at `https://openapi.ctrader.com` with a cTrader ID and add an application. Give it the return address `https://YOUR-SITE/broker/ctrader/back`, exactly. cTrader reviews it; wait until it says Active.
2. Put its two values in `.env` as `CTRADER_CLIENT_ID` and `CTRADER_CLIENT_SECRET`, and restart. Those brokers then show *Just sign in*.
3. Try it with a demo account first: watch, one small order, close it, disconnect.

The server needs to reach `openapi.ctrader.com` (443), `demo.ctraderapi.com` and `live.ctraderapi.com` (5035).

* The permission is kept in `data/ctrader.json`, sealed with the key in `data/ctrader.seal`. Whoever has both files can use it, so guard the `data` folder and its backups. Permission to place orders is asked for only when the person taps Trade. *Disconnect* deletes it here; a person can also end it in their cTrader ID.
* Orders follow the same rules as with MetaTrader: a person confirms each one, a stop is required, `REAL_MONEY` decides who may use a real account. The AI bot cannot trade here.

## Getting paid

Plans are priced in dollars and paid on the site. The money goes straight to your own Flutterwave or Binance account; this server never holds it. Change prices, the text for payments by hand and the rate for francs in `/admin`, under Prices.

0. **You, the admin.** Put `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `.env` and restart. Sign in with *Password* on the front page. That account lands on `/admin`, controls the bot and has no limits. To keep the password itself out of the file, run `node scripts/admin-password.mjs` and paste the line it gives. A new password signs everyone out once.
   What `/admin` does: **Money** (what is left each month, payments, money given back, costs, ways to pay, a spreadsheet to download), **People**, **Ads** (accept, start, pause, change), **Prices** and free uses, **Bot**, **Controls** (close the site, new accounts, AI on your key, ads, new broker orders, backtests, and one line for everybody), **Activity** (who changed what) and **System**. Switches work at once and never stop you. They are kept in `data/control.json`. *Given back* only writes it down: send the money back yourself at Flutterwave, Binance or your bank.
1. **Who may enter.** `TRADER_ALLOWED_EMAILS=*` lets anyone sign up and shows the front page. `BOT_ADMINS=you@example.com` opens `/admin` for you after you sign in with that address.
2. **Cards and mobile money.** Open a Flutterwave business account, finish its checks and add the bank account or wallet it pays out to. Put `FLW_SECRET_KEY` in `.env`. Invent a long random text, put it in `FLW_SECRET_HASH`, and enter the same text in Flutterwave's webhook settings with the address `https://YOUR-SITE/pay/hook/flutterwave`. Start with the test key and a test card.
3. **Binance Pay.** Apply for a Binance merchant account. Once approved, put `BINANCE_PAY_KEY` and `BINANCE_PAY_SECRET` in `.env` and give Binance the address `https://YOUR-SITE/pay/hook/binance`.
4. **By hand.** Works with no account at all: write your MoMo number or bank details in `/admin`, under Prices. Each payment waits in Money until you press Yes.
5. **Google sign-in.** In Google Cloud create an OAuth client for a web application with the return address `https://YOUR-SITE/login/google/back`, then set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
6. **Email codes** need `RESEND_API_KEY` (or SMTP) and a verified sending domain.

A way to pay appears on the site only when its key is set. A plan starts only after the server has asked Flutterwave or Binance itself and the amount, currency and reference match. Read `/terms` and `/privacy` before you take money: they are a starting text, not legal advice.

Back up the `data` folder (`TRADER_DATA`): accounts, plans and the record of payments live there.
