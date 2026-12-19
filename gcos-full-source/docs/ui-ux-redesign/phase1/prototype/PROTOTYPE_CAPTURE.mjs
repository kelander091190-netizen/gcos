#!/usr/bin/env node
/**
 * Capture the 10 core prototype pages at 3 breakpoints into phase1/screenshots/.
 * Also exercise key interactions and record evidence. Isolated prototype only.
 */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '..', 'screenshots');
const BASE = 'http://127.0.0.1:4599';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9257);
const udd = mkdtempSync(path.join(tmpdir(), 'gcos-proto-cap-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(EDGE, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',`--remote-debugging-port=${PORT}`,`--user-data-dir=${udd}`,'about:blank'], { stdio:'ignore' });
async function wait(){for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))return;}catch{}await sleep(250);}throw new Error('EDGE_TIMEOUT');}

const PAGES = [
  ['01-public-home','#/public/home'],
  ['02-merchant-dashboard','#/merchant/dashboard'],
  ['03-platform-dashboard','#/platform/dashboard'],
  ['04-merchant-products','#/merchant/products'],
  ['05-merchant-orders','#/merchant/orders'],
  ['06-merchant-funds','#/merchant/funds'],
  ['07-platform-merchants','#/platform/merchants'],
  ['08-platform-ledger','#/platform/ledger'],
  ['09-storefront','#/storefront/home'],
  ['10-w3-editor','#/w3'],
];
const VP = [
  ['desktop',1440,900,false],
  ['tablet',768,1024,false],
  ['mobile',390,844,true],
];

(async()=>{
  mkdirSync(OUT,{recursive:true});
  await wait();
  const t=await(await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
  const ws=new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
  let id=0;const pending=new Map();const errors=[];
  ws.addEventListener('message',ev=>{const m=JSON.parse(ev.data);if(m.id&&pending.has(m.id)){const p=pending.get(m.id);pending.delete(m.id);m.error?p.rej(new Error(JSON.stringify(m.error))):p.res(m.result);return;}
    if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text||'EXCEPTION');
    if(m.method==='Runtime.consoleAPICalled'&&m.params.type==='error')errors.push(m.params.args.map(a=>a.value||a.description||'').join(' '));});
  const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise((res,rej)=>pending.set(i,{res,rej}));};
  const ev=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
  await send('Runtime.enable');await send('Page.enable');

  const results=[];
  for(const [vpName,w,h,mobile] of VP){
    await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile});
    for(const [name,route] of PAGES){
      errors.length=0;
      await send('Page.navigate',{url:`${BASE}/index.html${route}`});
      for(let i=0;i<60;i++){if(await ev('document.readyState')==='complete')break;await sleep(100);}
      await sleep(320);
      const m=await ev(`({
        scrollW:document.documentElement.scrollWidth,clientW:document.documentElement.clientWidth,
        title:document.title,h1:(document.querySelector('h1')||{}).innerText||'',
        bodyLen:document.body.innerText.length
      })`);
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      const buf=Buffer.from(shot.data,'base64');
      const file=`${vpName}-${name}.png`;
      writeFileSync(path.join(OUT,file),buf);
      results.push({name,vp:vpName,route,file:`screenshots/${file}`,bytes:buf.length,
        sha256:createHash('sha256').update(buf).digest('hex'),
        overflow:m.scrollW>m.clientW+2,bodyLen:m.bodyLen,h1:m.h1.replace(/\s+/g,' ').slice(0,60),
        consoleErrors:errors.slice()});
      console.log(`[${vpName}] ${name} overflow=${m.scrollW>m.clientW+2} bytes=${buf.length} err=${errors.length}`);
    }
  }

  // Interaction evidence: open modal, drawer, switch device, add block
  const inter=[];
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:`${BASE}/index.html#/merchant/products`});await sleep(600);
  await ev(`(()=>{const b=[...document.querySelectorAll('[data-demo-action]')].find(x=>x.dataset.demoAction.includes('新建商品'));b&&b.click();return !!b;})()`);await sleep(250);
  inter.push({action:'open-modal',visible:await ev(`!!document.querySelector('#modalOverlay.open')`)});
  await ev(`(()=>{const b=document.querySelector('[data-close-modal]');b&&b.click();return true;})()`);
  await send('Page.navigate',{url:`${BASE}/index.html#/merchant/orders`});await sleep(500);
  await ev(`(()=>{const b=document.querySelector('[data-detail]');b&&b.click();return !!b;})()`);await sleep(250);
  inter.push({action:'open-drawer',visible:await ev(`!!document.querySelector('#drawerHost.open')`)});
  await ev(`(()=>{const b=document.querySelector('[data-close-drawer]');b&&b.click();return true;})()`);
  await send('Page.navigate',{url:`${BASE}/index.html#/w3`});await sleep(500);
  await ev(`(()=>{const b=document.querySelector('[data-device="mobile"]');b&&b.click();return !!b;})()`);await sleep(250);
  inter.push({action:'w3-device-switch',cls:await ev(`(document.querySelector('#w3Device')||{}).className`)});
  await ev(`(()=>{const b=document.querySelector('[data-add]');b&&b.click();return !!b;})()`);await sleep(400);
  inter.push({action:'w3-add-block',count:await ev(`document.querySelectorAll('.wb').length`)});

  const problems=results.filter(r=>r.overflow||r.consoleErrors.length||r.bodyLen<100);
  const out={generated_at:new Date().toISOString(),base_url:BASE,
    design:'GCOS UI/UX Phase 1 isolated prototype',captures:results.length,
    viewports:VP.map(v=>v[0]),overflow:results.filter(r=>r.overflow).map(r=>r.name+'@'+r.vp),
    console_errors:results.reduce((n,r)=>n+r.consoleErrors.length,0),
    interactions:inter,status:problems.length===0?'PASS':'FAIL',pages:results};
  writeFileSync(path.join(HERE,'PROTOTYPE_CAPTURE.evidence.json'),JSON.stringify(out,null,2)+'\n','utf8');
  console.log(JSON.stringify({status:out.status,captures:out.captures,overflow:out.overflow.length,console_errors:out.console_errors,interactions:inter},null,2));
  ws.close();
})().finally(()=>{edge.kill('SIGTERM');try{rmSync(udd,{recursive:true,force:true});}catch{}});
