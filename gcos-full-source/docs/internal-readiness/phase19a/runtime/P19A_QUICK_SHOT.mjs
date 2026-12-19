import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = path.dirname(fileURLToPath(import.meta.url));
const BASE = 'http://127.0.0.1:3000';
const EDGE = 'C://Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const PORT = Number(process.env.QSHOT_PORT ?? 9295);
const OUT = path.resolve(HERE, '../screenshots/QUICK');
const urlArg = process.env.QSHOT_URL ?? process.argv[2] ?? '/s/gcos-demo-store';
const url = urlArg.startsWith('http') ? urlArg : BASE + urlArg;
const name = process.argv[3] ?? 'quick';
const width = Number(process.argv[4] ?? 1440);
const height = Number(process.argv[5] ?? 900);
import { mkdirSync } from 'node:fs';
mkdirSync(OUT,{recursive:true});
const ud = mkdtempSync(path.join(tmpdir(),'gcos-qshot-'));
const edge = spawn(EDGE,['--headless=new','--disable-gpu','--no-first-run',`--remote-debugging-port=${PORT}`,`--user-data-dir=${ud}`,'about:blank'],{stdio:'ignore'});
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function main(){
  for(let i=0;i<80;i++){try{const r=await fetch(`http://127.0.0.1:${PORT}/json/list`);if(r.ok&&(await r.json()).some(t=>t.type==='page'))break;}catch{}await sleep(200);}
  const created=await (await fetch(`http://127.0.0.1:${PORT}/json/new?about:blank`,{method:'PUT'})).json();
  const ws=new WebSocket(created.webSocketDebuggerUrl);
  await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let id=0;const pend=new Map();
  ws.addEventListener('message',e=>{const m=JSON.parse(e.data);if(m.id&&pend.has(m.id)){const p=pend.get(m.id);pend.delete(m.id);m.error?p.rej(m.error):p.res(m.result);}});
  const send=(method,params={})=>{const i=++id;ws.send(JSON.stringify({id:i,method,params}));return new Promise((res,rej)=>pend.set(i,{res,rej}));};
  await send('Page.enable');await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile:width<500});
  await send('Page.navigate',{url});
  for(let i=0;i<80;i++){const r=await send('Runtime.evaluate',{expression:'document.readyState',returnByValue:true});if(r.result.value==='complete')break;await sleep(150);}
  await sleep(600);
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:false});
  writeFileSync(path.join(OUT,`${name}.png`),Buffer.from(shot.data,'base64'));
  console.log('SHOT',name,urlArg,`${width}x${height}`);
}
try{await main();}finally{edge.kill('SIGTERM');try{rmSync(ud,{recursive:true,force:true});}catch{}}
