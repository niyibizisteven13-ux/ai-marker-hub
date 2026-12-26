/** Scripts to start from. Written for Fidxtrade. */
export interface Example { name: string; code: string }
export const NEW_INDICATOR = `//@version=6
indicator("My indicator", overlay = true)

length = input.int(20, "Length", minval = 1)
average = ta.ema(close, length)

plot(average, "Average", color.yellow)
`;
export const NEW_STRATEGY = `//@version=6
strategy("My strategy", overlay = true, initial_capital = 10000,
     default_qty_type = strategy.percent_of_equity, default_qty_value = 90,
     commission_type = strategy.commission.percent, commission_value = 0.05)

fast = ta.ema(close, input.int(9, "Fast", minval = 1))
slow = ta.ema(close, input.int(21, "Slow", minval = 1))

if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.close("Long")

plot(fast, "Fast", color.green)
plot(slow, "Slow", color.white)
`;
export const EXAMPLES: Example[] = [
  { name: 'Trend with a trailing stop', code: `//@version=6
strategy("Trend with a trailing stop", overlay = true, initial_capital = 10000,
     default_qty_type = strategy.percent_of_equity, default_qty_value = 90,
     commission_type = strategy.commission.percent, commission_value = 0.05)

length = input.int(50, "Trend length", minval = 5)
breakout = input.int(20, "Breakout candles", minval = 2)
stopAtr = input.float(2.5, "Stop, in ATR", minval = 0.5, step = 0.5)

trend = ta.ema(close, length)
atr = ta.atr(14)
top = ta.highest(high, breakout)[1]
bottom = ta.lowest(low, breakout)[1]

if close > top and close > trend
    strategy.entry("Long", strategy.long)
if close < bottom and close < trend
    strategy.entry("Short", strategy.short)

// The stop only ever moves in the trade's favour.
var float stop = na
if strategy.position_size > 0
    stop := math.max(nz(stop, close - atr * stopAtr), close - atr * stopAtr)
else if strategy.position_size < 0
    stop := math.min(nz(stop, close + atr * stopAtr), close + atr * stopAtr)
else
    stop := na
strategy.exit("Stop long", "Long", stop = stop)
strategy.exit("Stop short", "Short", stop = stop)

plot(trend, "Trend", color.white)
plot(stop, "Stop", color.orange, style = plot.style_linebr)
` },
  { name: 'RSI turns', code: `//@version=6
indicator("RSI turns", format = format.price, precision = 1)

length = input.int(14, "Length", minval = 2)
high1 = input.int(70, "High")
low1 = input.int(30, "Low")

value = ta.rsi(close, length)
up = ta.crossover(value, low1)
down = ta.crossunder(value, high1)

plot(value, "RSI", value > high1 ? color.red : value < low1 ? color.green : color.white)
hline(high1, "High", color.gray)
hline(low1, "Low", color.gray)
plotshape(up ? low1 : na, "Up", shape.triangleup, location.absolute, color.green)
plotshape(down ? high1 : na, "Down", shape.triangledown, location.absolute, color.red)

alertcondition(up, "RSI turns up", "RSI is back above the low line")
alertcondition(down, "RSI turns down", "RSI is back below the high line")
` },
  { name: 'Higher timeframe trend', code: `//@version=6
indicator("Higher timeframe trend", overlay = true)

frame = input.timeframe("240", "Timeframe")
length = input.int(20, "Length", minval = 1)

average = request.security(syminfo.tickerid, frame, ta.ema(close, length))
rising = average > average[1]

var bool up = true
up := rising ? true : average < average[1] ? false : up
plot(average, "Average", up ? color.green : color.red, 2, plot.style_stepline)
bgcolor(close > average ? color.new(color.green, 94) : color.new(color.red, 94))
` },
  { name: 'Swing levels', code: `//@version=6
indicator("Swing levels", overlay = true, max_lines_count = 20)

side = input.int(10, "Candles each side", minval = 2)
keep = input.int(4, "Levels to keep", minval = 1, maxval = 10)

var array<line> levels = array.new<line>()
add(float price, color tint) =>
    levels.push(line.new(bar_index - side, price, bar_index, price, extend = extend.right, color = tint))
    if levels.size() > keep
        line.delete(levels.shift())

top = ta.pivothigh(high, side, side)
bottom = ta.pivotlow(low, side, side)
if not na(top)
    add(top, color.new(color.red, 30))
if not na(bottom)
    add(bottom, color.new(color.green, 30))
` },
  { name: 'Volume that stands out', code: `//@version=6
indicator("Volume that stands out", format = format.volume)

length = input.int(20, "Average length", minval = 1)
factor = input.float(2, "Times the average", minval = 1, step = 0.1)

usual = ta.sma(volume, length)
big = volume > usual * factor
tint = close >= open ? color.green : color.red

plot(volume, "Volume", color.new(tint, big ? 0 : 65), style = plot.style_columns)
plot(usual, "Average", color.white)
alertcondition(big, "Big volume", "Volume is far above its average")
` },
];
