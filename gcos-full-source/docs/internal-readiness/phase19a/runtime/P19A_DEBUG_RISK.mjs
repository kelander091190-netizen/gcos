import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE=path.dirname(fileURLToPath(import.meta.url));
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT=9321;const ud=mkdtempSync(path.join(tmpdir(),'gcos-dbg-'));const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const edge=spawn(EDGE,['--headless=new','--disable-gpu',`--remote-debugging-port=${PORT}`,`--user-data-dir=${ud}`,'about:blank'],{stdio:'ignore'});
async function main(){
 for(let i=0;i<60;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))break;}catch{}await sleep(200);}
 const c=await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
 const ws=new WebSocket(c.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
 let id=0;const pend=new Map();const logs=[];
 ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){pend.get(m.id)(m);pend.delete(m.id);return;}
   if(m.method==='Runtime.exceptionThrown')logs.push('EX: '+JSON.stringify(m.params.exceptionDetails).slice(0,400));
   if(m.method==='Runtime.consoleAPICalled')logs.push('CONSOLE '+m.params.type+': '+m.params.args.map(a=>a.value||a.description||'').join(' ').slice(0,300));
   if(m.method==='Network.responseReceived'&&/risk|auth/.test(m.params.response.url))logs.push('RESP '+m.params.response.status+' '+m.params.response.url);
 });
 const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise(res=>pend.set(i,res));};
 await send('Runtime.enable');await send('Page.enable');await send('Network.enable');
 const s=JSON.parse(readFileSync(path.join(HERE,'P19A_SESSION_CACHE.local.json'),'utf8'));
 await send('Network.setCookie',{name:'gcos_platform_session',value:s.platform,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'});
 await send('Page.navigate',{url:'http://127.0.0.1:3000/platform/risk'});
 await sleep(4000);
 const r=await send('Runtime.evaluate',{expression:'({txt:document.body.innerText.slice(0,600),url:location.href})',returnByValue:true});
 console.log('BODY:',r.result.result.value.txt.slice(0,500));
 console.log('LOGS:/n'+logs.join('\n'));
}
try{await main();}finally{edge.kill('SIGTERM');try{rmSync(ud,{recursive:true,force:true});}catch{}}
