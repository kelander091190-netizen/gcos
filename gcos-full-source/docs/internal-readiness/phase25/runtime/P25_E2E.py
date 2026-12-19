"""Phase 25 isolated merchant commerce loop evidence collector.

All accounts, stores, products, files and orders are FICTIONAL and live only in
the isolated PG16 instance gcos_full_mig_verify_008 (port 55433).
The file_object rows are explicitly labelled SQL fixtures: this environment has
no MinIO/ClamAV, so real upload/scan is NOT claimed by this script.
"""
from __future__ import annotations

import http.cookiejar
import json
import random
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

API = 'http://127.0.0.1:3102/api/v1'
WEB = 'http://127.0.0.1:3000'
OUT = Path(__file__).resolve().parent
ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'


def ulid() -> str:
    ts = int(time.time() * 1000)
    s = ''
    for _ in range(10):
        s = ALPHABET[ts % 32] + s
        ts //= 32
    for _ in range(16):
        s += ALPHABET[random.randrange(32)]
    return s


def psql(sql: str) -> str:
    proc = subprocess.run(
        ['docker', 'exec', '-i', 'gcos-migverify-pg16', 'psql', '-U', 'migadmin',
         '-d', 'gcos_full_mig_verify_008', '-v', 'ON_ERROR_STOP=1', '-qAt', '-f', '-'],
        input=sql.encode('utf-8'), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
    )
    if proc.returncode != 0:
        raise RuntimeError(proc.stderr.decode('utf-8', 'replace')[:500])
    return proc.stdout.decode('utf-8', 'replace').strip()


def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def csrf(jar) -> str:
    for c in jar:
        if c.name == 'gcos_buyer_csrf':
            return c.value
    return ''


def call(opener, method: str, path: str, body=None, headers=None, base=API):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    # API is called directly (not through the Next rewrite), so Origin must
    # match the API Host for BuyerCsrfGuard's same-origin check.
    h = {'Accept': 'application/json', 'Origin': 'http://127.0.0.1:3102'}
    if data is not None:
        h['Content-Type'] = 'application/json'
    if headers:
        h.update(headers)
    req = urllib.request.Request(base + path, data=data, headers=h, method=method)
    try:
        with opener.open(req, timeout=30) as r:
            status, raw = r.status, r.read().decode('utf-8', 'replace')
    except urllib.error.HTTPError as e:
        status, raw = e.code, e.read().decode('utf-8', 'replace')
    except Exception as e:  # noqa: BLE001
        status, raw = 0, f'{type(e).__name__}: {e}'
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = raw[:1500]
    return {'status': status, 'body': parsed}


def data_of(result):
    body = result.get('body')
    if isinstance(body, dict) and 'data' in body:
        return body['data']
    return body if isinstance(body, dict) else {}


def main() -> None:
    results: dict[str, object] = {}
    suffix = str(int(time.time()))
    m_email = f'p25-merchant-{suffix}@example.test'
    m2_email = f'p25-other-{suffix}@example.test'
    buyer_email = f'p25-buyer-{suffix}@example.test'
    store_slug = f'p25-store-{suffix}'
    site_slug = f'p25-site-{suffix}'

    merchant, mjar = client()
    other, _ = client()
    buyer, bjar = client()
    anonymous, _ = client()

    results['01_merchant_register'] = call(merchant, 'POST', '/auth/register', {
        'email': m_email, 'password': 'Phase25Test!123', 'merchantName': 'P25 虚构商户',
    })
    mid = data_of(results['01_merchant_register'])
    tenant_id, user_id = str(mid.get('tenant_id') or ''), str(mid.get('user_id') or '')
    if results['01_merchant_register']['status'] not in (200, 201):
        # auth-register is limited to 10/hour per IP. Isolated-DB fixture + real login API.
        uid, tid = ulid(), ulid()
        hashed = subprocess.run(
            ['node', '-e', "require('./apps/api/dist/auth/crypto.js').hashPassword(process.argv[1]).then(h=>process.stdout.write(h))",
             'Phase25Test!123'],
            cwd=str(Path(__file__).resolve().parents[4]),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True,
        ).stdout.decode().strip()
        psql(f"""
          INSERT INTO public.app_user (id,email,password_hash,created_at,failed_login_attempts)
          VALUES ('{uid}','{m_email}','{hashed}',now(),0);
          INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
          VALUES ('{tid}','{uid}','P25 虚构商户','active',now());
          INSERT INTO public.membership (tenant_id,user_id,role,created_at)
          VALUES ('{tid}','{uid}','MERCHANT_OWNER',now());
          INSERT INTO public.merchant_profile (tenant_id,display_name,created_at,updated_at)
          VALUES ('{tid}','P25 虚构商户',now(),now());
        """)
        results['01b_merchant_fixture_mode'] = {'status': 200, 'body': 'ISOLATED_DB_FIXTURE_LOGIN'}
        results['01_merchant_register'] = call(merchant, 'POST', '/auth/login',
            {'email': m_email, 'password': 'Phase25Test!123'})
        mid = data_of(results['01_merchant_register'])
        tenant_id, user_id = str(mid.get('tenant_id') or ''), str(mid.get('user_id') or '')

    results['02_other_merchant_register'] = call(other, 'POST', '/auth/register', {
        'email': m2_email, 'password': 'Phase25Test!123', 'merchantName': 'P25 另一商户',
    })
    if results['02_other_merchant_register']['status'] not in (200, 201):
        # auth-register is limited to 10/hour per IP. Create a fictional
        # cross-tenant fixture directly in the ISOLATED DB, then log in via
        # the real API. This is fixture setup, never a production operation.
        uid, tid = ulid(), ulid()
        hashed = subprocess.run(
            ['node', '-e', "require('./apps/api/dist/auth/crypto.js').hashPassword(process.argv[1]).then(h=>process.stdout.write(h))",
             'Phase25Test!123'],
            cwd=str(Path(__file__).resolve().parents[4]),
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=True,
        ).stdout.decode().strip()
        psql(f"""
          INSERT INTO public.app_user (id,email,password_hash,created_at,failed_login_attempts)
          VALUES ('{uid}','{m2_email}','{hashed}',now(),0);
          INSERT INTO public.tenant (id,owner_user_id,name,status,created_at)
          VALUES ('{ulid()}','{uid}','P25 另一商户','active',now());
        """)
        row = psql(f"SELECT id FROM public.tenant WHERE owner_user_id='{uid}'").splitlines()[0]
        psql(f"""
          INSERT INTO public.membership (tenant_id,user_id,role,created_at)
          VALUES ('{row}','{uid}','MERCHANT_OWNER',now());
          INSERT INTO public.merchant_profile (tenant_id,display_name,created_at,updated_at)
          VALUES ('{row}','P25 另一商户',now(),now());
        """)
        results['02b_other_merchant_fixture_login'] = call(other, 'POST', '/auth/login',
            {'email': m2_email, 'password': 'Phase25Test!123'})
    results['03_buyer_session'] = call(buyer, 'POST', '/buyer/session', {'email': buyer_email})
    bcsrf = csrf(bjar)

    results['04_store_create'] = call(merchant, 'POST', '/store', {
        'name': 'P25 虚构品牌店', 'slug': store_slug, 'description': 'Phase25 isolated loop',
        'isPublic': False,
    })
    store = data_of(results['04_store_create'])
    store_id = str(store.get('id') or '')

    # Explicit SQL fixture: no MinIO/ClamAV in this environment.
    cover_id, digital_id = ulid(), ulid()
    psql(f"""
      INSERT INTO public.file_object
        (id,tenant_id,owner_user_id,object_key,purpose,filename,content_type,size_bytes,
         sha256,status,scan_status,created_at,updated_at,upload_attempt,
         final_object_key,final_version_id,final_sha256,final_size_bytes,
         scan_engine_version,scan_signature_version,scanned_at)
      VALUES
        ('{cover_id}','{tenant_id}','{user_id}','fixture/p25/{cover_id}','product_cover',
         'cover.txt','text/plain',128,repeat('a',64),'available','clean',now(),now(),1,
         'fixture/p25/{cover_id}','v1',repeat('a',64),128,'fixture','fixture',now()),
        ('{digital_id}','{tenant_id}','{user_id}','fixture/p25/{digital_id}','digital_delivery',
         'digital.txt','text/plain',256,repeat('b',64),'available','clean',now(),now(),1,
         'fixture/p25/{digital_id}','v1',repeat('b',64),256,'fixture','fixture',now())
    """)
    # Category admission policy is platform-managed and the isolated DB has no
    # seeded rows. Insert one explicit fixture row (NOT a migration, NOT production).
    psql(f"""
      INSERT INTO public.product_category_policy
        (category_code,status,policy_version,reason,updated_by,updated_at)
      VALUES ('digital','allowed','P25-FIXTURE-1','Phase25 isolated fixture',
              '{ulid()}',now())
      ON CONFLICT (category_code) DO NOTHING
    """)
    results['05_file_fixture'] = {'status': 200, 'body': {
        'note': 'SQL fixtures in isolated DB only; MINIO_CLAMAV_UPLOAD: NOT_PERFORMED',
        'cover_file_id': cover_id, 'digital_file_id': digital_id,
        'category_policy': 'digital=allowed (P25-FIXTURE-1)',
    }}

    results['06_product_create'] = call(merchant, 'POST', '/products', {
        'name': 'P25 数字商品', 'description': 'isolated digital product',
        'storeId': store_id, 'coverFileId': cover_id, 'digitalFileId': digital_id,
        'category': 'digital',
        'amountMinor': 1999, 'pricingCurrency': 'USD', 'type': 'digital', 'status': 'active',
    })
    product = data_of(results['06_product_create'])
    product_id = str(product.get('id') or '')

    results['07_website_create'] = call(merchant, 'POST', '/website', {
        'name': 'P25 品牌站', 'slug': site_slug, 'pageSlug': 'home', 'pageTitle': 'P25 首页',
    })
    site = data_of(results['07_website_create'])
    site_id = str(site.get('id') or '')
    results['08_website_pages'] = call(merchant, 'GET', f'/website/{site_id}/pages')
    pages = data_of(results['08_website_pages'])
    page_list = pages if isinstance(pages, list) else pages.get('pages', [])
    page_id = str(page_list[0].get('id') or '') if page_list else ''
    results['09_draft_save'] = call(merchant, 'PATCH', f'/website/pages/{page_id}/draft', {
        'blocks': [{'type': 'text', 'props': {'text': 'P25 已发布内容'}}],
    })
    results['10_website_publish'] = call(merchant, 'POST', f'/website/{site_id}/publish',
                                        {'note': 'Phase25 isolated publish'})
    results['11_public_w3_page'] = call(anonymous, 'GET', f'/w/{site_slug}', base=WEB)
    results['12_store_publish'] = call(merchant, 'POST', f'/store/{store_id}/publish', {})
    results['13_public_store'] = call(anonymous, 'GET', f'/public/stores/{store_slug}')
    results['14_public_products'] = call(anonymous, 'GET', f'/public/stores/{store_slug}/products')
    results['15_public_product_detail'] = call(
        anonymous, 'GET', f'/public/stores/{store_slug}/products/{product_id}')

    # B-05: server-persisted cart + cross-session recovery (no local storage).
    results['15a_cart_prepare'] = call(buyer, 'POST', '/buyer/carts/prepare', {
        'storeSlug': store_slug, 'productId': product_id, 'buyerEmail': buyer_email,
        'idempotencyKey': f'p25-cart-{suffix}', 'regionCode': 'US',
    }, {'x-csrf-token': bcsrf})
    cart_id = str(data_of(results['15a_cart_prepare']).get('cartId') or '')
    results['15b_cart_recover'] = call(buyer, 'GET', '/buyer/carts/recover')
    second_buyer, sjar = client()
    call(second_buyer, 'POST', '/buyer/session', {'email': buyer_email})
    results['15c_second_session_recover'] = call(second_buyer, 'GET', '/buyer/carts/recover')
    results['15d_cross_session_claim'] = call(second_buyer, 'POST',
        f'/buyer/carts/recover/{cart_id}/claim', {}, {'x-csrf-token': csrf(sjar)})

    results['16_buyer_order_create'] = call(buyer, 'POST', '/buyer/orders', {
        'storeSlug': store_slug, 'productId': product_id, 'buyerEmail': buyer_email,
    }, {'x-csrf-token': bcsrf})
    order = data_of(results['16_buyer_order_create'])
    order_no = str(order.get('order_no') or '')
    access_token = str(order.get('access_token') or '')
    results['17_mock_pay'] = call(anonymous, 'POST', f'/public/orders/{order_no}/pay',
                                  {'accessToken': access_token})
    results['18_order_query'] = call(anonymous, 'POST', f'/public/orders/{order_no}/query',
                                     {'accessToken': access_token})
    results['19_buyer_orders'] = call(buyer, 'GET', '/buyer/orders')
    results['20_buyer_fulfillment'] = call(buyer, 'GET', f'/buyer/orders/{order_no}/fulfillment')
    results['21_download_url'] = call(anonymous, 'POST', f'/public/orders/{order_no}/download-url',
                                      {'accessToken': access_token})
    dl = data_of(results['21_download_url'])
    results['21b_download_shape'] = {'status': 200, 'body': {
        'has_signed_url': bool(dl.get('download_url')),
        'exposes_internal_key': 'fixture/p25/' in str(dl.get('download_url', '')),
        'sha256_present': bool(dl.get('sha256')),
    }}
    results['22_merchant_orders'] = call(merchant, 'GET', '/orders')
    results['23_merchant_order_detail'] = call(merchant, 'GET', f'/orders/{order_no}')

    results['24_cross_tenant_order'] = call(other, 'GET', f'/orders/{order_no}')
    results['25_cross_tenant_product'] = call(other, 'PATCH', f'/products/{product_id}',
                                              {'name': 'hijack'})
    results['26_wrong_token_download'] = call(anonymous, 'POST',
                                              f'/public/orders/{order_no}/download-url',
                                              {'accessToken': 'invalid-token'})
    # An unpaid order must not yield a download URL. Use a second, unpaid order
    # so this is a genuine negative case rather than a replay of the paid one.
    unpaid = call(anonymous, 'POST', '/public/orders', {
        'storeSlug': store_slug, 'productId': product_id, 'buyerEmail': buyer_email,
    })
    results['27a_unpaid_order_create'] = unpaid
    u = data_of(unpaid)
    results['27b_unpaid_not_entitled'] = call(anonymous, 'POST',
        f"/public/orders/{u.get('order_no', '')}/download-url",
        {'accessToken': u.get('access_token', '')})
    results['27c_mock_pay_replay'] = call(anonymous, 'POST',
        f'/public/orders/{order_no}/pay', {'accessToken': access_token})

    results['28_buyer_refund_by_orderno'] = call(buyer, 'POST',
        f'/buyer/orders/{order_no}/refund-requests',
        {'reason': 'P25 isolated refund check', 'amount': {'amount_minor': 1999, 'currency': 'USD'}},
        {'x-csrf-token': bcsrf, 'Idempotency-Key': f'p25-refund-{suffix}'})
    other_buyer, objar = client()
    call(other_buyer, 'POST', '/buyer/session', {'email': f'p25-otherbuyer-{suffix}@example.test'})
    results['29_cross_buyer_refund'] = call(other_buyer, 'POST',
        f'/buyer/orders/{order_no}/refund-requests',
        {'reason': 'P25 cross buyer', 'amount': {'amount_minor': 1999, 'currency': 'USD'}},
        {'x-csrf-token': csrf(objar), 'Idempotency-Key': f'p25-refund-cross-{suffix}'})

    results['30_product_unlist'] = call(merchant, 'PATCH', f'/products/{product_id}/status',
                                        {'status': 'draft'})
    results['31_public_detail_after_unlist'] = call(
        anonymous, 'GET', f'/public/stores/{store_slug}/products/{product_id}')

    (OUT / 'P25_E2E_RESULTS.json').write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8')
    summary = {k: v.get('status') for k, v in results.items() if isinstance(v, dict)}
    (OUT / 'P25_E2E_SUMMARY.json').write_text(
        json.dumps({'summary': summary, 'orderNo': order_no, 'storeSlug': store_slug,
                    'siteSlug': site_slug, 'productId': product_id,
                    'tenantId': tenant_id}, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(summary, ensure_ascii=False))


if __name__ == '__main__':
    main()
