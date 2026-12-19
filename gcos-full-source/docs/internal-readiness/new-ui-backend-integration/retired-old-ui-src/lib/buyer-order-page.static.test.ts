import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string) => readFileSync(resolve(webRoot, relative), 'utf8');

const shell = read('components/buyer-shell.tsx');
const center = read('app/orders/page.tsx');
const detail = read('app/order/[orderNo]/page.tsx');

describe('buyer order centre pages (static)', () => {
  it('exposes a real 我的订单 entry in the buyer shell', () => {
    expect(shell).toContain('href="/orders"');
    expect(shell).toContain('我的订单');
  });

  it('wires the order centre list and cancel buttons to the API client', () => {
    expect(center).toContain('getBuyerOrders()');
    expect(center).toContain('cancelPublicOrder(item.order_no, token)');
    expect(center).toContain('ensureBuyerOrderSession(email)');
    expect(center).toContain('AsyncLoading');
    expect(center).toContain('alert alert-error');
    expect(center).toContain('messageOf(cause)');
    expect(center).toContain('AsyncEmpty');
  });

  it('wires the order detail cancel button and limits it to pending_payment', () => {
    expect(detail).toContain('cancelPublicOrder(orderNo, token)');
    expect(detail).toContain("order.status === 'pending_payment'");
    expect(detail).toContain('取消未支付订单');
    expect(detail).not.toMatch(/cancelPublicOrder\(['"]GC-/);
  });
});
