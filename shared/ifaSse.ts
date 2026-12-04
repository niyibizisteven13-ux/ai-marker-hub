// Incremental SSE parser. UTF-8 decoding is performed by the caller.
export class IfaSseParser {
 private buffer='';
 push(chunk:string):string[] {
  this.buffer+=chunk;
  const events:string[]=[];
  let match:RegExpExecArray|null;
  while((match=/\r?\n\r?\n/.exec(this.buffer))){
   const frame=this.buffer.slice(0,match.index);
   this.buffer=this.buffer.slice(match.index+match[0].length);
   const data=frame.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).replace(/^ /,'')).join('\n');
   if(data)events.push(data);
  }
  if(this.buffer.length>1024*1024)throw Error('Invalid oversized SSE frame');
  return events;
 }
}
