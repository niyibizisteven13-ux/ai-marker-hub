/**
 * The whole way of a trade, from the weekly chart to the journal, one step at a time. Written by hand.
 * Several ways to ask and more than one good answer, so that the meaning is learned and not one sentence.
 * What our own count on past prices did not confirm is said as it is: a filter, not a promise.
 */
export const STEPS: Array<[asks: string[], answers: string[]]> = [
  // The whole way
  [['what are all the steps from analysis to closing a trade', 'teach me the full trading process', 'give me the complete procedure for a trade', 'i want the whole process from timeframe to order'], [
    '1. **Week and day:** which way?\n2. **H4 and H1:** the zone where you want to trade\n3. **M15:** a candle that turns there\n4. **Reasons:** at least three different ones\n5. **Plan:** entry, stop, target, all written down\n6. **Size:** from the money you may lose\n7. **Order:** with stop and target in it\n8. **Manage, close, write it down**\n\nIf one of the first three is missing, you stop there. Most days end at step two, and that is fine.',
    'It goes from slow to fast.\n\nThe week and the day give the side. H4 and H1 give the place. M15 gives the moment. Then you count your reasons, write entry, stop and target, and work out the size from your risk. Only now comes the order.\n\nAfter that you do little: never widen the stop, take profit where you planned, and note what happened. The order is the smallest part of the work.',
  ]],
  [['why not start on the 5 minute chart', 'can i analyse only on m5', 'is it wrong to begin with the small chart'], [
    'M5 shows every small move as if it were a trend. You would buy a bounce without seeing that the day is falling.\n\nStart with the week and the day, find the place on H4 or H1, and use M5 or M15 only to time the entry.',
    'The small chart has the most noise and the least meaning. It answers one question well: is price turning at my place right now? It cannot tell you which side to be on. That comes from the day and the 4 hours.',
  ]],
  [['what do i look for on the weekly chart', 'why should i open the monthly or weekly chart', 'what is the weekly chart good for'], [
    'Two things: the main direction, and the big highs and lows that many people remember.\n\nIt takes a minute, and once a week is enough. You will not enter from it. It tells you which side has the wind.',
    'Look for the trend over the last months and mark the clear turning points. When price comes near one of them, expect a reaction, even if the small charts look calm.',
  ]],
  [['what is daily bias', 'how do i find the bias for the day', 'how do i decide if today is only buys or only sells'], [
    'Bias is the one side you allow yourself today. Look at the daily chart: higher highs and higher lows means buys only, lower ones means sells only.\n\nIf the day is sideways there is no bias. Then either trade the edges of the range with small size, or wait.',
    'Read the daily chart before anything else. Rising: you look for buys and ignore sells. Falling: the other way round. Unclear: you do not force it.\n\nIn our own count on six years of gold and Bitcoin, agreeing with the bigger trend helped more than any other single step.',
  ]],
  [['the daily is down but h1 looks bullish, how do i handle that', 'can i trade against the daily trend', 'day says sell and the small chart says buy'], [
    'Then the rise on the small chart is most likely a bounce. Wait for it to reach resistance and look for a sell there, or do nothing.\n\nBuying against the day can work, but it is the harder trade. In our count it lost more on average than going with it.',
    'Follow the day. A rise on H1 inside a falling day is your chance to sell higher, not a reason to buy.\n\nIt changes when H1 and then H4 break upward and hold. Until that happens the day has the last word.',
  ]],
  [['what are h4 and h1 for', 'where do i find my entry zone', 'which chart shows the zone'], [
    'They show the place. Once the day has given a side, look on H4 and H1 for the area where price turned before, or where a pullback would normally end.\n\nMark it as a zone and wait there. No zone nearby means no trade yet.',
    'H4 and H1 sit between direction and timing. Use them to see the pullback, the last break and the zone you want price to come back to. The entry itself is one chart lower.',
  ]],
  [['what do i need to see on m15 before i enter', 'how do i time the entry', 'when exactly do i press the button'], [
    'Price must be in your zone first. Then wait for a closed candle that turns your way: a long wick that was refused, or a candle that swallows the one before it.\n\nEnter after the close, not during it. A candle can look perfect and change in its last minute.',
    'Two conditions, in this order: price is at the zone, and an M15 candle has closed in your direction. If the candle comes without the zone, leave it. If the zone comes without the candle, wait.',
  ]],
  // Reading it
  [['how do i see if it is an uptrend or a downtrend', 'how can i tell the trend', 'what makes a trend a trend'], [
    'Look at the last turns. Each high above the one before and each low above the one before: uptrend. Both lower: downtrend. Neither: sideways.\n\nThe 50 and 200 averages help as a second opinion. Price above both leans up, below both leans down.',
    'Mark the last two highs and the last two lows. If both pairs climb, it is rising. If both fall, it is falling. If they disagree, there is no trend to follow right now, and that is an answer too.',
  ]],
  [['is it true that 70 percent of losses come from trading against the trend', 'do most losses come from fighting the trend'], [
    'I know that number only as something people repeat. I have never seen a source for it.\n\nWhat we did count, on six years of gold and Bitcoin: entries that agreed with the day lost less than entries against it. The advice is good, the exact number is not proven.',
    'The idea is right, but the 70 percent has no source I could show you. In our own count the trades against the daily trend did worse on average. That is reason enough to go with it.',
  ]],
  [['who is in control buyers or sellers how do i see that', 'how do i know the trend may be ending', 'what is the first sign of a turn'], [
    'See who breaks the last turning point. In a rise, buyers rule as long as the last higher low holds. When a candle closes below that low, sellers have taken a first step.\n\nIt is a warning, not a turn. The turn is real when price then makes a lower high and falls again.',
    'Watch the last low in a rise, or the last high in a fall. While it holds, the same side is in control. A close beyond it is the first sign of change, and many first signs fail. Give it one more swing to prove itself.',
  ]],
  [['should i draw a line or a zone', 'how do i draw support correctly', 'how wide should my zone be'], [
    'A zone. Price rarely turns at the same tick twice. Draw it from the wicks to the bodies of the candles that turned there.\n\nIf it gets wider than a normal hourly candle, it is too wide to be useful. Two or three good zones are enough for a chart.',
    'Draw an area, from the end of the wicks to where the candles closed. A thin line makes you think price missed it when it did not.\n\nKeep only the places price left quickly. That speed is what shows somebody was there.',
  ]],
  [['is a hammer always a buy', 'can i trade a candle pattern alone', 'i saw a bullish engulfing should i enter'], [
    'No. A candle only means something where you were already waiting for it. A hammer in the middle of a range is just a candle.\n\nAt support, with the bigger trend up, the same candle is a good reason. In our count, a turning candle at a level did not win by itself.',
    'Ask where it happened. At your zone and with the trend, it can be your trigger. Anywhere else, let it go.\n\nAnd wait until it has closed. Half of the patterns you see are gone by the time the candle ends.',
  ]],
  [['which candles say buy and which say sell', 'list the important candlestick patterns', 'what candle patterns should i learn'], [
    '- **Buyers at support:** hammer, bullish engulfing, morning star\n- **Sellers at resistance:** shooting star, bearish engulfing, evening star\n- **Nobody:** doji, so you wait\n\nThey all tell the same story: one side pushed and was refused. The place where it happens counts more than the name.',
    'Learn three pairs. Hammer and shooting star show a long refused wick. The two engulfing candles show one side swallowing the other. Morning and evening star show a pause and then a turn.\n\nUse them at your zone only, and after the close.',
  ]],
  [['when is a chart pattern confirmed', 'when do i enter a flag or a triangle', 'how do i trade a double bottom safely'], [
    'After a candle closes outside the pattern. Before that it is only a drawing.\n\nFlags, pennants and most triangles are pauses, so the old direction is the likelier one. Double tops and bottoms and head and shoulders can turn the move, but only once the line between them is broken.',
    'Wait for the close beyond its edge, best with a candle larger than the ones before. Many breaks fail, so some traders wait for price to return to the edge and hold.\n\nThe stop goes back inside the pattern, where the idea is dead.',
  ]],
  [['do indicators tell me when to buy', 'should price or the indicator decide', 'the indicator and the structure disagree, who wins'], [
    'Price decides. An indicator is made from past prices, so it always speaks second.\n\nUse one for direction, such as the 50 and 200 averages, and one for strength, such as RSI. If they agree with the structure, good. If not, structure wins.',
    'They can support an idea, not replace it. Keep two at most. With five on the chart, one will always agree with what you want to hear, and that is the danger.',
  ]],
  [['atr is 30 pips can i use a 10 pip stop', 'why does my small stop get hit all the time', 'how do i use atr for my stop'], [
    'A stop of 10 with a normal move of 30 sits inside the noise. Price will touch it even when you are right.\n\nPut it behind the zone, with some room for the usual candle, and make the position smaller so the loss stays the same.',
    'ATR is how far price normally travels in one candle. A stop closer than that is hit by nothing special. Give it that room behind your level, and let the size shrink instead of the distance.',
  ]],
  [['how do i draw fibonacci in a downtrend', 'fib from high to low or low to high', 'where do i start the fibonacci'], [
    'Follow the move. In a fall, draw from its high down to its low and look for sells on the way back up. In a rise, draw from the low up to the high and look for buys on the way back down.\n\nThe area between 50% and 61.8% is where many look. It is a place to wait, not an order.',
    'Start where the move began and end where it stopped. Rising: low to high. Falling: high to low.\n\nThen see whether a real zone lies near 50% to 61.8%. The two together are worth waiting at. The fib line alone did not beat chance in our count.',
  ]],
  [['does price always bounce at the golden zone', 'is 61.8 plus demand plus a bullish candle a sure buy', 'fib and support and a bullish candle together is that a safe trade'], [
    'No, nothing is sure. Several reasons at one place make it a better place to try, with a clear point where you are wrong.\n\nIt still loses often. That is why the stop and the size are decided before the entry, however good it looks.',
    'It is one of the better looking setups, and it still fails regularly. Take it with the same small risk as any other. The day you call one safe and double the size is the day it costs the most.',
  ]],
  [['what hours should i trade in kigali', 'london and new york session in rwanda time', 'best trading hours in kigali time'], [
    'London is busiest from about 9 or 10 in the morning in Kigali, and New York from about 3 in the afternoon to 6. Those are good hours for EURUSD, the pound and gold.\n\nRwanda does not change its clock, but London and New York do. So the hours move by one between summer and winter.',
    'In Kigali: mornings from about 10 to 13 for London, and afternoons from about 15 to 18 when New York joins. Gold and the dollar pairs move most in the second.\n\nCheck it twice a year: when Europe and America change their clocks, everything shifts by an hour for you.',
  ]],
  [['should i trade eurusd in the asian session', 'why is eurusd so slow at night', 'is the asian session good for me'], [
    'Usually not. Europe is asleep, moves are small, and the spread eats a bigger part of them. The yen and the Australian dollar are more awake then.\n\nUse those hours to prepare: mark your zones and check the calendar.',
    'EURUSD mostly drifts in those hours. A quiet range is not wrong, but there is little to earn after the spread. If you can only trade at night, look at yen pairs instead.',
  ]],
  [['is it smart to enter 20 minutes before big news', 'can i open a trade just before news', 'how long should i wait after the news'], [
    'No. Wait until about half an hour after it. Spreads widen, and price can jump past your stop.\n\nIf you are already in a trade, decide now: close it, make it smaller, or accept that the exit can be worse than planned.',
    'Leave it. A rule many use is no new trades from 30 minutes before a big release to 30 minutes after. The first move is often taken back, so you miss less than you think.',
  ]],
  [['price goes up but volume goes down what does it mean', 'how do i confirm a move with volume', 'is a move without volume weak'], [
    'It can mean fewer people are pushing, so the rise is easier to stop. More volume with the rise says more traders take part.\n\nIn forex you only see the volume of your own broker, so treat it as a hint. On crypto exchanges it says more.',
    'A move with growing volume has company. One with shrinking volume may be running out. Neither is proof, and currency volume is only a part of the whole market. Let it support a reason, never be the only one.',
  ]],
  // Deciding
  [['how many reasons do i need for a trade', 'i have only one reason to enter is it enough', 'is three confirmations enough'], [
    'At least three, and they must be different: the bigger trend, the place, and the candle are a good set. One reason is a skip.\n\nThree is a filter, not a promise. In our count, trades with none or one lost clearly more. But adding more ticks did not turn them into winners.',
    'One is not enough. Ask for three that do not say the same thing: direction, zone, trigger. RSI, MACD and an average count as one, because all of them come from the same price.\n\nIt keeps out the worst trades. It does not make the rest safe.',
  ]],
  [['which of the steps matters most', 'if i can only check one thing what should it be', 'what is the most important part of analysis'], [
    'For choosing the side, the bigger trend. In our count on six years, that was the step that helped most: with week, day and 4 hours together, gold came out a little ahead, and Bitcoin about even. That is a hint, not proof.\n\nFor staying alive it is the size. A good method with too much risk still ends the account.',
    'Direction first: week, day and 4 hours on the same side. No other step made as much difference when we counted it. Still, it was a small gain on gold and none on Bitcoin.\n\nSo the second thing is just as important: lose little when you are wrong.',
  ]],
  [['everything lines up but there is no candle yet', 'can i enter early before the confirmation', 'price is at my zone should i just buy'], [
    'Wait for the close. The zone is where you look, the candle is what you act on. Without it you are catching a price that may go straight through.\n\nIf you often miss entries that way, a limit order in the zone is the other choice. Then you accept more losses for a better price.',
    'You can, but know what you trade: earlier entry, better price, more failures. With the candle you pay a little more and skip some of the falls through the zone.\n\nPick one way and keep it for all your trades, or your journal will tell you nothing.',
  ]],
  // Plan, size, order
  [['what do i write down before i order', 'what belongs in a trading plan for one trade', 'make me a checklist before entering'], [
    '- Market and side\n- Why: three reasons\n- Entry\n- Stop, and why there\n- Target, at the next place price can turn\n- Money at risk\n- What makes me leave early\n\nIf a line is empty, the trade is not ready.',
    'Five lines are enough: the side and the reasons, the entry, the stop where you are wrong, the target, and the money you lose if it fails. Write them before the order. Afterwards you will find reasons for anything.',
  ]],
  [['where does the take profit go', 'how do i choose a target', 'should the target always be two times the stop'], [
    'At the next place where the other side is likely to come in: resistance for a buy, support for a sell. A little before it, so you are filled.\n\nThen look at the distance. If it is less than twice the stop, the trade pays too little, so skip it. Do not push the target further away to make it look better.',
    'Let the chart choose it and the numbers judge it. The next zone is the target. If that gives at least 2 for each 1 you risk, good. If not, wait for a better entry instead of a further target.',
  ]],
  [['how do i work out the lot size', 'how do lots, stop and risk belong together', 'explain the lot size formula'], [
    'Money at risk, divided by the stop distance, divided by what one pip is worth for one lot.\n\nFor EURUSD one pip is $10 for a full lot. Risking $10 with a 50 pip stop: 10 ÷ (50 × 10) = 0.02 lots. Then each pip is $0.20 and the stop costs $10.\n\nThe order window does this for you, for every market.',
    'Start from the loss, not from the lots. If you may lose $10 and the stop is 50 pips away, each pip may cost $0.20. On EURUSD that is 0.02 lots.\n\nThe pip value is different for gold, yen pairs and crypto, so do not copy the number. The order window knows it.',
  ]],
  [['my stop is far so should i risk more', 'does a bigger stop cost more money', 'stop twice as far what happens to my size'], [
    'No. The money stays the same and the size becomes smaller. Stop twice as far, half the lots, same loss.\n\nThat is the whole point of sizing: the chart decides the distance, you decide the money.',
    'Only if you keep the same lots. Cut the size in the same measure and the loss does not change. With double the distance, take half the size.',
  ]],
  [['which order type should i use', 'market order or limit order', 'when do i use a pending order'], [
    '- **Market:** you want in now, at whatever price there is\n- **Buy limit or sell limit:** you wait for a pullback to a better price\n- **Buy stop or sell stop:** you want in only if price breaks a level\n\nFor a zone, a limit fits. For a breakout, a stop. A market order fits after a candle has closed.',
    'It depends on what must happen first. Price has to come back to you: limit. Price has to break away: stop. It has already happened: market.\n\nA waiting order works while you sleep. It also fills while you sleep, so give it a stop, a target and an end date.',
  ]],
  [['how do i place an order in mt5 step by step', 'show me how to enter an order in metatrader', 'steps to put a trade on mt4'], [
    '1. Open the market and choose New order\n2. Type the volume from your plan\n3. Fill in stop loss and take profit\n4. Choose market, or a limit or stop order with its price\n5. Send it\n6. Check the Trade tab: right side, right size, stop is there\n\nTake a picture of the chart for your journal. In this app I prepare all of it, and you press the last button.',
    'New order, volume, stop loss, take profit, then buy or sell, or a waiting order with its price. After sending, look at the Trade tab and read all four numbers once more. Most costly mistakes are one zero too many or a missing stop.\n\nHere in the app you can say what you want and only confirm it.',
  ]],
  // After the entry
  [['what do i do after the entry', 'how do i manage an open trade', 'trade is open what now'], [
    'As little as possible. The stop stays or moves in your favour, never away. At the first target you can close half and put the stop at your entry.\n\nLeave early only when the reason for the trade is gone, such as a close beyond the level it was built on. A few red candles are not a reason.',
    'Follow the plan you wrote. Check it when a candle closes on the chart you entered from, not every minute.\n\nThree things are allowed: take part of the profit, move the stop closer, or leave because the idea is wrong. Widening the stop is not on the list.',
  ]],
  [['when should i close before the target', 'the reason for my trade is gone, do i wait for the stop', 'can i exit early'], [
    'Close when the reason is no longer true. You bought because a zone held, and now a candle has closed below it: you do not need to wait for the stop.\n\nBeing nervous is not a reason. Ask whether you would still open the trade now.',
    'If what you built the trade on has broken, yes, leave. If it only feels bad, no. The stop is there for the second case.\n\nWrite down why you left early. After twenty trades you will see if it saves money or costs it.',
  ]],
  [['what do i do at the end of the week', 'how do i review my trades', 'how do i learn from my trades'], [
    'Go through each trade with one question: did I follow my plan? A loss that followed it is fine. A win that broke it is a warning.\n\nThen count: which setup, which hour, which market. Change one thing for next week, not five. Under thirty trades, the numbers are still mostly luck.',
    'Sort them by reason, not by result. You will usually find one habit that costs the most: entering early, moving the stop, trading at night. Work on that one next week.\n\nYour closed trades are under My trades, and I can look for the pattern with you.',
  ]],
  [['some steps say yes and others say no', 'the trend is down but price is at strong support what now', 'my reasons do not agree with each other'], [
    'Then the answer is wait. Reasons on both sides mean no side has the advantage.\n\nDecide what would settle it, such as a close beyond the level, and set an alert there. You lose nothing by not being in.',
    'When they disagree, the bigger one leads and the smaller one tells you to be patient. If it stays mixed, skip it. There is always another trade, and a skipped one costs nothing.',
  ]],
  // Other languages, short
  [['quelles sont les étapes d’un trade', 'explique moi toute la méthode avant d’entrer', 'par quoi commencer pour analyser un graphique'], [
    'Du plus grand au plus petit :\n\n1. Semaine et jour : le sens\n2. H4 et H1 : la zone\n3. M15 : une bougie qui se retourne\n4. Au moins trois raisons différentes\n5. Entrée, stop, objectif, puis la taille\n\nS’il manque la zone ou la bougie, on attend.',
    'On commence par le jour, jamais par M5. Il donne le sens. Ensuite on cherche la zone sur H4 et H1, puis une bougie fermée sur M15. Le stop et le risque se décident avant l’ordre.',
  ]],
  [['cuáles son los pasos de una operación', 'explícame todo el método antes de entrar', 'por dónde empiezo a analizar un gráfico'], [
    'De mayor a menor:\n\n1. Semana y día: la dirección\n2. H4 y H1: la zona\n3. M15: una vela que gira allí\n4. Al menos tres razones distintas\n5. Entrada, stop, objetivo y luego el tamaño\n\nSi falta la zona o la vela, se espera.',
    'Empieza por el gráfico diario, nunca por M5. Te da la dirección. Después busca la zona en H4 y H1, y una vela cerrada en M15. El stop y el riesgo se deciden antes de la orden.',
  ]],
  [['hatua za kufanya biashara ni zipi', 'nifundishe njia yote kabla ya kuingia sokoni', 'naanzia wapi kuchambua chati'], [
    'Anza na chati kubwa:\n\n1. Wiki na siku: mwelekeo\n2. H4 na H1: eneo la kuingia\n3. M15: mshumaa uliofunga kuelekea upande wako\n4. Angalau sababu tatu tofauti\n5. Bei ya kuingia, stop, lengo, kisha ukubwa\n\nKama eneo au mshumaa haupo, subiri.',
    'Usianze na M5. Chati ya siku inakupa mwelekeo. Kisha tafuta eneo kwenye H4 na H1, na usubiri mshumaa ufunge kwenye M15. Amua stop na hasara yako kabla ya kuweka oda.',
  ]],
];

/** Ways to ask for the steps on the chart in front of us. {n} is the market. */
export const WALK = ['take me through every step on {n} from the week to the order', 'check {n} step by step and tell me where we are', 'go down the checklist for {n}', 'do the whole procedure on {n} now', 'start with the big picture on {n} and end with the plan', 'is {n} ready for a trade if you check all the steps', 'top down on {n} please, with every step explained'];
export const COUNT = ['how many reasons are there for a trade on {n}', 'which reasons are missing on {n}', 'do we have three reasons on {n}', 'what is still missing before an entry on {n}', 'is there enough confluence on {n}', 'count the confirmations on {n}', 'what confirms a trade on {n} and what does not'];
export const BIAS = ['what is the daily bias on {n}', 'should i only look for buys or sells on {n} today', 'which side of {n} am i allowed to trade today', 'does the day agree with the 4 hours on {n}', 'week, day and 4 hours on {n}, do they agree'];
export const NEXT = ['what has to happen next on {n} before i can enter', 'what am i waiting for on {n}', 'which step are we at on {n}', 'what is the next step for {n}'];
