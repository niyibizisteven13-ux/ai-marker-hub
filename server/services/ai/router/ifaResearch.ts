/** Explicit scholarly metadata search, not a model or a general-purpose URL fetcher. */
export function ifaPaperQuery(prompt:string):string|null{
 if(typeof prompt!=='string'||prompt.length>320)return null;
 const match=/^search public papers:\s*(.{3,280})$/i.exec(prompt.trim());
 return match?.[1].trim()||null;
}
type Paper={title:string;doi:string;year:number|null;publisher:string};
const clean=(s:unknown,max:number)=>typeof s==='string'?s.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,max):'';
const escape=(s:string)=>s.replace(/[\\\x60*_{}\[\]()<>#!|~]/g,'\\$&');
export function parseIfaPapers(payload:unknown):Paper[]{
 const items=(payload as any)?.message?.items;
 if(!Array.isArray(items))throw Error('Invalid research response');
 const result:Paper[]=[];const seen=new Set<string>();
 for(const item of items.slice(0,8)){
  const doi=clean(item?.DOI,200),title=clean(item?.title?.[0],300);
  if(!title||!/^10\.\d{4,9}\/[A-Za-z0-9._;:()\/-]+$/.test(doi)||seen.has(doi.toLowerCase()))continue;
  const year=item?.published?.['date-parts']?.[0]?.[0];
  seen.add(doi.toLowerCase());result.push({doi,title,year:Number.isInteger(year)&&year>=1000&&year<=2200?year:null,publisher:clean(item?.publisher,150)});
  if(result.length===5)break;
 }
 return result;
}
export async function searchIfaPapers(query:string):Promise<Paper[]>{
 if(query.trim().length<3||query.length>280)throw Error('Invalid research query');
 const url=new URL('https://api.crossref.org/works');
 url.searchParams.set('query.bibliographic',query);
 url.searchParams.set('rows','5');
 url.searchParams.set('select','DOI,title,publisher,published');
 const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(8000),headers:{Accept:'application/json','User-Agent':'Bwenge-IFA/1.0 (https://bwenge.space)'}});
 if(!response.ok)throw Error('Research provider unavailable');
 const raw=await response.text();
 if(raw.length>500000)throw Error('Research response too large');
 return parseIfaPapers(JSON.parse(raw));
}
export function formatIfaPapers(papers:Paper[]):string{
 if(!papers.length)return 'No matching Crossref records were returned.';
 return ['**Scholarly search results — Crossref**',...papers.map((p,i)=>String(i+1)+'. '+escape(p.title)+(p.year?' ('+p.year+')':'')+(p.publisher?' — '+escape(p.publisher):'')+'\n   DOI: https://doi.org/'+p.doi.split('/').map(encodeURIComponent).join('/')),'These are bibliographic records, not full-text reviews or verification of the papers’ conclusions. The public search query was sent to Crossref.'].join('\n\n');
}
