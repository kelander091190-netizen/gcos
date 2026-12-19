#!/usr/bin/env node
/** Phase 19A: capture dynamic-detail routes with REAL fixture IDs and real
 *  isolated sessions. No credentials/tokens are printed or persisted. */
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.resolve(HERE, '../screenshots/FINAL');
mkdirSync(OUT, { recursive: true });
const BASE = 'http://127.0.0.1:3000';
const API = 'http://127.0.0.1:3102/api/v1';
const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.P19A_DYN_PORT ?? 9301);
const ud = mkdtempSync(path.join(tmpdir(), 'gcos-p19a-dyn-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const edge = spawn(EDGE, ['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${ud}`,'about:blank'], { stdio: 'ignore' });

async function main() {
  for (let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))break;}catch{}await sleep(200);}
  const created = await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
  const ws = new WebSocket(created.webSocketDebuggerUrl);
  await new Promise((res,rej)=>{ws.addEventListener('open',res,{once:true});ws.addEventListener('error',rej,{once:true});});
  let id=0;const pend=new Map();const errors=[];
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(m.error):p.res(m.result);return;}if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text||'EXCEPTION');});
  const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise((res,rej)=>pend.set(i,{res,rej}));};
  const evalp=async(expr)=>{const r=await send('Runtime.evaluate',{expression:expr,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.text);return r.result.value;};
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1440,height:900,deviceScaleFactor:1,mobile:false});
  const sessions=JSON.parse(readFileSync(path.join(HERE,'P19A_SESSION_CACHE.local.json'),'utf8'));
  const fixture=JSON.parse(readFileSync(path.resolve(HERE,'../../full-redesign/runtime/P17_E2E_FIXTURES.local.json'),'utf8'));
  // discover real IDs from the API
  async function api(path, cookieName, sid){const r=await fetch(API+path,{headers:{Cookie:`${cookieName}=${sid}`}});if(!r.ok)return [];const d=await r.json();return Array.isArray(d.data)?d.data:[];}
  const platformOrders=await api('/platform/orders','gcos_platform_session',sessions.platform);
  const platformMerchants=await api('/platform/merchants','gcos_platform_session',sessions.platform);
  const merchantProducts=await api('/products','gcos_session',sessions.tpl_digital_store);
  const orderNo=platformOrders[0]?.order_no;
  const merchantId=platformMerchants[0]?.id;
  const productId=merchantProducts[0]?.id ?? fixture.product_id;
  const storeSlug=fixture.store_slug;
  const results=[];
  async function setSession(cookieName,sid){await send('Network.enable');await send('Network.deleteCookies',{name:cookieName,domain:'127.0.0.1',path:'/'});await send('Network.setCookie',{name:cookieName,value:sid,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'});}
  async function shot(name,url,cookieName,sid){
    try{
      if(cookieName)await setSession(cookieName,sid);else{await send('Network.deleteCookies',{name:'gcos_session',domain:'127.0.0.1',path:'/'});await send('Network.deleteCookies',{name:'gcos_platform_session',domain:'127.0.0.1',path:'/'});}
      await send('Page.navigate',{url:BASE+url});
      for(let i=0;i<80;i++){const v=await evalp('document.readyState');if(v==='complete')break;await sleep(120);}
      await sleep(400);
      const s=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
      const buf=Buffer.from(s.data,'base64');writeFileSync(path.join(OUT,name+'.png'),buf);
      const m=await evalp('({t:document.title,b:(document.body.innerText||"").slice(0,100)})');
      results.push({name,url,bytes:buf.length,sha256:createHash('sha256').update(buf).digest('hex'),title:m.t,preview:m.b.replace(/\s+/g,' ')});
      console.log('[OK]',name,url,buf.length);
    }catch(e){results.push({name,url,error:String(e.message||e)});console.log('[ERR]',name,url,String(e.message||e));}
  }
  // public dynamic pages
  await shot('D01-legal-doc','/legal/terms');
  await shot('D02-locale-legal','/zh/legal/terms');
  if(storeSlug&&productId)await shot('D03-buyer-product',`/s/${storeSlug}/products/${productId}`);
  if(storeSlug&&productId)await shot('D04-checkout',`/checkout/${storeSlug}/${productId}`);
  // merchant dynamic pages
  if(productId){await shot('D05-product-detail',`/dashboard/products/${productId}`,'gcos_session',sessions.tpl_digital_store);await shot('D06-product-edit',`/dashboard/products/${productId}/edit`,'gcos_session',sessions.tpl_digital_store);}
  // platform dynamic pages
  if(orderNo)await shot('D07-platform-order',`/platform/orders/${encodeURIComponent(orderNo)}`,'gcos_platform_session',sessions.platform);
  if(merchantId)await shot('D08-platform-merchant',`/platform/merchants/${merchantId}`,'gcos_platform_session',sessions.platform);
  const out={generated_at:new Date().toISOString(),viewport:'1440x900',total:results.length,captured:results.filter(r=>!r.error).length,console_errors:errors,pages:results};
  writeFileSync(path.join(HERE,'P19A_DYNAMIC.evidence.json'),JSON.stringify(out,null,2)+'\n');
  console.log(JSON.stringify({total:out.total,captured:out.captured,errors:errors.length},null,2));
}
try{await main();}finally{edge.kill('SIGTERM');try{rmSync(ud,{recursive:true,force:true});}catch{}}
