import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os'; import path from 'node:path';
const EDGE='C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';const PORT=9265;const udd=mkdtempSync(path.join(tmpdir(),'rep-'));const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const edge=spawn(EDGE,['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${udd}`,'about:blank'],{stdio:'ignore'});
for(let i=0;i<60;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok)break;}catch{}await sleep(200);}
const t=await(await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const p=new Map();const errs=[];ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){const x=p.get(m.id);p.delete(m.id);x(m.result);return;}if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errs.push(m.params.args.map(a=>a.value||a.description||'').join(' '));});
const send=(me,pa={})=>{const i=++id;ws.send(JSON.stringify({id:i,method:me,params:pa}));return new Promise(r=>p.set(i,r));};
const ev=async(e)=>{const r=await send('Runtime.evaluate',{expression:e,returnByValue:true,awaitPromise:true});return r.result.value;};
await send('Runtime.enable');await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
await send('Page.navigate',{url:'http://127.0.0.1:3100/'});await sleep(2500);
const m=await ev(`(()=>{const h=document.querySelector('[data-gcos-replica-host]');const sh=h&&h.shadowRoot;return {hasShadow:!!sh,shadowChildren:sh?sh.children.length:0,bodyLen:document.body.innerText.length,v2site:!!(sh&&sh.querySelector('.v2-site')),h1:sh&&sh.querySelector('h1')?sh.querySelector('h1').innerText:'',links:sh?sh.querySelectorAll('a[href]').length:0,styles:sh?sh.querySelectorAll('style').length:0,firstHref:sh&&sh.querySelector('a[href]')?sh.querySelector('a[href]').getAttribute('href'):''};})()`);
console.log(JSON.stringify(m,null,2));console.log('errors',errs.slice(0,5));
const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
mkdirSync('screenshots',{recursive:true});writeFileSync('screenshots/replica-new-1440x900.png',Buffer.from(shot.data,'base64'));
ws.close();edge.kill('SIGTERM');try{rmSync(udd,{recursive:true,force:true});}catch{}
