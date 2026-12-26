import type { Candle } from '../types.js';
import { parse } from './parse.js';
import { execute } from './run.js';
import type { PineOptions, PineOut } from './types.js';
export { PineError, versionOf } from './lex.js';
export { pineFunctions, PINE_COLORS } from './lib.js';
export { tfMs as pineTf } from './time.js';
export type * from './types.js';

/**
 * Runs a Pine script over candles. The script is read and worked out here, never handed to the browser or to Node as code,
 * so it can only do arithmetic and drawings: no network, no files, no page.
 */
export const runPine = (code: string, c: Candle[], o: PineOptions): PineOut => execute(parse(code), c, o);
