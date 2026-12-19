#!/usr/bin/env node
/** Diagnostic: inspect login page DOM and network responses (no secrets printed). */
import { spawn } from 'node:child_process';
import { readFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const CRED = JSON.parse(readFileSync(path.join(HERE, 'P15_TEST_CREDENTIALS.local.json'), 'utf8')).accounts;
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = 9241;
const dir = mkdtempSync(path.join(tmpdir(), 'gcos-p15-debug-'));
const edge = spawn(EDGE, ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${dir}`,'about:blank'],{stdio:'ignore'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
for(let i=0;i<60;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))break;}catch{}await sleep(250);}
const created=await(await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent('http://127.0.0.1:3000/platform/login')}`,{method:'PUT'})).json();
const ws=new WebSocket(created.webSocketDebuggerUrl);
await new Promise(r=>ws.addEventListener('open',r,{once:true}));
let id=0;const pending=new Map();const events=[];
ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}
 if(['Network.responseReceived','Runtime.consoleAPICalled','Runtime.exceptionThrown'].includes(m.method)) events.push(m.method+':'+(m.params.response?.status??m.params.type??m.params.exceptionDetails?.text??''));});
const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise((res,rej)=>pending.set(i,{res,rej}));};
const ev=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)return {error:r.exceptionDetails.text};return r.result.value;};
await send('Runtime.enable');await send('Network.enable');await send('Page.enable');
await sleep(2000);
console.log('DOM:',JSON.stringify(await ev(`({url:location.pathname,title:document.title,body:document.body.innerText.slice(0,600),inputs:[...document.querySelectorAll('input')].map(i=>({type:i.type,id:i.id,value:i.value})),buttons:[...document.querySelectorAll('button')].map(b=>({text:b.textContent,type:b.type}))})`),null,2));
const a=CRED.platform;
console.log('fill:',JSON.stringify(await ev(`(()=>{const e=document.querySelector('#email, input[type=email]'),p=document.querySelector('#password, input[type=password]');if(!e||!p)return 'NO_INPUTS';const set=(el,v)=>{const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value');d.set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};set(e,${JSON.stringify(a.email)});set(p,${JSON.stringify(a.password)});return {email:e.value,passLen:p.value.length,btn:document.querySelector('button')?.disabled};})()`)));
await sleep(400);
console.log('afterFill:',JSON.stringify(await ev(`({email:document.querySelector('#email')?.value,passLen:document.querySelector('#password')?.value.length,btnDisabled:document.querySelector('button')?.disabled})`)));
console.log('submit:',JSON.stringify(await ev(`(()=>{const f=document.querySelector('form');if(!f)return 'NO_FORM';f.requestSubmit?f.requestSubmit():f.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));return 'SUBMITTED';})()`)));
await sleep(2500);
console.log('after:',JSON.stringify(await ev(`({url:location.pathname,body:document.body.innerText.slice(0,600)})`),null,2));
console.log('events:',JSON.stringify(events.slice(-30)));
ws.close();edge.kill('SIGTERM');try{rmSync(dir,{recursive:true,force:true})}catch{}
