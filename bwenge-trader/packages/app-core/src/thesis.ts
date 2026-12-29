/**
 * What the AI thinks about one market, in a form that can be checked: every finding with where it comes from, three ways it can go, the method it would
 * trade with and how that method did, the questions asked against the trade, and one decision. Waiting and no trade are decisions too.
 */
export type Way = 'up' | 'down' | 'flat' | 'unknown';
/** `part`: real, but only from one exchange. `missing`: we have no source, and it is said and not guessed. */
export type Quality = 'good' | 'part' | 'old' | 'missing';
export interface Report { id: 'charts' | 'state' | 'swing' | 'volume' | 'positions' | 'related' | 'news' | 'figures'; title: string; way: Way; says: string[]; /** What speaks against it. */ but?: string[]; quality: Quality }
export interface Scenario { way: 'up' | 'down' | 'flat'; /** What has to happen first. */ needs: string; aim?: string; /** What ends it. */ ends?: string; /** Out of 100, only where it was tested. */ chance?: number }
export interface Check { ask: string; ok: 'yes' | 'no' | 'note'; say: string }
export interface Tested { n: number; won: number; /** Average result for each 1 at risk. */ r: number; give: number }
export interface Method { id: string; name: string; /** `trial`: good enough for paper money. `failed`: tried and lost. `untested`: never tried here. */ status: 'trial' | 'failed' | 'untested'; say: string; before?: Tested; since?: Tested }
export interface Leg { side: 'buy' | 'sell'; entry: number; stop: number; target: number }
/** The candles a decision is made on. Each has its own test. */
export type Frame = 'D1' | 'H4' | 'H1';
export const FRAMES: Frame[] = ['D1', 'H4', 'H1'], FRAME_NAME: Record<Frame, string> = { D1: 'Day', H4: '4 hours', H1: '1 hour' };
export type Decision = 'buy' | 'sell' | 'wait' | 'hold' | 'none';
export interface Thesis { symbol: string; name: string; group: string; at: number; price: number | null; decision: Decision; frame: Frame; /** How the method did on each size of candle here: average result for each 1 at risk since 2025. Empty where nothing passed. */ frames: Array<{ frame: Frame; since: number }>; /** One sentence. */ why: string; /** What this market is and what it costs. */ facts: string[]; reports: Report[]; scenarios: Scenario[]; methods: Method[]; /** The orders of the decision. */ legs: Leg[]; checks: Check[] }
