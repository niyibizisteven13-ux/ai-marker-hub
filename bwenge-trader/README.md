# Bwenge Trader: XAUUSD analysis agent

Reads the chart like a trading analyst: market structure, supply and demand zones, order blocks, fair value gaps, liquidity,
key levels, candle patterns and multi-timeframe bias. It outputs **signals and drawings** (entry, stop loss, take profits, zones).

> **AI analysis, not financial advice. Trading can lose money and any signal can be wrong.** Use a demo account first.
> The analysis, the AI and the bot give **signals only**: none of them can trade. A person can send an order to **their own** MetaTrader 5 account, and only by confirming it in the ticket, with trading turned on in the add-on. The code holds no broker password. `pnpm run ci` fails if any of this changes by accident (`scripts/no-orders.mjs`).

## Status

| Phase | What | State |
|---|---|---|
| 1 | `packages/engine`: detectors, signal rules, status machine, tests | **done** |
| 2 | `packages/data` (CSV loader, resampling, provider interface) and `packages/backtest` (no-lookahead backtester, report) | **done** |
| 3 | `apps/web`: live chart with auto-drawn zones, signal boxes, settings, signal log, performance | **done** |
| 4 | Alerts: web push to phone and desktop plus email, with a chart picture, from the server (`apps/server`, `packages/notify`) | **done** |
| 5 | AI analyst (Claude): Ask AI chat and signal explanations, explain only | **started** |
| 6 | Chrome extension: side panel, TradingView overlay, alerts, Pine export (`apps/extension`). Next: draw on chart, MT5 web | **started** |

## Run it on Windows

1. Install **Node.js 20 or newer** from nodejs.org (the LTS installer is fine).
2. Open **PowerShell** in this folder (`bwenge-trader`) and run:

```powershell
corepack enable
pnpm install
pnpm test
pnpm demo
```

* `pnpm test` runs the unit tests for every detector (about 90 tests).
* `pnpm demo` analyses two built-in example charts and prints the signal it finds, with reasons.
* `pnpm run ci` runs the full check: types, tests and the "signals only" safety check.

If `corepack enable` is refused, run PowerShell as administrator once, or use `npm install -g pnpm`.

## The web app (Phase 3)

```powershell
pnpm web
```

Open **http://127.0.0.1:5174**. It starts in **Demo**: a synthetic gold chart replayed like a live one (play, step, speed, scrub), so you can watch zones form and signals appear and resolve.

* **Chart:** timeframes M5 to D1, EMA 21/50/200, supply and demand zones, order blocks, fair value gaps, liquidity lines, structure labels (HH/HL/LH/LL, BOS, CHoCH), previous day/week and session highs and lows. Each signal is drawn as a long or short position box: entry, stop loss, take profits and the reward-to-risk.
* **Signal tab:** entry, stop, targets, confidence, the reasons, a plain-language explanation, and a **suggested lot size** from your account size and risk percent (1 lot = 100 oz). When there is no setup it tells you why not, per direction.
* **Log and Performance:** every signal with its status (waiting, entered, target hit, stop hit, expired), win rate, average R, drawdown and a result curve. Under 30 finished signals it says the numbers are unreliable.
* **Settings:** risk, minimum reward:risk and confidence, spread assumption, which detectors run, which sessions are allowed, and a news filter where you list the events to avoid (times in UTC). Saved in your browser.
* **Real chart:** the app opens on **Live** by itself (public feeds, no key). The chart shows candles only, plus what the person adds: drawings, indicators, or what they ask the AI to draw.
* **File:** load your own M1, M5 or M15 CSV (MT5 or Dukascopy export) and replay it.
* **Live:** real prices for every market, no key needed (see "Live prices without a key").
* **Phone and PWA:** the layout is responsive and the app can be installed from the browser menu. Push alerts arrive in Phase 4.

Browser check: with `pnpm web` running, `node apps\web\qa\web-qa.cjs`.

## Put it online (trader.bwenge.space)

Run on your own VPS next to the main app: see `deploy/README.md`. In short: DNS record, `.env` with a password, the nginx file, then GitHub Actions, **Deploy trader**. Locally you can try the production server with `pnpm build` then `pnpm start` (http://127.0.0.1:5180).

## Alerts (Phase 4)

Run on the server (see `deploy/README.md`): when a candle closes it sends, once each, **new signal**, **entry reached**, **target hit**, **stop hit** to every device that pressed the bell in the web app, and to the email in `ALERT_EMAIL_TO`, each with a chart picture. Set it up with `pnpm vapid` for the push keys and the variables in `.env.example`. Alerts never repeat after a restart; failed sends are retried three times; subscriptions are only accepted from real browser push services.

## AI analyst (Phase 5)

With `ANTHROPIC_API_KEY` on the server the app gets an **Ask AI** tab (and an AI badge): a gold analyst that answers from the rules engine's current view: the active signal's levels, why there is no signal, the trends, nearby zones and recent results. It explains, warns about risk and says how to manage the position. It **cannot create or change a level**: it is told to quote only the engine's prices, and any other price in an answer is flagged in the app with a "check prices" warning. Questions are length-limited, rate-limited per visitor, capped per day (`AI_DAILY_LIMIT`) and the key never leaves the server. Signal explanations are cached.

## The Chrome extension

```powershell
pnpm extension          # builds apps\extension\dist
```

In Chrome open `chrome://extensions`, switch on **Developer mode**, press **Load unpacked** and choose `bwenge-trader\apps\extension\dist`. Pin the Bwenge icon.

* **Side panel** (click the icon): price, trends, the active signal (entry, stop, targets, confidence ring, lot size, tags), why there is no setup, recent signals and their results.
* **On TradingView:** open a gold chart (XAUUSD, GOLD) and a small glass card appears in the corner (drag it, collapse it). It reads only the page's symbol and timeframe, and stays invisible on any other chart or if TradingView changes its page.
* **Pine export:** the Pine button copies a TradingView script that draws the zones, levels and the signal's entry, stop and targets **natively on your chart**. Paste it in *Pine Editor, Add to chart*. It is a snapshot: copy again to refresh.
* **Alerts:** a desktop notification and a BUY/SELL badge on the icon when a new signal appears, once per signal.
* **Data:** live gold with no key. A switch in the settings shows demo prices instead. Candles are refreshed once per candle close.
* Check it in a browser: `pnpm extension`, then `node apps\extension\qa\ext-qa.cjs`.

## MetaTrader 5

A person links their own broker account for free, with any MetaTrader 5 broker. The panel **MetaTrader 5** gives them `Fidxtrade.mq5` with their key already inside. On Windows they get `Fidxtrade-Setup.cmd` instead: it lists the MetaTraders on the computer, copies the add-on into the chosen one, builds it with MetaEditor and restarts MetaTrader with it running (`/config` with `[StartUp]`). They choose Watch or Trade before the download; the bot's switch stays off either way. The one step left is allowing this site's address under Tools > Options > Expert Advisors, which MetaTrader wants done by hand. `.github/workflows/mt5-setup.yml` runs the setup against a real MetaTrader 5 on Windows. It needs MetaTrader on a computer or a VPS; the phone app cannot run add-ons.

The panel lists well-known MetaTrader 5 brokers (`apps/web/src/lib/brokers.ts`), with their site icons in `apps/web/public/brokers`. The names and logos belong to the brokers; replace or remove one there if its owner asks.

* Every 3 seconds the add-on sends balance, equity, open trades and the last year's finished trades (never a password, and only the last 3 digits of the account number) to `POST /api/broker/sync`. The answer is the live signals of the markets that broker has.
* The key opens that one route and nothing else. The server keeps only its hash (`data/broker.json`). A new download ends the old key; Disconnect forgets the account.
* **Trading.** Off until the person sets `AllowTrading` to true in the add-on and turns on Algo Trading in MetaTrader. An order starts only from the ticket (`TradeDialog.tsx`): a stop is required, the size follows from the risk, the person reads it back and confirms. The server checks it (`apps/server/src/orders.ts`), hands it to the add-on once, and the add-on checks it again: its own limits (risk per trade 2%, loss per day 5%, 5 open trades), a fresh price, the right account. An order nobody took within 9 seconds is dropped. If MetaTrader never answers, the app says "Not known" and does not send it again.
* **cTrader.** Brokers with cTrader connect by signing in there, with no add-on (`apps/server/src/ctrader.ts`). It feeds the same checks as the add-on. Set-up is in `deploy/README.md`. It was tested against a stand-in (`apps/server/qa/ctraderPretend.ts`) and its messages against Spotware's own library, not yet against cTrader itself: try a demo account first.
* **Real money.** `REAL_MONEY=owner` (the default) opens real accounts for the owner only, `all` for everyone, `off` for nobody. Demo accounts work for everyone. The first real order asks the person to accept the risk. Opening real accounts to others, or taking a broker's referral money, may need a licence: get legal advice first.
* `bash tools/mt5-sim/run.sh test` compiles the add-on as C++ against a pretend broker and checks its safety rules. `run.sh live <address> <key>` plays a MetaTrader terminal against a running server.
* It was checked here by compiling it as C++ against stand-ins for MetaTrader's functions, and running it against the server. MetaEditor runs on Windows only, so compile it there once before a release.

Not built yet: drawing the Long/Short Position box on TradingView itself, and the MT5 web terminal. Those need testing against your logged-in account, so they come as separate, clearly marked steps.

## Prove the edge on real data

```powershell
pnpm history                            # downloads real XAUUSD M15 candles to data\xauusd-m15.csv (no key)
pnpm backtest data\xauusd-m5.csv --compare --split 0.7
```

`pnpm history` downloads in chunks, waits between requests to respect the free plan, retries when told to slow down, and continues where it stopped if you run it again. `--compare` runs the same signals three ways: everything out at TP1, everything out at TP2, and **managed** (take half at TP1, move the stop to entry, let the rest run to TP2). `--split 0.7` tests the first 70% of history and, separately, the last 30%, which the rules were not tuned on: if the later period is much worse, the rules are over-fitted. Each report also splits results by session and by every ingredient (zone type, pin bar, sweep…), so you can switch off what loses.

**Position management.** Every signal card shows the plan with real lot sizes (for example *close 0.10 lot at TP1, then move the stop to entry, close the last 0.11 lot at TP2*), and the "target hit" alert tells you what to do next. The backtester measures whether that plan beats taking everything at one target.

## Backtest it (Phase 2)

```powershell
pnpm backtest --demo                       # synthetic chart, a smoke test only
pnpm backtest data\xauusd-m5.csv           # your own file
pnpm backtest data\xauusd-m5.csv --from 2024-01-01 --spread 0.35 --risk 1 --json result.json
```

**Getting data (free):** in MetaTrader 5 open *View, Symbols, Bars*, pick XAUUSD and M5, press *Request*, then *Export Bars*.
Or download XAUUSD candles from Dukascopy's historical data feed. The loader reads both (and plain `time,open,high,low,close,volume` files).
Put the file in `bwenge-trader\data\` (that folder is git-ignored). If the file's clock is your broker's, pass `--offset 120` for UTC+2 so
sessions and news windows line up in UTC. M5 or M1 files work best: Bwenge builds M15, H1, H4 and D1 from them. All options: `pnpm backtest --help`.

**What the backtest does:** at every M15 close the engine sees only candles that had closed by then, a signal is entered at the *next* candle's open
with spread and slippage against you, the stop takes slippage, a candle touching both stop and target counts as the stop, one trade at a time,
fixed-percentage risk sizing (1 lot = 100 oz). The report gives trades, win rate with a 95% range, average R, profit factor, drawdown, longest
losing streak, and the results split by direction, session and by each detector or ingredient. **Under 30 trades the report says the result is
unreliable.** Synthetic data (`--demo`) proves the machinery works, it says nothing about real markets.

## The engine (`packages/engine`)

A pure TypeScript library: no network, no UI, no clock. Give it candles, get drawings and signals.

```ts
import { analyze } from '@bwenge/engine';

const result = analyze({
  candles: { M15: m15Candles, H1: h1Candles, H4: h4Candles, D1: d1Candles }, // open time in ms UTC, oldest first
  news: [{ time: Date.UTC(2026, 2, 6, 13, 30), title: 'NFP', impact: 'high' }],
  spread: 0.3, // price units, optional
});
result.signals;   // [] or frozen Signal objects
result.drawings;  // zones, lines and labels for a chart
result.rejections // why there is no long / no short
```

**Detectors** (each unit-tested): market structure (swings, HH/HL/LH/LL, BOS, CHoCH, trend), supply and demand zones (base then impulse,
fresh or tested, strength score), order blocks, fair value gaps, equal highs and lows and liquidity sweeps, support and resistance,
previous day and previous week high and low, Asia / London / New York session ranges, pin bar, engulfing, inside bar, morning and
evening star, EMA 21/50/200, ATR 14, RSI 14, volume ratio when the feed has volume.

**A signal needs all of this:**
1. the bias timeframe (default H1) trend agrees with the direction;
2. price just tapped a fresh or lightly tested zone, order block or gap;
3. the last candle is a confirming pattern (pin bar, engulfing or star);
4. stop beyond the zone or swing plus an ATR buffer, not too tight, not too wide;
5. first target pays at least **1:2**, and no opposing zone, liquidity pool or previous high/low sits in the way;
6. inside an allowed session, outside any high-impact news window, and with a normal spread.

**Never repaints.** The engine only sees candles that had closed at the moment of analysis (even if you pass the whole file), a signal
is frozen when created, and only its `status` can change later (pending, triggered, hit TP, hit SL, expired). If one candle touches both
the stop and the target, the stop is assumed to have been hit first.

**Confidence (0 to 100)** is a transparent points score from the reasons that agree. It ranks setups. It is **not** a win probability.

## Limits to know

* Free gold data has no bid/ask, so the spread filter uses the spread you give it.
* The rules are a sound starting design, not proven edge. Phase 2 (the backtester) is how you find out how they behave on real data, and results under 30 trades are flagged unreliable.
* No setup guarantees profit.

## Swift trend strategy

A second strategy ported from the Swift Trend & Structure Pine indicator: body-midpoint bands, trailing line, reversal with tolerance, BOS/CHoCH, multi-timeframe agreement. Toggle it next to the zone strategy in Settings → Strategies. Signals carry the `swift` tag, so backtests show its edge separately.

## Backtest tab (real gold history)

With a data key on the server, a one-year M15 gold history is downloaded once in the background (about six requests) and topped up daily. The **Backtest** tab runs the engine on it in a worker thread: pick the period (1M to 1Y), the strategy (zones, Swift, both) and the exit (TP1, TP2, managed). The report includes costs, win rate with its uncertainty, average R, profit factor, worst drop, an equity curve, a per-strategy split and an honest check on the newest 30% of the period. Fewer than 30 trades is flagged as untrustworthy.

## Brain: news, weekly brief, what worked

The server keeps three things fresh and feeds them to the signals and the agent. **News**: the economic calendar (high-impact US events) and gold headlines from free public feeds; big events are added to the engine's news filter so signals stay away from them, and the agent refuses to plan a position within 30 minutes of one (`TRADER_NEWS=off` turns it off). **Weekly brief**: built when gold reopens each Sunday 23:00 UTC from real candles (last week's range, the weekly open and gap, key levels, daily ATR, trends, the week's events). **Edge table**: a full-year backtest each week, split by strategy, session and direction; only buckets with 30+ trades are judged. The model itself does not learn; it reads these facts, so its answers follow measured results.

## Run log, evaluation suite, paper account

**Run log**: every AI run (chat, analyse, agent) is written to `data/agent-runs.jsonl` with the question, each tool call and result, the answer, the plan, tokens, credits and time; people see their own runs (Paper tab, Agent log), the owner sees all. **Evaluation suite** (`agent.evals.test.ts`, runs in CI): a scripted model plays the model's side so the loop and the guardrails are tested: market closed, news blackout, stop too tight or wide, entry far from price, poor reward, a hostile headline trying to plant a trade, bad tool inputs, the six-turn cap, busy or empty AI, rate limits, and that the model is never offered a way to trade. **Paper account**: each person has a simulated account (`data/paper.json`) that follows the engine's new signals and the AI agent's accepted plans (switches in the Paper tab), settles them candle by candle with the engine's own pessimistic rules (the stop wins a tie), charges spread and slippage, and keeps a scorecard of AI vs engine; fewer than 30 finished trades is marked as too few to trust. No real order is ever placed.

## Autopilot, evening review, live model check

**Autopilot** (server-owned key, no user credits): the agent runs by itself at the start of the week, when Asia, London and New York open, about three minutes after a big US release, and when the engine makes a new signal, within a daily budget (`AUTOPILOT_MAX_PER_DAY`, default 6; `AUTOPILOT=off` turns it off). Each trigger fires once. Its plans go to a shared "system" paper account (its public track record on the Brief tab) and to subscribed devices as a push alert. **Evening review**: at 22:05 UTC on weekdays the server collects the day's facts (signals and outcomes, paper trades by source, AI runs and rejected plans, big events) and the model writes a short review from those facts only, with suggestions for the person to decide; it is saved, shown on the Brief tab, pushed and emailed. **Live model check**: `pnpm --filter @bwenge/server eval:live` (or `set -a; . ./.env; set +a; node apps/server/dist/eval.mjs`) runs eight scenarios against the real model (closed market, news blackout, hostile headline, off-topic, no guarantees, prices only from the engine, backtest tool) and prints pass or fail. Run it after any model or prompt change.

**Gold and bitcoin, failure alerts and the trade memory.** The paper account trades both markets: an accepted AI plan on bitcoin becomes a waiting bitcoin order (sized with bitcoin's contract and costs) when AI auto-follow is on, and bitcoin orders are settled from bitcoin candles fetched only while such orders exist (`PAPER_POLL_SECONDS`, default 180). Every order that finishes on its own records *why*: the fill, the best price after it (or how close a waiting order came), and the trend, bias and regime at entry that were against it. A stop-out, an order that never filled, or an automatic follow that could not be opened is pushed to the devices of the person it belongs to and emailed to `ALERT_EMAIL_TO` for the owner's trades. Every finished trade also goes into the trade memory (`trade-memory.json`) with the conditions at entry; the agent reads it with the `trade_memory` tool before planning (grouped by "everything looked good", mixed and against the trend, by regime, session and source, plus how trades like now ended), and `plan_position` warns when five or more similar trades mostly lost. Plans from the last 10 days that no order followed are replayed against real candles with the same rules and recorded. Bitcoin keeps its own year of M15 history, backtests (Backtests tab and the agent's `run_backtest`), edge table and signal memory (`btcusd-m15.csv`, `memory-btc.json`, `moves-btc.json`, `edge-btc.json`); `TRADER_BTC_HISTORY=off` turns that download off. **Data vendor pacing:** every request to Twelve Data goes through one queue that stays within `TWELVEDATA_PER_MINUTE` (default 8, the free plan). What a person is waiting for (the agent, the chart, the scanner, alerts) goes first, background downloads and feeds use the slots left over, and a "rate limit" answer is retried once after a minute. When the agent finds no data it loads the market on demand; if that fails it says why (for example the vendor's rate limit), uses the stored history marked as delayed when there is one, and never plans an entry from missing or delayed data.

## Paper orders and Chat with Bwenge

The paper account takes as many orders as you like (the bot's own account keeps a limit of six). A waiting order opens the moment the live price reaches it, and a trade ends the moment the price reaches its stop or target; closed candles settle what happened while no prices came in. An order that never opened shows as "Not opened" and counts neither as a win nor a loss.

On the paper account you can open your own market order (Paper tab, **New order**: lots, stop, target, Buy or Sell; phone: Trade → New order), and close an open trade at the market price for its real result. The chat agent can **propose** a paper order (`paper_order`); it only proposes, a card shows price, stop, target and reward to risk, and nothing opens until you press **Confirm**; the server checks the order again at the moment you confirm (market open, stop and target on the right side, stop 0.3 to 4 ATR, 1.5R minimum for AI proposals, at most 5% of the account at risk, at most 6 open trades). Manual and AI-confirmed orders have their own scorecard columns. The **Chat with Bwenge** button sits on the chart, and the agent is on by default.

## Technical read

`technicalRead()` in the engine is a measured, deterministic chart analysis (no AI): for D1, H4, H1, M15 (M5 when present) the trend and structure (HH-HL / LH-LL, last BOS or CHoCH), the moving-average stack, RSI, MACD, ADX (trend strength), ATR and whether volatility is compressing or expanding, where price sits in its range (premium or discount), recent candle patterns and RSI divergence; then the nearest support and resistance (clustered swings plus yesterday's and last week's range), a Fibonacci map of the latest swing, a weighted bias from -100 to +100 with its confidence and reasons, the price that would prove the idea wrong, and a plain-language summary ending in a plan. It shows in the Signal tab (with a switch to draw the levels and Fibonacci on the chart), and the agent has a `technical_read` tool, so its answers rest on numbers.

## More than one market (BTCUSD)

A switch next to the price in the header (XAU | BTC; on the phone, the Quotes list) moves the whole app to bitcoin: live history (`/api/history?symbol=BTCUSD`, cached per symbol), the chart, the signals, the technical read and the AI chat and agent (they are told which market they are analysing and read it from a small server cache). Bitcoin trades all day every day, so it is never "closed" and has no gold trading-session or news filter; its costs are a bitcoin spread, not a gold spread (`packages/data/src/symbols.ts`). Bitcoin has everything gold has: its own weekly brief (its week starts Monday 00:00 UTC, so there is no weekend gap; the tile shows the week's change instead), the US news calendar, edge table, signal memory, backtests, paper trading, alerts, the AI bot and every agent tool. Its candles and year of history come from Coinbase's public data (no key). Add a market by adding one entry to `SYMBOLS`.

## AI bot (trades by itself, on paper money or your own MetaTrader account)

The **AI bot** page (More → AI bot; MetaTrader skin: menu → AI bot) is a separate paper account that the server trades with no person involved, on gold and bitcoin. It starts with $10,000 of paper money, in the same simulated book as the Paper tab, with spreads and slippage charged. **Paper money never sends a real order.**

- **Two ways in, one bot.** *AI market entry* (the default, below) opens at market on paper money. *Buy stop / Sell stop* waits: the bot finds a quiet range or candle (the AI picks when it is set to), places a buy stop above it and a sell stop below it with stop, target and size, and when one fills the other is cancelled. Settings: timeframe, candle, one side or both, distance, stop, target, size, expiry, widest spread, most waiting orders, sessions, news and cancel-the-other.
- **Calm or fast.** With *Fast*, the bot takes the smallest one-minute ranges whose stop is at least four times the cost of getting in and out, again and again, at a quarter of the risk each and up to three trades per market. The AI reads the market once an hour for it. On 90 days of Bitcoin minutes it made 2,978 trades and lost 0.085R on each after costs, so the screen says so and real money is confirmed separately.
- **Two accounts, one choice.** *Paper money* fills from live prices with spread and slippage. *Real money* sends the same orders to the owner's MetaTrader 5 through the add-on, and every status, fill price and result comes from the broker. The settings are the same. Switching asks first, cancels waiting orders, moves nothing, and an open trade stays in the account it was opened in.
- **What real money needs.** The owner or an admin, a confirmation, a connected account, and in the add-on both `AllowTrading` and `AllowBot`, which come turned off. The add-on watches expiry and cancel-the-other by itself if the connection drops. Try it on a demo account first.
- **AI use.** The AI looks at a setup only after the rules found one. `BOT_AI_CALLS` (48 a day, 0 for none) and `BOT_AI_MODEL` set the limit and the model; without it the rules decide alone.

- **Training.** Each market has its own learned model (the Outlook predictor) trained on that market's move book: every M15 close in the stored year of history, labelled by what a 1.5 ATR stop and 1.5R target did within 48 candles. It retrains on every new closed M15 candle (cheap: one logistic regression) and is judged walk-forward: trained on the oldest 70%, scored on the newest 30% it never saw. "Train models now" forces a refit.
- **Two brains.** *Model*: opens at market only when the model's lean is clear **and** its walk-forward check says it beats guessing on that side; stop 1.5 ATR, target 1.5R, out after 48 candles (12 hours). *Engine*: copies the rule engine's live signals. Each brain holds at most one trade per market.
- **Limits.** 1% risk per trade (0.25–2%), stops for the UTC day after -3R, no trades when the market is closed, the data is missing or delayed, or high-impact news is near, and it respects the trade memory's warnings.
- **Seeing it.** Its open trades are drawn on the chart as `BOT BUY/SELL` with entry, stop and target; the page shows equity against the start, the curve, a scorecard per brain and per market, each model's quality and current chances, and a log of every decision and skip. Opens and closes are pushed to all devices.
- **Honest verdict.** Under 30 finished trades it says "too early to judge"; after that it gives the result with its uncertainty. A simulated profit is not proof of a real one.
- **Control.** `GET /api/bot`; `POST /api/bot/control | look | drop | fund | train` (header `X-Requested-With: bwenge`). With a login on, only the owner (password login) or `ADMIN_EMAIL` or the emails in `BOT_ADMINS` (default: `TRADER_ALLOWED_EMAILS`) can change it; everyone signed in can watch. `BOT=off` stops it. State lives in `data/bot.json`, the account in the paper book under the user `bot`. The agent's `bot_status` tool answers "how is the bot doing?".

## Updating the server

`bash bwenge-trader/deploy/update.sh` on the server gets the newest main, builds, restarts, and then asks the running site which version it is. `update.sh lite` installs Lite too. It never deletes changes made on the server: it stops and names them. From outside, `/healthz` says the version and whether Lite is ready (`null` means it is not set up).

How the brains think and learn is shown to the owner only. Other people see the results. **Admin > Models** has every model on one page: whether the free AI and the main AI answer (with a button that asks a real question), and for each brain its score day by day on candles it had not studied, next to guessing. The server asks the free AI itself when nobody did for an hour; after two failures in a row the owner gets an email. The history is in `models.json` in the data folder.

## Risk manager

Fixed rules over every trade the AI takes by itself (`risk.ts`, `riskDesk.ts`). It never picks a side and never makes a trade bigger. 0.5% of the account a trade, 1% for trades that move together (measured from the last 60 days), nothing new when the day could end more than 2% down or the week more than 5%, counting what the open trades can still lose. A way of trading that lost over its latest trades (100 or more) is paused, and is followed on until it earns its place back. Prices that jump over a stop can lose more than planned.

It works on paper: the same trades are counted with and without the rules in the admin, under Models. It is also ready to stand in front of the bot's real buy stops and sell stops (`pending.ts` asks `hold`). The owner can switch that on only after the bot's stops passed on paper: 200 trades, 12 weeks, a clear profit, never more than 10% down, and a trade in the last 30 days. It can make a real order smaller or hold it back, and says no when a risk on the account is not known. Until then real orders work as before. It never switches real trading on, and the AI's own watch still has no way to place an order.

Both AIs know these rules (`riskMind.ts`). Asked about its own risk, the AI reads out the rules, where they stand now and what they came to. Sums about risk (win rate with risk to reward, break even, losses in a row, winning back a loss) are worked out in code and never by a model. The lessons for the next training of the chat model are in `brain/chat/risk.ts`.

On old prices (15 coins, hourly, 2021 to 2026, 0.15% costs) the watch's own rules lost about 0.05 for each 1 at risk. Without the rules an account fell 98%. With them the falls were 53% (2021 to 2023) and 23% (2024 to 2026), and the worst day went from 16% to about 2%. So the rules keep losses small, they do not make a losing way win. Staying out of the weekdays, hours and markets that lost did not help, so those are shown and not acted on. With every edge taken out, luck passed the exam 0 of 32 times in two years.

## Movement specialist (coins, over a day)

Every hour it reads the last month of hourly candles of every coin and says how far each one may move in the next 24 hours. When it is sure, it also says which way for the next 12 hours, and follows that call on paper. It has no way to place an order. `MOVEMENT=off` removes it. The code is `movement.ts`, `forest.ts` and `movementDesk.ts`; its test is `apps/server/brain/movement.ts`, which uses the same functions.

- **How far: good.** On eight half-years it never saw (January 2023 to December 2026, 15 coins) it explains 57% of the differences in size. Yesterday alone explains 28%. About 7 days in 10 end within the size it gives.
- **Which way: not proven.** Its sure calls were right 57% of the time and won 0.17% each after costs of 0.15%. Counted by day, the gain could still be luck, and it lost in four of eight half-years. Twelve hours was chosen on 2023 and 2024 and did better than a day again on 2025 and 2026; 4 hours did not pay its costs, and telling which coin beats the others was right 58% of the time and earned nothing. So it is on paper, and is judged after 30 days with calls.
- **Days count, not calls.** Coins move together, so ten calls on one day are close to one.
- **It improves itself.** Once a week it studies five years of candles again, in a thread of its own, and keeps the new version only when it is better on the last four weeks, which neither version had studied.

## Trend brain (coins, over weeks)

Once a day it looks at every coin's last 1, 4 and 13 weeks and buys a little of each one that points up. It stays out of the rest and never sells short. It has $10,000 of paper money in a book of its own (`trend.json` in the data folder) and no way to a broker, whichever way in the bot uses. The bot's switch and its own switch stop it; `TREND_BRAIN=off` removes it.

- **Size and stops come from a trained forecast of the move** (`apps/server/brain/trend.json`): how far a coin usually moves over the next week. A wilder coin gets less money, and the emergency stop sits three expected weekly moves away. On weeks it never saw since 2021 it explains 52% of the differences on the app's coins; last month alone explains 41%. The other brains keep the stops they were trained with.
- **On the past** (15 coins, January 2021 to December 2026, 0.1% on every change, each year forecast from the years before): 19% a year, Sharpe 1.33, worst fall 18%. Holding the same coins: 39% a year, Sharpe 0.81, worst fall 87%. A coin toss in place of the trend loses money. By year: +93%, -8%, +18%, +26%, +2%, +3%.
- **Read this with care.** Most of the gain is from 2021. Coins that are known today were chosen, which flatters the past. "Buy only" was chosen after seeing that selling short did worse (Sharpe 0.85).
- **It improves itself.** Once a week it learns the move forecast again from about five years of candles, the newest counting most, and keeps the result only when it is clearly better on the last nine weeks, which the new one never saw. On the past this gave 52.4% against 52.2%: a small gain, mostly a guard against a market that changes. The rule for buying does not change by itself.
- **Training it again:** put 4-hour candles of each coin in a folder and run `tsx brain/trend.ts <folder> brain/trend.json` in `apps/server`. It prints the test above, using the live bot's own code.

## IFA brain (candles and chart patterns)

A neural network of 4.8 million numbers with the body of the IFA language model (GPT style, 256 wide, 8 heads), reading candles in place of words. It runs on the server in its own thread; without `apps/server/brain/ifa-brain.bin`, or with `IFA_BRAIN=off`, everything else works as before.

- **When the main AI fails.** A refused key, no credit, a limit or a busy hour: Lite answers in the same reply and the free answer is not used up. The main AI is left alone for a minute, or 15 when its key or credit is the problem. The owner sees the reason under Lite and in the admin page, next to AI.
- **As an agent.** Drawing, alerts, opening a market, the signal, a trade plan, position size, the scan, news, a backtest and paper orders work with Agent on. `liteAgent.ts` reads plain requests with rules and answers at once without the model; what the rules do not know, the model turns into a list of tools (`PLAN_SYSTEM` holds its lessons). Paper orders and Auto are never started by the model's choice, only by a clear request, and a price is only used if the person typed it. Signals that were not opened stay hidden.
- **Scripts.** `litePine.ts` holds working starts. Lite changes the nearest one, and only a script that runs is shown.
- **What it knows.** `packages/engine/src/chartPatterns.ts` finds the 20 classic shapes from numbered turning points (triangles, wedges, rectangles, flags, pennants, cups, head and shoulders, double and triple tops). The network learned those, and what a buy and a sell on each candle came to (stop 1.5 ATR, target 1.5R, 48 candles).
- **In the bot.** A third brain beside the model and the rules. Paper money only. It trades a quarter of the size until it has beaten guessing on newer candles.
- **It keeps learning.** Once a day for every market, one market each twenty minutes, whether or not anybody looks (`IFA_LEARN=off` stops it): from every fourth finished candle, from its own trades, and from the moments people open paper trades. For those it keeps the market and the candle, never who, and the market decides how they ended. At most 20 a day from one person. A person switches it off with **Teach the AI** in the paper account, and the privacy page says so.
- **It grows.** Lessons add neurons, 8 at a time up to 64 a side. A change is kept only when it is clearly better on newer candles.
- **It proposes.** On the 15-minute chart, `/api/ifa` offers a clear shape; **Draw** puts it on the chart. The AI agent reads the same through `pattern_read`. Neither can place an order.
- **How good it is.** Trained for 12,000 steps on a Colab GPU. Final test on 492,864 candles from March 2026 on that taught nothing (0.50 is guessing, 1.00 is perfect): shapes 0.85 on average, from 0.79 (head and shoulders) to 0.95 (bull pennant); buy 0.502 and sell 0.502, which is guessing. An earlier brain (2,600 steps) had 0.78 on the same candles. So it finds and draws shapes, and gives no buy or sell lean until its own record on a market earns one.
- **On a GPU.** `train-on-colab.ipynb` does all of the below on Google Colab and keeps its progress in Google Drive.
- **Training it again.** In `apps/server/brain`: `lessons.ts` turns candles into lessons, `train.py` trains, `calibrate.py` keeps its buy and sell chances as sure as it has earned, `judge.py` gives the final exam on candles it never saw, `export.py` writes the file. `train.py --from <folder>` starts from trained IFA text weights.

## Lite (the free AI on our own server)

Qwen3.5 (Apache 2.0), run by llama.cpp as the service `fidx-lite`, reachable only from this machine. `bash bwenge-trader/deploy/setup-lite.sh` installs it and sets `LITE_URL`; `... setup-lite.sh off` switches it off. Without `LITE_URL`, or while the service is down, everything works as before.

- **Who gets it.** Anyone can choose Lite under AI in Settings. It also answers in place of a wall: a free answer that is used, a plan that is used up, credits that ran out, a server without an AI key, or the AI switched off in the admin page. People with their own key keep it. Lite never uses credits. Under each answer, **Ask the main AI** puts the same question to the main one, by the usual rules.
- **What it knows.** The same facts as the main chat, the person's own notes and earlier questions, the trade memory, and `apps/server/src/liteLessons.ts`: add a line there to teach it something.
- **Memory.** Up to 60 turns of the conversation, as many as fit in `LITE_ROOM` tokens (answers up to `LITE_WORDS`, 4096).
- **Guards, in code.** It has no tools, so it cannot place, change or close anything. A price that is not in its facts stops the answer before the price is shown, and it tries once more. An answer that repeats itself is cut. A signal the person has not opened is not given to it at all.
- **Sharing one server.** One answer at a time (`LITE_SLOTS`), eight people may wait, 100 answers a day each (`LITE_PER_DAY`).
- **The exam.** `LITE_URL=http://127.0.0.1:8099 node apps/server/dist/lite-exam.mjs` asks 59 questions through the real code and checks every answer by rule. Run it before changing the model or its rules. Add `name agent` to test 91 requests for the right tools instead; add a line to `agentExam.ts` for every request that went wrong.

## The app by request (`appMap.ts`)

- **One map.** `packages/app-core/src/appMap.ts` lists every page, box and button: its names, what it is for, where it is on a computer and on a phone. A new panel needs a line there; a test fails when something listed cannot be opened, or when an indicator, chart type, layout, range or time zone is missing.
- **Commands.** `readApp` reads a sentence ("add EMA 20, 50 and 200", "replay from March", "Ouvre les paramètres") and gives back what to do. It acts only when it understood all of it. The page does it at once, with no model and no credits. What is left of the sentence goes to the AI.
- **In other words.** When the rules do not know the sentence, Lite names a short command, and the same rules read that. The main AI has the same tools: `use_app` and `app_help`.
- **Limits.** Nothing there can place an order, pay, show a key or sign out. Cancelling alerts and closing paper trades asks first, and so does a setting the AI chose. A trade still needs the person's own yes.
- **Speed.** The time goes into reading, not writing. Lite now gets the person's record and old talks only when the question is about them, and the model keeps answers, tool choices and its own news reading in three places (`-np 3 --kv-unified`), so they do not push each other out. Trend, price and open or closed are answered from the numbers.

## News mind (learns what news does to prices)

It works on the server day and night, with nobody at the screen. `newsMind.ts`, state in `data/news-mind.json`.

- **Reads.** Every headline of the wire, world politics included (`world` feeds in `wire.ts`), is sorted into a kind by Lite when nobody is asking it something. Lite only names the kind; the markets that kind should move come from code.
- **Measures.** Each new story is priced on gold, bitcoin, the euro, the S&P 500, oil and the markets it names, 15 minutes, one hour and four hours later, against an ordinary move for that hour. Nothing is claimed before 20 cases of a kind on a market. Reports of a move ("gold falls") are never counted as news.
- **Finds the reason.** A move of four times the usual hour is looked up in the wire and Google News. Lite picks one headline from a list or none, and the reason is shown in the headline's own words, as *likely* or *possible*. It is a reading of the news and not proof.
- **Answers.** The agent has `why_move`, `news_effect` and `research`. They read only.
- **Emails.** People switch on "New signals" and "Why it moved" for themselves under Settings. Off by default, 10 a day at most, each with a link that ends them. They need the mail service.
- **What leaves the server.** Search words, at most eight, with addresses, numbers and links removed.
- **It does not trade.** What is learned here can only make the bot more careful (see News caution): it opens nothing and makes nothing bigger.

Without `LITE_URL` the same is done by word rules. `NEWS_MIND=off` switches it off.

## Learning loop (the bot learns from its losses)

Losing is expected; repeating the same loss is not. The bot keeps a **lesson** for every finished trade and learns three ways. It learns from the paper trades of the market entry.

- **Lessons.** Each real demo trade and each *shadow* trade is recorded with its session, market state, higher-timeframe agreement and the reason it lost (reversed after working, stopped within two candles, against the trend, no follow-through, tight stop, volatile market). Live lessons count 3x when the model retrains, so recent results steer it.
- **Rulebook.** A rule "skip this setup" or "favour this setup" is written only when at least 25 trades agree, the older and newer halves point the same way, and the 90% interval clears zero. Skip rules block the trade; favour rules raise its size by up to 50%. At most 12 rules.
- **Tournament.** Besides the real champion, the bot runs paper-only *challengers* (wider or tighter stops, longer or shorter targets, a looser entry, and a **random-side control**). Every 6 hours they are compared on their latest 120 trades, with a margin and a 90% interval. A challenger must beat the champion's twin to take over; losers are retired and mutated copies are tried. If the model cannot beat the random control it says so.
- **Diary.** Each UTC day it writes what it learned, shown on the AI bot page under "What it has learned".

Switch it off with `BOT_LEARNING=off` (the champion and rules then stay fixed). State is in `data/learning.json`. It cannot change the safety limits, the daily loss stop or the no-orders rule.

## Learning from answers that went wrong
The app watches its own chat all day (`apps/server/src/chatLearn.ts`). An answer is a possible mistake when somebody presses thumbs down, says it is wrong, asks the same again within minutes, or when it held a price that was not in the facts. Names, emails, numbers and links are taken out, nobody's account is kept with it, and answers about somebody's own trades are not kept at all. People can turn it off in the chat; that also takes back what is still waiting.

The owner sees them at `/admin#answers`, worst first, and writes the right answer or picks what the AI should have opened. Nothing is learned before that. A right answer to a question that does not change with the market is used from the next question; so is a tool. A tool that orders, writes, mails or changes a setting cannot be taught.

For the next training: download the lessons there, read them for private things, lay the file at `apps/server/brain/chat/checked.jsonl` and run `make.sh`. The repository is public, so that file is too. Training still starts by hand, and a new model still has to win the exams.

## World radar

The Brief page has a **World radar** card. The server reads world headlines from free feeds (gold and the Fed, war and sanctions, bitcoin and crypto, the dollar and yields), sorts them into themes (war, rate cuts or hikes, dollar, tariffs, recession, central-bank gold buying, crypto ETF flows, hacks and bans), and weighs each by importance and age (half-life 6 hours). It reports **news heat** (calm, active, hot) and which way the news **leans** for gold and for bitcoin separately. The agent reads the same text. It is keyword reading of untrusted headlines: a hint, never a signal, and it places no orders. `TRADER_RADAR=off` disables it.

### News caution (the bot gets careful)

The bot scores how risky the moment is from the next big US event (closer is worse), the World radar heat, a volatility spike (ATR against its recent average) and which way the news leans. *Careful*: 40-60% size, stops 1.25x wider (lots shrink so the money at risk stays small), shorter holds, 3-6 points more model edge, and no trade against a clear news lean. *Severe* (several at once): both brains stand aside. Fresh news of a kind the News mind has measured (20 cases or more, and clearly more than an ordinary hour) counts too, and so does the way it usually went. That can only make the bot more careful: it never opens a trade, never makes one bigger, and never relaxes another rule. Every skip says why in the bot's log.

## Drawing tools (TradingView and MetaTrader 5 style)

The chart has its own drawing tools. Drawings are stored as time and price, not pixels, so they stay in place across timeframes, zoom and new candles. They are kept per market in your browser, and **Save** puts them in your chart memory.

- **Tools:** trend line, ray, extended line, horizontal line and ray, vertical line, parallel channel, Fibonacci retracement and extension (levels with prices), rectangle, arrow, long and short position (target, stop, percent, R:R; drag the handles), measure (price change, percent, candles, time) and text.
- **Desktop:** a tool rail on the left of the chart, with a flyout per group, magnet (snaps to open/high/low/close), keep drawing, show/hide, undo, redo and remove all. At the bottom is **full width**, which hides the side panel.
- **Circle of tools (MT5):** right-click or long-press the chart (a tap on a phone) and the tools open in a circle; the one you pick starts at that point.
- **Editing:** click a drawing to select it, drag it or its handles. The bar above the chart changes colour, thickness, line style and text, and can lock, copy and delete.
- **Keys:** Alt+T trend, Alt+H horizontal, Alt+J horizontal ray, Alt+V vertical, Alt+F Fibonacci, Alt+R rectangle, Alt+L long, Alt+S short, Alt+M measure, Alt+X text; Esc cancels, Delete removes, Ctrl+Z / Ctrl+Y undo and redo.

Code: the pure model is `apps/web/src/lib/tools.ts` (geometry, hit-testing, editing, undo; tested). State lives in `lib/useUserDrawings.ts`, and the chart pieces are in `components/chart/` (layer, interaction, rail, circle, object bar).

## Charting tools

- **Chart types (18):** candles, hollow, Heikin Ashi, volume candles, bars, high-low, line, markers, step, area, HLC area, baseline, columns, Renko, line break, range, Kagi, point and figure. Volume, volume by price, percent and log scales.
- **Indicators (90)** in `apps/web/src/lib/studies.ts` and `studyLib.ts`; the maths is `ta` in `packages/engine`. Up to 25 on a chart, saved as named sets.
- **Drawing tools (67)** in `lib/tools.ts` and `lib/toolsMore.ts`.
- **Scripts:** a small formula language (`lib/script.ts`): `x = ema(close, 9)`, `plot`, `hline`, `buy`, `sell`. It runs in its own interpreter, never as JavaScript, and tells how its buys and sells went before costs.
- **Several charts** (up to 8, linked crosshair), **compare** (up to 5 markets), **replay** with practice trades, ranges and go to date, picture and CSV, object list, own market lists.
- **Screener and map:** `GET /api/screener?tf=H1`, from candles the server already holds. The rating (`packages/engine/src/rating.ts`) sums up 24 indicators. It is not one of the platform's signals.
- **Alerts:** `POST /api/watches/add`: price, candle close, RSI 14 and EMA, on 5m to 1d. The server checks them with the page closed.

Browser check: `node apps/web/qa/pro-qa.cjs` against a server with live data (`BASE`).

## Live prices without a key

Every market streams from Hyperliquid's public order books: gold, silver, platinum, oil, gas, copper, the S&P 500, the Nasdaq 100, EUR/USD, GBP/USD, USD/JPY, 15 coins and 18 US stocks. There is no account, no key and no bill.

- **Stream:** one socket carries every market. The server sends a chart its ticks within about 40 ms (`GET /api/live/stream`) and every list the changed prices four times a second (`GET /api/prices/stream`). It pings the line and reconnects by itself.
- **Candles:** the last 5,000 of each size (about 52 days of M15). Scrolling left on the chart loads older ones (`/api/history?before=`). Requests stay inside the public limit, and a person waiting goes before background work.
- **What the prices are:** contracts that follow the real price, not the exchange's own tape. They trade day and night, so candles and ticks from hours when the real market is closed are left out. A broker can quote slightly differently.
- **Thin markets:** a market whose recent candles are mostly flat is shown but never called a buy or a sell.
- **More currency pairs:** `KRAKEN_DATA=on` adds AUD/USD, USD/CAD and USD/CHF, and uses spot EUR/USD and GBP/USD. Kraken's terms ask for its written permission first (marketdata@kraken.com), so it is off by default.
- **`LIVE_DATA=off`** runs the demo only.

Code: `packages/data/src/{hyperliquid,kraken,symbols}.ts`, `apps/server/src/{marketData,ticks,board}.ts`, `apps/web/src/lib/markets.ts` (all tested).

## Chart types and scales

The button next to the timeframes switches between candles, hollow candles, Heikin Ashi, bars, line and area, and turns volume on or off. The corner of the chart has percent, log and auto scale. The choice is remembered on the device. Levels, drawings and signals always sit on real prices, whatever the type. Code: `apps/web/src/lib/look.ts`.

## Indicators

**Indicators** in the bar under the chart (or the `/` key) opens a searchable list. Indicators that follow price sit on the candles. Oscillators each get their own pane under the chart, and you can drag a pane's top edge to resize it. At most 12 indicators can be on a chart. They are the same on gold and bitcoin and are kept in your browser.

- **On price:** EMA, SMA, VWAP (resets daily at 00:00 UTC), Bollinger Bands, Donchian channel.
- **In a pane:** Volume with its average, RSI (70/50/30), MACD (line, signal and coloured histogram), Stochastic (80/20), CCI (±100), ATR, ADX (25/20).
- **Legend:** each pane lists its indicators with their values. The values follow the crosshair, or show the last candle. Hover a line (or look on a phone) for hide, settings and remove. A hidden indicator stays in the price pane's legend, dimmed, so you can bring it back.
- **Settings:** lengths and colours, with Defaults, Remove, Cancel and Apply. The chart changes only on Apply.
- **No volume:** the gold feed has no volume. VWAP then weights every candle equally and says so, and Volume shrinks to a thin strip with a note.

Drawing tools work only in the price pane. Code: the maths is in `apps/web/src/lib/studies.ts` (tested), the list is in `lib/useStudyList.ts`, and the chart side is in `components/chart/useStudySeries.ts`, `StudyLegend.tsx` and `StudyDialogs.tsx`.

## Chart memory (the AI remembers you)

Every person gets their own memory on the server (`data/person-memory.json`), so it follows them across devices:

- **Every order**: the chart when it was placed (candles and levels), and the chart when it ended, with the result (target, stop, never filled, closed by you), R and dollars. Failed buys and sells are marked as failed.
- **Every refusal**: orders that could not open, and why.
- **Every AI analysis** that drew levels or planned a trade, with the question you asked. Every question and answer is also kept as a conversation.
- **Charts you save**: the Save button under the chart keeps the candles, what is drawn and the AI plan, with an optional note.
- **Notes**: say "remember I only trade London" (or add one on the Memory page) and the AI applies it in every answer.

The **Memory** tab lists all of it, with filters (Failed, Wins, Trades, AI analyses, Saved), search and a market filter. Opening an entry redraws that chart as it was, with the trade box. You can ask the AI about it or delete it.

The agent receives your notes, record and latest failures with every question. It has three extra tools: `remember`, `chart_memory` (past charts: failed, wins, trades, analyses) and `past_conversations`. Nobody can see another person's memory. Each person keeps up to 800 charts; the oldest analyses go first, and trades are kept longest.

API: `GET /api/charts?show=&symbol=&q=` (list, no candles), `GET /api/charts/:id` (one chart with candles), `POST /api/charts/save|delete|remember|forget` (with the `X-Requested-With: bwenge` header).

## Signal memory

Every signal from the year of real gold history, the winners **and** the losers, is stored with numbers that describe the market when it appeared: trend, average stack, RSI, trend strength, MACD and volatility on D1/H4/H1/M15, where price sat in the range, distance to support and resistance, and the session (31 numbers, `packages/engine/src/features.ts`). The agent's `recall_similar` tool compares the market now with that memory (cosine similarity, same direction) and reports how the most similar past setups ended next to the base rate. It is evidence about the past, not a forecast.

- Winners only would make the agent overconfident, so the memory keeps everything. `GET /api/memory/export.csv` downloads all signals, `?won=1` only the winners (also buttons in the Brief tab).
- `GET /api/memory` includes an honest check: the oldest 70% rate the newest 30%, and it says whether better-rated setups really did better. Expect "no clear edge" to be a common answer.
- Rebuilt weekly after the edge table, stored in `data/memory.json`. No outside embedding service is used. Bitcoin has its own (`data/memory-btc.json`).

### The move book and live learning

- **Every possible buy and sell** (`data/moves.json`): on every hour of the year of history, a hypothetical buy **and** sell (stop 1.5 ATR, target 1.5R, 48 candles to play out, spread charged) is stored with its 31-number market vector, the reason (bias, regime and the three strongest reasons the measured read gave) and what happened next. The numbers use closed candles only; a test cuts the history and checks that every earlier vector is unchanged. It tops up every 6 hours. `GET /api/memory/export.csv?book=moves` downloads it.
- **Live outcomes**: every live engine signal that finishes (target or stop) is added to the signal memory with its reason, win or loss. A weekly rebuild keeps them.
- The agent reads both books through `recall_similar`: the nearest past setups in the same direction, how they ended, and the base rate beside them.
- **Time zones**: View menu → Time zone. Server data stays UTC. The chart axis, crosshair, lists, and paper history follow the chosen zone (default: your device). Sessions are fixed UTC hours.

### Outlook (the learned model)

`apps/server/src/predict.ts` fits a small logistic regression on the move book, separately for buys and sells: the 31 market numbers in, the chance the trade ends in profit (stop 1.5 ATR, target 1.5R) out. It is trained on the oldest 70% and judged on the newest 30% (AUC, Brier score against guessing the base rate, best-third vs worst-third win rate). It only "leans" when that test says it beat guessing **and** the expected R is positive; otherwise the card says "No edge". `GET /api/outlook`; the agent's `recall_similar` includes the same view. Signal tab → Outlook card. The "Chat with Bwenge" chart button now shows only when the side panel is hidden (chart-only view).

### Live chart that moves

Before, the live chart refreshed only when a 5-minute candle closed, so the forming candle sat still. Now the browser asks `GET /api/live` every 5 seconds. The server shares **one** call between everyone watching (default every 10 s; `LIVE_TTL_SECONDS`), stops calling when the market is closed, and caps itself at `LIVE_DAILY_BUDGET` calls a day (default 400) so the free plan (800/day) keeps room for history, BTC and alerts. The forming M5 candle is folded into M15, H1, H4 and D1, the last bar moves (and a new one starts at the bucket change), and the chart follows when you are at the right edge. A paid Twelve Data plan lets you set `LIVE_TTL_SECONDS=5` for near-tick movement.

### Instant: live stream and the free price-endpoint fallback

- **Push, not poll**: `GET /api/live/stream` (Server-Sent Events). Every tick is pushed to open charts (batched to about 8 a second, one shared subscription, a ping every 15 s, at most 300 viewers). The browser folds each push into every timeframe and tells the rest of the app at most 4 times a second. Polling `/api/live` stays as the fallback and pauses while pushes arrive. If the server has no feed, the stream route answers 404 and the page just polls.

### The agent can watch the market and alert you

The agent used to say "I can't watch the market or send alerts". Now it has a `set_watch` tool (gold and BTC): `above` / `below` (price touches the level) or `close_above` / `close_below` (an M5, M15 or H1 candle **closes** beyond it, never the forming one). It only accepts a level on the far side of the current price and within 15%, at most 3 per answer, 10 active per person, up to 7 days (default 24 h).

- The server saves the alert for the person (`data/watches.json`) and checks it **every 15 seconds while the market is open, with no one at the screen**. Only symbols that have an active alert use any data calls (cached 25 s). Gold uses the real-time ticks when they flow.
- When it fires it sends an **email only to the person who set it**: the address of their signed-in Bwenge account (taken from the signed single-sign-on ticket; the browser cannot supply one). No push, no other address. The owner's password login has no account address, so the owner's alerts go to `ALERT_EMAIL_TO`. Email needs `RESEND_API_KEY` or `SMTP_HOST` (no longer tied to `ALERT_EMAIL_TO`); if there is no way to email someone, the chat says so when the alert is set.
- Optional `recheck`: the agent re-reads the market when the alert fires and sends a two-sentence follow-up. Capped by `WATCH_RECHECK_PER_DAY` (default 4), paid by the server key.
- The chat shows an "Alert set · …" chip with Cancel; `GET /api/watches` lists yours.

### Bitcoin ticks, and a chat that never looks stuck

- **The chat shows progress at once.** The agent now streams each step as it happens ("Read the market…", "Read the technicals…") on the thinking line, and the answer is revealed in about half a second instead of dropping in (instantly with reduced motion). The page asks for the stream with `Accept: application/x-ndjson`; plain JSON still works.

### Candle countdown

Like TradingView, the chart shows the time left in the forming candle under the last price: `05:00` down to `00:00` on a 5-minute chart, `mm:ss` up to an hour, `h:mm:ss` above (M15, H1, H4, D1 follow the timeframe). It is green or red like the candle, sits on the price scale, and is hidden whenever the newest candle is not the one forming now (market closed, replay or demo, stale data). `apps/web/src/lib/countdown.ts`.

### The agent on Bitcoin, drawings that stay, and a steadier countdown

- **Bitcoin answers were blind** because the agent fetched its own candles with a burst of four vendor calls, which the free plan's rate limit refused, and the failure was swallowed. It now reads the same cached candles the chart already loaded (no second burst). If there are none at all it says so plainly ("BTCUSD data is not loaded because the data provider is rate limiting…") without spending any credits.
- **Ask it to draw** and it always draws: the nearest support and resistance, the measured zones, and the zone to wait in (labelled "Wait for entry"), even when it proposes no trade; with a clear setup it also plans the entry, stop and targets. It never invents levels when a tool returns no price.
- **Drawings stay**: what the AI drew is kept on this device per market (up to a week) and survives reloads and switching between gold and Bitcoin, until you press × on the AI layer bar or it draws again.
- **Countdown** is counted on the candles' own clock, so it keeps running when the data vendor is a candle or two behind; it hides only when the newest candle is old (market closed, replay, stale data).

### One set of facts for every answer

Every answer about a market starts from `apps/server/src/marketFacts.ts`. It works out, once per question and from closed candles only: the trend of each timeframe, the move of today, one verdict (Buy, Sell or No trade), the levels, and the source and time of the prices.

- **Verdict.** Buy or Sell only where a method passed its test on that market. Everywhere else No trade, with both sides of a possible break in full: candle, trigger, stop, target, what cancels it, and the word untested. The own watch goes on practising on paper, but its side is not told.
- **Levels** come from the candles on the person's chart and the next bigger size. A tested method keeps its own candles, and says which.
- **Reasons.** Only a reported one with a source and a time. Otherwise: no confirmed reason. Prices older than 30 minutes in an open market mean No trade.
- **The check** (`answerCheck.ts`) reads each sentence of an AI before it is shown. A wrong trend, a second verdict, half a setup or an unsourced reason ends it there, and what code wrote stands. It reads words, so an unusual wording can still slip past. It knows English best, and some French, Spanish and Swahili.
- **The break rule** on 5-minute, 15-minute and 1-hour candles did not pass (`breakLab.ts`, `breaks.ts`): with spread and slippage it lost before 2025 with every stop and target tried, and it has no proven gain since. It stays labelled that way. There is no Silver history to test on yet.
- **Tests** run on real prices saved in `apps/server/src/fixtures/ask`: a rally inside a downtrend, a range, a breakout, a big move without news, and old prices.

### A chart assistant that does what you ask

- **Instant drawing, no model, no credits.** Typed commands are handled in the browser the moment you press Enter: `draw a line at 48,000`, `support at 47,000 and resistance at 49,000`, `draw a zone from 47,500 to 47,800`, `draw a trend line from 47,000 to 48,000 over 50 bars`, `draw fib from 46,000 to 48,500`, `clear all drawings`. A price more than 30% from the market is refused politely, and questions or analysis requests still go to the agent (`apps/web/src/lib/drawcmd.ts`).
- **More to draw.** Sloped trend lines (optionally running on to the right edge), Fibonacci retracements, vertical markers and text notes join levels and zones. The agent gives positions as "bars ago", never timestamps; every mark is checked in code (near the price, within the last 400 candles, at most 12) and drawn in violet. New drawings join the old ones (deduplicated, at most 40) and stay on the chart across reloads until you clear them.
- **More the agent can do.** `clear_drawings`, `position_size` (lots, or coins on Bitcoin, for a dollar risk), `set_view` (switches timeframe and chart detail on your behalf) next to drawing, alerts, trade plans, paper orders, backtests, news and memory. The prompt lists them all and tells it to do the request, or say in one sentence what it cannot (a real order, your screen).
- **Memory for Bitcoin too.** Bitcoin gets its own book of every possible buy and sell (`data/moves-btc.json`, built from the M15 candles kept in `data/btcusd-m15.csv`), its own learned Outlook model and its own recall, each judged on newer data and charged Bitcoin's own spread (12) instead of gold's (0.3). The agent's `recall_similar` and the Outlook card now work on both markets; `GET /api/outlook?symbol=BTCUSD`, `/api/memory?symbol=BTCUSD`, `/api/memory/export.csv?book=moves&symbol=BTCUSD`. The first build takes a few minutes in the background; the journal prints `bitcoin move book built: N possible entries`.

### Email, set up properly

Emails come from **signals@fidxtrade.com** once `PUBLIC_URL` is on that domain, and from trader@bwenge.space before that or while the new domain is not verified (`ALERT_EMAIL_FROM` overrides it), with a plain-text twin, in the one card design every email uses. Each alert goes only to the person who set it (their signed-in Bwenge address; the owner's go to `ALERT_EMAIL_TO`).

1. Make a free account at resend.com, add the domain `fidxtrade.com` (Domains, Add), and add the DNS records it shows (SPF, DKIM and a return path) at your DNS host. Wait until Resend shows the domain as *Verified*.
2. Create an API key (Sending access) and put it in `bwenge-trader/.env` as `RESEND_API_KEY=...` (never in the repo or in chat). Any SMTP server also works: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`.
3. Restart the service and send yourself a test: `cd /opt/nexus/bwenge-trader && set -a && . ./.env && set +a && node apps/server/dist/mailtest.mjs you@example.com`.
4. Until the domain is verified, test to your own Resend address with `ALERT_EMAIL_FROM='Bwenge Trader <onboarding@resend.dev>'`.

Whether or not email is set up, a fired alert also shows as a banner on the page (and as a system notification if you allow it).

Every email (welcome, signals, results, price alerts, order receipts, the evening review, sponsor letters) is one design: black, the logo, what happened, the trade as a ladder of prices in chart order, the chart, one button and small print. It lives in `packages/notify/src/card.ts`, with a plain-text twin.

### More timeframes, and a tidier AI toolbar

- **Timeframes:** M1, M3, M5, M10, M15, M30, H1, H4, D1. M5, M15, H1, H4 and D1 stay on the bar; the **···** button next to them opens the rest (1, 3, 10 and 30 minutes), and a chosen one is shown on the bar. No data vendor serves 3 or 10 minutes, so the app builds them: **3 minutes from 1-minute candles, 10 from 5, 30 from 15** (the forming candle included), recomputed as ticks arrive and counted down like the others. The 1- and 3-minute charts need live ticks and history, so they are offered on live data only; demo and file replays offer 10 and 30. Each timeframe has its higher-timeframe bias (M1/M3→M15, M10→H1, M30→H4). The agent's `set_view` knows them all.
- **AI toolbar:** the loose "Analyse", "Auto", "Out of credits" and "AI layer" pills are now one toolbar (Analyse | Auto, with any problem shown inside it in red) and a small layer chip under it, kept clear of the chat button on phones.

### Design pass (UI and UX)

- **The panel names where you are.** The active tab shows its icon and its name ("Signal", "Brief", "Settings"); the others stay quiet icons. Tabs work with the arrow, Home and End keys.
- **A calmer chart.** Position labels (entry, stop, targets) are small pills at the right end of the box, in the empty space after the newest candle, so they no longer print over candles or each other. Finished signals stay as faint boxes with no text; on a phone only the entry, stop and first target are labelled. The duplicate "BUY/SELL" text on the arrows is gone (arrows only).
- **Loading and failure that help.** Panels show the shape of the cards that are coming (a soft shimmer) instead of a floating "Loading" chip, and a failed load says what happened with one **Try again** button.
- **Feel.** The header price blinks green or red when it ticks, controls press in slightly, panels fade in, scrollbars are thin and dark, and everything respects "reduce motion".

### Instant chart, and the renew link

- **The chart opens at once.** The server saves its candle cache to `data/history-cache.json` and answers from it immediately, even right after a restart or when it has just expired, asking the data vendor in the background (the answer carries `X-Bwenge-Stale: 1`); the charts people have looked at in the last half hour are topped up on their own, one vendor request every 8 seconds (inside the free plan's 8 a minute). In the browser, all timeframes load at once and each appears the moment it arrives (the chart draws with the first), a second look a few seconds later picks up what the server was still fetching, and the page starts on live data instead of flashing the demo first.
- **Out of credits sends people to the real renew page** `https://bwenge.space/upgrade?renew=1` (change with `BWENGE_RENEW_URL`), never the internal address the server uses to talk to the main app. The chat button and the toolbar both say "Renew".

## Plans, own AI keys and sponsors

Counting is on when Bwenge billing is connected; the owner's password session and the addresses in `BOT_ADMINS` are never counted.

- **Free:** one AI answer (only when it succeeded) and one live signal, each once. After that the app asks to upgrade or to add an AI key. The server never sends the side or prices of a locked signal, in the lists, the bot, the brief, push or MetaTrader. The browser still holds public candles and the rules, so a technical person could work a signal out by hand.
- **A paid Bwenge plan or credits:** everything open, no ads. Prices come from the main site (`/api/trader/internal/me`), so deploy both.
- **Own AI key** (`apps/server/src/providers.ts`): OpenAI, Anthropic, Google, xAI, DeepSeek, Mistral, Groq, OpenRouter. Checked with the company before it is saved, encrypted in `data/access.json` with the key file `data/access.seal` (back up both together, share neither), used only for that person, never sent back to a browser. It opens AI and signals; ads stay.
- **Sponsors** (`apps/server/src/ads.ts`): the owner adds a name, one line and an https link in Settings, Sponsors. One labelled line appears in Markets and News for people without a paid plan, never on the chart. Text only: no outside scripts, no tracking. Views and clicks are counted.
- **Selling ad space:** sponsors book at `/advertise` (open to anyone) in three places: in the app, at the end of alert emails, and as the broker shown to people with no broker yet. The owner sets the weekly prices and how to pay in Settings, Sponsors, says yes there, and starts the ad when the money arrives. Every step emails the right person. The first prices are only a suggestion.
- `BWENGE_UPGRADE_URL` changes where Upgrade goes (default `https://www.bwenge.space/upgrade`).
