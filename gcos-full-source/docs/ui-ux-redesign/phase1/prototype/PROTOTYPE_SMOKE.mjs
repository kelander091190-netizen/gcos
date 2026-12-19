#!/usr/bin/env node
/** Smoke-check the isolated prototype: load each route, capture console errors. */
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:4599';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9251);
const udd = mkdtempSync(path.join(tmpdir(), 'gcos-proto-smoke-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(EDGE, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',`--remote-debugging-port=${PORT}`,`--user-data-dir=${udd}`,'about:blank'], { stdio:'ignore' });
async function wait() { for (let i=0;i<80;i++){ try { const r=await fetch(`http://127.0.0.1:${PORT}/json/list`); if(r.ok) return; }catch{} await sleep(250);} throw new Error('EDGE_TIMEOUT'); }

const ROUTES = ['#/public/home','#/merchant/dashboard','#/platform/dashboard','#/merchant/products','#/merchant/orders','#/merchant/funds','#/platform/merchants','#/platform/ledger','#/platform/roles','#/storefront/home','#/w3'];

(async () => {
  await wait();
  const t = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
  let id=0; const pending=new Map(); const errors=[];
  ws.addEventListener('message',(ev)=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text||'EXCEPTION');
    if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.value||a.description||'').join(' '));
  });
  const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise((res,rej)=>pending.set(i,{res,rej}));};
  const evalx=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
  await send('Runtime.enable'); await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const results=[];
  for (const route of ROUTES) {
    errors.length=0;
    await send('Page.navigate',{url:`${BASE}/index.html${route}`});
    for(let i=0;i<60;i++){ if(await evalx('document.readyState')==='complete')break; await sleep(120); }
    await sleep(400);
    const m=await evalx('({title:document.title, h1:(document.querySelector("h1")||{}).innerText, bodyLen:document.body.innerText.length, appChildren:document.getElementById("app").children.length, overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+2})');
    results.push({route, ...m, consoleErrors:errors.slice()});
    console.log(`${route} | h1=${m.h1||'-'} | bodyLen=${m.bodyLen} | overflow=${m.overflow} | errors=${errors.length}`);
  }
  const bad=results.filter(r=>r.consoleErrors.length||r.bodyLen<100||r.overflow);
  console.log(JSON.stringify({routes:ROUTES.length, problems:bad.length, status:bad.length===0?'PASS':'FAIL'},null,2));
  ws.close();
})().finally(()=>{edge.kill('SIGTERM');try{rmSync(udd,{recursive:true,force:true});}catch{}});
