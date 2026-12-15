/* eslint-disable */
// B08 定向复跑：middleware 登录入口豁免（不重跑其他 BLOCKED 项）
const fs=require('node:fs'),path=require('node:path'),{createRequire}=require('node:module'),{execFileSync}=require('node:child_process');
const WS='E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127';
const EV=path.join(WS,'docs/internal-readiness/aftersales-operations-tenant-security/evidence');
const API='http://127.0.0.1:3103/api/v1', WEB='http://127.0.0.1:3104';
const {chromium}=createRequire(path.join(WS,'package.json'))('playwright-core');
const ts=Date.now().toString(36), email=`b08rerun.${ts}@example.test`, password='B08Rerun!Str0ng2026';
const lines=[],t0=new Date();let pass=0,fail=0;
const log=s=>{lines.push(s);console.log(s)};
const ck=(id,t,c,d)=>{c?pass++:fail++;log(`[${c?'PASS':'FAIL'}] ${id} ${t}${d?' | '+d:''}`)};
async function api(method,route,body){const r=await fetch(API+route,{method,headers:{'content-type':'application/json',accept:'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const txt=await r.text();let j=null;try{j=JSON.parse(txt)}catch{};return{status:r.status,json:j,text:txt.slice(0,300),cookies:r.headers.getSetCookie?.()||[]}}
(async()=>{
 let browser=null;
 try{
  browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
  log(`# BROWSER Edge ${browser.version()} headless; WEB build=.next-79-login-fix BUILD_ID=9xzoYhYzrKRLDSsYX04LE`);
  const guest=await browser.newContext({viewport:{width:1440,height:1000}});
  const gp=await guest.newPage();
  let err1='';try{await gp.goto(`${WEB}/platform/login`,{waitUntil:'load',timeout:20000})}catch(e){err1=String(e.message||e)}
  const loginText=(await gp.locator('body').innerText().catch(()=>''));
  ck('R01','未登录 /platform/login 不自我重定向（HTTP 200，URL 保持 /platform/login）',err1===''&&gp.url().includes('/platform/login')&&loginText.length>20,`url=${gp.url()} err=${err1.slice(0,80)} len=${loginText.length}`);
  await gp.screenshot({path:path.join(EV,'ev_b08_rerun_login.png'),fullPage:true});
  let err2='';try{await gp.goto(`${WEB}/platform/ops/tasks`,{waitUntil:'load',timeout:20000})}catch(e){err2=String(e.message||e)}
  const u=new URL(gp.url());
  ck('R02','未登录 /platform/ops/tasks 跳 /platform/login?next=...（无死循环）',err2===''&&u.pathname==='/platform/login'&&decodeURIComponent(u.searchParams.get('next')||'')==='/platform/ops/tasks',`url=${gp.url()} err=${err2.slice(0,80)}`);
  await gp.screenshot({path:path.join(EV,'ev_b08_rerun_redirect.png'),fullPage:true});
  await guest.close();

  const reg=await api('POST','/auth/register',{email,password,merchantName:`B08 QA ${ts}`});
  const uid=reg.json?.data?.user_id;
  ck('R03','平台候选人注册 201',reg.status===201&&String(uid).length===26,`uid=${uid}`);
  execFileSync('docker',['exec','-e',`PGPASSWORD=${process.env.PG_ADMIN_PASS||''}`,'gcos-phaseE-remediation-pg16','psql','-U','migadmin','-d','gcos_chain_verify_003','-X','-v','ON_ERROR_STOP=1','-tA','-c',`insert into public.platform_role (user_id,role,display_name,created_by) values ('${uid}','PLATFORM_ADMIN','QA B08','${uid}') on conflict (user_id) do update set role=excluded.role,revoked_at=null`],{stdio:'pipe'});
  const login=await api('POST','/platform/auth/login',{email,password});
  const token=((login.cookies||[]).find(s=>s.startsWith('gcos_platform_session='))||'').split(';')[0].slice('gcos_platform_session='.length);
  ck('R04','平台登录成功（会话 cookie）',login.status<400&&token.length>0,`status=${login.status} token_len=${token.length}`);
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
  await ctx.addCookies([{name:'gcos_platform_session',value:token,domain:'127.0.0.1',path:'/',httpOnly:true,sameSite:'Lax'}]);
  const pp=await ctx.newPage();
  let err3='';try{await pp.goto(`${WEB}/platform/ops/tasks`,{waitUntil:'load',timeout:20000})}catch(e){err3=String(e.message||e)}
  await pp.waitForTimeout(1000);
  const body=(await pp.locator('body').innerText().catch(()=>'')).replace(/\u00a0/g,' ');
  ck('R05','已登录平台会话可进入任务中心并读取真实任务（无重定向）',err3===''&&pp.url().includes('/platform/ops/tasks')&&body.includes('任务中心')&&body.includes('0048 ops_task'),`url=${pp.url()} err=${err3.slice(0,80)} has_rows=${body.includes('QA overdue task')}`);
  await pp.screenshot({path:path.join(EV,'ev_b08_rerun_tasks.png'),fullPage:true});
  await ctx.close();
 }catch(e){log('[FATAL] '+String(e&&e.message||e));fail++}finally{if(browser)try{await browser.close()}catch{}}
 const head=['# B08 TARGETED RERUN — middleware login-entry exemption (Task #80)','EXEC_UTC: '+t0.toISOString(),'END_UTC: '+new Date().toISOString(),'GIT_HEAD: 1ca62e7aebbdae7261c71a1fb2af68eb08621251 (baseline; 工作区改动未提交; 无 .git)','WORKDIR: '+WS,'COMMAND: node scripts/aftersales_b08_rerun.cjs (Edge headless; Web .next-79-login-fix on :3104; API :3103 gcos_chain_verify_003)','EXIT_CODE: '+(fail?1:0),`SUMMARY: pass=${pass} fail=${fail}; historical B08 FAIL preserved as ev_browser_task_center_b08_fail_historical.log`,'ARTIFACT: ev_browser_b08_rerun.log + ev_b08_rerun_*.png','===== OUTPUT ====='];
 fs.writeFileSync(path.join(EV,'ev_browser_b08_rerun.log'),head.concat(lines).join('\n')+'\n');
 console.log('FINAL pass='+pass+' fail='+fail);
 process.exit(fail?1:0);
})();
