import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const OUT=path.resolve(HERE,'../screenshots/SIDEBAR_FIX');
import { mkdirSync } from 'node:fs'; mkdirSync(OUT,{recursive:true});
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT=9331;const ud=mkdtempSync(path.join(tmpdir(),'gcos-sb-'));const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const edge=spawn(EDGE,['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${ud}`,'about:blank'],{stdio:'ignore'});
async function main(){
 for(let i=0;i<60;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))break;}catch{}await sleep(200);}
 const c=await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
 const ws=new WebSocket(c.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 let id=0;const pend=new Map();const errs=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);return;}if(m.method==='Runtime.exceptionThrown')errs.push(m.params.exceptionDetails.text);});
 const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise(res=>pend.set(i,res));};
 const ev=async x=>(await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true})).result.result.value;
 await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
 const s=JSON.parse(readFileSync(path.join(HERE,'P19A_SESSION_CACHE.local.json'),'utf8'));
 await send('Network.setCookie',{name:'gcos_session',value:s.owner,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'});
 await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
 await send('Page.navigate',{url:'http://127.0.0.1:3000/dashboard'});
 for(let i=0;i<80;i++){if(await ev('document.readyState')==='complete')break;await sleep(120);}
 await sleep(1200);
 // measure chevron rotation for an open group and a closed group
 const diag=await ev(`(() => {
   const btns=[...document.querySelectorAll('.nav-collapse-btn')];
   return btns.slice(0,6).map(b=>{const ch=b.querySelector('.nav-collapse-chevron');const cs=ch?getComputedStyle(ch):null;return {
     label:b.innerText.trim().replace(/\\s+/g,' '), expanded:b.getAttribute('aria-expanded'),
     cls:ch?ch.className:'', transform:cs?cs.transform:'', color:cs?cs.color:'',
     btnBorder:getComputedStyle(b).borderTopWidth, btnBg:getComputedStyle(b).backgroundColor, btnColor:getComputedStyle(b).color
   };});
 })()`);
 console.log(JSON.stringify(diag,null,2));
 let r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
 writeFileSync(path.join(OUT,'01-expanded.png'),Buffer.from(r.result.data,'base64'));
 // click first group to collapse it
 await ev(`(() => {const b=document.querySelector('.nav-collapse-btn'); b.click(); return true;})()`);
 await sleep(500);
 const after=await ev(`(() => {const b=document.querySelector('.nav-collapse-btn');const ch=b.querySelector('.nav-collapse-chevron');return {expanded:b.getAttribute('aria-expanded'),cls:ch.className,transform:getComputedStyle(ch).transform};})()`);
 console.log('AFTER_CLICK',JSON.stringify(after));
 r=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
 writeFileSync(path.join(OUT,'02-collapsed.png'),Buffer.from(r.result.data,'base64'));
 console.log('ERRORS',errs.length);
}
try{await main();}finally{edge.kill('SIGTERM');try{rmSync(ud,{recursive:true,force:true});}catch{}}
