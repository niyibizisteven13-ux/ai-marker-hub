import type { Candle } from '../types.js';

/** Everything the chart, the editor and the tester need from one run of a script. Plain data: it crosses to and from a worker. */
export interface PineInput { key: string; title: string; type: 'int' | 'float' | 'bool' | 'string' | 'color' | 'source' | 'timeframe' | 'symbol' | 'session' | 'time' | 'price' | 'text'; def: string | number | boolean; value: string | number | boolean; min?: number; max?: number; step?: number; options?: Array<string | number>; group?: string; tip?: string; inline?: string }
export interface PinePlot { title: string; color: string; /** One colour per candle, when it changes. */ colors?: Array<string | null>; values: number[]; style: 'line' | 'linebr' | 'stepline' | 'histogram' | 'columns' | 'circles' | 'cross' | 'area'; width: number; base: number; /** Not drawn, only listed or used for a fill. */ hidden?: boolean }
export interface PineMark { title: string; style: string; location: 'above' | 'below' | 'top' | 'bottom' | 'absolute'; points: Array<{ i: number; y: number; color: string; text?: string; textColor?: string; size: number; char?: string }> }
export interface PineLevel { price: number; color: string; title: string; style: 'solid' | 'dashed' | 'dotted'; width: number }
/** Two edges to colour between: a plot (its index) or a fixed level. */
export type PineEdge = { plot: number } | { level: number };
export interface PineFill { a: PineEdge; b: PineEdge; color: string; colors?: Array<string | null> }
export interface PineLine { x1: number; y1: number; x2: number; y2: number; time: boolean; extend: 'none' | 'left' | 'right' | 'both'; color: string; style: string; width: number }
export interface PineLabel { x: number; y: number; time: boolean; text: string; color: string; textColor: string; style: string; size: number; at: 'price' | 'above' | 'below' }
export interface PineBox { x1: number; y1: number; x2: number; y2: number; time: boolean; border: string; width: number; style: string; bg: string; text: string; textColor: string; extend: 'none' | 'left' | 'right' | 'both' }
export interface PineArea { points: Array<[number, number]>; time: boolean; line: string; fill: string; width: number; closed: boolean }
export interface PineTable { position: string; bg: string; frame: string; cells: Array<Array<{ text: string; color: string; bg: string; size: number; align: string } | null>> }
export interface PineAlert { title: string; message: string; /** Candles on which it was true, the last 300. */ at: number[] }
export interface PineFillMark { i: number; price: number; qty: number; dir: 1 | -1; id: string; entry: boolean }
export interface PineTrade { n: number; dir: 'long' | 'short'; qty: number; entry: number; exit: number; entryAt: number; exitAt: number; entryBar: number; exitBar: number; entryId: string; exitId: string; pnl: number; pct: number; cum: number; best: number; worst: number; fees: number; open: boolean }
export interface PineSide { trades: number; wins: number; net: number; gross: number; loss: number; avg: number; largestWin: number; largestLoss: number; bars: number }
export interface PineReport { capital: number; net: number; netPct: number; hold: number; holdPct: number; factor: number | null; drawdown: number; drawdownPct: number; fees: number; winRate: number; openPnl: number; sharpe: number | null; all: PineSide; long: PineSide; short: PineSide; trades: PineTrade[]; equity: number[]; fills: PineFillMark[]; notes: string[] }
export interface PineOut {
  kind: 'indicator' | 'strategy'; name: string; short: string; overlay: boolean; digits?: number; inputs: PineInput[]; plots: PinePlot[]; candles: Array<{ title: string; bars: Array<[number, number, number, number, string] | null> }>; marks: PineMark[]; levels: PineLevel[]; fills: PineFill[];
  bg: Array<string | null> | null; bars: Array<string | null> | null; lines: PineLine[]; labels: PineLabel[]; boxes: PineBox[]; areas: PineArea[]; tables: PineTable[]; alerts: PineAlert[]; logs: Array<{ i: number; level: 'info' | 'warning' | 'error'; text: string }>; report: PineReport | null; /** Other markets or timeframes it asked for that were not given. */ needs: Array<{ symbol: string; tf: string }>;
}
export interface PineOptions {
  /** Changed settings, by input key. */ inputs?: Record<string, string | number | boolean>; symbol?: string; /** Length of a candle, in milliseconds. */ barMs: number; mintick?: number; type?: string; /** The last candle is still open. */ forming?: boolean;
  /** Candles of another market or timeframe, if the host has them. */ data?: (symbol: string, tf: string) => Candle[] | null | undefined; /** The most loop turns and calls before a script is stopped. */ maxSteps?: number; /** The time now, for `timenow`. */ now?: number;
}
