"""Phase 27 isolated W3 browser-acceptance data seeding.

Fictional merchant/store/site only, in the isolated PG16 gcos_full_mig_verify_008.
Uses the real public auth/website API. No production, provider, funds or identity.
Outputs credentials to P27_SEED.json for the browser script.
"""
from __future__ import annotations

import http.cookiejar
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

API = 'http://127.0.0.1:3102/api/v1'
OUT = Path(__file__).resolve().parent
PASSWORD = 'Phase25Test!123'


def client():
    jar = http.cookiejar.CookieJar()
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


# build a requests-like session that keeps cookies across calls
def call(opener, method, path, body=None, headers=None):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    h = {'Accept': 'application/json', 'Origin': 'http://127.0.0.1:3102'}
    if data is not None:
        h['Content-Type'] = 'application/json'
    if headers:
        h.update(headers)
    req = urllib.request.Request(API + path, data=data, headers=h, method=method)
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
        parsed = raw[:800]
    return {'status': status, 'body': parsed}


def data_of(r):
    b = r.get('body')
    if isinstance(b, dict) and 'data' in b:
        return b['data']
    return b if isinstance(b, dict) else {}


def main():
    s = str(int(time.time()))
    email = f'p27-merchant-{s}@example.test'
    slug = f'p27-site-{s}'
    store_slug = f'p27-store-{s}'
    merchant, jar = client()
    out = {'email': email, 'password': PASSWORD, 'slug': slug, 'store_slug': store_slug}

    reg = call(merchant, 'POST', '/auth/register', {
        'email': email, 'password': PASSWORD, 'merchantName': 'P27 虚构商户'})
    out['register_status'] = reg['status']
    if reg['status'] not in (200, 201):
        # rate limited: auth/register is 10/hour per IP; reuse an existing fictional
        # account created earlier in this same phase if present.
        out['register_body'] = reg['body']
        (OUT / 'P27_SEED.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
        print(json.dumps(out, ensure_ascii=False))
        return

    login = call(merchant, 'POST', '/auth/login', {'email': email, 'password': PASSWORD})
    out['login_status'] = login['status']

    store = call(merchant, 'POST', '/store', {
        'name': 'P27 虚构品牌店', 'slug': store_slug, 'description': 'Phase27 isolated W3 browser acceptance',
        'isPublic': False})
    out['store_status'] = store['status']
    out['store_id'] = str(data_of(store).get('id') or '')

    site = call(merchant, 'POST', '/website', {
        'name': 'P27 品牌站', 'slug': slug, 'pageSlug': 'home', 'pageTitle': 'P27 首页'})
    out['website_status'] = site['status']
    site_id = str(data_of(site).get('id') or '')
    out['site_id'] = site_id

    pages = call(merchant, 'GET', f'/website/{site_id}/pages')
    plist = data_of(pages)
    page_list = plist if isinstance(plist, list) else plist.get('pages', [])
    page_id = str(page_list[0].get('id') or '') if page_list else ''
    out['page_id'] = page_id
    out['pages_status'] = pages['status']

    draft = call(merchant, 'PATCH', f'/website/pages/{page_id}/draft', {
        'blocks': [
            {'type': 'heading', 'props': {'text': '欢迎来到 P27 虚构站'}},
            {'type': 'text', 'props': {'text': 'Phase27 隔离 W3 编辑器验收内容。'}},
        ]})
    out['draft_status'] = draft['status']

    pub = call(merchant, 'POST', f'/website/{site_id}/publish', {'note': 'Phase27 isolated publish'})
    out['publish_status'] = pub['status']

    (OUT / 'P27_SEED.json').write_text(json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8')
    print(json.dumps(out, ensure_ascii=False))


if __name__ == '__main__':
    main()
