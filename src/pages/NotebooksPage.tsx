import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { authFetch } from '../utils/authFetch';

/**
 * Notebooks: one place per subject, course or research project. Sources go in once; every answer is built from them
 * and cites them. The same notebooks are open to the person's own Claude or ChatGPT through the connector.
 */
type Nb = { id: string; title: string; kind: string; sources: number; notes: number; updatedAt: string };
type Src = { id: string; title: string; kind: 'file' | 'text'; pages: number; passages: number; chars: number; note?: string };
type Hit = { passageId: string; source: string; title: string; page: number | null; text: string };
type Note = { id: string; by: 'you' | 'ai'; at: string; text: string; citations: string[] };

const P: Record<string, ReactNode> = {
  plus: <path d="M12 5v14M5 12h14" />, book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6" /></>, upload: <><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="M17 8l-5-5-5 5M12 3v12" /></>,
  search: <><circle cx="11" cy="11" r="8" /><path d="M21 21l-4.3-4.3" /></>, note: <><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z" /></>, back: <path d="M15 18l-6-6 6-6" />,
  link: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>, trash: <><path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6" /></>,
  text: <path d="M4 6h16M4 12h16M4 18h10" />, sparkle: <path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z" />, copy: <><rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" /></>, check: <path d="M20 6L9 17l-5-5" />,
  bookmark: <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />, x: <path d="M18 6L6 18M6 6l12 12" />,
};
const I = ({ n, s = 20 }: { n: keyof typeof P; s?: number }) => <svg aria-hidden width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{P[n]}</svg>;
const GLASS = 'border border-white/10 bg-white/[0.055] backdrop-blur-xl';
const SOLID = 'border border-white/[0.07] bg-[#0b0b0c]';
const TAP = 'min-h-[44px]';
const RING = 'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';
const KINDS: Array<[string, string]> = [['course', 'Course'], ['research', 'Research'], ['exam', 'Exam prep'], ['general', 'General']];
const ago = (iso: string) => { const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000)); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`; };
const json = async <T,>(r: Response): Promise<T> => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error((j as { error?: string }).error || 'Something went wrong. Try again.'); return j as T; };

function Mark({ size = 30 }: { size?: number }) { return <svg role="img" aria-label="Makdive" width={size} height={size} viewBox="0 0 64 64" fill="none"><path d="M11 42V12L32 54 53 12v30" stroke="currentColor" strokeWidth="7" strokeLinejoin="miter" /></svg>; }
function Shell({ children }: { children: ReactNode }) {
  return <main className="fixed inset-0 z-50 overflow-y-auto overflow-x-hidden overscroll-contain bg-black text-white antialiased"><div aria-hidden className="pointer-events-none absolute -top-48 right-[-10rem] h-[32rem] w-[32rem] rounded-full bg-white/[0.06] blur-3xl" /><div className="relative mx-auto w-full max-w-6xl px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[max(1.25rem,env(safe-area-inset-top))] sm:px-6">{children}</div></main>;
}
function Highlight({ text, query }: { text: string; query: string }) {
  const terms = useMemo(() => [...new Set(query.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 2))], [query]);
  if (!terms.length) return <>{text}</>;
  const re = new RegExp(`(${terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'gi');
  return <>{text.split(re).map((p, i) => (i % 2 ? <mark key={i} className="rounded bg-white/20 px-0.5 text-white">{p}</mark> : <span key={i}>{p}</span>))}</>;
}

export default function NotebooksPage({ onBack }: { onBack: () => void }) {
  const [route, setRoute] = useState(() => window.location.pathname.split('/')[2] ?? '');
  const go = (id: string) => { window.history.pushState({}, '', id ? `/notebooks/${id}` : '/notebooks'); setRoute(id); };
  useEffect(() => { const f = () => setRoute(window.location.pathname.split('/')[2] ?? ''); window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f); }, []);
  return route ? <Detail id={route} back={() => go('')} /> : <List open={go} onBack={onBack} />;
}

// ───────────────────────── list ─────────────────────────
function List({ open, onBack }: { open: (id: string) => void; onBack: () => void }) {
  const [items, setItems] = useState<Nb[] | null>(null); const [error, setError] = useState(''); const [adding, setAdding] = useState(false); const [title, setTitle] = useState(''); const [kind, setKind] = useState('course'); const [busy, setBusy] = useState(false);
  useEffect(() => { authFetch('/api/notebooks').then((r) => json<{ notebooks: Nb[] }>(r)).then((j) => setItems(j.notebooks)).catch((e) => { setError(e.message); setItems([]); }); }, []);
  const create = async () => { if (busy) return; setBusy(true); try { const nb = await json<Nb>(await authFetch('/api/notebooks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: title.trim() || 'Untitled notebook', kind }) })); open(nb.id); } catch (e) { setError((e as Error).message); setBusy(false); } };
  return (
    <Shell>
      <header className="mb-6 flex items-center gap-4 py-4"><button type="button" aria-label="Back" onClick={onBack} className={`${TAP} grid w-11 place-items-center rounded-xl border border-white/10 hover:bg-white/10 ${RING}`}><I n="back" /></button><span className="text-white"><Mark /></span><h1 className="text-[28px] font-semibold tracking-[-0.03em]">Notebooks</h1>
        <button type="button" onClick={() => setAdding(true)} className={`${TAP} ml-auto inline-flex items-center gap-2 rounded-xl bg-white px-4 text-[15px] font-semibold text-black hover:bg-neutral-200 ${RING}`}><I n="plus" s={18} />New</button></header>
      {error && <p role="alert" className={`${SOLID} mb-4 rounded-2xl p-4 text-sm text-neutral-300`}>{error}</p>}
      {adding && (
        <section aria-label="New notebook" className={`${GLASS} mb-5 rounded-3xl p-5`}>
          <label className="block text-xs font-medium uppercase tracking-[0.12em] text-neutral-500" htmlFor="nbt">Name</label>
          <input id="nbt" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && void create()} placeholder="Macroeconomics 201" className={`${TAP} mt-2 w-full rounded-xl border border-white/10 bg-black/40 px-4 text-[16px] placeholder:text-neutral-600 ${RING}`} />
          <div role="radiogroup" aria-label="Kind" className="mt-3 flex flex-wrap gap-2">{KINDS.map(([k, l]) => <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)} className={`${TAP} rounded-full border px-4 text-sm ${RING} ${kind === k ? 'border-white bg-white text-black' : 'border-white/15 text-neutral-300 hover:bg-white/10'}`}>{l}</button>)}</div>
          <div className="mt-4 flex gap-3"><button type="button" disabled={busy} onClick={() => void create()} className={`${TAP} rounded-xl bg-white px-5 font-semibold text-black disabled:opacity-50 ${RING}`}>Create</button><button type="button" onClick={() => setAdding(false)} className={`${TAP} rounded-xl border border-white/15 px-5 hover:bg-white/10 ${RING}`}>Cancel</button></div>
        </section>
      )}
      {items === null && <p role="status" className="py-16 text-center text-sm text-neutral-500">Loading</p>}
      {items && !items.length && !adding && (
        <section className={`${GLASS} rounded-3xl p-8 text-center`}>
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-white/[0.08]"><I n="book" s={26} /></span>
          <h2 className="mt-5 text-[22px] font-semibold tracking-[-0.02em]">One place for each subject</h2>
          <p className="mx-auto mt-2 max-w-sm text-[15px] text-neutral-400">Add your notes, papers and slides. Ask questions and get answers that point to the page.</p>
          <button type="button" onClick={() => setAdding(true)} className={`${TAP} mt-6 rounded-xl bg-white px-6 font-semibold text-black hover:bg-neutral-200 ${RING}`}>Create a notebook</button>
        </section>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{(items ?? []).map((n) => (
        <li key={n.id}><button type="button" onClick={() => open(n.id)} className={`${SOLID} group w-full rounded-3xl p-5 text-left transition-colors hover:bg-[#121214] ${RING}`}>
          <span className="flex items-center justify-between"><span className="grid h-11 w-11 place-items-center rounded-xl bg-white/[0.07]"><I n="book" /></span><span className="rounded-full border border-white/10 px-2.5 py-0.5 text-xs capitalize text-neutral-400">{n.kind}</span></span>
          <span className="mt-4 block truncate text-[18px] font-semibold tracking-[-0.02em]">{n.title}</span>
          <span className="mt-1 block text-[13px] text-neutral-500">{n.sources} sources · {n.notes} notes · {ago(n.updatedAt)}</span></button></li>))}</ul>
      <p className="mt-10 flex items-center gap-3 text-[13px] text-neutral-500"><I n="link" s={16} />Use your notebooks in Claude or ChatGPT. <a href="/connect" className={`rounded text-white underline underline-offset-4 ${RING}`}>Connect</a></p>
    </Shell>
  );
}

// ───────────────────────── detail ─────────────────────────
function Detail({ id, back }: { id: string; back: () => void }) {
  const [meta, setMeta] = useState<{ notebook: string; kind: string; sources: Src[]; notes: number } | null>(null);
  const [notes, setNotes] = useState<Note[]>([]); const [error, setError] = useState(''); const [tab, setTab] = useState<'sources' | 'search' | 'notes'>('search');
  const [q, setQ] = useState(''); const [hits, setHits] = useState<Hit[] | null>(null); const [asked, setAsked] = useState(''); const [busy, setBusy] = useState(false);
  const [paste, setPaste] = useState(false); const [ptitle, setPtitle] = useState(''); const [ptext, setPtext] = useState(''); const [drag, setDrag] = useState(false); const [up, setUp] = useState<string>(''); const [copied, setCopied] = useState(false); const [draft, setDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null); const searchRef = useRef<HTMLInputElement>(null);
  const load = useCallback(async () => { try { setMeta(await json(await authFetch(`/api/notebooks/${id}`))); const n = await json<{ notes: Note[] }>(await authFetch(`/api/notebooks/${id}/notes`)); setNotes(n.notes); } catch (e) { setError((e as Error).message); } }, [id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === '/' && !/INPUT|TEXTAREA/.test((e.target as HTMLElement).tagName)) { e.preventDefault(); setTab('search'); searchRef.current?.focus(); } }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);

  const search = async (query = q) => { if (query.trim().length < 2) return; setBusy(true); setError(''); try { const r = await json<{ passages: Hit[] }>(await authFetch(`/api/notebooks/${id}/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query }) })); setHits(r.passages); setAsked(query); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const addFiles = async (files: FileList | File[]) => {
    const list = [...files]; if (!list.length) return; setError(''); let done = 0; const bad: string[] = [];
    for (let i = 0; i < list.length; i += 3) { setUp(`Adding ${Math.min(i + 3, list.length)} of ${list.length}`); const fd = new FormData(); list.slice(i, i + 3).forEach((f) => fd.append('files', f, f.name)); try { const r = await authFetch(`/api/notebooks/${id}/files`, { method: 'POST', body: fd }); const j = await r.json().catch(() => ({})) as { added?: unknown[]; rejected?: Array<{ fileName: string; reason: string }>; error?: string }; done += j.added?.length ?? 0; bad.push(...(j.rejected ?? []).map((x) => `${x.fileName}: ${x.reason}`)); if (!r.ok && !j.rejected) bad.push(j.error ?? 'Upload failed'); } catch { bad.push('Upload failed. Check your connection.'); } }
    setUp(''); setError(bad.slice(0, 3).join(' · ')); await load(); if (done) setTab('sources');
  };
  const addText = async () => { if (ptext.trim().length < 10) return; setBusy(true); try { await json(await authFetch(`/api/notebooks/${id}/text`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: ptitle.trim() || 'Pasted text', text: ptext }) })); setPaste(false); setPtext(''); setPtitle(''); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); } };
  const remove = async (s: Src) => { if (!window.confirm(`Remove "${s.title}"? Notes that cite it stay.`)) return; try { await json(await authFetch(`/api/notebooks/${id}/sources/${encodeURIComponent(s.id)}`, { method: 'DELETE' })); setHits(null); await load(); } catch (e) { setError((e as Error).message); } };
  const keep = async (h: Hit) => { const quote = h.text.replace(/\s+/g, ' ').slice(0, 160); try { await json(await authFetch(`/api/notebooks/${id}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: h.text.replace(/\s+/g, ' ').slice(0, 280), citations: [{ source: h.source, quote, ...(h.page ? { page: h.page } : {}) }] }) })); await load(); } catch (e) { setError((e as Error).message); } };
  const addNote = async () => { if (draft.trim().length < 2) return; try { await json(await authFetch(`/api/notebooks/${id}/notes`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text: draft }) })); setDraft(''); await load(); } catch (e) { setError((e as Error).message); } };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); void addFiles(e.dataTransfer.files); };
  const prompt = `Use my Makdive notebook "${meta?.notebook ?? ''}" to answer. Cite the sources.`;
  const copyPrompt = () => { void navigator.clipboard?.writeText(prompt).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }); };

  const sourcesPane = (
    <section aria-label="Sources" className="space-y-3">
      <div onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop} className={`rounded-3xl border border-dashed p-5 text-center transition-colors ${drag ? 'border-white bg-white/10' : 'border-white/20 bg-white/[0.03]'}`}>
        <span className="mx-auto grid h-11 w-11 place-items-center rounded-xl bg-white/[0.07]"><I n="upload" /></span>
        <p className="mt-3 text-[15px] font-medium">{up || 'Drop files here'}</p><p className="mt-0.5 text-[13px] text-neutral-500">PDF, Word, slides, sheets, text</p>
        <div className="mt-4 flex justify-center gap-2"><button type="button" onClick={() => fileRef.current?.click()} className={`${TAP} rounded-xl bg-white px-4 text-sm font-semibold text-black ${RING}`}>Choose files</button><button type="button" onClick={() => setPaste(true)} className={`${TAP} inline-flex items-center gap-2 rounded-xl border border-white/15 px-4 text-sm hover:bg-white/10 ${RING}`}><I n="text" s={16} />Paste</button></div>
        <input ref={fileRef} type="file" multiple hidden accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.csv,.txt,.md,.rtf,.html" onChange={(e) => { if (e.target.files) void addFiles(e.target.files); e.target.value = ''; }} />
      </div>
      {paste && <div className={`${GLASS} rounded-3xl p-4`}><input aria-label="Title" value={ptitle} onChange={(e) => setPtitle(e.target.value)} placeholder="Title" className={`${TAP} w-full rounded-xl border border-white/10 bg-black/40 px-3 ${RING}`} /><textarea aria-label="Text" value={ptext} onChange={(e) => setPtext(e.target.value)} rows={6} placeholder="Paste text" className={`mt-2 w-full rounded-xl border border-white/10 bg-black/40 p-3 text-[15px] ${RING}`} /><div className="mt-3 flex gap-2"><button type="button" disabled={busy || ptext.trim().length < 10} onClick={() => void addText()} className={`${TAP} rounded-xl bg-white px-4 text-sm font-semibold text-black disabled:opacity-40 ${RING}`}>Add</button><button type="button" onClick={() => setPaste(false)} className={`${TAP} rounded-xl border border-white/15 px-4 text-sm ${RING}`}>Cancel</button></div></div>}
      {meta && !meta.sources.length && !paste && <p className="px-1 text-center text-sm text-neutral-500">No sources yet.</p>}
      <ul className={`${SOLID} divide-y divide-white/[0.07] rounded-3xl px-4 empty:hidden`}>{(meta?.sources ?? []).map((s) => (
        <li key={s.id} className="flex items-center gap-3 py-3.5"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/[0.06]"><I n={s.kind === 'file' ? 'file' : 'text'} s={18} /></span>
          <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{s.title}</span><span className="text-[12.5px] text-neutral-500">{s.id} · {s.pages} {s.pages === 1 ? 'page' : 'pages'} · {s.passages} passages</span>{s.note && <span className="block truncate text-[12px] text-neutral-500">{s.note}</span>}</span>
          <button type="button" aria-label={`Remove ${s.title}`} onClick={() => void remove(s)} className={`grid h-10 w-10 place-items-center rounded-xl text-neutral-500 hover:bg-white/10 hover:text-white ${RING}`}><I n="trash" s={17} /></button></li>))}</ul>
    </section>
  );

  const searchPane = (
    <section aria-label="Search" className="space-y-4">
      <form role="search" onSubmit={(e) => { e.preventDefault(); void search(); }} className={`${GLASS} flex items-center gap-2 rounded-2xl p-1.5 pl-4`}>
        <I n="search" s={18} /><input ref={searchRef} aria-label="Ask your sources" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ask your sources" className="min-h-[44px] min-w-0 flex-1 bg-transparent text-[16px] placeholder:text-neutral-500 focus:outline-none" />
        <kbd className="hidden rounded border border-white/15 px-1.5 text-xs text-neutral-500 sm:block">/</kbd>
        <button type="submit" disabled={busy || q.trim().length < 2 || !meta?.sources.length} className={`${TAP} rounded-xl bg-white px-4 text-sm font-semibold text-black disabled:opacity-40 ${RING}`}>Search</button></form>
      {meta && !meta.sources.length && <button type="button" onClick={() => setTab('sources')} className={`${SOLID} w-full rounded-3xl p-6 text-center text-[15px] text-neutral-300 ${RING}`}>Add a source to start</button>}
      {hits && !hits.length && <p className={`${SOLID} rounded-3xl p-6 text-center text-[15px] text-neutral-300`}>Your sources do not cover “{asked}”.<span className="mt-1 block text-[13px] text-neutral-500">Try other words, or add a source.</span></p>}
      <ul className="space-y-3">{(hits ?? []).map((h) => (
        <li key={h.passageId} className={`${SOLID} rounded-3xl p-5`}>
          <div className="flex items-center gap-2 text-[12.5px] text-neutral-400"><span className="rounded-full bg-white px-2 py-0.5 font-semibold text-black">{h.source}{h.page ? ` p.${h.page}` : ''}</span><span className="truncate">{h.title}</span></div>
          <p className="mt-3 text-[15.5px] leading-7 text-neutral-200"><Highlight text={h.text} query={asked} /></p>
          <button type="button" onClick={() => void keep(h)} className={`${TAP} mt-3 inline-flex items-center gap-2 rounded-xl border border-white/15 px-3.5 text-sm hover:bg-white/10 ${RING}`}><I n="bookmark" s={16} />Keep as note</button></li>))}</ul>
      {!hits && !!meta?.sources.length && <div className="grid gap-2 sm:grid-cols-3">{['Summarise the main ideas', 'Key terms and definitions', 'What do the sources disagree on'].map((t) => <button key={t} type="button" onClick={() => { setQ(t); void search(t); }} className={`${SOLID} rounded-2xl p-4 text-left text-sm text-neutral-300 hover:bg-[#121214] ${RING}`}><I n="sparkle" s={16} /><span className="mt-2 block">{t}</span></button>)}</div>}
    </section>
  );

  const notesPane = (
    <section aria-label="Notes" className="space-y-3">
      <div className={`${GLASS} rounded-3xl p-3`}><textarea aria-label="New note" value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} placeholder="Write a note" className={`w-full resize-none rounded-xl bg-transparent p-2 text-[15px] placeholder:text-neutral-500 focus:outline-none`} /><div className="flex justify-end"><button type="button" disabled={draft.trim().length < 2} onClick={() => void addNote()} className={`${TAP} rounded-xl bg-white px-4 text-sm font-semibold text-black disabled:opacity-40 ${RING}`}>Save</button></div></div>
      {!notes.length && <p className="px-1 text-center text-sm text-neutral-500">Notes you keep appear here.</p>}
      <ul className="space-y-3">{[...notes].reverse().map((n) => (
        <li key={n.id} className={`${SOLID} rounded-3xl p-4`}><p className="whitespace-pre-wrap text-[15px] leading-6 text-neutral-200">{n.text}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-[12px] text-neutral-500">{n.by === 'ai' && <span className="rounded-full border border-white/15 px-2 py-0.5">AI</span>}{n.citations.map((c) => <span key={c} className="rounded-full bg-white px-2 py-0.5 font-semibold text-black">{c}</span>)}{!n.citations.length && <span>No source</span>}<span className="ml-auto">{ago(n.at)}</span></div></li>))}</ul>
    </section>
  );

  const tabs: Array<['sources' | 'search' | 'notes', string, keyof typeof P, number | null]> = [['sources', 'Sources', 'file', meta?.sources.length ?? null], ['search', 'Search', 'search', null], ['notes', 'Notes', 'note', notes.length || null]];
  return (
    <Shell>
      <header className="flex items-center gap-3 py-4"><button type="button" aria-label="All notebooks" onClick={back} className={`${TAP} grid w-11 place-items-center rounded-xl border border-white/10 hover:bg-white/10 ${RING}`}><I n="back" /></button>
        <div className="min-w-0"><h1 className="truncate text-[24px] font-semibold tracking-[-0.03em] sm:text-[28px]">{meta?.notebook ?? ' '}</h1><p className="text-[13px] capitalize text-neutral-500">{meta?.kind}</p></div>
        <button type="button" onClick={copyPrompt} aria-label="Copy a prompt for Claude or ChatGPT" className={`${TAP} ml-auto inline-flex shrink-0 items-center gap-2 rounded-xl border border-white/15 px-3.5 text-sm hover:bg-white/10 ${RING}`}><I n={copied ? 'check' : 'link'} s={16} /><span className="hidden sm:inline">{copied ? 'Copied' : 'Use in Claude or ChatGPT'}</span><span className="sm:hidden">{copied ? 'Copied' : 'AI'}</span></button></header>
      {error && <p role="alert" className={`${SOLID} mb-4 flex items-start gap-3 rounded-2xl p-4 text-sm text-neutral-300`}><span className="min-w-0 flex-1">{error}</span><button type="button" aria-label="Dismiss" onClick={() => setError('')} className={`rounded ${RING}`}><I n="x" s={16} /></button></p>}
      <div role="tablist" aria-label="Notebook" className="sticky top-2 z-10 mb-5 grid grid-cols-3 rounded-2xl border border-white/10 bg-black/60 p-1 backdrop-blur-xl lg:hidden">
        {tabs.map(([k, l, ic, c]) => <button key={k} role="tab" aria-selected={tab === k} type="button" onClick={() => setTab(k)} className={`${TAP} inline-flex items-center justify-center gap-2 rounded-xl text-sm font-medium ${RING} ${tab === k ? 'bg-white text-black' : 'text-neutral-400'}`}><I n={ic} s={16} />{l}{c ? <span className="text-xs opacity-60">{c}</span> : null}</button>)}</div>
      <div className="lg:grid lg:grid-cols-[300px_minmax(0,1fr)_320px] lg:items-start lg:gap-6">
        <div className={tab === 'sources' ? '' : 'hidden lg:block'}>{sourcesPane}</div>
        <div className={tab === 'search' ? '' : 'hidden lg:block'}>{searchPane}</div>
        <div className={tab === 'notes' ? '' : 'hidden lg:block'}>{notesPane}</div>
      </div>
    </Shell>
  );
}
