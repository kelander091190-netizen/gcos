#!/usr/bin/env node
/** Capture reference ZIP site pages (file://) and current official /zh for comparison. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, 'screenshots');
const REF = '<USER_HOME>/Desktop/GCOS-Win11一键启动包/gcos/site';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.GCOS_EDGE_DEBUG_PORT ?? 9263);
const udd = mkdtempSync(path.join(tmpdir(), 'gcos-baseline-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const edge = spawn(EDGE, ['--headless=new','--disable-gpu','--no-first-run','--no-default-browser-check',`--remote-debugging-port=${PORT}`,`--user-data-dir=${udd}`,'--allow-file-access-from-files','about:blank'],{stdio:'ignore'});
async function wait(){for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))return;}catch{}await sleep(250);}throw new Error('EDGE_TIMEOUT');}
const TARGETS = [
  ['ref-index','file:///<USER_HOME>/Desktop/GCOS-Win11%E4%B8%80%E9%94%AE%E5%90%AF%E5%8A%A8%E5%8C%85/gcos/site/index.html'],
  ['ref-pricing','file:///<USER_HOME>/Desktop/GCOS-Win11%E4%B8%80%E9%94%AE%E5%90%AF%E5%8A%A8%E5%8C%85/gcos/site/pricing.html'],
  ['ref-about','file:///<USER_HOME>/Desktop/GCOS-Win11%E4%B8%80%E9%94%AE%E5%90%AF%E5%8A%A8%E5%8C%85/gcos/site/about.html'],
  ['ref-insights','file:///<USER_HOME>/Desktop/GCOS-Win11%E4%B8%80%E9%94%AE%E5%90%AF%E5%8A%A8%E5%8C%85/gcos/site/insights.html'],
  ['ref-docs','file:///<USER_HOME>/Desktop/GCOS-Win11%E4%B8%80%E9%94%AE%E5%90%AF%E5%8A%A8%E5%8C%85/gcos/site/docs.html'],
  ['current-zh','http://127.0.0.1:3000/zh'],
];
(async()=>{
  mkdirSync(OUT,{recursive:true}); await wait();
  const t=await(await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
  const ws=new WebSocket(t.webSocketDebuggerUrl);await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
  let id=0;const p=new Map();ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&p.has(m.id)){const x=p.get(m.id);p.delete(m.id);m.error?x.rej(new Error(JSON.stringify(m.error))):x.res(m.result);}});
  const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise((res,rej)=>p.set(i,{res,rej}));};
  const ev=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const results=[];
  for(const [name,url] of TARGETS){
    try{
      await send('Page.navigate',{url});
      for(let i=0;i<80;i++){if(await ev('document.readyState')==='complete')break;await sleep(150);}
      await sleep(700);
      const m=await ev(`({title:document.title,bodyLen:document.body.innerText.length,scrollW:document.documentElement.scrollWidth,clientW:document.documentElement.clientWidth,text:(document.body.innerText||'').slice(0,180)})`);
      const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      const buf=Buffer.from(shot.data,'base64');
      writeFileSync(path.join(OUT,`${name}-1440x900.png`),buf);
      results.push({name,url,title:m.title,bodyLen:m.bodyLen,overflow:m.scrollW>m.clientW+2,bytes:buf.length,sha256:createHash('sha256').update(buf).digest('hex'),text:m.text.replace(/\s+/g,' ').slice(0,160)});
      console.log(`${name} | ${m.title} | body=${m.bodyLen} | overflow=${m.scrollW>m.clientW+2} | ${buf.length}B`);
    }catch(e){results.push({name,url,error:String(e.message||e)});console.log(`${name} ERROR ${String(e.message||e).slice(0,120)}`);}
  }
  writeFileSync(path.join(HERE,'BASELINE_CAPTURE.json'),JSON.stringify({generated_at:new Date().toISOString(),viewport:'1440x900',targets:results},null,2)+'\n','utf8');
  ws.close();
})().finally(()=>{edge.kill('SIGTERM');try{rmSync(udd,{recursive:true,force:true});}catch{}});
