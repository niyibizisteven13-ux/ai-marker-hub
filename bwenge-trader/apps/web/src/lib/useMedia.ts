import { useEffect, useState } from 'react';
/** True while the screen matches a CSS media query (for example the phone layout). */
export function useMedia(query: string): boolean {
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  const [on, setOn] = useState(get);
  useEffect(() => { if (typeof window.matchMedia !== 'function') return; const m = window.matchMedia(query), h = () => setOn(m.matches); h(); m.addEventListener('change', h); return () => m.removeEventListener('change', h); }, [query]);
  return on;
}
