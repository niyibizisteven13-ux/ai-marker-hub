import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon } from '@bwenge/ui';
import { useExt } from './useExt.js';
import { Body, Header, PineButton, Recent } from './view.js';
import './panel.css';

function Panel() {
  const v = useExt(); const [toast, setToast] = useState<string | null>(null);
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2200); };
  return (
    <>
      <Header v={v} onRefresh={() => { void chrome.runtime.sendMessage({ type: 'refresh' }); }} />
      {v.status?.error && <div className="banner warn" role="alert" style={{ margin: 12, padding: '8px 10px', borderRadius: 10, background: 'rgba(230,184,74,.1)', color: '#f1d48a', display: 'flex', gap: 8 }}><Icon name="info" size={15} /> {v.status.error}</div>}
      <div className="pad">
        <Body v={v} onToast={say} />
        <div className="foot"><PineButton v={v} onToast={say} /><button className="ib wide" onClick={() => chrome.runtime.openOptionsPage()} title="Settings" aria-label="Settings"><Icon name="sliders" size={16} /></button></div>
        <Recent v={v} />
      </div>
      <div className="disclaimer"><Icon name="info" size={12} /> Analysis only · not financial advice · losses can happen · no orders are ever placed</div>
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Panel />);
