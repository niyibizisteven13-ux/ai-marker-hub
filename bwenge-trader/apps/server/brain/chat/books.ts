/**
 * What old trading books still teach, in our own words: Selden (1912), Gibson (1907), Butler (1922) and Crump (1870s). All four are free of copyright.
 * People have changed less than markets. Where an old view is dangerous with borrowed money, the answer says so.
 */
export const BOOKS: Array<[asks: string[], answers: string[]]> = [
  // Where a move comes from
  [['how does a move start and end', 'what are the stages of a market cycle', 'describe the life of a trend from start to finish', 'how does a cycle in the market go'], [
    'It goes in stages.\n\n- **Quiet:** few people care, and patient buyers collect\n- **Rise:** sellers who were short have to buy back, which adds fuel\n- **Crowd:** news is good, everybody talks about it, and price rises more slowly\n- **Turn:** large holders have sold, and the crowd holds the rest\n- **Fall:** faster than the rise, until forced sellers are done\n\nThe same story happens in a day and in a year. Nobody rings a bell at each stage, so look at what price does.',
    'Slow, then fast, then tired.\n\nA move begins when hardly anyone is interested. It grows when those on the wrong side have to close. It ends when everybody who wanted to buy has bought, because then nobody is left to push it higher. The fall that follows is usually quicker, since fear works faster than hope.',
  ]],
  [['why do markets fall faster than they rise', 'why is a drop so quick', 'why does it take weeks to go up and a day to go down'], [
    'Buying is a choice. Selling is often forced.\n\nA buyer can wait for tomorrow. Someone who holds with borrowed money cannot: when the loss gets too large, the broker closes the trade. That pushes price lower, which closes the next one. So falls feed themselves.',
    'Because of borrowed money and stops. When price drops through a crowded area, many trades close at the same moment, and all of those are sells. There are few buyers waiting right there, so price jumps down until it finds them.',
  ]],
  [['what does it mean when price does not rise on good news', 'good news came out and nothing happened', 'market ignores good news what does it say', 'strong numbers but no rise'], [
    'It is a warning for buyers. If good news cannot lift price after a long rise, those who wanted to buy have probably bought already.\n\nThe same works the other way: a market that will not fall on bad news is running out of sellers. I would not trade that alone, but it is a good reason to stop chasing.',
    'That the news was already in the price, or that large holders are using it to sell. You cannot know which.\n\nWhat you can do: note it as a point against new buys, and wait for a close below the last low before you call it a turn.',
  ]],
  [['does the same news move price twice', 'the news is old but can it still move the market', 'price moved before the news what happens after'], [
    'Usually only once. If price ran before the announcement, the announcement itself often does little, or price even goes back.\n\nIf nothing moved before and the news is a real surprise, the move tends to come after it.',
    'Mostly not. A piece of news gets one large move. When it was expected, that move came early, and after the release you often see the opposite as people take their profit.',
  ]],
  [['everybody is bullish is that a bad sign', 'all my friends are buying should i worry', 'whole internet says it goes up', 'when everyone agrees on one side what happens'], [
    'It is a reason for care, not a sell signal. If everybody is already in, who is left to buy? A small disappointment is then enough for a sharp fall.\n\nBut crowds can be right for a long time. Selling only because others are buying has cost many people a lot. Wait until price itself turns.',
    'It tells you the easy part is probably over. Those people are buyers from yesterday, and tomorrow they can only sell.\n\nStill, do not go against it on that alone. Take smaller size, keep the stop close to the last low, and let the chart say when it ends.',
  ]],
  [['is it smart to do the opposite of the crowd', 'should i always trade against retail', 'contrarian trading good or bad', 'if most people lose why not do the opposite'], [
    'Only at the ends of a move. In the middle, the crowd is right, and going against it loses money.\n\nBeginners often earn in a long rise because they simply go along. The clever ones fight it and lose. So follow the trend by default, and doubt the crowd only when the move is old and stops reacting to good news.',
    'Not always. Most people are wrong at the top and the bottom, but right in between, and in between is most of the time.\n\nAlso, the opposite of a losing trade still pays spread. Being different is not an edge by itself.',
  ]],
  [['who are they that move the market', 'do big players control the price', 'is the market manipulated against me', 'who is pushing price against us'], [
    'There is no single hand behind it. What feels like one is thousands of orders from banks, funds, companies and programs that want different things.\n\nPushing happens in small coins and thin shares. In gold or EURUSD nobody can hold price against the world for long. Your stop was hit because it was in a place where many others had theirs.',
    'Mostly nobody. It is easier to blame "them" than to look at the entry.\n\nLarge players do matter, because their orders need many small ones on the other side. So price often visits places where stops are. That is not aimed at you. It is a reason to put the stop a bit further than the obvious level and trade smaller.',
  ]],
  [['what is distribution', 'how do big holders sell without crashing the price', 'signs that a rise is ending'], [
    'It is a large holder selling bit by bit into strong buying. On the chart you see much activity, but price no longer gets anywhere: rises are slow, dips are quick, and good news does little.\n\nYou only know for sure afterwards. A close below the range is the first real sign.',
    'Signs that come together:\n\n- Rises get slower and dips get faster\n- Good news no longer helps\n- New highs come by a little, then fail\n- Price stays in one band although everybody is excited\n\nNone of them is proof. The break below the band is what counts.',
  ]],
  [['what does support really mean in terms of orders', 'why does price stop falling at some places', 'who buys at support'], [
    'People who planned to buy lower and left their orders there. As long as those orders are waiting, each fall gets quieter and sells find buyers.\n\nWhen they are used up or taken away, the same place gives way fast. So one good bounce says more than the line on the chart.',
    'Patient money. Some buy only after a fall, in small parts, one order under the other. That slows the fall.\n\nWatch how price behaves there. Quiet falls and quick rises mean the orders are still there. Slow rises and quick falls mean they are gone.',
  ]],
  [['what is a short squeeze', 'why do shorts have to buy back', 'can shorting be dangerous'], [
    'Everybody who is short has sold something they must buy back. When price rises, their losses grow, and buying back is the only way out. If many do it together, price shoots up.\n\nThat is why a crowded short is dangerous even when the idea is right. Use a stop, and be careful when everybody is already short.',
    'It is a sharp rise that comes from sellers who have to buy back. They do not want to buy; they have to.\n\nFor you: a short can lose quickly and without a natural limit. So keep a stop in the market, not only in your head.',
  ]],
  [['can i be right too early', 'i was right about the direction but lost', 'my idea was good but the timing was bad'], [
    'Yes, and it costs the same as being wrong. A price that is too high can go much higher first, because the last part of a rise is driven by excitement.\n\nThat is why the idea is not the entry. Let price turn first, then join. You give up the top and keep your account.',
    'That happens to good traders all the time. The market can stay unreasonable longer than your margin lasts.\n\nWait for a sign that the turn has begun, like a break of the last low, and take a size that survives being early.',
  ]],
  [['price is very low now is it a buy', 'it dropped so much it must go up', 'should i buy because it is cheap', 'can it fall even more after such a crash'], [
    'Low is not a reason by itself. At the end of a crash people sell because they must, not because they want to, so price can go well below what is sensible.\n\nWait until the falling stops: bad news that no longer hurts, a higher low, a close above the last high.',
    'It can always go lower. Many who bought "near the bottom" had to sell further down, because they had used all their money at the first cheap price.\n\nLet it show strength first. Buying a bit higher with the turn behind you is the better deal.',
  ]],
  [['when is a panic over', 'how do i know a crash has ended', 'signs of a bottom after a crash'], [
    'Usually while the news is still terrible. The first rise after a crash comes without a visible reason: forced sellers are simply finished.\n\nLook for bad news that no longer pushes price down, a quick recovery from a new low, and then a higher low. It often tests the low once more, so there is no hurry.',
    'You see it in the price before you read it in the news. New lows get bought back quickly, falls get smaller, and one day the hour chart makes a higher low.\n\nNobody hits the exact bottom. Waiting for that higher low costs a little and saves a lot.',
  ]],
  // The person
  [['what is the biggest mistake of traders since always', 'what did old traders say about why people lose', 'why do people lose money for a hundred years the same way'], [
    'Too much at once. Books from more than a hundred years ago already say it: people do not fail because every idea is bad, but because one bad idea was too large.\n\nThe other two are also old: trading on tips, and taking small profits while letting losses grow.',
    'Greed and not knowing what they do. Charts and phones are new, the rest is not.\n\n- Trades too large for the account\n- Buying what others talk about\n- Holding the loser and selling the winner\n\nIf you avoid only these three, you are ahead of most people.',
  ]],
  [['would i buy this again today', 'how do i decide to keep or close an old trade', 'i am stuck in a position and dont know if i should keep it', 'a question to ask myself about an open trade'], [
    'Ask yourself: if I had no trade now, would I open this one, here, at this price?\n\nIf yes, keep it with its stop. If no, you are only holding because of the price you paid, and the market does not know that price. Then close it or cut it.',
    'Forget your entry for a minute and look at the chart as if it were new. Would you take that side now?\n\nIf the answer is no, there is no reason to stay. Hoping to get back to zero is not a plan.',
  ]],
  [['i only see reasons for my own trade', 'why do i always find arguments for my position', 'how to stay objective when i have a trade open', 'i ignore signs against my trade'], [
    'That is normal: once you hold something, you are no longer a fair judge of it. So let the plan judge.\n\nWrite before the entry what would prove you wrong, as one price. If that price comes, you leave, and no new argument counts.',
    'Everybody does. As soon as money is in, bad news starts to look harmless.\n\nTwo things help. Decide the exit before the entry. And once a day, write the best case for the other side. If it sounds better than yours, make the trade smaller.',
  ]],
  [['is being confident good for trading', 'should i be optimistic as a trader', 'does positive thinking help in trading'], [
    'Be confident that you can follow your rules, not that this trade will win. Price does not move because you believe in it.\n\nIn most work a strong will helps. In the market it turns into stubbornness: holding a loser because you refuse to be wrong.',
    'Calm is better than confident. Excitement makes a trade larger, fear closes it too early, and both come from thinking about the money.\n\nBelieve in the process over many trades. About a single one, be ready to be wrong.',
  ]],
  [['i got one idea in my head and cannot let go', 'i am fixed on one reason for the trade', 'one news made me sure about the trade'], [
    'Then you have a notion, not an analysis. One strong reason can hide five others.\n\nGo through them all: week, day, 4 hours, the level, the news of today. If only your one reason speaks for it, leave the trade.',
    'A single reason moves price only when nothing larger stands against it. Look at the big chart first and count what speaks against you.\n\nIf you cannot name anything against your idea, you have not looked yet.',
  ]],
  [['i need a break from the market', 'should i stop trading for a few days', 'i cannot think clearly about my trades anymore'], [
    'Yes, take it. Close what you do not understand anymore, or leave it with its stop, and stay away for some days.\n\nThe market will still be there. People who come back with a clear head see at once what they could not see before.',
    'A few days without any position is one of the oldest cures there is. As long as you hold something, you look at the chart to feel better, not to understand it.\n\nCome back with one small trade.',
  ]],
  [['i closed too early and it kept running', 'i missed a big profit and feel bad', 'price went much further after i sold'], [
    'That money was never yours, so you did not lose it. If you followed the plan, it was a good trade.\n\nIf it happens again and again, change the plan and not the mood: close half at the target and let the rest run behind a stop.',
    'Nobody sells the top. What matters is whether the exit was planned or a reaction to fear.\n\nPlanned: fine, next one. Fear: write it down, and next time decide the exit before you enter. But do not jump back in at a worse price just to feel better.',
  ]],
  [['a friend gave me a tip should i use it', 'i heard from someone inside that it will rise', 'is a hot tip worth anything', 'somebody told me what to buy'], [
    'Treat it as a question, not an answer. By the time a tip reaches you, many had it before you, and some of them need buyers now.\n\nCheck it on the chart like any other idea. No level, no stop, no trade. And real inside information is illegal to use.',
    'Rarely. A tip tells you what to buy, but never when to leave, and that is the half that costs money.\n\nIf you cannot explain in one sentence why you are in and where you are wrong, it is not your trade.',
  ]],
  [['how do i get rich fast with trading', 'can i turn 100 into 10000 quickly', 'how much can i make if i add with my profits every time'], [
    'You cannot plan for that. The faster you want it, the larger each trade must be, and one normal loss then ends it.\n\nPutting every profit into the next, larger trade looks wonderful on paper. It works until the first loss, and that one is taken at the largest size.',
    'By far most people who try lose the 100. To reach 10,000 you would have to risk almost everything many times in a row and never be wrong.\n\nA better first goal: follow your rules for fifty trades with about 1% risk. If that works, size can come later.',
  ]],
  [['what is pyramiding', 'should i add to a winning trade', 'how do i add to winners safely'], [
    'Pyramiding is adding to a trade that is in profit. It can be done, with care: each new part smaller than the last, and the stop moved up so that all of it together still risks no more than your 1%.\n\nThe usual way it goes wrong: adding the same size or more near the top. Then a small dip turns the whole gain into a loss.',
    'You may, if the first part is already safe. Move its stop to the entry, then add a smaller part at the next pullback.\n\nNever add only because it feels good. And never make the top part the largest.',
  ]],
  [['is it bad to trade very often for small profits', 'scalping worth it', 'i take many small trades a day is that good', 'does a lot of trading eat my money'], [
    'It is the hardest way. Every trade pays the spread, and on a small target the spread is a large part of it.\n\nAn example: a target of 10 points with 2 points of cost gives a fifth away before you start. With a target of 100 it is a fiftieth. So fewer trades with more room are kinder to a small account.',
    'For most people, yes. The costs are certain, the profits are not.\n\nCount it once: all spreads and fees of the last month next to your result. Many are surprised that they would have been fine without the costs.',
  ]],
  [['how much do costs matter in trading', 'does spread really matter', 'why do i lose although half my trades win'], [
    'A lot, because you pay them every time. If you win half of your trades with the same size of win and loss, you should end at zero. With costs you end below it.\n\nTwo ways out: targets that are clearly larger than the stop, or fewer trades.',
    'They are the one loss you know in advance. The closer your target, the more they weigh.\n\nCheck the spread before the entry. If it is more than about a tenth of your stop, leave the trade or give it more room.',
  ]],
  [['what is a bucket shop', 'does my broker want me to lose', 'can a broker earn from my losses', 'how do i know if my broker is honest'], [
    'A bucket shop was a broker that never sent your order to the market. It simply took the other side, so your loss was its profit. They were common a hundred years ago.\n\nToday many brokers also take the other side of small orders. It is legal when they are open about it. Choose one with a serious regulator, look it up in the regulator’s own list, and test a withdrawal early with a small amount.',
    'Some do earn when you lose, because they are the other side of your trade. That alone does not make them dishonest, but it is a reason to check.\n\n- Is it on the list of a real regulator?\n- Does a small withdrawal arrive?\n- Does anyone push you to deposit more?\n\nIf the last answer is yes, leave.',
  ]],
  [['old books say never use a stop loss is that right', 'some investors never use stops why', 'are stop losses useless'], [
    'Some old writers did say that, but they bought shares with their own money and could wait for years. With borrowed money you cannot wait: the broker closes you at the worst moment.\n\nTheir complaint was fair, though: stops at obvious prices get hit often. The answer is a better place and a smaller size, not no stop.',
    'It depends on what you hold. Shares paid in full can be held through a fall, if the company is sound. A forex, gold or crypto trade with leverage cannot.\n\nHere, always have one. Without it, one move against you can take the whole account.',
  ]],
  [['do charts from the past really tell something', 'is it stupid to trade only from charts', 'some people say charts are useless', 'can a pattern alone make money'], [
    'They show what people did, not what they will do. A chart is good for three things: which way the market goes, where many people acted, and where you are wrong.\n\nIt is easy to find a pattern that would have worked. That is why a rule must be tested on prices it has never seen, with costs.',
    'A pattern alone rarely earns after costs. I tested many on old prices, and most did not hold.\n\nStill useful: the big trend, clean levels, and a clear place for the stop. Together with sensible size, that is a method. A shape on its own is not.',
  ]],
  [['does the market always come back', 'if i wait long enough will my loss come back', 'price always returns to my entry right'], [
    'No. Some markets needed ten years or more, and some coins and shares never came back at all.\n\nAnd with leverage you do not have that time. You pay a fee each night, and the margin can run out long before you are proven right.',
    'Often enough to make it a trap. It returns nine times, you learn that waiting works, and the tenth time takes everything.\n\nA stop is the price of not needing luck.',
  ]],
  [['what should i know before i put money in a market', 'what must i check before buying something', 'what do serious traders know before a trade'], [
    '- What moves this market, and what comes out this week\n- Which way the week and the day point\n- Where you are wrong, as a price\n- How much you lose there, in money\n- How long you are willing to wait\n\nIf one is missing, you are guessing.',
    'Why you buy, not only what. Then the way out in both directions, and the amount you can lose without feeling it.\n\nA business owner would not buy stock for a shop without those answers. It is the same here.',
  ]],
  [['how much money should i keep free', 'should i put all my money in trades', 'why keep cash when i could trade it'], [
    'Most of it. Money that is free lets you take the next good chance and survive a bad one.\n\nThose who were ruined in crashes were often right in the end. They simply had nothing left when they needed it. A few small trades and plenty of free margin is the calm way.',
    'Never all of it. Being fully in means that any dip decides for you.\n\nKeep trades small enough that all stops together cost no more than a few percent of the account. The rest is not lazy, it is your safety.',
  ]],
  [['why do people make money in a rising market and then lose it all', 'i won a lot at first and then lost everything why', 'bull market made me feel like a genius'], [
    'Because a rise pays the careless best. Whoever takes the largest risk earns the most, and thinks it is skill.\n\nThen the market turns, the size is at its largest, and the rules were never learned. If your wins all came from one direction, treat them as a gift and go back to small size.',
    'Early wins teach the wrong lesson. In a strong trend almost every buy works, also a bad one.\n\nTest yourself: how did you do in the weeks when it went sideways or down? That is your real level.',
  ]],
  [['should i buy at once or in parts', 'what is scaling in', 'is it better to enter in steps', 'split my entry into several orders'], [
    'Parts are good when you have a zone and not one price. Say three orders inside the zone, with one stop for all below it. Work out the size as if all three were filled, so the loss is still about 1%.\n\nThe difference to averaging down: here the number of parts and the stop are fixed before the first one.',
    'Both work. At once is simple and fits a break. In parts fits a pullback, because you do not know how deep it goes.\n\nThe rule is the same: total size and stop first, orders second. Adding a part that was not planned is just refusing a loss.',
  ]],
  [['impulsive or patient which trader am i', 'buy breakouts or buy dips which is better', 'should i buy strength or weakness'], [
    'Two old kinds of trader, and the market needs both. One buys when price moves, because it moves. The other buys only when it comes back.\n\nIn a strong trend the first gets in and the second often misses it. In a quiet market it is the other way round. Pick the one that fits your nerves, and do not switch in the middle of a trade.',
    'Dips give a better price and a closer stop, but sometimes price never comes back. Breaks get you into every big move, and into many false ones.\n\nFor most people a mix works: big trend first, then buy the dip that turns up again.',
  ]],
  [['are options good to protect a trade', 'can i use options instead of a stop', 'is buying options a safe way to trade'], [
    'An option limits your loss to what you paid, and no spike can throw you out. That is its good side.\n\nThe price for it: time works against you. If nothing happens, you lose the whole payment, and that is how most bought options end. So it is insurance, not a cheap lottery ticket.',
    'For protection yes, as a way to get rich mostly no. You pay for time, and the market has to move enough and soon enough.\n\nThis app does not trade options. Here the protection is the stop and a small size.',
  ]],
  [['is the market right or is the price sometimes wrong', 'can price be far from real value', 'what is the difference between price and value'], [
    'Price is what the last two people agreed on. Value is what it is worth over years. They drift apart when the crowd is excited or afraid.\n\nFor an investor that gap is the chance. For a trader the gap can grow first, so do not trade against price only because it looks wrong.',
    'It is often wrong and still beats you. In a boom it goes too high, in a panic too low, and nobody knows how far.\n\nSo use value to decide what you would like to own, and price to decide when.',
  ]],
  [['do small moves mean anything', 'why does price jump around without news', 'what moves price inside a day'], [
    'Mostly people reacting to each other: stops, profit taking, someone closing before the weekend. There is often no deeper reason, so do not search for one.\n\nThe large moves are different. They follow interest rates, growth and money, and they last weeks.',
    'Little. The smaller the chart, the more it is mood and the less it is meaning.\n\nThat is why I start with the week and the day. They say where the money goes. The minutes only help with the entry.',
  ]],
  [['if both sides think they are right who wins', 'every trade has a buyer and a seller so who is wrong', 'who is on the other side of my trade'], [
    'Both can be right. The seller may be closing a trade from last month, the buyer may need euros for a machine. They have different plans and different time.\n\nWhat you should ask: why would someone sell to me here? If you cannot think of a reason, be careful.',
    'Often a market maker who does not care about direction, sometimes a bank, sometimes another trader closing.\n\nOver many trades the winners are those with lower costs, better places and smaller losses. Being clever on one trade has little to do with it.',
  ]],
  [['what quality matters most for a trader', 'what kind of person becomes a good trader', 'which character do i need for trading'], [
    'A cool head. Not intelligence: many clever people lose because they argue with the market.\n\nIt also takes money you do not need, time to watch, and the will to do nothing for days. If trading pays your rent this month, you cannot be calm.',
    'Someone who can lose without getting angry, wait without getting bored, and follow the same rule for the hundredth time.\n\nMost of that is not talent. Small size makes anyone calmer.',
  ]],
];
