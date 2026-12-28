/** How many more letters to show after `ms`: an even pace that quickens when much is waiting, so the words flow and never fall behind. */
export const pace = (waiting: number, ms: number, hurry = false): number => Math.min(waiting, Math.max(1, Math.round(((hurry ? 400 : 70) + waiting * (hurry ? 14 : 3.2)) * ms / 1000)));
/** A bold mark that is still open would show as stars for a moment. */
export const tidy = (t: string): string => { const s = t.replace(/(^|[^*])\*$/, '$1'), n = s.split('**').length - 1; return n % 2 ? s.slice(0, s.lastIndexOf('**')) + s.slice(s.lastIndexOf('**') + 2) : s; };
const still = () => typeof document === 'undefined' || document.hidden || typeof requestAnimationFrame === 'undefined' || !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** Types out what arrives in lumps, at an even pace. A hidden page, or a person who asked for less motion, gets it at once. */
export function createTyper(show: (text: string) => void) {
  let full = '', at = 0, frame = 0, last = 0, hurry = false, over: (() => void) | null = null;
  const rest = () => { cancelAnimationFrame(frame); frame = 0; if (at >= full.length) { over?.(); over = null; } }, all = () => { at = full.length; show(full); if (frame) rest(); else { over?.(); over = null; } };
  const tick = (t: number) => { const ms = Math.min(64, t - last || 16); last = t; at += pace(full.length - at, ms, hurry); show(full.slice(0, at)); if (at >= full.length) rest(); else frame = requestAnimationFrame(tick); };
  // A page put away mid-answer stops drawing frames: give it everything then.
  const away = () => { if (document.hidden && at < full.length) all(); }; if (typeof document !== 'undefined') document.addEventListener('visibilitychange', away);
  return {
    add(t: string) { full += t; if (still()) all(); else if (!frame) { last = 0; frame = requestAnimationFrame(tick); } },
    reset() { full = ''; at = 0; if (frame) cancelAnimationFrame(frame); frame = 0; show(''); },
    /** Everything that arrived, shown or not. */ get text() { return full; },
    /** Resolves once the last letter is on the screen, soon after. */
    finish: (): Promise<void> => (at >= full.length ? Promise.resolve() : new Promise((ok) => { hurry = true; over = ok; })),
    stop() { if (frame) cancelAnimationFrame(frame); frame = 0; over?.(); over = null; if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', away); },
  };
}
