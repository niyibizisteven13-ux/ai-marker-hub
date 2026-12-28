import { useEffect, useState } from 'react';
import { AiMark } from '@bwenge/ui';
import { openWall, useAccess } from '../lib/access.js';
import { RichText } from '../lib/richtext.js';
import { tidy } from '../lib/typer.js';

const WORDS = ['Reading', 'Weighing', 'Comparing', 'Checking', 'Thinking'];
/** What the AI is doing, in a word. A real step stands first; while it lasts, the word changes so a wait never looks stuck. */
export function WorkWord({ step }: { step?: string }) {
  const [n, setN] = useState(0); useEffect(() => { setN(0); const t = setInterval(() => setN((x) => x + 1), 2600); return () => clearInterval(t); }, [step]);
  const held = !!step && (n < 1 || /^Waiting/.test(step)), word = held ? step : WORDS[(n - (step ? 1 : 0)) % WORDS.length]!;
  return <span className="workword"><span key={word} aria-hidden>{word}</span><span className="sr">{step ?? 'Thinking'}</span></span>;
}
/** The answer while it is written, with the mark at work under it. */
export const LiveAnswer = ({ text }: { text: string }) => <><RichText text={tidy(text)} /><span className="liveend"><AiMark size={16} busy /></span></>;
/** Under an answer of the small AI: who wrote it, and the way to the main one. */
export function LiteLine({ more, why, onMain }: { more: boolean; /** Why the stronger one did not answer. */ why?: string; onMain: () => void }) {
  const a = useAccess(); return <div className="liteline"><span>{why ? `Lite. ${why}` : 'Lite'}</span><button type="button" onClick={() => (more ? onMain() : openWall(a?.aiReady && !why ? 'ai' : 'key'))}>{more ? 'Ask the main AI' : why ? 'AI key' : 'Get the main AI'}</button></div>;
}
