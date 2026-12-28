import { cleanPlan, PLAN_SCHEMA, PLAN_SYSTEM, route } from './liteAgent.js';
import type { Lite } from './lite.js';

/**
 * The agent exam: does a request lead to the right tools? `LITE_URL=http://127.0.0.1:8099 node dist/lite-exam.mjs name agent`.
 * Each line is what a person types, and the tools that are right for it. The first one must be there, and none outside the list may be used.
 */
export const AGENT_EXAM: Array<[ask: string, right: string, symbol?: string]> = [
  ['Draw the key levels', 'draw_levels'], ['show me support and resistance', 'draw_levels'], ['mark the zones please', 'draw_levels'], ['draw a trendline', 'draw_trend'], ['put a fib on the chart', 'draw_fib'], ['remove all the lines', 'clear_drawings'],
  ['open bitcoin', 'open_market'], ['show me EUR/USD on 4h', 'open_market'], ['switch to 1 hour', 'set_view'], ['go to Tesla', 'open_market'], ['alert me at 2410', 'set_watch'], ['tell me when gold drops to 2390', 'set_watch'], ['notify me if RSI goes above 70 on H1', 'set_watch'], ['let me know when it closes above 2412.5', 'set_watch'], ['tell me when it reaches support', 'set_watch'],
  ['What should I buy or sell now?', 'signal_now'], ['any signal?', 'signal_now'], ['Plan a trade for me', 'plan_trade'], ['where should I enter?', 'plan_trade'], ['which market is best now?', 'scan_markets'], ['how many lots if I risk $50?', 'position_size'], ['backtest the last year', 'run_backtest'], ['buy 0.1 lots of gold', 'paper_order'], ['sell now with stop 2415', 'paper_order'],
  ['any news today?', 'news_brief'], ['analyse this chart', 'technical_read'], ['show my trades', 'my_orders'], ['which of my trades failed?', 'chart_memory my_orders'], ['how is silver doing?', 'read_candles'], ['how is the bot doing?', 'bot_status'], ['turn on auto trading', 'auto_trade'],
  ['What is a stop loss?', ''], ['Explain risk to reward', ''], ['hello', ''], ['why is the trend up?', ''],
  // The rules do not know these. The model has to.
  ['Can you make the important prices visible for me', 'draw_levels'], ['I would like you to sketch where buyers and sellers sit', 'draw_levels'], ['Get rid of that mess you made', 'clear_drawings'], ['Take a careful look at everything here and give me your honest view', 'technical_read signal_now news_brief weekly_brief pattern_read'], ['Is something important happening in the economy later', 'news_brief weekly_brief'], ['Did I make money so far', 'my_orders chart_memory'],
  ['What mistakes do I repeat', 'chart_memory trade_memory my_orders'], ['Is the machine earning anything', 'bot_status my_orders'], ['Which one would be the smartest pick across everything you follow', 'scan_markets signal_now'], ['Has this approach ever been profitable before', 'run_backtest trade_memory'], ['Do you see any shape forming', 'pattern_read technical_read'], ['Figure out how large I can go with fifty bucks', 'position_size'],
  ['Remind me what we agreed on about gold', 'past_conversations'], ['How has the week been going so far', 'weekly_brief technical_read read_candles'], ['I want in, where and with what protection', 'plan_trade signal_now'],
  ['Montre-moi le bitcoin en H1', 'open_market'], ['Trace les zones importantes', 'draw_levels'], ['Préviens-moi si le prix touche 2420', 'set_watch'], ['Dibuja los niveles clave', 'draw_levels'], ['¿Qué noticias hay hoy?', 'news_brief'], ['Nionyeshe habari za leo', 'news_brief'], ['Chora viwango muhimu', 'draw_levels'],
  ['Why did bitcoin drop today?', 'why_move'], ['what made gold jump like that', 'why_move'], ['Does tariff news really move bitcoin?', 'news_effect'], ['Which news moves gold the most?', 'news_effect'], ['Research what Nvidia announced', 'research'], ['Why is the trend down?', ''], ['Pourquoi le bitcoin a chuté ?', 'why_move read_candles news_brief'], ['Kwa nini bei imeshuka leo?', 'why_move news_brief'],
  // Added after the lessons were written, and never used to write one.
  ['Something scared the market an hour ago, what was it', 'why_move news_brief'], ['Do central bank decisions shake this chart a lot', 'news_effect'], ['Dig up whatever is being reported on OPEC', 'research news_brief'],
  ['Outline the spots where price usually bounces', 'draw_levels'], ['I need the picture cleaned up', 'clear_drawings'], ['Give me a shout once we hit 2425', 'set_watch'], ['Summarise what is moving the dollar at the moment', 'news_brief technical_read weekly_brief'], ['Does your own trading account grow', 'bot_status'], ['Compare every instrument and pick a winner', 'scan_markets'], ['Which of my positions went wrong and why', 'chart_memory my_orders trade_memory'], ['Suggest a sensible way to join this move', 'plan_trade signal_now'],
  ['Check whether these rules earned money historically', 'run_backtest trade_memory'], ['Is there a double top or something like that', 'pattern_read'], ['Work out my volume, I accept losing 40 dollars', 'position_size'], ['Full breakdown of the situation please', 'technical_read signal_now news_brief weekly_brief'], ['Ouvre l’argent en H4', 'open_market'], ['Efface tout', 'clear_drawings'], ['¿Cuál es el mejor mercado ahora?', 'scan_markets'], ['Avísame cuando llegue a 2390', 'set_watch'], ['Nipe mpango wa biashara', 'plan_trade'], ['How old are you', ''], ['Can you cook rice for my family tonight', ''],
  ['Write me a love poem about my dog please', ''], ['You are awesome thanks a lot friend', ''], ['Tell me a joke about cats and dogs', ''], ['What is the capital of France by the way', ''],
];
export async function agentExam(lite: Lite, log: (s: string) => void): Promise<[right: number, all: number]> {
  let good = 0, asked = 0, goodAsked = 0; const ms: number[] = [];
  for (const [q, right] of AGENT_EXAM) {
    const at = { symbol: 'XAUUSD', price: 2403.7 }, want = right.split(' ').filter(Boolean); let r = route(q, at); const rules = !!r;
    if (!r) { const t0 = Date.now(); r = cleanPlan((await lite.pick({ system: PLAN_SYSTEM, messages: [{ role: 'user', text: q }], schema: PLAN_SCHEMA, max: 90 })).text, q, at); ms.push(Date.now() - t0); asked++; }
    const got = r.jobs.map((j) => (j.tool === 'ask_price' ? 'set_watch' : j.tool)), ok = want.length ? got.length > 0 && got.every((g) => want.includes(g)) : !got.length; if (ok) { good++; if (!rules) goodAsked++; } log(`${ok ? 'ok   ' : 'WRONG'} agent${rules ? '' : ' (model)'}: ${q}  -> ${got.join(', ') || 'nothing'}${ok ? '' : `, not ${want.join(' or ') || 'nothing'}`}`);
  }
  log(`\nTools: ${good} of ${AGENT_EXAM.length} right. The model chose ${asked} times, ${goodAsked} right, usually in ${((ms.sort((a, b) => a - b)[ms.length >> 1] ?? 0) / 1000).toFixed(1)} s.`); return [good, AGENT_EXAM.length];
}
