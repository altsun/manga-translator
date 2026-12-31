import {createHash} from 'node:crypto';

// Closed markup reader for the known static application fixture, not a
// sanitizer or general HTML parser. Reject unsupported syntax/dependencies.
const FONT_HREF="https://fonts.googleapis.com/css2?family=Baloo+2:wght@400;700&family=Be+Vietnam+Pro:wght@400;600;700&family=Comic+Neue:wght@400;700&family=Fuzzy+Bubbles:wght@400;700&family=Itim&family=M+PLUS+Rounded+1c:wght@400;700&family=Mali:wght@400;700&family=Noto+Sans:wght@400;600;700&family=Noto+Sans+JP:wght@400;700&family=Nunito:wght@400;700&family=Pangolin&family=Patrick+Hand&family=Playpen+Sans:wght@400;700&family=Quicksand:wght@400;700&family=Shantell+Sans:wght@400;700&display=swap";
const THEME_SHA='f8e74642e6663c5c0da1b24b269ae010ccc8c192f9357fe151e3097d8f35a375';
const CDN='https://cdn.jsdelivr.net/npm/lucide@1.54.0/dist/umd/lucide.min.js';
const fail=()=>{throw Error('Unexpected fixture markup or resource');};
const same=(a,b)=>JSON.stringify(Object.entries(a).sort())===JSON.stringify(Object.entries(b).sort());
function readTags(html){
 const tags=[];let i=0;
 while((i=html.indexOf('<',i))!==-1){
  const start=i;
  if(html.startsWith('<!--',i)){
   const end=html.indexOf('-->',i+4);
   if(end<0)fail();
   const comment=html.slice(i+4,end);
   if(comment.startsWith('>')||comment.startsWith('->')||comment.includes('<!--')||comment.includes('--')||comment.endsWith('<!-'))fail();
   i=end+3;continue;
  }
  if(html.slice(i,i+15).toLowerCase()==='<!doctype html>'){i+=15;continue;}
  i++;
  const closing=html[i]==='/';if(closing)i++;
  const name=/^[A-Za-z][A-Za-z0-9-]*/.exec(html.slice(i))?.[0];if(!name)fail();
  i+=name.length;const attrs=Object.create(null);let self=false;
  if(closing){while(/\s/.test(html[i]??''))i++;if(html[i++]!=='>')fail();tags.push({name:name.toLowerCase(),closing,start,end:i});continue;}
  for(;;){
   while(/\s/.test(html[i]??''))i++;
   if(html[i]==='>'){i++;break;}
   if(html.startsWith('/>',i)){i+=2;self=true;break;}
   const key=/^[A-Za-z_:][A-Za-z0-9_.:-]*/.exec(html.slice(i))?.[0];if(!key)fail();
   i+=key.length;const k=key.toLowerCase();if(Object.hasOwn(attrs,k))fail();
   while(/\s/.test(html[i]??''))i++;
   let value='';
   if(html[i]==='='){
    i++;while(/\s/.test(html[i]??''))i++;
    const q=html[i];
    if(q==='"'||q==="'"){const e=html.indexOf(q,++i);if(e<0)fail();value=html.slice(i,e);i=e+1;}
    else{const v=/^[^\s"'=`<>]+/.exec(html.slice(i))?.[0];if(!v)fail();value=v;i+=v.length;}
   }
   attrs[k]=value;
  }
  const lower=name.toLowerCase();let body='';
  if(lower==='script'||lower==='style'){
   if(self)fail();const end=html.indexOf('</'+lower+'>',i);if(end<0)fail();body=html.slice(i,end);i=end+lower.length+3;
  }
  tags.push({name:lower,attrs,body,start,end:i,self,closing:false});
 }
 return tags;
}
export function projectFixtureHtml(input,{lucide=false}={}){
 const html=input.replaceAll('\r\n','\n');
 const tags=readTags(html),remove=[];let google=0,gstatic=0,font=0,cdn=0,theme=0,main=0,style=0,headEnd=null;
 for(const t of tags){
  if(t.closing){if(t.name==='head'){if(headEnd!==null)fail();headEnd=t.start;}continue;}
  const a=t.attrs;
  if(t.name==='link'){
   if(same(a,{rel:'preconnect',href:'https://fonts.googleapis.com'})){google++;remove.push(t);continue;}
   if(same(a,{rel:'preconnect',href:'https://fonts.gstatic.com',crossorigin:''})){gstatic++;remove.push(t);continue;}
   if(same(a,{href:FONT_HREF,rel:'stylesheet',crossorigin:'anonymous'})){font++;remove.push(t);continue;}
   if(same(a,{rel:'stylesheet',href:'./src/style.css'})){style++;continue;}
   fail();
  }
  if(t.name==='script'){
   if(same(a,{crossorigin:'anonymous',src:CDN})&&t.body===''){cdn++;remove.push(t);continue;}
   if(same(a,{type:'module',src:'./src/main.js'})&&t.body===''){main++;continue;}
   if(same(a,{})&&createHash('sha256').update(t.body).digest('hex')===THEME_SHA){theme++;continue;}
   fail();
  }
  if(['base','iframe','frame','object','embed','style','form','audio','video','source','track','picture','svg','math','template'].includes(t.name))fail();
  if(t.name==='meta'&&Object.hasOwn(a,'http-equiv'))fail();
  for(const [k,v] of Object.entries(a)){
   if(k==='href'&&t.name==='a'&&v==='https://github.com/altsun/manga-translator')continue;
   if(['src','srcset','href','poster','data','background','ping','action','formaction','srcdoc','xlink:href'].includes(k)||k.startsWith('on'))fail();
   if(k==='style'&&/url|@import|\\/i.test(v))fail();
  }
 }
 if([google,gstatic,font,cdn,theme,main,style].some(n=>n!==1)||headEnd===null)fail();
 if(lucide)remove.push({start:headEnd,end:headEnd,insert:'<script src="/fixture-lucide.js"></script>'});
 let last=0,out='';
 for(const t of remove.sort((a,b)=>a.start-b.start)){out+=html.slice(last,t.start)+(t.insert??'');last=t.end;}
 return {html:out+html.slice(last),fontHref:FONT_HREF};
}
