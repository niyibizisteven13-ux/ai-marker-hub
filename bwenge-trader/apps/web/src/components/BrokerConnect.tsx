import { useEffect, useRef, useState } from 'react';
import { Icon, Mark } from '@bwenge/ui';
import { BROKERS, ONE_TAP, brokerOf, findBrokers, machine, keepPick, type Pick } from '../lib/brokers.js';
import type { Reach } from '../lib/addon.js';
import { brokerMoney, type BrokerAccount, type useBroker } from '../lib/useBroker.js';

/** A broker's logo; its first letter when there is none. */
export function BrokerLogo({ id, name, size = 28 }: { id?: string; name: string; size?: number }) { const [gone, setGone] = useState(false); return <span className="bklogo" style={{ width: size, height: size, borderRadius: size * .28, fontSize: size * .46 }} aria-hidden="true">{id && !gone ? <img src={`/brokers/${id}.png`} alt="" width={size} height={size} onError={() => setGone(true)} /> : name === 'cT' ? name : name[0]}</span>; }

/** The list of brokers, to tap one. */
export function BrokerList({ onPick, one }: { onPick: (name: string) => void; /** This site can sign in at cTrader. */ one?: boolean }) {
  const [q, setQ] = useState(''), found = findBrokers(q), quick = (id: string) => !!one && ONE_TAP.includes(id), list = one && !q ? [...found].sort((a, b) => Number(quick(b.id)) - Number(quick(a.id))) : found, tap = <small>Just sign in</small>;
  return <>
    <input className="bkfind" type="search" aria-label="Find your broker" placeholder="Find your broker" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="bklist" role="group" aria-label="Brokers">{list.map((b) => <button key={b.id} onClick={() => onPick(b.name)}><BrokerLogo id={b.id} name={b.name} /><span>{b.name}{quick(b.id) && tap}</span></button>)}{one && (!q || 'ctrader'.includes(q.trim().toLowerCase())) && <button onClick={() => onPick('cTrader')}><BrokerLogo name="cT" /><span>Any cTrader{tap}</span></button>}<button onClick={() => onPick('Another')}><BrokerLogo name="+" />Another</button></div>
    <p className="tiny">Any broker with MetaTrader 5{one ? ' or cTrader' : ''} works. Logos belong to their owners, who are not partners of Fidxtrade.</p>
  </>;
}

/** The two logos and the line between them: still, looking for each other, or joined. */
function Link({ id, name, state }: { id?: string; name: string; state: 'still' | 'busy' | 'on' }) {
  return <div className={`bklink ${state}`} aria-hidden="true"><BrokerLogo id={id} name={name === 'Another' ? '+' : name === 'cTrader' ? 'cT' : name} size={56} /><span className="bkwire">{state === 'on' ? <i className="bktick"><Icon name="check" size={14} /></i> : <><i /><i /><i /></>}</span><span className="bkself"><Mark size={28} /></span></div>;
}

/** The one place in MetaTrader the person has to change, drawn as it looks there. */
function Picture({ site }: { site: string }) {
  return <div className="bkpic"><div aria-hidden="true"><span>Charts</span><span>Trade</span><b>Expert Advisors</b><span>Events</span></div><p aria-hidden="true"><i><Icon name="check" size={10} /></i>Allow WebRequest for listed URL:</p><Copy className="bkaddr" text={site} label="Copy the address">{(done) => <><code>{site}</code><Icon name={done ? 'check' : 'copy'} size={14} /></>}</Copy></div>;
}

function Copy({ text, label, children, className }: { text: string; label: string; children: (done: boolean) => React.ReactNode; className: string }) {
  const [done, setDone] = useState(false); return <button className={className} aria-label={label} onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); }).catch(() => {}); }}>{children(done)}</button>;
}

/** What follows a tap on a broker: choose what Fidxtrade may do, finish in MetaTrader, connected. One screen at a time. */
export function BrokerConnect({ broker, pick, setPick, onBack, onDone }: { broker: ReturnType<typeof useBroker>; pick: Pick; setPick: (p: Pick) => void; onBack: () => void; onDone: () => void }) {
  const { view, busy } = broker, { name, reach } = pick, mine = BROKERS.find((b) => b.name === name), ct = name === 'cTrader', who = mine ? name : ct ? 'cTrader' : 'your broker', [mt5, setMt5] = useState(false), one = !!view?.ctrader && !mt5 && (ct || ONE_TAP.includes(mine?.id ?? '')), on = machine(), site = location.origin, top = useRef<HTMLHeadingElement>(null);
  // Joined once an account has spoken since this key was made. An older account that is still listed does not count.
  const joined = (pick.went || (on === 'phone' && !one)) && view?.since && view.since !== (pick.before ?? null) ? view.accounts.find((a) => a.live && a.at >= view.since!) : undefined, stage = joined ? 'on' : pick.went ? 'go' : 'choose';
  useEffect(() => { top.current?.focus({ preventScroll: true }); top.current?.scrollIntoView?.({ block: 'nearest' }); }, [stage]);
  const [late, setLate] = useState(false); useEffect(() => { setLate(false); if (stage !== 'go') return; const t = setTimeout(() => setLate(true), pick.went === 'ctrader' ? 25_000 : 120_000); return () => clearTimeout(t); }, [stage]);
  const go = async (what: 'setup' | 'addon') => { const before = view?.since ?? null; if (await broker.download(what, reach, mine?.find)) setPick({ ...pick, went: what, before }); };
  if (joined) return <Joined a={joined} onDone={onDone} top={top} />;
  const sign = (r: Reach) => void broker.signIn(r === 'trade', () => keepPick({ ...pick, reach: r, went: 'ctrader', before: view?.since ?? null }));
  const choice = (id: Reach, title: string, text: string) => <button role="radio" aria-checked={reach === id} className={reach === id ? 'on' : ''} onClick={() => setPick({ ...pick, reach: id })}><i /><span><b>{title}</b>{text}</span></button>;
  const back = <button className="bkback" onClick={onBack}><Icon name="chevron" size={16} />All brokers</button>;

  if (stage === 'go' && pick.went === 'ctrader') return <div className="bkflow" data-stage="go">
    {back}<Link id={mine?.id} name={name} state="busy" />
    <h3 ref={top} tabIndex={-1}>{late ? 'Still connecting' : 'Connecting'}</h3><p className="bksub" role="status">{late ? 'cTrader is slow to answer. You can leave this page.' : 'Reading your account. This takes a few seconds.'}</p>
  </div>;
  if (stage === 'go') return <div className="bkflow" data-stage="go">
    {back}<Link id={mine?.id} name={name} state="busy" />
    <h3 ref={top} tabIndex={-1}>Finish in MetaTrader</h3><p className="bksub" role="status">Waiting for {who}. It connects by itself.</p>
    <ol className="bksteps">
      <li className="done"><b>{pick.went === 'addon' ? 'Add-on saved' : 'Setup saved'}</b> <button className="bktext" disabled={busy} onClick={() => void go(pick.went === 'addon' ? 'addon' : 'setup')}>Save again</button></li>
      {pick.went === 'addon'
        ? <li><b>Put it on a chart</b><p>File, Open Data Folder, MQL5, Experts. Copy it there, open it, press F7, then drag Fidxtrade onto a chart.{reach === 'trade' ? ' Turn on Algo Trading.' : ''}</p></li>
        : <li><b>Open the file, press Enter</b><p>{on === 'windows' ? 'Windows may ask first, because the file is new to it.' : 'On the Windows computer that has MetaTrader.'}</p></li>}
      <li><b>Allow Fidxtrade</b><p>In MetaTrader press Ctrl+O. Tick this, paste this address, OK.</p><Picture site={site} /></li>
    </ol>
    <details className="bkhand" open={late}><summary>Not connecting?</summary><ul><li>MetaTrader is open and signed in to {who}.</li><li>The address is typed exactly as above.</li><li>A chart shows Fidxtrade in its corner.</li></ul></details>
  </div>;

  return <div className="bkflow" data-stage="choose">
    {back}<Link id={mine?.id} name={name} state="still" />
    <h3 ref={top} tabIndex={-1}>Connect {who}</h3><p className="bksub">Your password stays with {mine || ct ? name : 'them'}.</p>
    {one ? <>
      <div className="bkways go" role="group" aria-label="Sign in with cTrader to">{([['trade', 'Trade', view?.real ? 'Place orders here. You confirm each one' : 'Place orders here, demo accounts for now'], ['watch', 'Watch', 'See your trades and results here']] as const).map(([r, title, text]) => <button key={r} disabled={busy} onClick={() => sign(r)}><span><b>{title}</b>{text}</span><Icon name="chevron" size={18} /></button>)}</div>
      <p className="bkmid">Then sign in at cTrader and press Allow. That's all.</p>
      {!ct && <button className="bktext bkother" onClick={() => setMt5(true)}>Use MetaTrader 5 instead</button>}</> : on === 'phone' ? <Phone name={name} id={mine?.id} who={who} /> : <>
      <div className="bkways" role="radiogroup" aria-label="What Fidxtrade may do">{choice('watch', 'Watch', 'See your trades and results here')}{choice('trade', 'Trade', 'Place orders from here. You confirm each one')}</div>
      {reach === 'trade' && <p className="tiny">{view?.real ? 'Demo and real accounts. ' : 'Demo accounts only for now. '}Turns on Algo Trading for every add-on in that MetaTrader.</p>}
      <button className="bkmain" disabled={busy} onClick={() => void go(on === 'mac' ? 'addon' : 'setup')}>{busy ? 'One moment' : 'Connect'}</button>
      <p className="bkmid">Saves a small file with your key inside. Don't share it.</p>
      <details className="bkhand"><summary>No MetaTrader 5 yet?</summary><p><a href="https://www.metatrader5.com/en/download" target="_blank" rel="noopener noreferrer">Get it free</a>, then File, Open an Account, and type {mine ? name : "your broker's name"}.</p></details>
      <button className="bktext bkother" disabled={busy} onClick={() => void go(on === 'mac' ? 'setup' : 'addon')}>{on === 'mac' ? 'MetaTrader is on a Windows computer' : 'Mac, or by hand'}</button></>}
  </div>;
}

/** MetaTrader's phone app runs no add-ons, so a phone hands over to the computer and shows the account once it is there. */
function Phone({ name, id, who }: { name: string; id?: string; who: string }) {
  const url = `${location.origin}/?open=broker${id ? `&with=${id}` : ''}`, share = typeof navigator.share === 'function';
  return <>
    <p className="bkcard"><b>Continue on your computer</b>MetaTrader's phone app can't link to other apps. Open this there, signed in as you are here. {name === 'Another' ? 'Your account' : who} then shows up on this phone too.</p>
    {share ? <button className="bkmain" onClick={() => { void navigator.share({ title: 'Fidxtrade', url }).catch(() => {}); }}>Send the link</button> : <Copy className="bkmain" text={url} label="Copy the link">{(done) => (done ? 'Copied' : 'Copy the link')}</Copy>}
  </>;
}

function Joined({ a, onDone, top }: { a: BrokerAccount; onDone: () => void; top: React.RefObject<HTMLHeadingElement | null> }) {
  const b = brokerOf(`${a.broker} ${a.server}`), name = b?.name ?? (a.broker || a.server);
  return <div className="bkflow" data-stage="on" data-testid="bk-joined">
    <Link id={b?.id} name={name} state="on" />
    <h3 ref={top} tabIndex={-1} role="status">{name} is connected</h3>
    <dl className="bkgot"><div><dt>Balance</dt><dd>{brokerMoney(a.balance, a.currency)}</dd></div><div><dt>Account</dt><dd>{a.demo ? 'Demo' : 'Real'} …{a.login}</dd></div><div><dt>Fidxtrade can</dt><dd>{a.trade ? 'Watch and trade' : 'Watch'}</dd></div></dl>
    {!a.trade && a.why && <p className="tiny">{a.why}</p>}
    <button className="bkmain" onClick={onDone}>See my account</button>
  </div>;
}
