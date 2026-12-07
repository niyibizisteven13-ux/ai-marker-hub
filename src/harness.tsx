import {createRoot} from 'react-dom/client';
import '@fontsource-variable/plus-jakarta-sans';
import '@fontsource-variable/bricolage-grotesque';
import CreateStudio from './components/CreateStudio';
import './index.css';
const q = new URLSearchParams(location.search);
const msgs = q.get('chat') ? [
  {id:'1',role:'user',text:'Can you summarize the key events in plain points?',content:'Can you summarize the key events in plain points?'},
  {id:'2',role:'assistant',text:'Here are the key events in plain points:\n\n- The school year opened with a new timetable.\n- Exams were moved to term two.\n- Marking is done in Bwenge.',content:'Here are the key events in plain points:\n\n- The school year opened with a new timetable.\n- Exams were moved to term two.\n- Marking is done in Bwenge.'},
] : [];
const noop = () => {};
createRoot(document.getElementById('root')!).render(
  <div className="app-shell bg-[var(--app-bg)] text-[var(--app-text)]" style={{height:'100dvh'}}>
    <CreateStudio messages={msgs as any} onSendMessage={noop as any} onNewChat={noop} userName="Student" user={{name:'Student',plan:{id:'FREE'}}} billing={{plan:'FREE',wallet:0,usage:{used:5,limit:475}} as any} />
  </div>
);
