"""Phase 24 isolated end-to-end evidence collector.

No production endpoint, no real provider, no real email and no real funds are used.
Tokens shown by the simulation channel are INTERNAL_SIMULATION only.
"""
from __future__ import annotations

import http.cookiejar
import json
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = 'http://127.0.0.1:3102/api/v1'
WEB = 'http://127.0.0.1:3000'
ROOT = Path(__file__).resolve().parents[4]
RUNTIME = ROOT / 'docs/unified-implementation/final/runtime'
STORE_SLUG = 'gcos-demo-store'
PRODUCT_ID = '01M9D8RAXA9B1KEBK1RAHC8ZB2'
BUYER_EMAIL = 'phase23-buyer-1796815265@example.test'
OWNED_ORDER_NO = 'GC-20261209-C789E5B5'
OWNED_ACCESS_TOKEN = 'MhqCzdqz1AIfuAb6plJrOxCixr8iIQLzrjtxNdQQchY'
APPLICATION_ID = '01M9D8RAXA9B1KEBK1RAHC8ZB2'
PERIOD = '2028-01'
CREDENTIALS = ROOT / 'docs/internal-readiness/phase15/runtime/P15_TEST_CREDENTIALS.local.json'


def opener_with_jar(path: Path | None = None):
    jar = http.cookiejar.MozillaCookieJar()
    if path and path.exists():
        jar.load(str(path), ignore_discard=True, ignore_expires=True)
    return urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar)), jar


def csrf_from(path: Path) -> str:
    for line in path.read_text(encoding='utf-8', errors='replace').splitlines():
        if 'gcos_buyer_csrf' in line:
            return line.rstrip().split('\t')[-1]
    return ''


def call(opener, method: str, path: str, body=None, headers=None, base=BASE):
    data = None
    all_headers = {
        'Origin': 'http://127.0.0.1:3102',
        'Referer': 'http://127.0.0.1:3102/',
        'Accept': 'application/json',
    }
    if body is not None:
        data = json.dumps(body).encode('utf-8')
        all_headers['Content-Type'] = 'application/json'
    if headers:
        all_headers.update(headers)
    req = urllib.request.Request(base + path, data=data, headers=all_headers, method=method)
    try:
        with opener.open(req, timeout=30) as response:
            status = response.status
            raw = response.read().decode('utf-8', errors='replace')
    except urllib.error.HTTPError as error:
        status = error.code
        raw = error.read().decode('utf-8', errors='replace')
    except Exception as error:  # noqa: BLE001
        status = 0
        raw = f'{type(error).__name__}: {error}'
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        parsed = raw[:2000]
    return {'status': status, 'body': parsed}


def data_of(result):
    body = result.get('body')
    if isinstance(body, dict):
        if 'data' in body:
            return body['data']
        if 'error' not in body:
            return body
    return {}


def main() -> None:
    results: dict[str, object] = {}
    anonymous, _ = opener_with_jar()
    buyer, _ = opener_with_jar(RUNTIME / 'p23_buyer_cookie.txt')
    merchant, _ = opener_with_jar(RUNTIME / 'p23_merchant_cookie.txt')
    platform, _ = opener_with_jar()
    csrf = csrf_from(RUNTIME / 'p23_buyer_cookie.txt')
    platform_creds = json.loads(CREDENTIALS.read_text(encoding='utf-8'))['accounts']['platform']
    results['E2E_00_platform_login'] = call(platform, 'POST', '/platform/auth/login', {
        'email': platform_creds['email'],
        'password': platform_creds['password'],
    })

    # E2E-01/02/03 public storefront
    results['E2E_01_w3_site'] = call(anonymous, 'GET', '/w/p23-site-1796815495', base=WEB)
    results['E2E_01_public_store'] = call(anonymous, 'GET', f'/public/stores/{STORE_SLUG}')
    results['E2E_02_products'] = call(anonymous, 'GET', f'/public/stores/{STORE_SLUG}/products')
    results['E2E_03_product_detail'] = call(anonymous, 'GET', f'/public/stores/{STORE_SLUG}/products/{PRODUCT_ID}')

    # E2E-04 order creation + mock payment + buyer query
    created = call(anonymous, 'POST', '/public/orders', {
        'storeSlug': STORE_SLUG,
        'productId': PRODUCT_ID,
        'buyerEmail': BUYER_EMAIL,
    })
    results['E2E_04_order_create'] = created
    created_data = data_of(created)
    order_no = str(created_data.get('order_no') or '')
    access_token = str(created_data.get('access_token') or '')
    if order_no and access_token:
        results['E2E_04_mock_pay'] = call(anonymous, 'POST', f'/public/orders/{order_no}/pay', {'accessToken': access_token})
        results['E2E_04_order_query'] = call(anonymous, 'POST', f'/public/orders/{order_no}/query', {'accessToken': access_token})
    else:
        results['E2E_04_mock_pay'] = {'status': 0, 'body': 'No order created'}
        results['E2E_04_order_query'] = {'status': 0, 'body': 'No order created'}

    # Create an order through the authenticated Buyer surface so the trust
    # anchor is bound to the active buyerRef; this is the order used for
    # B-02/B-03 ownership checks.
    buyer_created = call(buyer, 'POST', '/buyer/orders', {
        'storeSlug': STORE_SLUG,
        'productId': PRODUCT_ID,
        'buyerEmail': BUYER_EMAIL,
    }, {'x-csrf-token': csrf})
    results['E2E_04b_buyer_order_create'] = buyer_created
    buyer_order_data = data_of(buyer_created)
    owned_order_no = str(buyer_order_data.get('order_no') or OWNED_ORDER_NO)
    owned_token = str(buyer_order_data.get('access_token') or OWNED_ACCESS_TOKEN)
    if buyer_order_data.get('access_token'):
        results['E2E_04b_buyer_order_pay'] = call(
            anonymous,
            'POST',
            f'/public/orders/{owned_order_no}/pay',
            {'accessToken': owned_token},
        )
    else:
        results['E2E_04b_buyer_order_pay'] = {'status': 0, 'body': 'No buyer-owned order created'}

    # E2E-05/06/07 merchant order + buyer authority fulfilment
    results['E2E_05_merchant_order'] = call(merchant, 'GET', f'/orders/{owned_order_no}')
    buyer_headers = {'x-csrf-token': csrf}
    results['E2E_06_buyer_orders'] = call(buyer, 'GET', '/buyer/orders')
    results['E2E_07_fulfillment'] = call(buyer, 'GET', f'/buyer/orders/{owned_order_no}/fulfillment')

    # E2E-08 refund request through the new app-level B-02 resolver
    amount_minor = 1999
    currency = 'USD'
    if owned_order_no:
        results['E2E_08_refund_request'] = call(
            buyer,
            'POST',
            f'/buyer/orders/{owned_order_no}/refund-requests',
            {'reason': 'Phase24 isolated refund validation', 'amount': {'amount_minor': amount_minor, 'currency': currency}},
            {**buyer_headers, 'Idempotency-Key': f'p24-refund-{int(time.time())}'},
        )
    else:
        results['E2E_08_refund_request'] = {'status': 0, 'body': 'No paid order available'}

    # E2E-09 buyer identity links (cross-device cart claim is covered by unit + read proof)
    results['E2E_09_identity_links'] = call(buyer, 'GET', '/buyer/identity-links')
    results['E2E_09_cart_recovery'] = call(buyer, 'GET', '/buyer/carts/recover')

    # E2E-10 durable team invitation: register invitee, invite, accept
    suffix = str(int(time.time()))
    application_id = str(int(time.time())).zfill(26)
    invitee_email = f'phase24-invitee-{suffix}@example.test'
    invitee, _ = opener_with_jar()
    registered = call(invitee, 'POST', '/auth/register', {
        'email': invitee_email,
        'password': 'Phase24Invite!123',
        'merchantName': f'P24 Invitee {suffix}',
    })
    results['E2E_10_register_invitee'] = registered
    invited = call(merchant, 'POST', '/merchant/team/invitations', {
        'email': invitee_email,
        'role': 'MERCHANT_STAFF',
    })
    results['E2E_10_invite_create'] = invited
    results['E2E_10_invite_list'] = call(merchant, 'GET', '/merchant/team/invitations')
    invitation = data_of(invited)
    token = str(invitation.get('token') or '')
    if token:
        results['E2E_10_invite_accept'] = call(invitee, 'POST', '/merchant/team/invitations/accept', {'token': token})
    else:
        results['E2E_10_invite_accept'] = {'status': 0, 'body': 'NO_TOKEN_SURFACED'}
    results['E2E_10_member_list'] = call(merchant, 'GET', '/merchant/team/members')

    # E2E-11/12 ops ticket + dispute
    results['E2E_11_ticket_create'] = call(merchant, 'POST', '/merchant/ops/tickets', {
        'subject': 'Phase24 isolated ticket',
        'body': 'Phase24 isolated workflow validation; no real customer data.',
        'idempotencyKey': f'p24-ticket-{suffix}',
    })
    results['E2E_11_ticket_list'] = call(platform, 'GET', '/platform/ops/tickets?limit=20')
    if owned_order_no:
        results['E2E_12_dispute_create'] = call(buyer, 'POST', '/buyer/ops/disputes', {
            'orderNo': owned_order_no,
            'reason': 'Phase24 isolated dispute validation',
            'idempotencyKey': f'p24-dispute-{suffix}',
        }, buyer_headers)
    else:
        results['E2E_12_dispute_create'] = {'status': 0, 'body': 'No order available'}
    results['E2E_12_dispute_list'] = call(platform, 'GET', '/platform/ops/disputes?limit=20')

    # E2E-13/14 finance approval + period lock
    results['E2E_13_approval_create'] = call(merchant, 'POST', '/merchant/finance/approval-requests', {
        'applicationId': application_id,
        'period': PERIOD,
    })
    results['E2E_13_approval_decide'] = call(platform, 'POST', f'/platform/finance/approvals/{application_id}/decide', {
        'action': 'APPROVE',
        'reason': 'Phase24 isolated governance evidence reviewed',
    })
    results['E2E_13_approval_read'] = call(platform, 'GET', f'/platform/finance/approvals/{application_id}')
    results['E2E_14_period_lock'] = call(platform, 'POST', f'/platform/finance/periods/{PERIOD}/lock', {'target': 'LOCKED'})
    results['E2E_14_period_read'] = call(platform, 'GET', f'/platform/finance/periods/{PERIOD}')

    # E2E-15 W3 template gallery/detail
    gallery = call(merchant, 'GET', '/website/templates/gallery')
    results['E2E_15_template_gallery'] = gallery
    gallery_rows = data_of(gallery)
    template_id = ''
    if isinstance(gallery_rows, list) and gallery_rows:
        template_id = str(gallery_rows[0].get('id') or '')
    if template_id:
        results['E2E_15_template_detail'] = call(merchant, 'GET', f'/website/templates/{template_id}')
    else:
        results['E2E_15_template_detail'] = {'status': 0, 'body': 'No gallery template available'}
    results['E2E_15_w3_public'] = call(anonymous, 'GET', '/w/p23-site-1796815495', base=WEB)

    # E2E-16 ClamAV environment is checked separately; no fake evidence is produced here.
    results['E2E_16_clamav'] = {'status': 0, 'body': 'BLOCKED: no ClamAV/MinIO/Worker runtime in isolated environment'}

    (RUNTIME / 'GCOS_UNIFIED_E2E_RESULTS.json').write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding='utf-8'
    )
    summary = {key: value.get('status') for key, value in results.items()}
    (RUNTIME / 'GCOS_UNIFIED_E2E_SUMMARY.json').write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding='utf-8'
    )
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
