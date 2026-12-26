import { useEffect, useState } from 'react';
import { full, offsetLabel } from '../../lib/tz.js';
/** The time where the person trades. */
export function Clock() { const [, tick] = useState(0); useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, []); return <span className="clock">{full(Date.now()).slice(11)} <small>{offsetLabel()}</small></span>; }
