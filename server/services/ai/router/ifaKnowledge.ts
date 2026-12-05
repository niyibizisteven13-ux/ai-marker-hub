/** Deliberately explicit read-only lookup. Do not intercept generic research or action requests. */
export function ifaKnowledgeQuery(prompt:string):{query:string;language:'en'|'rw'|'fr'}|null {
 if(typeof prompt!=='string'||prompt.length>600)return null;
 const match=/^(search knowledge base|search my knowledge base|recherche dans la base de connaissances|shakisha mu bubiko bw'ubumenyi)\s*:\s*(.+)$/iu.exec(prompt.trim());
 if(!match||match[2].trim().length<3)return null;
 const prefix=match[1].toLowerCase();
 return {query:match[2].trim(),language:prefix.startsWith('recherche')?'fr':prefix.startsWith('shakisha')?'rw':'en'};
}
type Hit={chunk:{chunkId:string;sourceFilename?:string|null;section?:string|null;text?:string|null};score:number};
const clean=(s:string,max:number)=>s.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max);
const escapeMarkdown=(s:string)=>s.replace(/[\\\x60*_{}\[\]()<>#!|~]/g,'\\$&');
/** Only display retrieved text. No model-written claims, cross-account cache, or fabricated citations. */
export function formatIfaKnowledge(hits:Hit[],language:'en'|'rw'|'fr'):string{
 const copy={
  en:{title:'Matching knowledge-base passages',empty:'No matching approved passage was found in the knowledge bases you can access.',note:'These are retrieved excerpts, not independently fact-checked conclusions.',source:'Source'},
  rw:{title:'Inyandiko zabonetse mu bubiko bw’ubumenyi',empty:'Nta nyandiko yemewe ihuye n’icyo ushaka yabonetse mu bubiko wemerewe kureba.',note:'Ibi ni ibice by’inyandiko zabonetse; ukuri kwabyo ntikwagenzuwe ahandi.',source:'Inkomoko'},
  fr:{title:'Extraits correspondants de la base de connaissances',empty:'Aucun extrait approuvé correspondant n’a été trouvé dans les bases auxquelles vous avez accès.',note:'Ces extraits ont été retrouvés dans les sources ; leur exactitude n’a pas été vérifiée indépendamment.',source:'Source'}
 }[language];
 const seen=new Set<string>();
 const rows=hits.filter(h=>{if(!h.chunk.text?.trim()||seen.has(h.chunk.chunkId))return false;seen.add(h.chunk.chunkId);return true;}).slice(0,3);
 if(!rows.length)return copy.empty;
 return ['**'+copy.title+'**',...rows.map(({chunk})=>'**'+copy.source+':** '+escapeMarkdown(clean(chunk.sourceFilename||chunk.chunkId,180))+(chunk.section?' — '+escapeMarkdown(clean(chunk.section,100)):'')+'\n\n> '+escapeMarkdown(clean(chunk.text!,650))+(clean(chunk.text!,10000).length>650?'…':'')+'\n\nID: '+escapeMarkdown(clean(chunk.chunkId,150))),copy.note].join('\n\n');
}
