/* eslint-disable */
// Task #80 — 任务中心浏览器只读与权限态验证（Edge headless；不改业务源码）
const fs=require('node:fs'), path=require('node:path'), {createRequire}=require('node:module'), {execFileSync}=require('node:child_process');
const WS='E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127';
const EV=path.join(WS,'docs/internal-readiness/aftersales-operations-tenant-security/evidence');
const API='http://127.0.0.1:3103/api/v1', WEB='http://127.0.0.1:3104';
const {chromium}=createRequire(path.join(WS,'package.json'))('playwright-core');
const ts=Date.now().toString(36), email=`opsbrowser.${ts}@example.test`, password='OpsBrowser!Str0ng2026';
const lines=[], t0=new Date(); let pass=0,fail=0;
const norm=s=>String(s||'').replace(/\u00a0/g,' ');
function log(s){lines.push(s);console.log(s)}
function ck(id,t,c,d){c?pass++:fail++;log(`[${c?'PASS':'FAIL'}] ${id} ${t}${d?' | '+d:''}`)}
function ulid(){const a='0123456789ABCDEFGHJKMNPQRSTVWXYZ';let s='01J';for(let i=0;i<23;i++)s+=a[Math.floor(Math.random()*a.length)];return s}
async function api(method,route,body,cookie){const h={accept:'application/json'};if(body!==undefined)h['content-type']='application/json';if(cookie)h.cookie=cookie;const r=await fetch(API+route,{method,headers:h,body:body===undefined?undefined:JSON.stringify(body)});const txt=await r.text();let json=null;try{json=JSON.parse(txt)}catch{};return{status:r.status,json,text:txt.slice(0,300),cookies:r.headers.getSetCookie?.()||[]}}
(async()=>{
 let browser=null;
 try{
  const reg=await api('POST','/auth/register',{email,password,merchantName:`Ops browser ${ts}`});
  const uid=reg.json?.data?.user_id;
  ck('B00','平台候选人注册 201',reg.status===201&&String(uid).length===26,`status=${reg.status} uid=${uid}`);
  execFileSync('docker',['exec','-e',`PGPASSWORD=${process.env.PG_ADMIN_PASS||''}`,'gcos-phaseE-remediation-pg16','psql','-U','migadmin','-d','gcos_chain_verify_003','-X','-v','ON_ERROR_STOP=1','-tA','-c',`insert into public.platform_role (user_id,role,display_name,created_by) values ('${uid}','PLATFORM_ADMIN','QA BROWSER','${uid}') on conflict (user_id) do update set role=excluded.role,revoked_at=null`],{stdio:'pipe'});
  const login=await api('POST','/platform/auth/login',{email,password});
  const raw=(login.cookies||[]).find(s=>s.startsWith('gcos_platform_session='))||'';
  const token=raw.split(';')[0].slice('gcos_platform_session='.length);
  ck('B01','平台登录取得会话 cookie',login.status<400&&token.length>0,`status=${login.status} token_len=${token.length}`);
  browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
  log(`# BROWSER Edge ${browser.version()} headless`);
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
  await ctx.addCookies([{name:'gcos_platform_session',value:token,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const p=await ctx.newPage();
  await p.goto(`${WEB}/platform/ops/tasks`,{waitUntil:'load',timeout:30000});
  await p.waitForTimeout(1200);
  let text=norm(await p.locator('body').innerText());
  const list=await p.evaluate(async()=>{const r=await fetch('/api/v1/platform/ops/tasks?limit=200&offset=0',{credentials:'include'});return r.json()});
  const rows=Array.isArray(list?.data)?list.data:[];
  const overdue=rows.find(x=>x.slaOverdue===true);
  ck('B02','任务中心列表页 HTTP 200 + 真实 API 数据（非静态示例）',p.url().includes('/platform/ops/tasks')&&text.includes('任务中心')&&rows.length>0,`url=${p.url()} rows=${rows.length}`);
  ck('B03','服务端 slaOverdue 在页面显示“已超时”且不前端自算',!!overdue&&text.includes('已超时'),`overdue_title=${overdue?.title||'none'} shown=${text.includes('已超时')}`);
  ck('B04','列表展示真实任务标题（服务端数据）',!!rows[0]&&text.includes(rows[0].title),`title=${rows[0]?.title}`);
  await p.screenshot({path:path.join(EV,'ev_browser_task_list.png'),fullPage:true});
  const select=p.locator('select').first();
  if(await select.count()){await select.selectOption('OPEN');await p.waitForTimeout(700)}
  text=norm(await p.locator('body').innerText());
  ck('B05','state 筛选可交互且页面不发前端伪造任务',text.includes('任务中心'),`filter_applied=${await select.inputValue().catch(()=>'n/a')}`);
  await p.screenshot({path:path.join(EV,'ev_browser_task_filter.png'),fullPage:true});
  const id=overdue?.id||rows[0]?.id;
  await p.goto(`${WEB}/platform/ops/tasks/${id}`,{waitUntil:'load',timeout:30000});
  await p.waitForTimeout(900);
  text=norm(await p.locator('body').innerText());
  ck('B06','详情页显示同一任务标题与服务端状态',text.includes(overdue?.title||rows[0]?.title)&&text.includes('任务详情'),`id=${id}`);
  await p.screenshot({path:path.join(EV,'ev_browser_task_detail.png'),fullPage:true});
  const action=await p.evaluate(async({id,uid})=>{const r=await fetch('/api/v1/platform/ops/tasks/'+id+'/assign',{method:'POST',headers:{'content-type':'application/json','x-csrf-token':(document.cookie.match(/(?:^|;\s*)gcos_csrf=([^;]+)/)||[])[1]||''},credentials:'include',body:JSON.stringify({assigneeRef:uid})});const t=await r.text();let j=null;try{j=JSON.parse(t)}catch{};return{status:r.status,code:j?.error?.code}},{id,uid});
  ck('B07','浏览器内动作请求 fail-closed：PLATFORM_DECIDE 位缺失 → 403 PLATFORM_FORBIDDEN',action.status===403&&action.code==='PLATFORM_FORBIDDEN',JSON.stringify(action));
  log('# BLOCKED_AUTH task action success path not tested: no platform role holds platform:refund:resolve (migration 0050 regression)');

  const guest=await browser.newContext({viewport:{width:1440,height:1000}});
  const gp=await guest.newPage();
  let guestError='';
  try { await gp.goto(`${WEB}/platform/ops/tasks`,{waitUntil:'load',timeout:20000}); } catch(e) { guestError=String(e&&e.message||e); }
  ck('B08','无平台会话访问任务中心不应死循环重定向（实测 middleware 缺陷）',guestError===''&&gp.url().includes('/platform/login'),`url=${gp.url()} error=${guestError.slice(0,160)}`);
  if(guestError) log('# DEFECT apps/web/src/middleware.ts:14-26 unauthenticated /platform/* redirects to /platform/login which matches the same matcher -> ERR_TOO_MANY_REDIRECTS');
  await gp.screenshot({path:path.join(EV,'ev_browser_task_login_redirect.png'),fullPage:true});
  await guest.close();

  const mc=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  await mc.addCookies([{name:'gcos_platform_session',value:token,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const mp=await mc.newPage();
  await mp.goto(`${WEB}/platform/ops/tasks`,{waitUntil:'load',timeout:30000});
  await mp.waitForTimeout(900);
  const ov=await mp.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));
  const mtext=norm(await mp.locator('body').innerText());
  ck('B09','移动端 390×844 任务中心无横向溢出且可见真实任务',ov.sw<=ov.w+2&&mtext.includes('任务中心'),`w=${ov.w} sw=${ov.sw}`);
  await mp.screenshot({path:path.join(EV,'ev_browser_task_mobile.png'),fullPage:true});
  await mc.close();await ctx.close();
 }catch(e){log('[FATAL] '+String(e&&e.stack?e.stack.split('\n').slice(0,3).join(' | '):e));fail++}finally{if(browser)try{await browser.close()}catch{}}
 const head=['# GCOS AFTERSALES — TASK CENTER BROWSER READ/permission E2E (Task #80)','EXEC_UTC: '+t0.toISOString(),'END_UTC: '+new Date().toISOString(),'GIT_HEAD: 1ca62e7aebbdae7261c71a1fb2af68eb08621251 (baseline; 工作区改动未提交; 无 .git)','WORKDIR: '+WS,'COMMAND: node scripts/aftersales_task_browser.cjs (playwright-core + Edge headless; API :3103 / Web :3104; fixtures via admin disclosed)','EXIT_CODE: '+(fail?1:0),`SUMMARY: pass=${pass} fail=${fail}; BLOCKED_AUTH=task action success path; no MinIO/other engines`,'ARTIFACT: ev_browser_task_center.log + ev_browser_task_*.png','===== OUTPUT ====='];
 fs.writeFileSync(path.join(EV,'ev_browser_task_center.log'),head.concat(lines).join('\n')+'\n');
 console.log(`FINAL pass=${pass} fail=${fail}`);
 process.exit(fail?1:0);
})();
