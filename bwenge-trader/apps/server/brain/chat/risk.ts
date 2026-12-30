import { RISK } from '../../src/risk.js';

/** How a trader lasts: a small edge, small risk, one bet at a time, and a written record. The limits of its own come from the code. Sums are left to the code: the model learns the thinking, not numbers by heart. */
export const RISKY: Array<[asks: string[], answers: string[]]> = [
  [['how do traders stay profitable for years', 'what separates winning traders from losing ones', 'what is the real secret of good traders', 'how can someone live from trading long term'], [
    'They do not predict better. They lose small.\n\n- **A small edge:** the average result is above zero after costs, over 100 trades or more\n- **Small risk:** 0.5% to 2% a trade, so ten losses in a row do not end them\n- **Same rules each time:** entry, stop and target are set before the trade\n- **A record:** they write every trade down and cut what loses\n\nMost people who trade often still lose money.',
    'A small advantage, repeated many times, with losses kept small. The average win and loss matter together with the win rate. Without that advantage, good discipline only makes you lose more slowly.']],
  [['is a high win rate all that matters', 'someone wins 80% of trades, is he good', 'can you win often and still lose money', 'why do i lose money when i win most trades'], [
    'You can win often and still lose money. If the few losses are much bigger than the many wins, the account falls.\n\nAsk two things together: how often does it win, and how big is the average win next to the average loss?',
    'The win rate alone says nothing. Eight small wins and two huge losses can end below zero. Look at your average win and average loss, after costs.']],
  [['can i be profitable with less than half wins', 'is losing more than winning normal', 'i lose more trades than i win, is it over'], [
    'Yes, if the wins are clearly bigger than the losses. At 1:3 you break even with 25% wins, before costs. At 1:2 you need about 33%.\n\nLosing often is hard to live with, so keep the risk on each trade small.']],
  [['is one good week proof', 'my new strategy won five times, can i trust it', 'how many trades before i believe a strategy', 'when do i know my method works'], [
    'Not yet. Five wins can be luck. Look at 100 trades or more, after costs, in quiet and wild markets, and on prices you did not tune it on. Stay on paper until then.',
    'Count at least 100 trades. Before that you are mostly looking at chance. If the average stays above zero after costs, start small.']],
  [['i want to buy euro pound and aussie together', 'can i open the same trade on five coins', 'is it safer to spread my trades over many pairs', 'i am long on bitcoin ethereum and solana, is that three trades'], [
    'That is close to one trade, several times as big. They usually move together, so they also lose together.\n\nTake the best one, or share one risk between them.',
    'It feels like spreading the risk, but markets that move together are one bet. Split one normal risk over them, or choose one.']],
  [['i lost three times should i double the next one', 'how do i win my money back fast', 'bigger lot after a loss, yes or no', 'i want revenge on the market'], [
    'No. The market does not know you lost, and a bigger trade only makes the next loss bigger. Keep the same small risk, or stop for today.\n\nLook at the three trades tomorrow: did you follow your rules?',
    'Do not make it bigger. That is how accounts end. Stop for today, and come back with the same small size.']],
  [['when should i stop for the day', 'how much may i lose in one day', 'should i have a daily limit'], [
    `Set a limit before you start and stop when you reach it. Many traders use 2% for a day and 5% for a week. My own paper trades use ${RISK.day}% and ${RISK.week}%.\n\nCount what your open trades can still lose, too.`]],
  [['where should my stop go', 'do i choose the lot first or the stop first', 'can i move my stop further away'], [
    'The stop goes where your idea is proven wrong. After that comes the size, so that this stop costs only your small fixed risk.\n\nDo not move it further away. If the stop has to be wide, take a smaller size.']],
  [['will good risk rules make me rich', 'does risk management make a bad strategy good', 'if i only risk 1% will i win'], [
    'No. Small risk keeps you in the game, but a method that loses on average still loses, only slower. You need both: an edge and small risk.']],
  [['what should i write after a trade', 'how do i find my mistakes', 'i keep repeating the same errors'], [
    'Write down the entry, stop, target, reason, time, result, and whether you kept to your rules.\n\nAfter some 100 trades, look where you lose: a weekday, an hour, a market. With only a few trades such patterns are mostly chance.']],
  [['are you careful with money', 'do you gamble on your own trades', 'how safe do you trade yourself'], [
    `My own trades are on paper, and fixed rules in code size them: at most ${RISK.trade}% a trade, ${RISK.bet}% for trades that move together, nothing new when the day could end ${RISK.day}% down.\n\nThe rules keep losses small. They do not prove that my ideas win.`]],
];
/** Requests for its own rules or for a sum. The code answers them, the model only has to find the tool. */
export const ASK_RISK = ['how strict are you with losses', 'show me your money rules', 'which limits do you trade under', 'how many percent goes on one of your trades', 'have your losses been big lately', 'were you stopped out of trading today', 'which of your methods are switched off', 'how careful is this ai with its own trades', 'quelles sont tes limites de perte', 'cuánto arriesgas por operación', 'una kikomo cha hasara', 'work out if my wins are big enough', 'calculate my chance of a long losing run', 'do the maths on my win rate and target'];
