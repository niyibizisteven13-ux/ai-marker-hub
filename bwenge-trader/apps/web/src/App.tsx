import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as RKey, type PointerEvent as RPtr } from 'react';
import { atr as atrOf, sessionsAt, technicalRead, TF_MS, type Drawing, type Signal } from '@bwenge/engine';
import { DISCLAIMER, Icon, type IconName } from '@bwenge/ui';
import { Chart } from './components/Chart.js';
import { SignalPanel } from './components/SignalPanel.js';
import { SignalLog } from './components/SignalLog.js';
import { PerformancePage } from './components/PerformancePage.js';
import { SettingsPanel } from './components/SettingsPanel.js';
import { useBwenge } from './lib/useBwenge.js';
import { usePush } from './lib/usePush.js';
import { useAi } from './lib/useAi.js';
import { AskPanel } from './components/AskPanel.js';
import { BacktestPanel } from './components/BacktestPanel.js';
import { BriefPanel } from './components/BriefPanel.js';
import { BotPanel } from './components/BotPanel.js';
import { MemoryPanel } from './components/MemoryPanel.js';
import { saveChart } from './lib/useCharts.js';
import { useUserDrawings } from './lib/useUserDrawings.js';
import { useStudyList } from './lib/useStudyList.js';
import { StudyDialogs } from './components/chart/StudyDialogs.js';
import { Dock as Under, DOCK_TABS } from './components/pine/Dock.js';
import { PinePanel } from './components/pine/PinePanel.js';
import { Tester } from './components/pine/Tester.js';
import type { Candle as ECandle } from '@bwenge/engine';
import { ChartHead } from './components/desk/ChartHead.js';
import { BottomBar } from './components/desk/BottomBar.js';
import { BookPanel } from './components/desk/BookPanel.js';
import { SymbolDetails } from './components/desk/SymbolDetails.js';
import { Clock } from './components/desk/Clock.js';
import { Menu } from './components/Menu.js';
import { dock, useDock } from './lib/dock.js';
import { chartKey, usePine, usePineRuns } from './lib/pine.js';
import './pine.css';
import './desk.css';
import { ToolIcon, type ToolIconName } from './components/chart/ToolIcon.js';
import { toEngine } from './lib/tools.js';
import { ToolRail } from './components/chart/ToolRail.js';
import { useBot } from './lib/useBot.js';
import { PaperPanel, RunsPanel, OrderTicket, type Idea as PaperIdea, type Market } from './components/PaperPanel.js';
import { usePaper } from './lib/usePaper.js';
import { AgentCard } from './components/AgentCard.js';
import { AskBar } from './components/AskBar.js';
import { Header } from './components/Header.js';
import { TechCard } from './components/TechCard.js';
import { OutlookCard } from './components/OutlookCard.js';
import { ChartTypeMenu } from './components/ChartTypeMenu.js';
import { useOlder } from './lib/useOlder.js';
import { useFired } from './lib/useFired.js';
import { autoDrawQuestion } from './lib/auto.js';
import { AlertToasts } from './components/AlertToasts.js';
import { useMedia } from './lib/useMedia.js';
import { Mt5Shell, type Deal, type Idea, type M5Sub, type M5Tab } from './components/Mt5Shell.js';
import { resultR } from '@bwenge/engine';
import { isSymbolId, lotValue, priceText, statusFor, untilText, sourceOf, specOf, type SymbolId } from '@bwenge/data';
import { loadSymbol, saveSymbol } from './lib/symbol.js';
import { liveChange, newsSeen, oneTruth, sameRules, useMarkets, useNews, type MarketRow, offered, useStars } from './lib/markets.js';
import { AgentTools } from './components/AgentCard.js';
import { Grid, GridMenu } from './components/pro/Grid.js';
import { RangeBar, ReplayBar, SaveMenu, type Span } from './components/pro/Bars.js';
import { CompareChips, CompareDialog, COMPARE_INK } from './components/pro/Compare.js';
import { AlertDialog, scriptAlerts } from './components/pro/Alerts.js';
import { Objects } from './components/pro/Objects.js';
import { Screener } from './components/pro/Screener.js';
import { ToolSheet } from './components/pro/ToolSheet.js';
import { useGrid, type Pane } from './lib/grid.js';
import { useHistories } from './lib/useHistories.js';
import { useReplay } from './lib/useReplay.js';
import { startAt } from './lib/tape.js';
import { NO_NET } from './lib/net.js';
import { useAlerts } from './lib/alerts.js';
import { picture, saveCsv, savePicture } from './lib/kept.js';
import { mainChart } from './lib/chartLink.js';
import { full as when } from './lib/tz.js';
import { TF_LABEL } from './lib/tfLabel.js';
import './pro.css';
import { ShortcutHelp, TypedTf } from './components/Shortcuts.js';
import { useKeys } from './lib/keys.js';
import { Spark } from './components/Spark.js';
import { MarketsPanel, type MarketView } from './components/MarketsPanel.js';
import { SymbolSearch } from './components/SymbolSearch.js';
import { CallStrip } from './components/CallStrip.js';
import { NewsPanel } from './components/NewsPanel.js';
import './markets.css';
import { offsetLabel, getZone, setZone, ZONES } from './lib/tz.js';
import { loadChartMode, loadChartSource, loadFocus, saveChartMode, saveChartSource, saveFocus, visibleFor, type ChartMode, type ChartSource } from './lib/mode.js';
import { TradingViewChart } from './components/TradingViewChart.js';
import { clampSize, loadLayout, saveLayout, sizeFromPointer, DEFAULT_LAYOUT, RAIL, type Dock, type Layout } from './lib/layout.js';
import { toPine, planToSignal, suggestedLots } from '@bwenge/core';
import { CHART_TIMEFRAMES, BIAS_FOR } from '@bwenge/core';
import { isActive } from '@bwenge/core';

type Tab = 'more' | 'book' | 'markets' | 'news' | 'memory' | 'bot' | 'paper' | 'signal' | 'ask' | 'backtest' | 'brief' | 'log' | 'stats' | 'settings';
const SESSION_NAME = { asia: 'Asia', london: 'London', newyork: 'New York' } as const;

type Act = [ToolIconName, string, () => void];
/** While replaying, nothing that knows the future is on the chart. */
const PLAIN = { drawings: [], signals: [], showEma: false, markers: false, swift: [] };

export function App() {
  const [symbol, setSymbolState] = useState<SymbolId>(() => loadSymbol()); const spec = specOf(symbol);
  const b = useBwenge(symbol); const { settings, snap, entry, analysis } = b; const live = b.mode === 'live', rows = useMarkets(live), news = useNews(b.liveAvailable === true);
  const row0 = rows?.find((r) => r.id === symbol && r.at !== null), called = row0?.open ? row0.signal : null, one = !!row0 && sameRules(settings);
  const log = useMemo(() => oneTruth(b.log, called?.full ?? null, one), [b.log, called?.id, called?.status, one]); // eslint-disable-line react-hooks/exhaustive-deps
  const onTick = useMemo(() => (b.old ? undefined : b.feed.onTick?.bind(b.feed)), [b.feed, b.old]);
  /** What the chart really is while it is not live: saved candles, or no connection. */
  const notLive = !live ? null : !b.online || snap.error === NO_NET ? 'Offline' : b.old ? 'Updating' : null;
  const [tab, setTab] = useState<Tab>('signal'); const phone = useMedia('(max-width: 900px)'); const [sheet, setSheet] = useState(false);
  const [skin, setSkinState] = useState<'bwenge' | 'mt5'>(() => { try { return localStorage.getItem('bwenge.skin') === 'bwenge' ? 'bwenge' : 'mt5'; } catch { return 'mt5'; } }); const setSkin = (k: 'bwenge' | 'mt5') => { setSkinState(k); try { localStorage.setItem('bwenge.skin', k); } catch { /* ignore */ } };
  const mt5 = phone && skin === 'mt5'; const [m5tab, setM5tab] = useState<M5Tab>('chart'); const [m5sub, setM5sub] = useState<M5Sub>(null);
  const [view0, setView0] = useState<MarketView>('all'), [search, setSearch] = useState(false), picked = useRef(false), [help, setHelp] = useState(false), stars = useStars();
  const openTab = (k: Tab) => { picked.current = true; setTab(k); if (phone) setSheet(true); else { setFocus(false); if (!layout.open) setLayout({ ...layout, open: true }); } };
  const [toast, setToast] = useState<string | null>(null);
  const push = usePush();
  const ai = useAi(symbol); const alertsFired = useFired(ai.available === true); const [seed, setSeed] = useState<string | null>(null);
  const setSymbol = (id: SymbolId) => { if (id === symbol) return; saveSymbol(id); setSymbolState(id); ai.dismissAgent(); };
  // A market saved earlier that this server has no feed for: back to gold.
  useEffect(() => { if (rows?.length && !rows.some((r) => r.id === symbol)) setSymbol('XAUUSD'); }, [rows !== null, symbol]); // eslint-disable-line react-hooks/exhaustive-deps
  // With live markets, the desktop opens on the list of them, unless the person already chose a panel.
  useEffect(() => { if (rows && !picked.current && !phone) { picked.current = true; setTab('markets'); } }, [rows !== null, phone]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearch((v) => !v); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  /** Opens a market; with a signal, its ticket too. */
  const pick = (id: SymbolId, signalId?: string) => { setSearch(false); setSymbol(id); if (signalId) { b.setSelectedId(signalId); if (mt5) { setM5tab('chart'); setM5sub('signal'); } else openTab('signal'); } else if (mt5) { setM5sub(null); setM5tab('chart'); } else if (phone) setSheet(false); };
  const [chartSrc, setChartSrcState] = useState<ChartSource>(() => loadChartSource());
  const setChartSrc = (c: ChartSource) => { saveChartSource(c); setChartSrcState(c); };
  const [focus, setFocusState] = useState<boolean>(() => loadFocus());
  const setFocus = (on: boolean) => { saveFocus(on); setFocusState(on); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return; if (e.key === 'Escape') setFocus(false); else if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey) setFocus(!focus); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); });
  const [layout, setLayoutState] = useState<Layout>(() => loadLayout());
  const setLayout = (n: Layout) => { saveLayout(n); setLayoutState(n); };
  const mainRef = useRef<HTMLElement>(null);
  const size = clampSize(layout.dock, layout.size, typeof window === 'undefined' ? 1600 : window.innerWidth, typeof window === 'undefined' ? 900 : window.innerHeight);
  const drag = (e: RPtr<HTMLDivElement>) => {
    const el = mainRef.current; if (!el) return; e.preventDefault(); const h = e.currentTarget; h.setPointerCapture(e.pointerId); const r = el.getBoundingClientRect(), box = { left: r.left, right: r.right - RAIL, bottom: r.bottom }; document.body.classList.add('dragging');
    const move = (m: PointerEvent) => setLayoutState((l) => ({ ...l, size: clampSize(l.dock, sizeFromPointer(l.dock, m.clientX, m.clientY, box), window.innerWidth, window.innerHeight) }));
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); document.body.classList.remove('dragging'); setLayoutState((l) => { saveLayout(l); return l; }); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  };
  const nudge = (e: RKey<HTMLDivElement>) => { const grow = layout.dock === 'right' ? 'ArrowLeft' : layout.dock === 'left' ? 'ArrowRight' : 'ArrowUp', shrink = layout.dock === 'right' ? 'ArrowRight' : layout.dock === 'left' ? 'ArrowLeft' : 'ArrowDown'; if (e.key !== grow && e.key !== shrink) return; e.preventDefault(); setLayout({ ...layout, size: clampSize(layout.dock, size + (e.key === grow ? 24 : -24), window.innerWidth, window.innerHeight) }); };
  const appStyle = { '--side': `${size}px` } as CSSProperties;
  const bot = useBot(); const botSigs = useMemo(() => (bot.status?.account.open ?? []).filter((o) => (o.signal.symbol ?? 'XAUUSD') === symbol).map((o) => ({ signal: { ...(o.signal as unknown as Signal), status: 'triggered', expiresAt: Number.MAX_SAFE_INTEGER, tags: ['bot', o.tag ?? ''] } as Signal, seenAt: o.createdAt, source: 'live' as const })), [bot.status, symbol]);
  const paper = usePaper(ai.layer.plan, symbol); const followed = useMemo(() => new Set([...(paper.snap?.open ?? []), ...(paper.snap?.closed ?? [])].map((o) => o.signal.id)), [paper.snap]);
  const [mk, setMk] = useState(() => statusFor(symbol, Date.now())); useEffect(() => { setMk(statusFor(symbol, Date.now())); const t = setInterval(() => setMk(statusFor(symbol, Date.now())), 30_000); return () => clearInterval(t); }, [symbol]);
  const [auto, setAutoState] = useState<boolean>(() => { try { return localStorage.getItem('bwenge.agent.auto') === '1'; } catch { return false; } }); const toggleAuto = () => { const n = !auto; setAutoState(n); try { localStorage.setItem('bwenge.agent.auto', n ? '1' : '0'); } catch { /* ignore */ } };
  const lastAuto = useRef<string | null>(null);
  const [chartMode, setChartModeState] = useState<ChartMode>(() => loadChartMode());
  const setChartMode = (m: ChartMode) => { saveChartMode(m); setChartModeState(m); };
  const last = entry[entry.length - 1], prev = entry[entry.length - 2];
  const sessions = last ? sessionsAt(last.time + TF_MS[settings.entryTf], { asia: { startHour: 0, endHour: 7 }, london: { startHour: 7, endHour: 16 }, newyork: { startHour: 12, endHour: 21 } }) : [];
  const shown = useMemo(() => entry.slice(-900), [entry]), older = useOlder(symbol, settings.entryTf, shown, live), replay = useReplay(older.all, symbol, settings.entryTf, live);
  const [box, setBox] = useState<{ k: 'alert' | 'compare' | 'screener' | 'objects' | 'tools'; at?: number } | null>(null), closeBox = () => setBox(null), alerts = useAlerts(live);
  const say = (m: string) => { setToast(m); setTimeout(() => setToast(null), 2500); };
  const [cmp, setCmpState] = useState<SymbolId[]>(() => { try { const x = JSON.parse(localStorage.getItem('bwenge.compare.v1') ?? '[]') as unknown; return Array.isArray(x) ? x.filter(isSymbolId).slice(0, COMPARE_INK.length) : []; } catch { return []; } });
  const flipCmp = (id: SymbolId) => setCmpState((l) => { const n = l.includes(id) ? l.filter((x) => x !== id) : [...l, id].slice(0, COMPARE_INK.length); try { localStorage.setItem('bwenge.compare.v1', JSON.stringify(n)); } catch { /* ignore */ } return n; });
  const cmpIds = useMemo(() => (live ? cmp.filter((id) => id !== symbol) : []), [cmp, symbol, live]), cmpCandles = useHistories(cmpIds, settings.entryTf), cut = replay.on ? replay.shown[replay.shown.length - 1]?.time ?? 0 : null;
  const compare = useMemo(() => cmpIds.map((id, i) => ({ id, color: COMPARE_INK[i]!, candles: (cmpCandles.get(id) ?? []).filter((c) => cut === null || c.time <= cut) })), [cmpIds, cmpCandles, cut]);
  const goPane = (p: Pane) => { setSymbol(p.symbol); if (p.tf !== settings.entryTf) b.setSettings({ ...settings, entryTf: p.tf }); }, grid = useGrid(symbol, settings.entryTf, goPane);
  // Far back: load older pages until the wanted moment is there, then show it.
  const [span, setSpan] = useState<Span | null>(null), firstAt = older.all[0]?.time;
  useEffect(() => {
    if (!span || span.tf !== settings.entryTf || firstAt === undefined) return; const show = () => { const from = Math.max(span.from, firstAt); mainChart()?.show(from, Math.max(span.to, from + Math.min(span.to - span.from, 120 * TF_MS[span.tf]))); if (span.at !== undefined && firstAt > span.at) say(`Candles start ${when(firstAt).slice(0, 10)}`); setSpan(null); };
    if (firstAt > span.from && !older.end && live) { older.more(); const t = setTimeout(show, 6000); return () => clearTimeout(t); } const t = setTimeout(show, 60); return () => clearTimeout(t);
  }, [span, settings.entryTf, firstAt, older.end, older.more]); // eslint-disable-line react-hooks/exhaustive-deps
  const goSpan = (s: Span) => { if (s.tf !== settings.entryTf && (live || !['M1', 'M2', 'M3'].includes(s.tf))) { b.setSettings({ ...settings, entryTf: s.tf }); setSpan(s); } else setSpan({ ...s, tf: settings.entryTf }); };
  // This market, or the timeframe just picked, does not go back to the replay's moment: bigger candles may.
  useEffect(() => { const t = replay.at; if (!replay.empty || t === null) return; let on = true; void startAt(symbol, settings.entryTf, t).catch(() => null).then((x) => { if (on && x && x.at === t && x.tf !== settings.entryTf) { b.setSettings({ ...settings, entryTf: x.tf }); say(`${TF_LABEL[settings.entryTf]} candles do not go back that far. Showing ${TF_LABEL[x.tf]}.`); } }); return () => { on = false; }; }, [replay.empty, symbol, settings.entryTf]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Replay from a day in the past. */
  const replayFrom = async (t: number) => { const r = await replay.go(t); if (!r) { say('No candles that far back'); return; } if (r.tf !== settings.entryTf) b.setSettings({ ...settings, entryTf: r.tf }); if (r.at > t) say(`${spec.name} starts ${when(r.first).slice(0, 10)}`); else if (r.tf !== settings.entryTf) say(`${TF_LABEL[settings.entryTf]} candles do not go back that far. Showing ${TF_LABEL[r.tf]}.`); };
  const fileName = `${symbol}-${TF_LABEL[settings.entryTf]}-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`, shoot = async () => { const s = mainChart()?.shot(), l = replay.shown[replay.shown.length - 1]; return s && l ? picture(s, `${spec.name}  ${TF_LABEL[settings.entryTf]}`, `${priceText(symbol, l.close)}   ${when(Date.now())}`) : null; };
  const onShot = () => void shoot().then((x) => (x ? savePicture(x, fileName) : say('Open the Fidxtrade chart first.'))), onCopyShot = () => void shoot().then(async (x) => { if (!x) return say('Open the Fidxtrade chart first.'); try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': x })]); say('Image copied'); } catch { savePicture(x, fileName); } });
  const chartAlerts = useMemo(() => alerts.active.filter((a) => a.symbol === symbol && /^(close_)?(above|below)$/.test(a.kind)).map((a) => ({ id: a.id, price: a.price })), [alerts.active, symbol]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'KeyA' && live && !(e.target as HTMLElement | null)?.closest?.('input, textarea, [role="dialog"]')) { e.preventDefault(); setBox({ k: 'alert' }); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [live]);
  const chartSignals = useMemo(() => log.slice(-14), [log]);
  const selected = (b.selectedId ? log.find((l) => l.signal.id === b.selectedId)?.signal : null) ?? [...log].reverse().find((l) => isActive(l.signal))?.signal ?? null;
  const planSig = useMemo(() => (ai.layer.plan && last ? planToSignal(ai.layer.plan, last.time, settings.entryTf, TF_MS[settings.entryTf], symbol, spec.decimals) : null), [ai.layer.plan, last?.time, settings.entryTf, symbol]); // eslint-disable-line react-hooks/exhaustive-deps
  const paperIdeas: PaperIdea[] = log.filter((l) => isActive(l.signal)).reverse().map((l) => ({ id: l.signal.id, dir: l.signal.direction === 'long' ? 'buy' : 'sell', entry: l.signal.entryPrice, stop: l.signal.stopLoss, target: l.signal.takeProfits[0]!, rr: l.signal.riskReward }));
  const atrNow = (() => { const a = atrOf(entry.slice(-80), 14); return a.length ? a[a.length - 1]! : null; })(); const market: Market = { symbol, price: last && !b.old ? last.close : null, atr: atrNow };
  const confirmOrder = (p: { direction: 'long' | 'short'; lots?: number; stop: number; target: number }) => paper.act('open', { direction: p.direction, lots: p.lots, stop: p.stop, target: p.target, from: 'ai' });
  const tech = useMemo(() => (analysis ? technicalRead(snap.sets, analysis.time, spec.decimals) : null), [snap.version, analysis?.time]); // eslint-disable-line react-hooks/exhaustive-deps
  const [taOn, setTaOn] = useState<boolean>(() => { try { return localStorage.getItem('bwenge.ta') === '1'; } catch { return false; } }); const toggleTa = () => { const n = !taOn; setTaOn(n); try { localStorage.setItem('bwenge.ta', n ? '1' : '0'); } catch { /* ignore */ } };
  const askTech = ai.available ? (q: string) => { setSeed(q); if (mt5) setM5sub('ai'); else openTab('ask'); } : undefined;
  const techCard = <TechCard digits={spec.decimals} tech={tech} overlay={taOn} onOverlay={toggleTa} onAsk={askTech} />;
  const activeSig = [...log].reverse().find((l) => isActive(l.signal))?.signal ?? null;
  useEffect(() => { if (auto && ai.available && mk.open && activeSig && lastAuto.current !== activeSig.id) { lastAuto.current = activeSig.id; const sg = activeSig; void ai.analyse().then(() => ai.ask(autoDrawQuestion(sg.direction, sg.entryPrice, spec.decimals), { auto: true })); } }, [auto, ai.available, mk.open, activeSig?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = last && prev ? last.close - prev.close : 0;
  const r = snap.replay;

  const copy = (t: string) => { void navigator.clipboard?.writeText(t).catch(() => {}); setToast(`Copied ${t}`); setTimeout(() => setToast(null), 1400); };
  const copyPine = () => { if (!analysis) return; void navigator.clipboard?.writeText(toPine([...analysis.drawings, ...ai.layer.drawings], [...(planSig ? [planSig] : []), ...log.map((l) => l.signal)], analysis.time, TF_MS[settings.entryTf], symbol, spec.decimals)).catch(() => {}); setToast('Pine script copied. In TradingView: Pine Editor, paste, Add to chart'); setTimeout(() => setToast(null), 3500); };
  const tabs: Array<[Tab, IconName, string]> = [['markets', 'list', 'Markets'], ['signal', 'target', 'Signal'], ...(live ? [['book', 'book', 'Order book'] as [Tab, IconName, string]] : []), ...(ai.available ? [['ask', 'ai', 'Ask AI'] as [Tab, IconName, string]] : []), ['news', 'news', 'News'], ['brief', 'calendar', 'Brief'], ['memory', 'folder', 'Memory'], ['bot', 'bolt', 'Bot'], ['paper', 'dollar', 'Paper'], ['backtest', 'candle', 'Backtest'], ['log', 'clock', 'Log'], ['stats', 'chart', 'Performance'], ['settings', 'sliders', 'Settings']];

  const view = (() => { const v = visibleFor(chartMode, analysis?.drawings ?? [], chartSignals, settings.showEma); return { drawings: [...v.drawings, ...ai.layer.drawings, ...(taOn && tech ? tech.drawings : [])], signals: [...v.signals, ...(planSig ? [{ signal: planSig, seenAt: last?.time ?? 0, source: 'live' as const }] : []), ...botSigs], showEma: v.ema, markers: v.markers, swift: chartMode === 'bare' || !settings.strategies.swift ? [] : analysis?.overlays.swift ?? [] }; })();
  /** Keeps the chart on screen in the person's chart memory, with what is drawn on it and the AI plan. */
  const draw = useUserDrawings(symbol), rail = !phone && !mt5, studies = useStudyList(), under = useDock(), chartId = chartKey(symbol, settings.entryTf), runs = usePineRuns();
  usePine(studies.list, replay.shown, symbol, settings.entryTf, live && !replay.on && !b.old);
  // "/" opens the indicators (as on TradingView), unless the person is typing.
  useEffect(() => { const k = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || t?.closest?.('input, textarea, select, [contenteditable="true"]')) return; e.preventDefault(); studies.setPicker(true); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [studies.setPicker]); // eslint-disable-line react-hooks/exhaustive-deps
  const saveNow = async () => { if (b.mode !== 'live') { setToast('Only the live chart can be saved.'); setTimeout(() => setToast(null), 2500); return; } const note = window.prompt('Save this chart. Add a note (optional):', ''); if (note === null) return; const err = await saveChart({ symbol, drawings: [...draw.items.flatMap((d) => { const e = toEngine(d, settings.entryTf); return e ? [e as unknown as Drawing] : []; }), ...ai.layer.drawings, ...(analysis?.drawings ?? [])].slice(0, 60), plan: ai.layer.plan ?? null, ...(note.trim() ? { note: note.trim() } : {}) }); setToast(err ?? 'Chart saved to your memory'); setTimeout(() => setToast(null), 2500); };
  const followSignal = (id: string) => void paper.act('follow', { signalId: id }).then((err) => { setToast(err ?? 'On your paper account'); setTimeout(() => setToast(null), 2500); });
  const memAsk = ai.available ? (q: string) => { ai.setAgentMode(true); setSeed(q); if (mt5) setM5sub('ai'); else openTab('ask'); } : undefined;
  const chatOpen = tab === 'ask' && layout.open && !focus, aiTools = { error: ai.agentError, errorLink: ai.agentLink, auto, onAuto: toggleAuto, onRun: () => { if (mt5) setM5sub(null); void ai.analyse(); }, canRun: true, hidden: ai.available !== true || ai.agentBusy || !!ai.agent };
  // The next market in the person's own list (the starred ones, when this one is starred), else in the whole list.
  const stepMarket = (by: 1 | -1) => { const all = offered(rows), mine = all.filter((id) => stars.includes(id)), ids = mine.length > 1 && mine.includes(symbol) ? mine : all, i = ids.indexOf(symbol); if (ids.length > 1) setSymbol(ids[(i + by + ids.length) % ids.length]!); };
  const typed = useKeys({ on: !mt5 && !search && !help && !box, tfs: b.mode === 'live' ? CHART_TIMEFRAMES : CHART_TIMEFRAMES.slice(3), tf: (t) => b.setSettings({ ...settings, entryTf: t }), step: stepMarket, help: () => setHelp(true), open: { a: ai.available ? () => openTab('ask') : undefined, m: () => openTab('markets'), s: () => openTab('signal'), n: () => openTab('news'), c: live ? () => setBox({ k: 'compare' }) : undefined, e: live ? () => setBox({ k: 'screener' }) : undefined, o: () => setBox({ k: 'objects' }), r: r ? undefined : () => (replay.on ? replay.stop() : replay.start()) } });
  // The app icon's own shortcuts (hold it on the home screen) open a page straight away.
  useEffect(() => { const to = new URLSearchParams(window.location.search).get('open'); if (!to || (to === 'ask' && ai.available !== true)) return; window.history.replaceState(null, '', window.location.pathname); if (to === 'signals') setView0('signals'); if (mt5) { if (to === 'ask') setM5sub('ai'); else setM5tab('quotes'); } else openTab(to === 'ask' ? 'ask' : 'markets'); }, [ai.available]); // eslint-disable-line react-hooks/exhaustive-deps
  const callNow = activeSig ? { long: activeSig.direction === 'long', entry: activeSig.entryPrice, target: activeSig.takeProfits[0]! } : null, zoneName = { clean: 'Key zones', full: 'All zones', bare: 'No zones' }[chartMode];
  const sessionTip = spec.hours === 'always' ? `${spec.name} trades all day, every day` : spec.hours === 'us' ? 'New York hours' : sessions.length ? `Open now: ${sessions.map((x) => SESSION_NAME[x]).join(' + ')}` : 'Markets quiet (off hours)';
  const head = (c: ECandle | null, before: ECandle | null) => <ChartHead symbol={symbol} tf={TF_LABEL[settings.entryTf] ?? settings.entryTf} c={c} prev={before} live={live && !replay.on} open={mk.open} away={notLive} hours={sessionTip} opens={`Opens in ${untilText(mk.changesAt - Date.now())}`} source={sourceOf(symbol) ? 'Live from Hyperliquid' : 'Live from Kraken'} call={replay.on ? null : callNow} onCall={() => { b.setSelectedId(activeSig!.id); openTab('signal'); }} onSearch={() => setSearch(true)} />;
  const underPanel = <Under phone={!rail}>{(k) => (k === 'pine' ? <PinePanel studies={studies} candles={replay.shown} symbol={symbol} tf={settings.entryTf} live={live && !replay.on} ai={ai.available === true} say={say} /> : <Tester studies={studies} symbol={symbol} chart={chartId} />)}</Under>;
  const chartCol = (
      <section className="chartcol">
          {r && (
            <div className="replay" data-testid="replay">
              <button onClick={() => (r.playing ? b.feed.pause?.() : b.feed.play?.())} aria-label={r.playing ? 'Pause' : 'Play'} title={r.playing ? 'Pause' : 'Play'}><Icon name={r.playing ? 'pause' : 'play'} size={16} /></button>
              <button onClick={() => b.feed.step?.(1)} aria-label="Next candle" title="Next candle"><Icon name="step" size={16} /></button>
              <button onClick={() => b.feed.step?.(12)} aria-label="Forward one hour" title="Forward one hour"><Icon name="fast" size={16} /></button>
              <input type="range" min={0} max={1} step={0.001} value={r.index / r.total} onChange={(e) => b.feed.seek?.(Number(e.target.value))} aria-label="Position in history" />
              <select value={r.speed} onChange={(e) => b.feed.setSpeed?.(Number(e.target.value))} aria-label="Replay speed">{[1, 4, 8, 20, 60].map((v) => <option key={v} value={v}>{v}×</option>)}</select>
            </div>
          )}
          {replay.on && <ReplayBar r={replay} from={(t) => void replayFrom(t)} />}
          <div className={`chartwrap${rail ? ' withrail' : ''}`}>
          {chartSrc === 'tv'
            ? <TradingViewChart tf={settings.entryTf} symbol={spec.tv} />
            : <div className="chartrow">{rail && <ToolRail draw={draw} />}{(() => { const main = <Chart chartId={chartId} head={rail ? head : undefined} digits={spec.decimals} mt5={mt5} onTick={replay.on ? undefined : onTick} candles={replay.shown} onMore={replay.more ?? older.more} tf={settings.entryTf} {...(replay.on ? PLAIN : view)} clean={chartMode !== 'full'} resetKey={`${symbol}|${b.feed.label}|${settings.entryTf}${replay.on ? '|replay' : ''}`} draw={draw} studies={studies} compare={compare} alerts={chartAlerts} onAlert={live ? (at) => setBox({ k: 'alert', at }) : undefined} />; return rail && live ? <Grid grid={grid} rows={rows} at={replay.at}>{main}</Grid> : main; })()}</div>}
          {chartSrc === 'bwenge' && <CompareChips ids={cmpIds} toggle={flipCmp} />}
          {chartSrc === 'bwenge' && replay.empty && <p className="gnone">{spec.name} has no candles this far back</p>}
          {chartSrc === 'bwenge' && b.mode === 'live' && (older.all.length === 0 || replay.loading) && <div className="chartload" role="status" aria-label="Loading the chart"><Spark size={44} /></div>}
          {!mt5 && <TypedTf text={typed} />}
          <StudyDialogs studies={studies} />
          {box?.k === 'compare' && <CompareDialog rows={rows} symbol={symbol} ids={cmpIds} toggle={flipCmp} onClose={closeBox} />}{box?.k === 'alert' && <AlertDialog symbol={symbol} price={last?.close ?? null} at={box.at} tf={settings.entryTf} alerts={alerts} scripts={scriptAlerts(studies.list, runs)} onDone={say} onClose={closeBox} />}{box?.k === 'objects' && <Objects draw={draw} studies={studies} onClose={closeBox} />}{box?.k === 'screener' && <Screener symbol={symbol} onPick={(id) => { closeBox(); pick(id); }} onClose={closeBox} />}
          {box?.k === 'tools' && <ToolSheet onTool={draw.setTool} onClose={closeBox} actions={[['fx', 'Indicators', () => studies.setPicker(true)], ['code', 'Pine editor', () => dock.open('pine')], ['pricerange', 'Strategy tester', () => dock.open('tester')], ...(live ? [['plus', 'Compare', () => setBox({ k: 'compare' })], ['bell', 'Alert', () => setBox({ k: 'alert' })], ['list', 'Screener', () => setBox({ k: 'screener' })]] as Act[] : []), ...(r ? [] : [['replay', 'Replay', () => (replay.on ? replay.stop() : replay.start())]] as Act[]), ['layers', 'Objects', () => setBox({ k: 'objects' })], ['undo', 'Undo', draw.undo], ['camera', 'Save image', onShot], ...(live ? [['save', 'Save chart', () => void saveNow()]] as Act[] : [])]} />}
          <div className="aidock">
          <AgentCard agent={ai.agent} busy={ai.agentBusy} error={ai.agentError} errorLink={ai.agentLink} signal={activeSig} auto={auto} onAuto={toggleAuto} onRun={() => void ai.analyse()} onClose={ai.dismissAgent} canRun={ai.available === true} docked={rail || mt5} />
          {(ai.layer.plan || ai.layer.drawings.length > 0) && <div className="layerbar"><Icon name="ai" size={13} /><span>AI layer</span>{chartSrc === 'tv' && <><em>TradingView cannot show outside drawings</em><button onClick={copyPine}>Copy Pine</button></>}<button onClick={ai.clearLayer} aria-label="Clear AI layer" title="Remove">×</button></div>}
          </div>
          </div>
          {rail ? <div className="status desk">{chartSrc === 'bwenge' && <RangeBar tf={settings.entryTf} go={goSpan} />}<span className="grow" />{!(b.mode === 'live' && snap.status.startsWith('Live')) && <span>{snap.status}</span>}
            {chartSrc === 'bwenge' && <Menu label="Zones on the chart" trigger={<span className="stpick">{zoneName}<Icon name="chevron" size={12} /></span>}>{([['clean', 'Key zones', 'Nearest to price'], ['full', 'All zones', 'Everything found'], ['bare', 'No zones', 'Candles only']] as const).map(([k, t, d]) => <button key={k} className={`mrow${chartMode === k ? ' on' : ''}`} data-close aria-pressed={chartMode === k} onClick={() => setChartMode(k)}><span>{t}<small>{d}</small></span>{chartMode === k && <Icon name="check" size={14} />}</button>)}</Menu>}
            <label className="stzone" title="Time zone"><Clock /><select aria-label="Time zone" value={getZone()} onChange={(e) => setZone(e.target.value)}>{ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select></label></div> : <div className="status"><span>{b.mode === 'live' && snap.status.startsWith('Live') ? '' : snap.status}</span>{b.mode === 'live' && <span className="src" title={specOf(symbol).group === 'crypto' ? 'Live from Hyperliquid' : 'Live contracts on Hyperliquid that follow the real market. A broker can quote slightly differently.'}>{sourceOf(symbol) ? 'Hyperliquid' : 'Kraken'}</span>}{chartSrc === 'bwenge' && <button className="pinebtn" onClick={() => setBox({ k: 'tools' })} aria-label="Tools"><ToolIcon name="trend" size={16} /></button>}{mt5 && chartSrc === 'bwenge' && <ChartTypeMenu />}{mt5 && chartSrc === 'bwenge' && <button className="pinebtn stbtn" onClick={() => studies.setPicker(true)} title="Indicators: RSI, MACD, Bollinger, VWAP, volume… ( / )" aria-label="Indicators"><ToolIcon name="fx" size={14} /><span className="stlbl">Indicators</span>{studies.list.length > 0 && <b>{studies.list.length}</b>}</button>}{chartSrc === 'bwenge' && <span className="seg mini" role="group" aria-label="Chart detail"><button className={chartMode === 'clean' ? 'on' : ''} onClick={() => setChartMode('clean')} aria-pressed={chartMode === 'clean'} title="Clean: only the zones and levels nearest to price and the signal">Clean</button><button className={chartMode === 'full' ? 'on' : ''} onClick={() => setChartMode('full')} aria-pressed={chartMode === 'full'} title="Full: everything the engine found">Full</button><button className={chartMode === 'bare' ? 'on' : ''} onClick={() => setChartMode('bare')} aria-pressed={chartMode === 'bare'} title="Bare: candles only">Bare</button></span>}{b.mode === 'live' && analysis && <button className="pinebtn" onClick={copyPine} title="Copy a TradingView Pine script that draws these zones, levels and the signal on your own TradingView chart" aria-label="Copy Pine script"><Icon name="pine" size={14} /></button>}{mt5 && <button className={`pinebtn${chartSrc === 'tv' ? ' on' : ''}`} onClick={() => setChartSrc(chartSrc === 'bwenge' ? 'tv' : 'bwenge')} aria-pressed={chartSrc === 'tv'} aria-label="TradingView chart">TV</button>}<span>{settings.entryTf} · {BIAS_FOR[settings.entryTf]} · {offsetLabel()}</span></div>}
          {underPanel}
          {rail && <AskBar ai={ai} chatOpen={chatOpen} onOpenChat={() => openTab('ask')} tools={aiTools} quiet={under.tab === 'pine'} left={chartSrc === 'bwenge' && <BottomBar onScreener={live ? () => setBox({ k: 'screener' }) : undefined} />} />}
        </section>
  );
  // ---- MetaTrader-style phone layout: the same data, shown the way a trading terminal shows it ----
  // What the AI chat needs: the price and timeframe (drawing commands work at once) and a way to change the view when the agent asks.
  // The 1- and 3-minute charts need live ticks and history, so they are offered on live data only; demo and file replays are built from 5-minute candles.
  const tfList = b.mode === 'live' ? CHART_TIMEFRAMES : CHART_TIMEFRAMES.filter((x) => x !== 'M1' && x !== 'M2' && x !== 'M3');
  useEffect(() => { if (b.mode !== 'live' && (settings.entryTf === 'M1' || settings.entryTf === 'M3')) b.setSettings({ ...settings, entryTf: 'M5' }); }, [b.mode, settings.entryTf]); // eslint-disable-line react-hooks/exhaustive-deps
  ai.drawCtx.current = { price: last && !b.old ? last.close : null, tf: settings.entryTf, barMs: b.barMs };
  ai.uiHandler.current = (ui) => { if (ui.symbol && isSymbolId(ui.symbol)) setSymbol(ui.symbol); if (ui.timeframe && tfList.includes(ui.timeframe)) b.setSettings({ ...settings, entryTf: ui.timeframe }); if (ui.chartMode) setChartMode(ui.chartMode); };
  const lastC = last, hiLo = lastC ? entry.filter((c) => c.time >= lastC.time - 86_400_000) : [];
  const fx = (n: number) => priceText(symbol, n);
  const quote = { price: lastC ? lastC.close : null, bid: lastC ? fx(lastC.close) : '–', ask: lastC ? fx(lastC.close + spec.spread) : '–', up: change >= 0, pct: prev ? (change / prev.close) * 100 : 0, time: lastC ? new Date(lastC.time + TF_MS[settings.entryTf]).toISOString().slice(11, 19) : '', high: hiLo.length ? Math.max(...hiLo.map((c) => c.high)) : null, low: hiLo.length ? Math.min(...hiLo.map((c) => c.low)) : null, spreadPts: Math.round(spec.spread * 10 ** spec.decimals) };
  // Until the live board has answered, the list has every market and the price of the one on the chart.
  const list: MarketRow[] | null = rows ?? (live ? offered(null).map((id) => ({ id, price: id === symbol && lastC ? lastC.close : null, change: null, spark: [], bias: null, signal: null, record: null, at: null, open: id === symbol ? mk.open : true })) : null);
  const askMarkets = ai.available ? (q: string) => { ai.setAgentMode(true); setSeed(q); if (mt5) setM5sub('ai'); else openTab('ask'); } : undefined;
  const marketsPanel = <MarketsPanel rows={list} live={live} symbol={symbol} onPick={pick} view={view0} setView={setView0} onAsk={askMarkets} dense={rail}>{rail && live && <SymbolDetails symbol={symbol} row={rows?.find((x) => x.id === symbol)} low={quote.low} high={quote.high} state={mk.open ? 'open' : 'closed'} news={news} onSignal={(id) => { b.setSelectedId(id); openTab('signal'); }} onNews={() => openTab('news')} />}</MarketsPanel>, newsPanel = <NewsPanel news={news} symbol={symbol} />;
  const strip = <CallStrip rows={rows} symbol={symbol} onPick={pick} onAll={() => { setView0('signals'); if (mt5) { setM5sub(null); setM5tab('quotes'); } else openTab('markets'); }} />;
  const searchBox = search && <SymbolSearch rows={rows} symbol={symbol} onPick={(id) => pick(id)} onClose={() => setSearch(false)} />;
  const toIdea = (sg: Signal, ai: boolean): Idea => ({ id: sg.id, dir: sg.direction === 'long' ? 'buy' : 'sell', lots: suggestedLots(settings.accountSize, settings.riskPercent, sg.entryPrice, sg.stopLoss, { contractSize: lotValue(symbol, spec.usdBase && lastC ? lastC.close : 1), lotStep: spec.lotStep }).lots, entry: sg.entryPrice, stop: sg.stopLoss, target: sg.takeProfits[0]!, rr: sg.riskReward, ai, price: lastC ? lastC.close : null });
  const ideas: Idea[] = [...(planSig ? [toIdea(planSig, true)] : []), ...log.filter((l) => isActive(l.signal)).reverse().map((l) => toIdea(l.signal, false))];
  const deals: Deal[] = log.filter((l) => l.signal.status === 'hit_tp' || l.signal.status === 'hit_sl').sort((a, c) => (c.closedAt ?? 0) - (a.closedAt ?? 0)).slice(0, 80).map((l) => ({ id: l.signal.id, dir: l.signal.direction === 'long' ? 'buy' : 'sell', lots: suggestedLots(settings.accountSize, settings.riskPercent, l.signal.entryPrice, l.signal.stopLoss, { contractSize: lotValue(symbol, spec.usdBase && lastC ? lastC.close : 1), lotStep: spec.lotStep }).lots, entry: l.signal.entryPrice, exit: l.signal.status === 'hit_tp' ? l.signal.takeProfits[0]! : l.signal.stopLoss, r: resultR(l.signal), time: l.closedAt ?? l.signal.time }));
  const toasts = <AlertToasts fired={alertsFired.fired} onDismiss={alertsFired.dismiss} />;
  if (mt5) return (
    <>
      {toasts}{searchBox}
      <Mt5Shell symbol={symbol} tradeEnabled digits={spec.decimals} quotes={marketsPanel} strip={strip} onSearch={() => setSearch(true)} tab={m5tab} setTab={setM5tab} sub={m5sub} setSub={setM5sub} chartCol={chartCol} quote={quote} pct={liveChange(rows?.find((r) => r.id === symbol), last?.close ?? null)} onStep={stepMarket} onAnalyse={aiTools.onRun} aiBusy={ai.busy || ai.agentBusy} tf={settings.entryTf} tfs={tfList} onTf={(tf) => b.setSettings({ ...settings, entryTf: tf as typeof settings.entryTf })} chartSrc={chartSrc} onChartSrc={setChartSrc}
        marketText={b.mode === 'live' ? notLive ?? (mk.open ? null : `Closed · ${untilText(mk.changesAt - Date.now())}`) : 'Demo'} ohlc={lastC ? `O ${fx(lastC.open)}  H ${fx(lastC.high)}  L ${fx(lastC.low)}  C ${fx(lastC.close)}` : ''}
        ideas={ideas} deals={deals} paper={paper.snap} followed={followed} onFollow={(id) => void paper.act('follow', id.startsWith('ai-') ? { source: 'ai' } : { signalId: id })} onCancel={(id) => void paper.act('cancel', { id })} balance={settings.accountSize} email={ai.account?.owner ? 'Owner' : ai.account?.email ?? ''} hasAi={ai.available === true} authOn={ai.account !== null} onSkin={() => setSkin('bwenge')} alerts={{ supported: push.supported && push.serverPush, on: push.on, toggle: () => void push.toggle() }}
        onOpenIdea={(id) => { if (id.startsWith('ai-')) setM5sub('ai'); else { b.setSelectedId(id); setM5sub('signal'); } }}
        pages={{ news: newsPanel, memory: <MemoryPanel symbol={symbol} onAsk={memAsk} />, bot: <BotPanel bot={bot} />, order: <OrderTicket paper={paper} market={market} balance={paper.snap?.balance ?? settings.accountSize} riskPercent={paper.snap?.riskPercent ?? settings.riskPercent} />, paper: <><PaperPanel paper={paper} ideas={paperIdeas} followed={followed} market={market} /></>, runs: <RunsPanel bump={ai.layer.plan} />, ai: <><AgentTools {...aiTools} /><AskPanel symbol={symbol} ai={ai} seed={seed} onSeedUsed={() => setSeed(null)} onConfirmOrder={confirmOrder} /></>, brief: <BriefPanel symbol={symbol} onAnalyse={ai.available ? () => { ai.setAgentMode(true); setSeed(`Analyse this week on ${spec.name}: read the weekly brief, the news and what has worked, draw the key levels, and tell me whether there is a trade worth planning.`); setM5sub('ai'); } : undefined} />, backtest: <BacktestPanel symbol={symbol} tf={settings.entryTf} rows={rows} onPick={(id) => setSymbol(id)} onAsk={ai.available ? (q) => { setSeed(q); setM5sub('ai'); } : undefined} />, strategy: <SettingsPanel s={settings} set={b.setSettings} />, log: <SignalLog log={log} selectedId={selected?.id ?? null} onSelect={(id) => { b.setSelectedId(id); setM5sub('signal'); }} />, stats: <PerformancePage log={log} />, signal: <><SignalPanel record={live ? rows?.find((r) => r.id === symbol)?.record ?? null : undefined} symbol={symbol} onPaper={b.mode === 'live' && paper.snap ? followSignal : undefined} followed={selected ? followed.has(selected.id) : false} signal={selected} analysis={analysis} settings={settings} onCopy={copy} onAsk={ai.available ? (q) => { setSeed(q); setM5sub('ai'); } : undefined} />{techCard}</> }} />
      {(toast || push.message) && <div className="toast" role="status">{toast ?? push.message}</div>}
    </>
  );
  /** Arrow keys, Home and End move along the rail and open that panel. */
  const railKeys = (e: RKey<HTMLElement>) => {
    const i = tabs.findIndex((t) => t[0] === tab), n = tabs.length, to: Record<string, number> = { ArrowDown: (i + 1) % n, ArrowRight: (i + 1) % n, ArrowUp: (i - 1 + n) % n, ArrowLeft: (i - 1 + n) % n, Home: 0, End: n - 1 }, j = to[e.key];
    if (j === undefined) return; e.preventDefault(); openTab(tabs[j]![0]); const bar = e.currentTarget; requestAnimationFrame(() => (bar.querySelectorAll('[role=tab]')[j] as HTMLElement | undefined)?.focus());
  };
  const title = tab === 'signal' || tab === 'ask' || tab === 'more' ? null : tabs.find((t) => t[0] === tab)?.[2];
  return (
    <div className={`app${focus ? ' focus' : ''} dock-${layout.dock}${layout.open ? '' : ' shut'}${phone ? ' phone' : ''}${phone && sheet ? ' sheet' : ''}`} style={appStyle}>
      {toasts}{searchBox}{help && <ShortcutHelp onClose={() => setHelp(false)} />}
      <Header symbol={symbol} onSearch={() => setSearch(true)} price={last ? last.close : null} pct={liveChange(rows?.find((r) => r.id === symbol), last?.close ?? null)} change={change} prevClose={prev ? prev.close : null} tfs={tfList} tf={settings.entryTf} onTf={(tf) => b.setSettings({ ...settings, entryTf: tf as typeof settings.entryTf })} chartSrc={chartSrc} onChartSrc={setChartSrc}
        phone={phone}
        compare={live && !phone && chartSrc === 'bwenge' && <button className="iconbtn" onClick={() => setBox({ k: 'compare' })} aria-label="Compare" title="Compare (C)"><ToolIcon name="plus" size={16} /></button>}
        tools={chartSrc === 'bwenge' && !phone && <>{live && <button className="hd-ind" onClick={() => setBox({ k: 'alert' })} aria-label="Price alerts" title="Alert (Alt A)"><ToolIcon name="bell" size={16} /><span>Alert</span>{alerts.active.length > 0 && <b>{alerts.active.length}</b>}</button>}{!r && <button className={`hd-ind${replay.on ? ' on' : ''}`} onClick={() => (replay.on ? replay.stop() : replay.start())} aria-pressed={replay.on} aria-label="Replay" title="Replay (R)"><ToolIcon name="replay" size={16} /><span>Replay</span></button>}</>}
        right={!phone && chartSrc === 'bwenge' && <>{live && <GridMenu grid={grid} tf={settings.entryTf} />}<button className="iconbtn" onClick={() => setBox({ k: 'objects' })} aria-label="Objects" title="Objects (O)"><ToolIcon name="layers" size={17} /></button><SaveMenu onShot={onShot} onCopyShot={onCopyShot} onCsv={() => saveCsv(older.all, fileName)} onKeep={live ? () => void saveNow() : undefined} onPine={live && analysis ? copyPine : undefined} /><button className="iconbtn" onClick={() => setFocus(!focus)} aria-pressed={focus} aria-label="Full chart" title="Full chart (F)"><ToolIcon name={focus ? 'exitfull' : 'full'} size={17} /></button></>} indicators={studies.list.length} onIndicators={() => studies.setPicker(true)} live={b.mode === 'live'} mk={mk} sessionTip={sessionTip}
        push={push} layout={layout} setLayout={setLayout} focus={focus} setFocus={setFocus} onKeys={() => setHelp(true)} mode={b.mode} setMode={b.setMode} liveAvailable={b.liveAvailable} onFile={(f) => void b.loadFile(f)} account={ai.account} authOn={ai.account !== null} />

      {(b.fileError || snap.error) && <div className="banner warn" role="alert"><Icon name="info" size={15} /> {b.fileError ?? snap.error}</div>}
      {phone && strip}
      {b.mode === 'demo' && <div className="banner info">Demo · synthetic data</div>}

      <main className="main" ref={mainRef}>
        {chartCol}

        <aside className="side">
          <div className="handle" role="separator" tabIndex={0} aria-orientation={layout.dock === 'bottom' ? 'horizontal' : 'vertical'} aria-label="Resize panel (drag, or use the arrow keys; double-click resets)" title="Drag to resize · double-click to reset" onPointerDown={drag} onKeyDown={nudge} onDoubleClick={() => setLayout({ ...layout, size: layout.dock === 'bottom' ? 280 : DEFAULT_LAYOUT.size })}><i /></div>
          <button className="grab" onClick={() => setSheet(false)} aria-label="Close panel"><i /></button>
          <div className={`panel p-${tab}`} role={phone ? undefined : 'tabpanel'}>
            {title && <h2 className="ptitle">{title}</h2>}
            {tab === 'more' && <div className="morelist"><button onClick={() => setSkin('mt5')}><Icon name="layers" size={20} /><b>New layout</b><span>Chart first, with pages that slide over it</span></button>{([['book', 'book', 'Order book', 'Who is waiting to buy and sell'], ['news', 'news', 'News', 'Headlines as they arrive'], ['brief', 'calendar', 'Brief', 'The week: levels, events, what worked'], ['memory', 'folder', 'Chart memory', 'Every order, failure and AI analysis, kept'], ['bot', 'bolt', 'AI bot', 'Demo money it trades by itself'], ['paper', 'dollar', 'Paper account', 'Simulated money, scorecard, agent log'], ['backtest', 'candle', 'Backtest', 'Test strategies on real history'], ['log', 'clock', 'Signal log', 'Every signal and result'], ['stats', 'chart', 'Performance', 'Win rate and R'], ['settings', 'sliders', 'Settings', 'Risk, strategies, news']] as Array<[Tab, IconName, string, string]>).map(([k, ic, t, d]) => <button key={k} onClick={() => setTab(k)}><Icon name={ic} size={20} /><b>{t}</b><span>{d}</span></button>)}</div>}
            {tab === 'markets' && marketsPanel}
            {tab === 'news' && newsPanel}
            {tab === 'book' && <BookPanel key={symbol} symbol={symbol} open={mk.open} />}
            {tab === 'signal' && <><SignalPanel record={live ? rows?.find((r) => r.id === symbol)?.record ?? null : undefined} symbol={symbol} onPaper={b.mode === 'live' && paper.snap ? followSignal : undefined} followed={selected ? followed.has(selected.id) : false} signal={selected} analysis={analysis} settings={settings} onCopy={copy} onAsk={ai.available ? (q) => { setSeed(q); openTab('ask'); } : undefined} /><OutlookCard symbol={symbol} />{techCard}</>}
            {tab === 'ask' && <AskPanel symbol={symbol} ai={ai} seed={seed} onSeedUsed={() => setSeed(null)} onConfirmOrder={confirmOrder} />}
            {tab === 'bot' && <BotPanel bot={bot} />}
            {tab === 'memory' && <MemoryPanel symbol={symbol} onAsk={memAsk} />}
            {tab === 'paper' && (<><PaperPanel paper={paper} ideas={paperIdeas} followed={followed} market={market} /><div className="seclabel">Agent log</div><RunsPanel bump={ai.layer.plan} /></>)}
            {tab === 'brief' && (<BriefPanel symbol={symbol} onAnalyse={ai.available ? () => { ai.setAgentMode(true); setSeed(`Analyse this week on ${spec.name}: read the weekly brief, the news and what has worked, draw the key levels, and tell me whether there is a trade worth planning.`); openTab('ask'); } : undefined} />)}
            {tab === 'backtest' && (<BacktestPanel symbol={symbol} tf={settings.entryTf} rows={rows} onPick={pick} onAsk={ai.available ? (q) => { setSeed(q); openTab('ask'); } : undefined} />)}
            {tab === 'log' && <SignalLog log={log} selectedId={selected?.id ?? null} onSelect={(id) => { b.setSelectedId(id); setTab('signal'); }} />}
            {tab === 'stats' && <PerformancePage log={log} />}
            {tab === 'settings' && <SettingsPanel s={settings} set={b.setSettings} />}
          </div>
        </aside>
        <nav className="rail" role="tablist" aria-orientation="vertical" aria-label="Panels" onKeyDown={railKeys}>{tabs.map(([k, icon, label]) => { const on = tab === k && layout.open; return <button key={k} role="tab" tabIndex={tab === k ? 0 : -1} aria-selected={on} aria-label={label} data-tip={label} className={`${on ? 'on' : ''}${k === 'brief' ? ' gap' : ''}`} onClick={() => (on ? setLayout({ ...layout, open: false }) : openTab(k))}><Icon name={icon} size={18} />{k === 'news' && !on && (news?.items[0]?.time ?? 0) > newsSeen() && <i className="raildot" />}</button>; })}</nav>
      </main>
      {phone && sheet && <div className="sheetback" onClick={() => setSheet(false)} aria-hidden />}
      {phone && <nav className="mnav" aria-label="Sections">{([['chart', 'candle', 'Chart'], ['markets', 'list', 'Markets'], ['signal', 'target', 'Signal'], ...(ai.available ? [['ask', 'ai', 'Chat']] : [['news', 'news', 'News']]), ['more', 'sliders', 'More']] as Array<[string, IconName, string]>).map(([k, ic, label]) => { const inMore = ['book', 'brief', ...(ai.available ? ['news'] : []), 'memory', 'bot', 'paper', 'backtest', 'log', 'stats', 'settings'].includes(tab), on = k === 'chart' ? !sheet : sheet && (k === tab || (k === 'more' && inMore)); return <button key={k} className={on ? 'on' : ''} aria-label={label} aria-pressed={on} onClick={() => (k === 'chart' ? setSheet(false) : openTab(k as Tab))}><Icon name={ic} size={21} /><span>{label}</span></button>; })}</nav>}
      {(toast || push.message) && <div className="toast" role="status">{toast ?? push.message}</div>}
      <footer className="disclaimer"><Icon name="info" size={13} /> {DISCLAIMER}<a className="credit" href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" title="Charts use TradingView Lightweight Charts, an open-source library">Charts: TradingView Lightweight Charts™</a></footer>
    </div>
  );
}
