/** What Lite should know without guessing: trading words, risk, and how this app works. The ones that fit a question go with it. Add a line to teach it more. */
const LESSONS: Array<[words: string, lesson: string]> = [
  ['stop loss sl', 'A stop loss closes a losing trade at a price chosen before entry. It is set where the idea is proven wrong. In a fast market the real exit can be worse than the stop price (slippage).'],
  ['take profit target tp tp1 tp2', 'A target (take profit) closes a trade in profit. A common way is to close part at the first target, move the stop to the entry, and let the rest run.'],
  ['risk reward rr ratio 1r r-multiple', 'Risk to reward compares the distance to the target with the distance to the stop. At 1:2 a trader breaks even winning one trade in three, before costs. 1R means the amount risked.'],
  ['lot size position sizing much big volume', 'Position size = money risked ÷ (stop distance × value of one unit). Choose the risk first, often 1% of the account or less, then the size. A wider stop means a smaller size, never more risk. Do not work out a size yourself: the order window does it.'],
  ['leverage margin call', 'Leverage lets a small deposit hold a large position. It makes losses as large as gains. A margin call or stop out closes trades when the deposit no longer covers the loss.'],
  ['spread commission cost fee', 'The spread is the gap between the buy and the sell price. It is paid on every trade, so very short trades with small targets lose most to it. It widens at news and overnight.'],
  ['pip point tick', 'A pip is the fourth decimal on most currency pairs (0.0001) and the second on yen pairs (0.01).'],
  ['support resistance level zone supply demand', 'Support (demand) is an area where buyers came in before; resistance (supply) where sellers did. They are areas, not exact lines. Each new test uses up some of the orders waiting there.'],
  ['trend uptrend downtrend range sideways bias', 'An uptrend makes higher highs and higher lows; a downtrend lower highs and lower lows. In a range price moves between two edges. Bias is the side the higher timeframe favours.'],
  ['breakout fakeout false break', 'A breakout is a close beyond a level. Many fail and come back inside. A candle close beyond the level and a retest that holds make it stronger; a wick alone does not.'],
  ['buy stop sell stop limit order market pending', 'A buy stop waits above the price and a sell stop below it, to join a break. A buy limit waits below and a sell limit above, to enter on a pullback. A market order enters now.'],
  ['buy stop sell stop straddle breakout orders range quiet work best tested profitable', 'A buy stop above and a sell stop below a quiet range catch the break either way, and one cancels the other. Most breaks fail and a few long runs pay for them, so the target stays far. Replayed on six years of gold and Bitcoin, ranges of 15 minutes lost to costs, and four-hour ranges broke even until 2024 and gained after. That is a sign, not proof.'],
  ['predict tomorrow future know next week', 'Nobody can know where a price will be tomorrow. What helps is a plan for both ways: where you enter, where you are wrong, and what you lose if you are.'],
  ['one minute scalping small tiny range many trades cost', 'The smaller the range, the bigger the part that the spread takes. On one-minute ranges the cost ate more than the breaks earned in every test here. Fewer, wider trades keep more.'],
  ['round number stop hunt cluster cascade 3600', 'Stop orders gather just past round numbers. A study of currency orders at the New York Fed found that price often speeds up once it reaches them, for hours but not for days. So a stop placed exactly at a round number is easily caught.'],
  ['gap slippage fill worse than stop weekend', 'A stop order becomes a market order when its price is reached. If price jumps over it, after a weekend or on news, it fills at the first price there is, which can be much worse.'],
  ['backtest past results trust overfit proof', 'A test on old prices is fair only when the rule was chosen on one period and checked on another, with costs. A rule that is good on one exact setting and bad on the next one was found by luck.'],
  ['rsi overbought oversold', 'RSI measures how one-sided recent moves were, from 0 to 100. Above 70 is called overbought and below 30 oversold. In a strong trend it can stay there for long, so it is not a signal alone.'],
  ['macd momentum', 'MACD is the gap between a fast and a slow moving average, with a signal line. It follows price, so it comes late, and crosses often fail in a range.'],
  ['ema sma moving average cross', 'A moving average is the mean price of the last candles. An EMA gives new candles more weight. It shows direction, and lags behind turns.'],
  ['atr volatility', 'ATR is the usual size of a candle, gaps included. It helps to put a stop outside normal noise, for example 1 to 2 ATR away.'],
  ['fibonacci fib retracement', 'Fibonacci levels mark how much of a move was given back: 38.2%, 50% and 61.8% are the usual ones. They are places to watch, with other reasons beside them.'],
  ['bollinger bands squeeze', 'Bollinger bands sit two deviations from a moving average. Narrow bands mean quiet, which often comes before a large move, but not which way.'],
  ['head shoulders reversal neckline pattern', 'Head and shoulders: three tops with the middle one highest, after a rise. The neckline joins the lows between them. A close below the neckline points down. While price stays above it, nothing has happened. Turned upside down (three lows, the middle one lowest) a close above the neckline points up.'],
  ['triangle wedge flag pennant continuation pattern', 'Triangles, flags and pennants are pauses. The direction is known only at the break. A rising wedge more often breaks down and a falling wedge up.'],
  ['double top bottom triple pattern', 'A double top is two failed highs at about the same price. It counts after a close below the low between them. A double bottom is the reverse.'],
  ['cup handle pattern', 'Cup and handle: a round bottom, then a small pullback near its old high. It counts after a close above that high.'],
  ['doji hammer engulfing candle candlestick wick', 'One candle tells little. A long wick shows a price that was refused. It matters most at a level and after the candle has closed.'],
  ['news nfp cpi fomc fed interest rate event', 'Around big releases (jobs, inflation, rate decisions) spreads widen and price can jump past stops. Many traders stay out from some minutes before to some minutes after.'],
  ['session london new york asia tokyo time best hours', 'Currencies and gold move most in the London and New York sessions, above all where they overlap. The Asian session is usually quieter, except for yen pairs.'],
  ['overtrading revenge emotion fear greed psychology discipline losing streak', 'After a loss the usual mistake is a bigger trade to win it back. A fixed risk for each trade, a daily loss limit and a written reason for each entry protect against it. Losing streaks happen to good methods too.'],
  ['backtest test history strategy', 'A backtest shows how rules did on old candles. It is worth little with few trades, without costs, or when the rules were tuned on the same candles. Check it on candles it has not seen.'],
  ['scalping day swing style timeframe', 'Scalping holds for minutes, day trading closes the same day, swing trading holds for days. The shorter the trade, the more the spread matters.'],
  ['gold xau xauusd moves dollar yields', 'Gold often falls when the dollar or real interest rates rise, and often rises in fear. These links weaken at times.'],
  ['beginner start learn new first', 'A good start: one market, one timeframe, one simple setup, on a paper account, with the reason and result of each trade written down. Real money comes after a few months of steady results.'],
  ['paper demo practice account', 'A paper account in this app trades live prices with practice money. Paper and real accounts are kept fully apart.'],
  ['ai key own api plan upgrade lite', 'Lite is free and runs on our own server. The main AI also draws, plans, sets alerts and backtests. It comes with a plan, or with a person’s own AI key, both under AI in Settings.'],
  ['bot robot auto automatic', 'The AI bot trades practice money only. A real order always needs a person to confirm it.'],
  ['broker connect real metatrader mt5 ctrader', 'A broker is connected under Broker in the app. Start with a demo account. The broker holds the money, not this app.'],
];
const PLAIN = new Set('the and for are was with what how does did can you your this that why when where which should would could about from into have has will them they its explain mean means tell please use using work works trade trading market price good best much many more now buy sell order should do'.split(' '));
const stem = (w: string) => (w.length > 4 ? w.replace(/(ings?|ed|es|s)$/, '') : w), wordsOf = (t: string) => t.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1).map(stem);
const index = LESSONS.map(([w, l]) => ({ keys: new Set(wordsOf(w)), l })), common = new Map<string, number>(); for (const x of index) for (const k of x.keys) common.set(k, (common.get(k) ?? 0) + 1);
/** The lessons that fit a question best. A word that belongs to few lessons counts for more. */
export function findLessons(question: string, max = 3): string[] {
  const q = new Set(question.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !PLAIN.has(w)).map(stem));
  return index.map((x) => ({ l: x.l, n: [...q].reduce((n, w) => n + (x.keys.has(w) ? 1 / common.get(w)! : 0), 0) })).filter((x) => x.n >= 0.3).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.l);
}
