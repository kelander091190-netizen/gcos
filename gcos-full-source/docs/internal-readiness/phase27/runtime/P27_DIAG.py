"""Diagnose why the browser session sees an empty website list."""
import http.cookiejar
import json
import urllib.error
import urllib.request
from pathlib import Path

API = 'http://127.0.0.1:3102/api/v1'
seed = json.loads((Path(__file__).resolve().parent / 'P27_SEED.json').read_text())

jar = http.cookiejar.CookieJar()
op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))

def call(method, path, body=None):
    data = json.dumps(body).encode() if body is not None else None
    h = {'Accept': 'application/json', 'Origin': 'http://127.0.0.1:3102'}
    if data is not None:
        h['Content-Type'] = 'application/json'
    req = urllib.request.Request(API + path, data=data, headers=h, method=method)
    try:
        with op.open(req, timeout=20) as r:
            return r.status, r.read().decode('utf-8', 'replace')[:1500]
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode('utf-8', 'replace')[:1500]
    except Exception as e:
        return 0, f'{type(e).__name__}: {e}'

print('LOGIN:', *call('POST', '/auth/login', {'email': seed['email'], 'password': seed['password']}))
print('COOKIES:', [(c.name, c.value[:12]) for c in jar])
print('ME:', *call('GET', '/auth/me'))
print('WEBSITE LIST:', *call('GET', '/website'))
print('SEED site_id:', seed.get('site_id'), 'page_id:', seed.get('page_id'))
print('PAGE DETAIL:', *call('GET', f"/website/pages/{seed['page_id']}"))
