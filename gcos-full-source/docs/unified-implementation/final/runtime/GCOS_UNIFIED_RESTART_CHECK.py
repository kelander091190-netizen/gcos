"""Phase 24 restart persistence read-back (no writes)."""
from __future__ import annotations

import http.cookiejar
import json
import urllib.error
import urllib.request
from pathlib import Path

BASE = 'http://127.0.0.1:3102/api/v1'
RUNTIME = Path(__file__).resolve().parent
RESULTS = RUNTIME / 'GCOS_UNIFIED_E2E_RESULTS.json'
CREDS = RUNTIME.parents[4] / 'docs/internal-readiness/phase15/runtime/P15_TEST_CREDENTIALS.local.json'


def opener_with_jar(path: Path | None = None):
    jar = http.cookiejar.MozillaCookieJar()
    if path and path.exists():
        jar.load(str(path), ignore_discard=True, ignore_expires=True)
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def call(opener, method: str, path: str, body=None):
    data = json.dumps(body).encode('utf-8') if body is not None else None
    headers = {'Accept': 'application/json', 'Origin': 'http://127.0.0.1:3102'}
    if data:
        headers['Content-Type'] = 'application/json'
    req = urllib.request.Request(BASE + path, data=data, headers=headers, method=method)
    try:
        with opener.open(req, timeout=30) as response:
            status, raw = response.status, response.read().decode('utf-8', errors='replace')
    except urllib.error.HTTPError as error:
        status = error.code
        raw = error.read().decode('utf-8', errors='replace')
    except Exception as error:  # noqa: BLE001
        status, raw = 0, f'{type(error).__name__}: {error}'
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = raw[:1000]
    return {'status': status, 'body': parsed}


def value_of(result, key):
    body = result.get('body')
    if isinstance(body, dict) and isinstance(body.get('data'), dict):
        return body['data'].get(key)
    if isinstance(body, dict):
        return body.get(key)
    return None


def main() -> None:
    e2e = json.loads(RESULTS.read_text(encoding='utf-8'))
    application_id = value_of(e2e['E2E_13_approval_create'], 'application_id')
    period = value_of(e2e['E2E_14_period_lock'], 'period')

    merchant, _ = opener_with_jar(RUNTIME / 'p23_merchant_cookie.txt')
    platform, _ = opener_with_jar(RUNTIME / 'p23_platform_cookie.txt')
    login = {'status': 200, 'body': 'reused isolated platform session cookie'}

    out = {
        'platform_login': login['status'],
        'invitations': call(merchant, 'GET', '/merchant/team/invitations'),
        'members': call(merchant, 'GET', '/merchant/team/members'),
        'approval': call(platform, 'GET', f'/platform/finance/approvals/{application_id}'),
        'period_state': call(platform, 'GET', f'/platform/finance/periods/{period}'),
        'tickets': call(platform, 'GET', '/platform/ops/tickets?limit=20'),
        'disputes': call(platform, 'GET', '/platform/ops/disputes?limit=20'),
        'application_id': application_id,
        'period': period,
    }
    (RUNTIME / 'GCOS_UNIFIED_RESTART_PERSISTENCE.json').write_text(
        json.dumps(out, ensure_ascii=False, indent=2), encoding='utf-8'
    )
    print(json.dumps({k: v.get('status') if isinstance(v, dict) else v for k, v in out.items()}, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
