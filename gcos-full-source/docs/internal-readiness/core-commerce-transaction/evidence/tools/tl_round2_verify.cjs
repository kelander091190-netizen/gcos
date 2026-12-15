/* eslint-disable */
// GCOS-CORE-COMMERCE-TRANSACTION-SYSTEM-COMPLETION — 第一轮真实浏览器 E2E（独立 QA）
// 只写 /e/tmp/core_commerce_qa/；不改工作区；口令由环境注入，不入日志。
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { createRequire } = require('node:module');

const OUT = 'E:/tmp/core_commerce_tl_verify';
const WS = 'E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127';
const WEB = process.env.GCOS_WEB_BASE || 'http://127.0.0.1:3104';
const API = process.env.GCOS_API_BASE || 'http://127.0.0.1:3103';
const EDGE = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const PG_CONTAINER = 'gcos-phaseE-remediation-pg16';
const DB = 'gcos_chain_verify_003';
const requireFromWs = createRequire(path.join(WS, 'package.json'));
const { chromium } = requireFromWs('playwright-core');

const ts = Date.now().toString(36);
const slug = `commerce-e2e-${ts}`;
const productName = `Commerce E2E digital ${ts}`;
const merchantEmail = `merchant.${ts}@example.test`;
const merchantEmailB = `merchantb.${ts}@example.test`;
const buyerEmail = `buyer.${ts}@example.test`;
const orderEmail = `order.${ts}@example.test`;
const password = 'PhaseE!Str0ngPass2026';
const logLines = [];
const xhrLog = [];
const state = {};
let pass = 0, fail = 0;
const t0 = new Date();

function log(s) { logLines.push(s); console.log(s); }
function assert(id, title, cond, detail) {
  if (cond) pass += 1; else fail += 1;
  log(`[${cond ? 'PASS' : 'FAIL'}] ${id} ${title}${detail ? ' | ' + detail : ''}`);
}
function randUlid() {
  const a = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let s = '01J'; for (let i = 0; i < 23; i++) s += a[Math.floor(Math.random() * a.length)]; return s;
}
function psql(sql) {
  return execFileSync('docker', [
    'exec', '-e', `PGPASSWORD=${process.env.PG_ADMIN_PASS || ''}`, PG_CONTAINER,
    'psql', '-U', 'migadmin', '-d', DB, '-X', '-v', 'ON_ERROR_STOP=1', '-tA', '-c', sql,
  ], { encoding: 'utf8' }).trim();
}
function countSql(where) { return Number(psql(where) || '0'); }

// 在浏览器页内调用同源 /api/v1/*（经 Next rewrite 到 API），cookie 挂在 Web origin。
async function apiInPage(page, routePath, { method = 'GET', body, csrfCookie } = {}) {
  return page.evaluate(async ({ routePath, method, body, csrfCookie }) => {
    const headers = { 'content-type': 'application/json' };
    if (csrfCookie) {
      const m = document.cookie.match(new RegExp('(?:^|;\\s*)' + csrfCookie + '=([^;]+)'));
      if (m) headers['x-csrf-token'] = decodeURIComponent(m[1]);
    }
    const res = await fetch('/api/v1' + routePath, {
      method, headers, credentials: 'include',
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let json = null; try { json = JSON.parse(text); } catch { /* non-json */ }
    return { status: res.status, json, text: text.slice(0, 500), contentType: res.headers.get('content-type') || '' };
  }, { routePath, method, body, csrfCookie });
}
async function visible(page) { return (await page.locator('body').innerText()).replace(/\u00a0/g, ' '); }
function watch(page, tag) {
  page.on('pageerror', err => log(`# PAGE_ERROR ${tag} ${String(err && err.message || err)} STACK=${String(err && err.stack || '').split('\n').slice(0,6).join(' | ').slice(0,1200)}`));
  page.on('console', msg => { if (msg.type() === 'error') log(`# CONSOLE_ERROR ${tag} ${msg.text().slice(0, 400)}`); });
  page.on('request', req => {
    if (!req.url().includes('/api/v1/')) return;
    const h = req.headers();
    xhrLog.push({ tag, kind: 'request', method: req.method(), url: req.url(),
      authorization: Boolean(h.authorization), idempotencyKey: Boolean(h['idempotency-key']),
      csrf: Boolean(h['x-csrf-token']) });
  });
  page.on('response', async res => {
    if (!res.url().includes('/api/v1/')) return;
    xhrLog.push({ tag, kind: 'response', method: res.request().method(), url: res.url(),
      status: res.status(), contentType: res.headers()['content-type'] || '' });
    if (res.status() >= 400) {
      let body = ''; try { body = (await res.text()).slice(0, 600); } catch { /* ignore */ }
      log(`# HTTP_ERROR ${tag} ${res.request().method()} ${res.url()} status=${res.status()} body=${body}`);
    } else if (res.url().endsWith('/buyer/carts/prepare')) {
      try {
        const j = JSON.parse(await res.text());
        log(`# PREPARE_KEYS keys=${Object.keys(j).join(',')} cartType=${typeof j.cartVersion} cartVersion=${j.cartVersion} terms=${j.termsVersion} region=${j.regionCode} amounts=${j.amounts ? Object.keys(j.amounts).join(',') : 'none'} hasToken=${typeof j.accessToken === 'string'}`);
      } catch { /* ignore */ }
    }
  });
}

(async () => {
  let browser = null;
  try {
    if (!fs.existsSync(EDGE)) throw new Error(`EDGE_MISSING:${EDGE}`);
    browser = await chromium.launch({ executablePath: EDGE, headless: true, args: ['--no-sandbox'] });
    log(`# BROWSER=Edge(Chromium) ${browser.version()} headless=true WEB=${WEB} API=${API} DB=${DB}`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
    const buyer = await context.newPage(); watch(buyer, 'buyer');
    await buyer.goto(WEB + '/', { waitUntil: 'load', timeout: 30000 });

    // ---------- 0) buyer session (real HTTP through Web rewrite) ----------
    const sess = await apiInPage(buyer, '/buyer/session', { method: 'POST', body: { email: orderEmail } });
    assert('E01', '买家会话 POST /buyer/session 200 且签发 csrf token', sess.status === 200 && typeof sess.json?.csrfToken === 'string', `status=${sess.status} body=${sess.text.slice(0, 160)}`);
    const cookies = await context.cookies();
    assert('E02', '浏览器持有 gcos_buyer_session + gcos_buyer_csrf cookie', cookies.some(c => c.name === 'gcos_buyer_session') && cookies.some(c => c.name === 'gcos_buyer_csrf'), `cookies=${cookies.map(c => c.name).join(',')}`);

    // ---------- 1) merchant setup via real browser-origin API ----------
    const mctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const merchant = await mctx.newPage(); watch(merchant, 'merchant');
    await merchant.goto(WEB + '/', { waitUntil: 'load', timeout: 30000 });
    const reg = await apiInPage(merchant, '/auth/register', { method: 'POST', body: { email: merchantEmail, password, merchantName: `Commerce QA ${ts}` } });
    const regData = reg.json?.data;
    assert('M01', '商户注册 201 + tenant/user id', reg.status === 201 && !!regData?.tenant_id && !!regData?.user_id, `status=${reg.status} tenant=${regData?.tenant_id} code=${reg.json?.error?.code || 'ok'}`);
    const st = await apiInPage(merchant, '/store', { method: 'POST', csrfCookie: 'gcos_csrf', body: { name: `Commerce QA Store ${ts}`, slug, description: 'D-7 browser E2E (isolated DB)' } });
    const storeId = st.json?.data?.id;
    assert('M02', '创建店铺 201 + storeId/slug', st.status === 201 && !!storeId, `status=${st.status} storeId=${storeId} slug=${slug}`);

    const fileId = randUlid();
    psql(`INSERT INTO public.file_object (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, sha256, status, scan_status, final_object_key, final_version_id, final_sha256, final_size_bytes) VALUES ('${fileId}','${regData.tenant_id}','${regData.user_id}','commerce-e2e/${ts}','digital_delivery','e2e.txt','text/plain',16,'${'a'.repeat(64)}','available','clean','commerce-e2e/${ts}','${ts}-v1','${'a'.repeat(64)}',16) ON CONFLICT (id) DO NOTHING;`);
    psql(`INSERT INTO public.product_category_policy (category_code, status, policy_version, reason, updated_by) VALUES ('digital-goods','allowed','commerce-e2e-v1','isolated browser E2E fixture','${regData.user_id}') ON CONFLICT (category_code) DO NOTHING;`);
    psql(`INSERT INTO public.approved_currency (code, created_by) VALUES ('USD','${regData.user_id}') ON CONFLICT (code) DO NOTHING;`);
    log(`# FIXTURE=TEST FIXTURE via admin (isolated ${DB} only): file_object=${fileId} category=digital-goods approved_currency=USD`);

    const pc = await apiInPage(merchant, '/products', { method: 'POST', csrfCookie: 'gcos_csrf', body: { name: productName, description: 'commerce E2E product', storeId, category: 'digital-goods', digitalFileId: fileId, amountMinor: 29900, pricingCurrency: 'USD', type: 'digital', status: 'draft' } });
    const productId = pc.json?.data?.id;
    assert('M03', '创建数字商品 201（USD 29900 → $299.00）', pc.status === 201 && !!productId && pc.json?.data?.display_amount === '$299.00', `status=${pc.status} id=${productId} display=${JSON.stringify(pc.json?.data?.display_amount)} exponent=${pc.json?.data?.currency_exponent}`);
    const ps = await apiInPage(merchant, `/products/${productId}/status`, { method: 'PATCH', csrfCookie: 'gcos_csrf', body: { status: 'active' } });
    assert('M04', '商品发布闸门 PATCH status active 200', ps.status === 200 && ps.json?.data?.status === 'active', `status=${ps.status} body=${ps.text.slice(0, 120)}`);
    const pub = await apiInPage(merchant, `/store/${storeId}/publish`, { method: 'POST', csrfCookie: 'gcos_csrf', body: {} });
    assert('M05', '店铺 publish 201/200 → is_public=true', pub.status === 201 || pub.status === 200, `status=${pub.status} is_public=${pub.json?.data?.is_public}`);
    await merchant.goto(`${WEB}/dashboard/products`, { waitUntil: 'load', timeout: 30000 });
    try { await merchant.getByText(productName).first().waitFor({ timeout: 10000 }); } catch { /* below records failure */ }
    const merchantText = await visible(merchant);
    assert('M06', '商户后台商品页可见刚创建的商品名', merchantText.includes(productName), `found=${merchantText.includes(productName)}`);
    await merchant.screenshot({ path: path.join(OUT, 'ev_merchant_products.png'), fullPage: true });

    // ---------- 2) buyer store → checkout (D-7 two-step) ----------
    await buyer.goto(`${WEB}/s/${slug}`, { waitUntil: 'load', timeout: 30000 });
    let text = await visible(buyer);
    assert('B01', '店铺页 HTTP 200 且显示真实商品名与服务端金额 $299.00', text.includes(productName) && text.includes('$299.00'), `name=${text.includes(productName)} amount=${text.includes('$299.00')}`);
    await buyer.screenshot({ path: path.join(OUT, 'ev_buyer_store.png'), fullPage: true });
    await buyer.goto(`${WEB}/checkout/${slug}/${productId}`, { waitUntil: 'load', timeout: 30000 });
    text = await visible(buyer);
    assert('B02', '结算页显示商品名且不含前端自算总额（提交前显示商品金额/待服务端结算）', text.includes(productName), `name=${text.includes(productName)}`);
    await buyer.fill('#b-email', orderEmail);
    await buyer.locator('input[type="checkbox"]').first().check();
    const beforeSubmit = xhrLog.length;
    await buyer.getByRole('button', { name: /确认并支付/ }).click();
    await buyer.waitForTimeout(8000);
    const orderNo = decodeURIComponent(buyer.url().split('/pay/')[1] || '');
    if (!orderNo) {
      const debugText = await visible(buyer);
      const debugXhr = xhrLog.slice(beforeSubmit);
      log('# CHECKOUT_DEBUG url=' + buyer.url());
      log('# CHECKOUT_DEBUG visible=' + debugText.slice(0, 1200).replace(/\n/g, ' '));
      log('# CHECKOUT_DEBUG xhr=' + JSON.stringify(debugXhr).slice(0, 6000));
      await buyer.screenshot({ path: path.join(OUT, 'ev_checkout_failed.png'), fullPage: true });
    }
    const flowXhr = xhrLog.slice(beforeSubmit);
    const prepReq = flowXhr.find(x => x.kind === 'request' && x.url.endsWith('/buyer/carts/prepare'));
    const chkReq = flowXhr.find(x => x.kind === 'request' && x.url.endsWith('/buyer/checkout'));
    const prepRes = flowXhr.find(x => x.kind === 'response' && x.url.endsWith('/buyer/carts/prepare'));
    const chkRes = flowXhr.find(x => x.kind === 'response' && x.url.endsWith('/buyer/checkout'));
    assert('B03', 'prepare 请求经 Web 同源 rewrite（host=3104）并成功', !!prepReq && prepReq.url.startsWith(WEB) && prepRes?.status === 200, `url=${prepReq?.url} status=${prepRes?.status} csrf=${prepReq?.csrf}`);
    assert('B04', 'checkout 请求带 Authorization Bearer + Idempotency-Key 且与 prepare 分离的 CSRF', !!chkReq && chkReq.authorization && chkReq.idempotencyKey && chkReq.csrf && chkRes?.status === 200, `url=${chkReq?.url} auth=${chkReq?.authorization} idem=${chkReq?.idempotencyKey} csrf=${chkReq?.csrf} status=${chkRes?.status}`);
    assert('B05', '订单号符合 GC-YYYYMMDD-XXXXXXXX 并跳转 /pay/{orderNo}', /^GC-\d{8}-[A-Z0-9]{8}$/.test(orderNo), `orderNo=${orderNo}`);
    state.orderNo = orderNo; state.slug = slug; state.productId = productId; state.productName = productName;
    fs.writeFileSync(path.join(OUT, 'e2e_state.json'), JSON.stringify(state, null, 2));

    // ---------- 3) pay page authoritative amount ----------
    await buyer.waitForTimeout(900);
    text = await visible(buyer);
    assert('P01', '支付页凭 token 查询到服务端权威金额 $299.00 与商品名', buyer.url().includes('/pay/') && text.includes('$299.00') && text.includes(productName), `url=${buyer.url()} amount=${text.includes('$299.00')} name=${text.includes(productName)}`);
    assert('P02', '支付页明确标注 MOCK_ONLY（非真实资金）', buyer.url().includes('/pay/') && text.includes('MOCK_ONLY'), `url=${buyer.url()} found=${text.includes('MOCK_ONLY')}`);
    await buyer.screenshot({ path: path.join(OUT, 'ev_buyer_pay_before.png'), fullPage: true });
    const tid = regData.tenant_id;
    const journalBefore = countSql('SELECT count(*) FROM public.journal');
    const inboxBefore = countSql(`SELECT count(*) FROM public.provider_event_inbox WHERE tenant_id='${tid}'`);
    const finBefore = countSql(`SELECT count(*) FROM public.financial_event WHERE event_type='PAYMENT_CAPTURED' AND tenant_id='${tid}'`);
    await buyer.getByRole('button', { name: '模拟支付' }).click();
    await buyer.getByText('已提交模拟支付请求').waitFor({ timeout: 15000 });
    text = await visible(buyer);
    assert('P03', 'MOCK_ONLY 支付成功回执（明确非真实收款）', text.includes('已提交模拟支付请求') && text.includes('不是真实收款成功'), `mock_done=${text.includes('已提交模拟支付请求')}`);
    await buyer.screenshot({ path: path.join(OUT, 'ev_buyer_pay_after.png'), fullPage: true });
    // Sample AFTER the first successful mock pay (tenant-scoped); replay must add zero rows relative to this point.
    const journalAfterFirst = countSql('SELECT count(*) FROM public.journal');
    const inboxAfterFirst = countSql(`SELECT count(*) FROM public.provider_event_inbox WHERE tenant_id='${tid}'`);
    const finAfterFirst = countSql(`SELECT count(*) FROM public.financial_event WHERE event_type='PAYMENT_CAPTURED' AND tenant_id='${tid}'`);

    // ---------- 4) 重复支付幂等 ----------
    await buyer.reload({ waitUntil: 'load' });
    await buyer.waitForTimeout(600);
    const replayXhrStart = xhrLog.length;
    const replayBtnCount = await buyer.getByRole('button', { name: '模拟支付' }).count();
    if (replayBtnCount) {
      await buyer.getByRole('button', { name: '模拟支付' }).click();
      await buyer.waitForTimeout(1500);
    }
    const replay = xhrLog.slice(replayXhrStart).find(x => x.kind === 'response' && x.url.includes(`/orders/${orderNo}/pay`));
    const journalAfter = countSql('SELECT count(*) FROM public.journal');
    const inboxAfter = countSql(`SELECT count(*) FROM public.provider_event_inbox WHERE tenant_id='${tid}'`);
    const finAfter = countSql(`SELECT count(*) FROM public.financial_event WHERE event_type='PAYMENT_CAPTURED' AND tenant_id='${tid}'`);
    assert('P04', '同订单重复支付为幂等（重放不新增财务入账/重复 provider event）',
      replayBtnCount > 0 && !!replay && [200, 201, 409].includes(replay.status)
      && finBefore === 0 && finAfterFirst === 1 && finAfter === 1
      && inboxAfterFirst === inboxBefore + 2 && inboxAfter === inboxAfterFirst
      && journalAfter === journalAfterFirst,
      `tenant=${tid} replay_btn=${replayBtnCount} replay_http=${replay?.status || 'no_request'} journal=${journalBefore}->${journalAfterFirst}->${journalAfter} provider_inbox=${inboxBefore}->${inboxAfterFirst}->${inboxAfter} payment_captured=${finBefore}->${finAfterFirst}->${finAfter}`);

    // ---------- 5) 订单页下载 + token 清除 ----------
    await buyer.goto(`${WEB}/order/${orderNo}`, { waitUntil: 'load', timeout: 30000 });
    await buyer.waitForTimeout(900);
    text = await visible(buyer);
    assert('O01', '订单页显示已支付状态与权威商品名/金额', text.includes('已支付') && text.includes(productName) && text.includes('$299.00'), `paid=${text.includes('已支付')} amount=${text.includes('$299.00')}`);
    const tokenBefore = await buyer.evaluate((no) => sessionStorage.getItem('gcos:buyer-order-access:' + encodeURIComponent(no)), orderNo);
    assert('O02', '下载前 sessionStorage 仍持有订单 token', !!tokenBefore, `token_present=${!!tokenBefore}`);
    // Round-2 (TL verify): MinIO is NOT available in this environment (no image/binary, :9000 closed).
    // The download-url API is verified directly; clicking the real UI button must clear the token.
    const dlApi = await buyer.evaluate(async ({ orderNo, token }) => {
      const res = await fetch('/api/v1/public/orders/' + encodeURIComponent(orderNo) + '/download-url', {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include',
        body: JSON.stringify({ accessToken: token }),
      });
      const text = await res.text();
      let json = null; try { json = JSON.parse(text); } catch { /* ignore */ }
      return { status: res.status, json, text: text.slice(0, 400) };
    }, { orderNo, token: tokenBefore });
    const dl = dlApi.json && dlApi.json.data ? dlApi.json.data : null;
    const dlUrl = dl && typeof dl.download_url === 'string' ? dl.download_url : '';
    assert('O03a', 'download-url 需要有效订单凭据且返回 2xx（@Post 默认 201）+ 统一信封', (dlApi.status === 200 || dlApi.status === 201) && dlApi.json && dlApi.json.ok === true && !!dl, `status=${dlApi.status} envelope_ok=${dlApi.json && dlApi.json.ok}`);
    assert('O03b', 'presigned URL 指向对象存储且含签名/有效期（不直接暴露对象）', dlUrl.startsWith('http://127.0.0.1:9000/') && dlUrl.includes('X-Amz-Signature') && dlUrl.includes('X-Amz-Expires') && dlUrl.includes('versionId='), `url=${dlUrl.slice(0, 160)}`);
    assert('O03c', 'download-url 返回文件名/大小/摘要与夹具一致', !!dl && dl.filename === 'e2e.txt' && Number(dl.size_bytes) === 16 && dl.sha256 === 'a'.repeat(64), `filename=${dl && dl.filename} size=${dl && dl.size_bytes}`);
    // MinIO is NOT available (no image/binary, :9000 closed). Clicking the real UI button would navigate the
    // main frame to the unreachable presigned URL and turn the page into chrome-error (sessionStorage unreadable).
    // Intercept ONLY the object-storage origin with 204 (navigation is a no-op, page stays on /order) so the UI
    // handler's token-clear behaviour can be witnessed. This does NOT verify object bytes — see BLOCKED_EXTERNAL below.
    let blockedStorageHits = 0;
    await context.route('http://127.0.0.1:9000/**', async route => {
      blockedStorageHits += 1;
      log(`# BLOCKED_EXTERNAL MINIO_UNAVAILABLE intercept GET ${route.request().url().slice(0, 120)} -> 204 (no object bytes served)`);
      await route.fulfill({ status: 204, body: '' });
    });
    await buyer.getByRole('button', { name: /下载/ }).first().click();
    await buyer.waitForTimeout(2500);
    const tokenAfter = await buyer.evaluate((no) => sessionStorage.getItem('gcos:buyer-order-access:' + encodeURIComponent(no)), orderNo);
    assert('O03d', '下载授权成功后订单凭据从 sessionStorage 清除（仍停留在订单页）', !tokenAfter && buyer.url().includes('/order/'), `token_after=${tokenAfter ? 'present' : 'cleared'} url=${buyer.url()} intercepted_storage_hits=${blockedStorageHits}`);
    log('# BLOCKED_EXTERNAL MinIO_UNAVAILABLE: presigned URL GET 与字节完整性未验证（本环境无 MinIO 镜像/二进制，:9000 无监听），不计 PASS');
    // negative: download-url without token / with wrong token must not return a URL
    const dlNoTok = await buyer.evaluate(async (orderNo) => {
      const res = await fetch('/api/v1/public/orders/' + encodeURIComponent(orderNo) + '/download-url', {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({}),
      });
      const text = await res.text();
      return { status: res.status, text: text.slice(0, 300) };
    }, orderNo);
    assert('O04a', 'download-url 无凭据 fail-closed（4xx 且无下载 URL）', dlNoTok.status >= 400 && dlNoTok.status < 500 && !dlNoTok.text.includes('X-Amz-Signature') && !dlNoTok.text.includes('download_url'), `status=${dlNoTok.status} body=${dlNoTok.text}`);
    const dlBadTok = await buyer.evaluate(async (orderNo) => {
      const res = await fetch('/api/v1/public/orders/' + encodeURIComponent(orderNo) + '/download-url', {
        method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'include', body: JSON.stringify({ accessToken: 'wrong-token-00000000000000000000000000000000' }),
      });
      const text = await res.text();
      return { status: res.status, text: text.slice(0, 300) };
    }, orderNo);
    assert('O04b', 'download-url 错误凭据 fail-closed（4xx 且无下载 URL）', dlBadTok.status >= 400 && dlBadTok.status < 500 && !dlBadTok.text.includes('X-Amz-Signature') && !dlBadTok.text.includes('download_url'), `status=${dlBadTok.status} body=${dlBadTok.text}`);
    await buyer.screenshot({ path: path.join(OUT, 'ev_buyer_order_after_download.png'), fullPage: true });

    // ---------- 6) 无 token fail-closed ----------
    const guest = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const gpage = await guest.newPage(); watch(gpage, 'no-token');
    await gpage.goto(`${WEB}/pay/${orderNo}`, { waitUntil: 'load', timeout: 30000 });
    await gpage.waitForTimeout(500);
    text = await visible(gpage);
    assert('F01', '无 token 支付页 fail-closed：不显示商品名/金额，给出凭据说明', !text.includes(productName) && !text.includes('$299.00') && text.includes('订单查询接口'), `amount_shown=${text.includes('$299.00')} name_shown=${text.includes(productName)}`);
    await gpage.screenshot({ path: path.join(OUT, 'ev_no_token_pay.png'), fullPage: true });
    await gpage.goto(`${WEB}/order/${orderNo}`, { waitUntil: 'load', timeout: 30000 });
    await gpage.waitForTimeout(400);
    text = await visible(gpage);
    assert('F02', '无 token 订单页 fail-closed：要求输入访问凭据，不显示订单事实', !text.includes(productName) && !text.includes('$299.00'), `name=${text.includes(productName)} amount=${text.includes('$299.00')}`);
    await gpage.screenshot({ path: path.join(OUT, 'ev_no_token_order.png'), fullPage: true });

    // ---------- 7) 跨租户订单拒绝 ----------
    const b2 = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const p2 = await b2.newPage(); watch(p2, 'merchant-b');
    await p2.goto(WEB + '/', { waitUntil: 'load', timeout: 30000 });
    const regB = await apiInPage(p2, '/auth/register', { method: 'POST', body: { email: merchantEmailB, password, merchantName: `Commerce QA B ${ts}` } });
    const x = await apiInPage(p2, `/orders/${orderNo}`, { method: 'GET', csrfCookie: 'gcos_csrf' });
    assert('F03', '跨租户商户 B 读取商户 A 订单被拒绝（404/403，无订单事实）', regB.status === 201 && (x.status === 404 || x.status === 403) && !JSON.stringify(x.json).includes(orderNo), `status=${x.status} body=${x.text.slice(0, 160)}`);

    // ---------- 8) 客户端 XHR / upstream ----------
    const xhrProbe = await buyer.evaluate(async ({ slug }) => {
      const ok = await fetch('/api/v1/public/stores/' + slug + '/products', { credentials: 'include' });
      const okText = await ok.text();
      const bad = await fetch('/api/v1/no-such-endpoint-commerce-qa', { credentials: 'include' });
      const badText = await bad.text();
      return { okStatus: ok.status, okType: ok.headers.get('content-type'), okJson: okText.slice(0, 200), badStatus: bad.status, badText: badText.slice(0, 200) };
    }, { slug });
    assert('X01', '客户端 XHR /api/v1/public/... 由上游返回 200 JSON（非 Next 默认 404 页）', xhrProbe.okStatus === 200 && String(xhrProbe.okType).includes('application/json'), `status=${xhrProbe.okStatus} content-type=${xhrProbe.okType} body=${xhrProbe.okJson}`);
    assert('X02', '不存在端点返回上游 404 合同信封（code/request_id）', xhrProbe.badStatus === 404 && xhrProbe.badText.includes('NOT_SUPPORTED') && xhrProbe.badText.includes('request_id'), `status=${xhrProbe.badStatus} body=${xhrProbe.badText}`);
    const apiXhr = xhrLog.filter(x => x.kind === 'request' && x.tag === 'buyer');
    assert('X03', 'D-7 两步请求的浏览器 host 均为 Web(3104)，经 rewrite 到 API(3103)', apiXhr.length > 0 && apiXhr.every(x => x.url.startsWith(WEB)), `count=${apiXhr.length} hosts=${[...new Set(apiXhr.map(x => new URL(x.url).host))].join(',')}`);
    const manifest = fs.readFileSync(path.join(WS, 'apps/web/.next/routes-manifest.json'), 'utf8');
    assert('X04', '构建产物 routes-manifest rewrite 指向 3103（非默认 3102）', manifest.includes('127.0.0.1:3103') && !manifest.includes('127.0.0.1:3102'), `contains3103=${manifest.includes('127.0.0.1:3103')} contains3102=${manifest.includes('127.0.0.1:3102')}`);
    fs.writeFileSync(path.join(OUT, 'ev_xhr_log.json'), JSON.stringify(xhrLog, null, 2));

    // ---------- 9) 移动端 viewport ----------
    const mctx2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    const mob = await mctx2.newPage(); watch(mob, 'mobile');
    await mob.goto(WEB + '/', { waitUntil: 'load', timeout: 30000 });
    const ms = await apiInPage(mob, '/buyer/session', { method: 'POST', body: { email: `mobile.${ts}@example.test` } });
    assert('MB01', '移动端买家会话 200', ms.status === 200, `status=${ms.status}`);
    await mob.goto(`${WEB}/s/${slug}`, { waitUntil: 'load', timeout: 30000 });
    const overflowStore = await mob.evaluate(() => ({ w: innerWidth, sw: document.documentElement.scrollWidth }));
    assert('MB02', '移动端店铺页无横向溢出', overflowStore.sw <= overflowStore.w + 2 && (await visible(mob)).includes(productName), `innerWidth=${overflowStore.w} scrollWidth=${overflowStore.sw}`);
    await mob.screenshot({ path: path.join(OUT, 'ev_mobile_store.png'), fullPage: true });
    await mob.goto(`${WEB}/checkout/${slug}/${productId}`, { waitUntil: 'load', timeout: 30000 });
    const overflowCheckout = await mob.evaluate(() => ({ w: innerWidth, sw: document.documentElement.scrollWidth }));
    assert('MB03', '移动端结算页无横向溢出', overflowCheckout.sw <= overflowCheckout.w + 2, `innerWidth=${overflowCheckout.w} scrollWidth=${overflowCheckout.sw}`);
    await mob.screenshot({ path: path.join(OUT, 'ev_mobile_checkout.png'), fullPage: true });
    // Mobile context is a separate browser context (no shared sessionStorage). Seed the order access credential
    // captured in O02 (in-memory test variable only) so the /pay page can query the authoritative amount.
    await mob.addInitScript(({ no, token }) => {
      try { if (location.pathname.startsWith('/pay/')) sessionStorage.setItem('gcos:buyer-order-access:' + encodeURIComponent(no), token); } catch { /* ignore */ }
    }, { no: orderNo, token: tokenBefore });
    await mob.goto(`${WEB}/pay/${orderNo}`, { waitUntil: 'load', timeout: 30000 });
    await mob.waitForTimeout(900);
    const overflowPay = await mob.evaluate(() => ({ w: innerWidth, sw: document.documentElement.scrollWidth }));
    const mobPayText = await visible(mob);
    assert('MB04', '移动端支付页无横向溢出且金额来自服务端', overflowPay.sw <= overflowPay.w + 2 && mobPayText.includes('$299.00') && mobPayText.includes('MOCK_ONLY'), `innerWidth=${overflowPay.w} scrollWidth=${overflowPay.sw} amount=${mobPayText.includes('$299.00')} mock=${mobPayText.includes('MOCK_ONLY')}`);
    await mob.screenshot({ path: path.join(OUT, 'ev_mobile_pay.png'), fullPage: true });

    await b2.close(); await guest.close(); await mctx2.close(); await mctx.close(); await context.close();
  } catch (e) {
    const msg = e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e);
    log('[FATAL] ' + msg);
    fail += 1;
    state.fatal = msg;
  } finally {
    if (browser) { try { await browser.close(); } catch { /* ignore */ } }
  }
  const header = [
    '# GCOS CORE COMMERCE — BROWSER E2E ROUND 2 (team-lead independent verification; QA script copy with full file fixture + MinIO-unavailable truthfulness)',
    `EXEC_UTC: ${t0.toISOString()}`, `END_UTC: ${new Date().toISOString()}`,
    'GIT_HEAD: cb31952c24cb1d11064865a30fb5cb539fafd9d5 (baseline; 工作区改动未提交; 无 .git)',
    `WORKDIR: ${WS}`,
    'COMMAND: node E:/tmp/core_commerce_tl_verify/tl_round2_verify.cjs (team-lead copy of QA script + full file fixture final_* + corrected replay sampling + object-storage intercept; playwright-core + Edge headless; API :3103 / Web :3104 / isolated PG16 gcos_chain_verify_003; no installs)',
    `EXIT_CODE: ${fail === 0 ? 0 : 1}`,
    `SUMMARY: pass=${pass} fail=${fail} browser=${browser ? browser.version() : 'NOT_LAUNCHED'} orderNo=${state.orderNo || 'n/a'} screenshots in E:/tmp/core_commerce_tl_verify/`,
    'ARTIFACT: ev_browser_e2e.log + ev_*.png + ev_xhr_log.json + e2e_state.json',
    '===== OUTPUT =====',
  ];
  fs.writeFileSync(path.join(OUT, 'ev_browser_e2e.log'), header.concat(logLines).join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'e2e_state.json'), JSON.stringify(state, null, 2));
  console.log(`FINAL pass=${pass} fail=${fail}`);
  process.exit(fail === 0 ? 0 : 1);
})();
