/** Charts side by side share the moment under the pointer. */
type Fn = (time: number | null, from: string) => void; const subs = new Set<Fn>();
export const point = (from: string, time: number | null) => subs.forEach((f) => f(time, from));
export const onPoint = (f: Fn) => { subs.add(f); return () => { subs.delete(f); }; };

/** What the page can ask the main chart to do. */
export interface ChartHandle { show(from: number, to: number): void; shot(): HTMLCanvasElement | null; first(): number | null }
let main: ChartHandle | null = null; export const setMain = (h: ChartHandle | null) => { main = h; }; export const mainChart = () => main;
