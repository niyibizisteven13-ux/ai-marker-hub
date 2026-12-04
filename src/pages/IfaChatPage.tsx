import React, {useEffect,useRef,useState} from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import "./private-ifa.css";
import {authFetch} from "../utils/authFetch";
import {IfaSseParser} from "../../shared/ifaSse";

type Turn = {role:"user"|"assistant";content:string};
type Usage = {prompt_tokens?:number;completion_tokens?:number;total_tokens?:number};
type Chat = {id:string;title:string;turns:Turn[];usage?:Usage;notice?:string;speed?:number};
type Status = {state:string;trained?:boolean;run?:string;device?:string;context_size?:number;profile?:{id:string;name:string;foundation:string;attribution:string}};
type Glyph = "panel"|"plus"|"search"|"settings"|"arrow"|"copy"|"refresh"|"edit"|"trash"|"close"|"sun"|"moon"|"back"|"download"|"file"|"chevron"|"lock";
const glyphs:Record<Glyph,React.ReactNode> = {
 panel:<><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/></>,
 plus:<path d="M12 5v14M5 12h14"/>,
 search:<><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4 4"/></>,
 settings:<><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2"/></>,
 arrow:<path d="M12 19V5m-6 6 6-6 6 6"/>,
 copy:<><rect x="8" y="8" width="12" height="13" rx="2"/><path d="M16 5V4a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1"/></>,
 refresh:<><path d="M20 9a8 8 0 1 0 0 6M20 3v6h-6"/></>,
 edit:<><path d="m14 5 5 5M4 20l5-1L20 8l-4-4L5 15z"/></>,
 trash:<><path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></>,
 close:<path d="m6 6 12 12M18 6 6 18"/>,
 sun:<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/></>,
 moon:<path d="M20 15A9 9 0 0 1 9 4a9 9 0 1 0 11 11Z"/>,
 back:<path d="M20 12H4m7-7-7 7 7 7"/>,
 download:<path d="M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4"/>,
 file:<><path d="M6 3h8l4 4v14H6zM14 3v5h4"/></>,
 chevron:<path d="m7 10 5 5 5-5"/>,
 lock:<><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></>
};
function Icon({name,size=18}:{name:Glyph;size?:number}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">{glyphs[name]}</svg>}
function Mark({size=26}:{size?:number}){return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 32 32" fill="currentColor"><path d="M15 2h6l-7 12h8l-11 16H5l8-12H5z"/><path d="M24 5h4l-4 7h-4z" opacity=".5"/></svg>}
function newChat():Chat{return {id:crypto.randomUUID(),title:"New chat",turns:[]}}
function titleFor(s:string){return s.replace(/\s+/g," ").trim().slice(0,45)||"New chat"}

export default function PrivateIFA(){
  const [chats,setChats]=useState<Chat[]>(()=>[newChat()]);
  const [active,setActive]=useState("");
  const [sidebar,setSidebar]=useState(false);
  const [query,setQuery]=useState("");
  const [draft,setDraft]=useState("");
  const [settings,setSettings]=useState(false);
  const [light,setLight]=useState(false);
  const [status,setStatus]=useState<Status|null>(null);
  const [statusError,setStatusError]=useState("");
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const [pending,setPending]=useState("");
  const [streamText,setStreamText]=useState("");
  const abortRef=useRef<AbortController|null>(null);
  useEffect(()=>()=>abortRef.current?.abort(),[]);
  const [copied,setCopied]=useState<number|null>(null);
  const [renaming,setRenaming]=useState<string|null>(null);
  const [renameValue,setRenameValue]=useState("");
  const [editIndex,setEditIndex]=useState<number|null>(null);
  const input=useRef<HTMLTextAreaElement>(null);
  const bottom=useRef<HTMLDivElement>(null);
  const file=useRef<HTMLInputElement>(null);
  const inFlight=useRef(false);
  const chat=chats.find(c=>c.id===active)||chats[0];
  const ready=status?.state==="baseline_ready";
  const modelName=status?.profile?.name??"IFA";
  const total=chat.usage?.total_tokens ?? (typeof chat.usage?.prompt_tokens==="number"&&typeof chat.usage?.completion_tokens==="number"?chat.usage.prompt_tokens+chat.usage.completion_tokens:undefined);
  const limit=status?.context_size;
  const fraction=typeof total==="number"&&typeof limit==="number"&&limit>0?Math.min(100,Math.round(total/limit*100)):null;
  useEffect(()=>{
    let mounted=true;
    async function refresh(){
      try{
        const r=await authFetch("/api/ifa/local/status",{cache:"no-store"});
        const data=await r.json();
        if(!r.ok)throw new Error(data.error||"Model unavailable");
        if(mounted){setStatus(data);setStatusError("");}
      }catch(e){if(mounted){setStatus(null);setStatusError(e instanceof Error?e.message:"Model unavailable");}}
    }
    void refresh();
    const timer=window.setInterval(refresh,15000);
    return()=>{mounted=false;window.clearInterval(timer)};
  },[]);
  useEffect(()=>{bottom.current?.scrollIntoView({block:"end",behavior:"smooth"})},[chat.id,chat.turns.length,pending,busy,streamText]);
  useEffect(()=>{if(input.current){input.current.style.height="auto";input.current.style.height=Math.min(input.current.scrollHeight,180)+"px"}},[draft]);
  useEffect(()=>{
    const handler=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="b"){e.preventDefault();setSidebar(v=>!v);}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();setSidebar(true);setTimeout(()=>document.getElementById("ifa-search")?.focus(),0);}
      if(e.key==="Escape"){setSettings(false);}
    };
    window.addEventListener("keydown",handler);
    return()=>window.removeEventListener("keydown",handler);
  },[]);
  function update(id:string,fn:(c:Chat)=>Chat){setChats(prev=>prev.map(c=>c.id===id?fn(c):c))}
  function select(id:string){if(inFlight.current)return;setActive(id);setDraft("");setError("");setEditIndex(null);}
  function create(){if(inFlight.current)return;const next=newChat();setChats(prev=>[next,...prev]);select(next.id);input.current?.focus()}
  function remove(id:string){if(inFlight.current)return;setChats(prev=>{const next=prev.filter(c=>c.id!==id);return next.length?next:[newChat()]});if(chat.id===id){setActive("");setDraft("");setError("");setEditIndex(null)}}
  async function send(question:string,history:Turn[]){
    const q=question.trim();
    if(!q||inFlight.current||!ready)return;
    // Keep full chat in the UI. Only transport-sized recent complete pairs are sent.
    const encoder=new TextEncoder();
    let recent=history.slice();
    while(recent.length&&encoder.encode(JSON.stringify({question:q,history:recent})).length>240*1024)recent=recent.slice(Math.max(2,Math.ceil(recent.length/4)*2));
    if(encoder.encode(JSON.stringify({question:q,history:recent})).length>240*1024){setError("Split this large message into smaller parts.");return;}
    const controller=new AbortController();abortRef.current=controller;
    inFlight.current=true;setBusy(true);setPending(q);setStreamText("");setError("");setDraft("");setEditIndex(null);
    const id=chat.id;
    let answer="",usage:Usage|undefined,finished=false,finishReason:string|null=null,speed:number|undefined,trimmed=recent.length!==history.length;
    let failure="";
    try{
      const response=await authFetch("/api/ifa/local/stream",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({question:q,history:recent}),signal:controller.signal});
      if(!response.ok){const data=await response.json().catch(()=>({}));throw Error(data.error||"Local model request failed");}
      if(!response.body||!response.headers.get("content-type")?.includes("text/event-stream"))throw Error("Streaming response unavailable");
      const reader=response.body.getReader(),decoder=new TextDecoder(),parser=new IfaSseParser();
      try{
       while(true){
        const {done,value}=await reader.read();if(done)break;
        for(const raw of parser.push(decoder.decode(value,{stream:true}))){
         const event=JSON.parse(raw);
         if(event.type==="meta")trimmed=trimmed||event.context_trimmed===true;
         if(event.type==="delta"&&typeof event.text==="string"){answer+=event.text;setStreamText(answer);}
         if(event.type==="done"){finished=true;usage=event.usage;finishReason=event.finish_reason;const n=event.timings?.predicted_per_second;if(typeof n==="number"&&Number.isFinite(n)&&n>0)speed=n;}
         if(event.type==="error")throw Error(event.error||"Generation interrupted");
        }
        if(finished)break;
       }
      }finally{await reader.cancel().catch(()=>{});}
      if(!finished)throw Error("Connection ended before the model finished.");
      if(!answer.trim())throw Error("No response returned");
    }catch(e){failure=controller.signal.aborted?"Generation stopped.":e instanceof Error?e.message:"Local server unavailable";if(!controller.signal.aborted)setError(failure);}
    finally{
      if(answer.trim()){
       const notices=[trimmed?"Older messages omitted from model context; chat history is preserved.":"",finishReason==="length"?"Model reached its configured generation/context limit.": "",failure].filter(Boolean);
       update(id,c=>({...c,title:history.length?c.title:titleFor(q),turns:[...history,{role:"user",content:q},{role:"assistant",content:answer}],usage,speed,notice:notices.join(" ")}));
      }else setDraft(q);
      abortRef.current=null;inFlight.current=false;setBusy(false);setPending("");setStreamText("");input.current?.focus();
    }
  }
  function submit(){void send(draft,editIndex===null?chat.turns:chat.turns.slice(0,editIndex))}
  async function copy(text:string,i:number){try{await navigator.clipboard.writeText(text);setCopied(i);window.setTimeout(()=>setCopied(null),1400)}catch{setError("Clipboard access was denied.")}}
  function download(){const blob=new Blob([chat.turns.map(t=>(t.role==="user"?"You":"IFA")+"\n"+t.content).join("\n\n")],{type:"text/plain"});const url=URL.createObjectURL(blob);const link=document.createElement("a");link.href=url;link.download="ifa-conversation.txt";link.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
  async function attach(e:React.ChangeEvent<HTMLInputElement>){const f=e.target.files?.[0];e.target.value="";if(!f)return;if(f.size>240*1024){setError("Split large text files before attaching them.");return;}try{const text=await f.text();setDraft(d=>d+(d?"\n\n":"")+f.name+"\n"+text);input.current?.focus()}catch{setError("Could not read that text file.")}}
  function clearAll(){if(busy)return;setChats([newChat()]);setActive("");setDraft("");setError("");setSettings(false);setEditIndex(null)}
  return <div className={"ifa-workspace"+(light?" ifa-light":"")}>
    {sidebar&&<><button className="ifa-mobile-scrim" aria-label="Close sidebar" onClick={()=>setSidebar(false)}/><aside className="ifa-sidebar">
      <div className="ifa-side-heading"><span><Mark size={23}/> IFA</span><button className="ifa-icon" title="Collapse sidebar" aria-label="Collapse sidebar" onClick={()=>setSidebar(false)}><Icon name="panel"/></button></div>
      <button className="ifa-side-item" disabled={busy} onClick={create}><Icon name="plus"/> New chat</button>
      <div className="ifa-search"><Icon name="search"/><input id="ifa-search" placeholder="Search chats" aria-label="Search chats" value={query} onChange={e=>setQuery(e.target.value)}/></div>
      <div className="ifa-side-label">Conversations</div>
      <div className="ifa-chat-list">{chats.filter(c=>c.title.toLowerCase().includes(query.toLowerCase())).map(c=><div key={c.id} className={"ifa-chat-row"+(c.id===chat.id?" active":"")}>
        {renaming===c.id?<form onSubmit={e=>{e.preventDefault();update(c.id,x=>({...x,title:titleFor(renameValue)}));setRenaming(null)}}><input autoFocus maxLength={60} value={renameValue} onChange={e=>setRenameValue(e.target.value)} onBlur={()=>setRenaming(null)} aria-label="Rename chat"/></form>:<button disabled={busy} className="ifa-chat-title" onClick={()=>select(c.id)}>{c.title}</button>}
        <button disabled={busy} className="ifa-icon ifa-row-action" title="Rename" aria-label={"Rename "+c.title} onClick={()=>{setRenameValue(c.title);setRenaming(c.id)}}><Icon name="edit" size={14}/></button>
        <button disabled={busy} className="ifa-icon ifa-row-action" title="Delete" aria-label={"Delete "+c.title} onClick={()=>remove(c.id)}><Icon name="trash" size={14}/></button>
      </div>)}</div>
      <div className="ifa-side-footer"><a className="ifa-side-item" href="/ifa/studio"><Icon name="back"/> Studio</a><button className="ifa-side-item" onClick={()=>setSettings(true)}><Icon name="settings"/> Settings</button><div className="ifa-side-caption"><Icon name="lock" size={13}/> Private · self-hosted server</div></div>
    </aside></>}
    <main className="ifa-main">
      <header className="ifa-top"><div>{!sidebar&&<button className="ifa-icon" title="Open sidebar" aria-label="Open sidebar" onClick={()=>setSidebar(true)}><Icon name="panel" size={20}/></button>}<button className="ifa-icon" title="New chat" aria-label="New chat" disabled={busy} onClick={create}><Icon name="edit" size={19}/></button></div><button className="ifa-model-top" onClick={()=>setSettings(true)}>{modelName} <Icon name="chevron" size={15}/></button><div><button className="ifa-icon" title="Settings" aria-label="Settings" onClick={()=>setSettings(true)}><Icon name="settings"/></button></div></header>
      <div className="ifa-thread">
        {!chat.turns.length&&!pending?<div className="ifa-welcome"><Mark size={46}/><h1>How can I help you?</h1><p>{modelName}</p></div>:<div className="ifa-messages" aria-live="polite">
          {chat.turns.map((turn,i)=><article key={i} className={"ifa-message "+turn.role}>
            {turn.role==="assistant"&&<div className="ifa-avatar"><Mark size={20}/></div>}
            <div className="ifa-message-body"><div className="ifa-text">{turn.role==="assistant"?<ReactMarkdown remarkPlugins={[remarkGfm]} components={{img:({alt})=><span>{alt||"[Image omitted]"}</span>,a:({children})=><span>{children}</span>}}>{turn.content}</ReactMarkdown>:turn.content}</div>
            <div className="ifa-actions"><button className="ifa-icon" title="Copy" aria-label="Copy message" onClick={()=>void copy(turn.content,i)}><Icon name="copy" size={16}/></button>{copied===i&&<span>Copied</span>}
              {turn.role==="user"&&<button className="ifa-icon" disabled={busy} title="Edit message" aria-label="Edit message" onClick={()=>{setEditIndex(i);setDraft(turn.content);input.current?.focus()}}><Icon name="edit" size={16}/></button>}
              {turn.role==="assistant"&&i===chat.turns.length-1&&<button className="ifa-icon" disabled={busy||!ready} title="Regenerate" aria-label="Regenerate response" onClick={()=>void send(chat.turns[i-1].content,chat.turns.slice(0,i-1))}><Icon name="refresh" size={16}/></button>}
            </div></div>
          </article>)}
          {pending&&<><article className="ifa-message user"><div className="ifa-message-body"><div className="ifa-text">{pending}</div></div></article><article className="ifa-message assistant"><div className="ifa-avatar"><Mark size={20}/></div>{streamText?<div className="ifa-message-body"><div className="ifa-text" style={{whiteSpace:"pre-wrap"}}>{streamText}<span aria-hidden="true"> ▍</span></div></div>:<div className="ifa-generating" role="status">Generating<span>…</span></div>}</article></>}
          <div ref={bottom}/>
        </div>}
      </div>
      <div className="ifa-bottom">
        {error&&<div className="ifa-alert" role="alert">{error}<button className="ifa-icon" aria-label="Dismiss error" onClick={()=>setError("")}><Icon name="close" size={16}/></button></div>}
        {chat.notice&&<p className="ifa-notice">{chat.notice}</p>}
        {editIndex!==null&&<div className="ifa-notice">Editing earlier message; sending replaces later turns. <button onClick={()=>{setEditIndex(null);setDraft("")}}>Cancel</button></div>}
        <div className="ifa-composer">
          <textarea ref={input} value={draft} disabled={busy} onChange={e=>setDraft(e.target.value)} rows={1} placeholder="Type a message..." aria-label="Message" onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();submit()}}}/>
          <div className="ifa-composer-bar"><div className="ifa-composer-left"><button className="ifa-icon ifa-round" disabled={busy} title="Attach small text file" aria-label="Attach small text file" onClick={()=>file.current?.click()}><Icon name="plus"/></button><input ref={file} type="file" accept=".txt,.md,.csv,.json" hidden onChange={attach}/></div>
            <div className="ifa-composer-right"><button className="ifa-context" title={typeof total==="number"?"Tokens from the last completed request, not an estimate of all chat history":"Context usage appears after the first response"} onClick={()=>setSettings(true)}><span className="ifa-ring" style={{background:"conic-gradient("+ (fraction!==null&&fraction>=90?"#e6a23c":"#999")+" "+(fraction??0)+"%, var(--ifa-line) 0)"}}/>{typeof total==="number"&&typeof limit==="number"?total.toLocaleString()+" / "+limit.toLocaleString():null}</button><button className="ifa-model-pill" onClick={()=>setSettings(true)}><span className={"ifa-dot"+(ready?" online":"")}/> {modelName} <Icon name="chevron" size={14}/></button>{busy?<button className="ifa-send" title="Stop generation" aria-label="Stop generation" onClick={()=>abortRef.current?.abort()}><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><rect x="3" y="3" width="10" height="10" rx="1.5"/></svg></button>:<button className="ifa-send" title="Send message" aria-label="Send message" disabled={!ready||!draft.trim()} onClick={submit}><Icon name="arrow" size={20}/></button>}</div>
          </div>
        </div>
        <div className="ifa-foot"><span>{ready?"Local inference · "+modelName:statusError||(status?.state==="baseline_offline"?"Local model offline — check the inference service":status?.state==="model_mismatch"?"Expected IFA model is not loaded":status?.state==="disabled"?"Inference is not enabled on the VPS":"Checking local model…")}</span><span>IFA can make mistakes.</span></div>
      </div>
    </main>
    {settings&&<div className="ifa-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)setSettings(false)}}><section className="ifa-dialog" role="dialog" aria-modal="true" aria-label="Model settings">
      <header><div><Mark size={28}/><h2>Settings</h2></div>{<button className="ifa-icon" aria-label="Close settings" onClick={()=>setSettings(false)}><Icon name="close"/></button>}</header>
      <div className="ifa-settings">
        <div><span>Model</span><strong>{status?.profile?.foundation??"Awaiting model status"}</strong></div><div><span>Runtime</span><strong>{status?.device||"Local llama.cpp"}</strong></div><div><span>Connection</span><strong>{ready?"Ready":statusError||status?.state||"Checking"}</strong></div><div><span>Context window</span><strong>{limit?.toLocaleString()||"Not reported"}</strong></div><div><span>Last request tokens</span><strong>{typeof total==="number"?total.toLocaleString():"—"}</strong></div><div><span>Last generation speed</span><strong>{chat.speed?chat.speed.toFixed(2)+" tokens/s":"—"}</strong></div><div><span>Attribution</span><strong>{status?.profile?.attribution??"—"}</strong></div><div><span>External AI inference</span><strong>Disabled in this workspace</strong></div>
        <p>Recent conversation turns are sent to the local model. Chats are kept in memory for this page session and are not automatically used for training. The configured foundation is attributed to its original developers. IFA fine-tuning is evaluated separately.</p>
        <button className="ifa-side-item" onClick={()=>setLight(v=>!v)}><Icon name={light?"moon":"sun"}/>{light?"Dark appearance":"Light appearance"}</button>
        <button className="ifa-side-item" disabled={!chat.turns.length} onClick={download}><Icon name="download"/> Export conversation</button>
        <button className="ifa-side-item" disabled={busy} onClick={clearAll}><Icon name="lock"/> Clear chats</button>
      </div>
    </section></div>}
  </div>;
}
