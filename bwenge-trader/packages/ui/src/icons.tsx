import { AI_LEFT, AI_RIGHT } from './Brand.js';
import type { ReactNode, SVGProps } from 'react';

/** A small icon set drawn from plain strokes. Every icon is decoration: words live in `title`/aria-label so screen readers and hover still say what it is. */
const P: Record<string, ReactNode> = {
  up: <path d="M12 19V5M5 12l7-7 7 7" />, down: <path d="M12 5v14M19 12l-7 7-7-7" />,
  target: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="5" /><circle cx="12" cy="12" r="1" /></>,
  stop: <><circle cx="12" cy="12" r="9" /><path d="M9 9l6 6M15 9l-6 6" /></>,
  entry: <path d="M5 21V4M5 4h12l-2.5 4L17 12H5" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  bolt: <path d="M13 2L4 14h7l-1 8 9-12h-7z" />,
  check: <path d="M5 12.5l4.5 4.5L19 7" />, x: <path d="M6 6l12 12M18 6L6 18" />,
  hourglass: <path d="M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9" />,
  lock: <><rect x="5" y="11" width="14" height="9.5" rx="2.5" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  bell: <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0" />,
  sliders: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4v6M9 14v6" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  chart: <path d="M5 20v-7M12 20V5M19 20v-10M3 20h18" />,
  play: <path d="M7 4.5l12 7.5-12 7.5z" />, pause: <path d="M8 5v14M16 5v14" />, step: <path d="M5 5l9 7-9 7zM19 5v14" />, fast: <path d="M3 5l8 7-8 7zM12 5l8 7-8 7z" />,
  flask: <path d="M9 3h6M10 3v6l-6 10a2 2 0 0 0 1.8 3h12.4A2 2 0 0 0 20 19l-6-10V3" />,
  folder: <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />,
  live: <><circle cx="12" cy="12" r="2.5" /><path d="M7.5 7.5a6.4 6.4 0 0 0 0 9M16.5 7.5a6.4 6.4 0 0 1 0 9M4.5 4.5a10.5 10.5 0 0 0 0 15M19.5 4.5a10.5 10.5 0 0 1 0 15" /></>,
  info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7.5h.01" /></>,
  copy: <><rect x="9" y="9" width="11" height="11" rx="2" /><path d="M5 15V6a2 2 0 0 1 2-2h9" /></>,
  scale: <path d="M12 3v18M6 21h12M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z" />,
  layers: <path d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" />, drop: <path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />,
  candle: <path d="M7 3v3M7 18v3M5 6h4v12H5zM17 7v3M17 20v-1M15 10h4v9h-4z" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>, star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.7l5.9-.8z" />, calendar: <path d="M4 6h16v14H4zM4 10.5h16M8 3.5V8M16 3.5V8" />,
  wave: <path d="M3 15l4-6 4 5 4-9 6 10" />, gap: <path d="M4 8h16M4 16h16M12 8v8" />, flag: <path d="M5 21V4M5 4h13l-3 4.5 3 4.5H5" />,
  chevron: <path d="M6 9l6 6 6-6" />, plus: <path d="M12 5v14M5 12h14" />, trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  globe: <><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" /></>,
  moon: <path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z" />, sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M19 5l-1.5 1.5M6.5 17.5L5 19" /></>,
  thumbUp: <path d="M7 21V10.5M7 10.5l4-7.5a2.4 2.4 0 0 1 2.4 2.9L12.8 9H18a2.4 2.4 0 0 1 2.3 2.9l-1.4 6.6A3.1 3.1 0 0 1 15.9 21H3.8V10.5z" />, thumbDown: <path d="M17 3v10.5M17 13.5l-4 7.5a2.4 2.4 0 0 1-2.4-2.9l.6-3.1H6a2.4 2.4 0 0 1-2.3-2.9l1.4-6.6A3.1 3.1 0 0 1 8.1 3h12.1v10.5z" />,
  book: <path d="M4 5h9M4 9h13M4 15h16M4 19h7" />,
  news: <path d="M5 4h12a2 2 0 0 1 2 2v14H7a2 2 0 0 1-2-2zM9 8h6M9 12h6M9 16h3" />, dollar: <path d="M12 3v18M16 7.5C15 6 13.7 5.5 12 5.5c-2 0-3.5 1-3.5 2.7S10 10.5 12 11s3.8 1 3.8 2.8S14 17 12 17c-1.8 0-3.2-.6-4.2-2" />,
  expand: <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />, shrink: <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />,
  ai: <g fill="currentColor" stroke="none"><path d={AI_LEFT} /><path d={AI_RIGHT} /></g>, send: <path d="M4 12l16-8-6 16-2-6zM14 14l-3.5-2" />, eye: <><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></>,
  more: <g fill="currentColor" stroke="none"><circle cx="5" cy="12" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="19" cy="12" r="1.7" /></g>,
  external: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />, pine: <path d="M12 3l6 8h-3l4 6H5l4-6H6zM12 17v4" />,
};
export type IconName = keyof typeof P;

export function Icon({ name, size = 18, title, ...rest }: { name: IconName; size?: number; title?: string } & Omit<SVGProps<SVGSVGElement>, 'name'>) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" role={title ? 'img' : undefined} aria-label={title} aria-hidden={title ? undefined : true} {...rest}>{title ? <title>{title}</title> : null}{P[name]}</svg>;
}
