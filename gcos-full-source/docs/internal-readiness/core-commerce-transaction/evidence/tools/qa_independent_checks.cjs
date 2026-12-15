/* eslint-disable */
// 独立补充探针（不依赖下单成功）：XHR upstream、无 token fail-closed、移动端 viewport
const fs=require('node:fs'), path=require('node:path'), {createRequire}=require('node:module');
const WS='E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127';
const OUT='E:/tmp/core_commerce_qa';
const WEB='http://127.0.0.1:3104';
const {chromium}=createRequire(path.join(WS,'package.json'))('playwright-core');
const st=JSON.parse(fs.readFileSync(path.join(OUT,'e2e_state.json'),'utf8'));
const lines=[]; let pass=0, fail=0;
const norm=s=>String(s||'').replace(/\u00a0/g,' ');
function log(s){lines.push(s);console.log(s)}
function ck(id,t,c,d){c?pass++:fail++;log(`[${c?'PASS':'FAIL'}] ${id} ${t}${d?' | '+d:''}`)}
(async()=>{
 let browser=null;
 try{
  browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-sandbox']});
  log(`# BROWSER Edge ${browser.version()} headless`);
  const ctx=await browser.newContext({viewport:{width:1440,height:1000}});
  const p=await ctx.newPage();
  const reqs=[];
  p.on('request',r=>{if(r.url().includes('/api/v1/'))reqs.push({m:r.method(),u:r.url()})});
  p.on('response',r=>{if(r.url().includes('/api/v1/'))reqs.push({m:r.request().method(),u:r.url(),s:r.status(),ct:r.headers()['content-type']||''})});
  await p.goto(WEB+'/',{waitUntil:'load',timeout:30000});
  const probe=await p.evaluate(async(slug)=>{
    const ok=await fetch('/api/v1/public/stores/'+slug+'/products',{credentials:'include'});
    const okText=await ok.text();
    const bad=await fetch('/api/v1/no-such-endpoint-commerce-qa',{credentials:'include'});
    const badText=await bad.text();
    return {okStatus:ok.status,okType:ok.headers.get('content-type'),okLen:okText.length,badStatus:bad.status,badText:badText.slice(0,240)};
  },st.slug);
  ck('X01','客户端同源 XHR /api/v1/public/... 返回上游 200 JSON',probe.okStatus===200&&String(probe.okType).includes('application/json'),`status=${probe.okStatus} type=${probe.okType} len=${probe.okLen}`);
  ck('X02','不存在端点返回上游 404 信封（NOT_SUPPORTED + request_id）',probe.badStatus===404&&probe.badText.includes('NOT_SUPPORTED')&&probe.badText.includes('request_id'),`status=${probe.badStatus} body=${probe.badText}`);
  const hosts=[...new Set(reqs.filter(x=>x.u).map(x=>new URL(x.u).host))];
  ck('X03','所有 /api/v1/* 请求 host=Web(3104)，由 rewrite 转发（非直连 3103）',hosts.length>0&&hosts.every(h=>h==='127.0.0.1:3104'),`hosts=${hosts.join(',')} count=${reqs.length}`);
  const manifest=fs.readFileSync(path.join(WS,'apps/web/.next/routes-manifest.json'),'utf8');
  ck('X04','routes-manifest rewrite 目标含 3103 且不含默认 3102',manifest.includes('127.0.0.1:3103')&&!manifest.includes('127.0.0.1:3102'),`3103=${manifest.includes('127.0.0.1:3103')} 3102=${manifest.includes('127.0.0.1:3102')}`);
  fs.writeFileSync(path.join(OUT,'ev_xhr_probe.json'),JSON.stringify(reqs,null,2));

  // 无 token fail-closed（订单号不存在也没有凭据，均应中性态）
  const fake='GC-20261216-ZZZZZZZZ';
  await p.goto(`${WEB}/pay/${fake}`,{waitUntil:'load',timeout:30000}); await p.waitForTimeout(400);
  let t=norm(await p.locator('body').innerText());
  ck('F01','无 token 支付页不显示商品/金额，展示凭据说明',!t.includes('$299.00')&&t.includes('订单查询接口'),`amount=${t.includes('$299.00')}`);
  await p.screenshot({path:path.join(OUT,'ev_independent_no_token_pay.png'),fullPage:true});
  await p.goto(`${WEB}/order/${fake}`,{waitUntil:'load',timeout:30000}); await p.waitForTimeout(400);
  t=norm(await p.locator('body').innerText());
  ck('F02','无 token 订单页要求输入凭据，不显示订单事实',!t.includes('$299.00')&&(t.includes('访问令牌')||t.includes('access_token')||t.includes('凭据')),`amount=${t.includes('$299.00')}`);
  await p.screenshot({path:path.join(OUT,'ev_independent_no_token_order.png'),fullPage:true});

  // 移动端 viewport（店铺页 + 结算页）
  const mc=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const m=await mc.newPage();
  await m.goto(WEB+'/',{waitUntil:'load',timeout:30000});
  const ses=await m.evaluate(async()=>{const r=await fetch('/api/v1/buyer/session',{method:'POST',headers:{'content-type':'application/json'},credentials:'include',body:JSON.stringify({email:'mobile-probe@example.test'})});return r.status});
  ck('MB00','移动端买家会话 200',ses===200,`status=${ses}`);
  await m.goto(`${WEB}/s/${st.slug}`,{waitUntil:'load',timeout:30000});
  let ov=await m.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));
  ck('MB01','移动端店铺页无横向溢出',ov.sw<=ov.w+2,`w=${ov.w} sw=${ov.sw}`);
  await m.screenshot({path:path.join(OUT,'ev_independent_mobile_store.png'),fullPage:true});
  await m.goto(`${WEB}/checkout/${st.slug}/${st.productId}`,{waitUntil:'load',timeout:30000});
  ov=await m.evaluate(()=>({w:innerWidth,sw:document.documentElement.scrollWidth}));
  ck('MB02','移动端结算页无横向溢出',ov.sw<=ov.w+2,`w=${ov.w} sw=${ov.sw}`);
  await m.screenshot({path:path.join(OUT,'ev_independent_mobile_checkout.png'),fullPage:true});
  await mc.close();await ctx.close();
 }catch(e){log('[FATAL] '+String(e&&e.message||e));fail++}finally{if(browser)try{await browser.close()}catch{}}
 const head=['# INDEPENDENT CHECKS (XHR / NO-TOKEN / MOBILE)','EXEC_UTC: '+new Date().toISOString(),'GIT_HEAD: cb31952c24cb1d11064865a30fb5cb539fafd9d5 (baseline; 工作区改动未提交; 无 .git)','WORKDIR: '+WS,'COMMAND: node /e/tmp/core_commerce_qa/independent_checks.cjs','EXIT_CODE: '+(fail?1:0),`SUMMARY: pass=${pass} fail=${fail}`,'ARTIFACT: ev_independent_checks.log + ev_independent_*.png + ev_xhr_probe.json','===== OUTPUT ====='];
 fs.writeFileSync(path.join(OUT,'ev_independent_checks.log'),head.concat(lines).join('\n')+'\n');
 console.log(`FINAL pass=${pass} fail=${fail}`);
 process.exit(fail?1:0);
})();
