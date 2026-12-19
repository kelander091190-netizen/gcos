import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const read = (relative: string) => readFileSync(resolve(webRoot, relative), 'utf8');

const refundApi = read('lib/buyer-refund-api.ts');
const refundPage = read('app/refunds/page.tsx');
const cartApi = read('lib/buyer-cart-api.ts');
const cartPage = read('app/cart/[cartId]/page.tsx');
const recoveryPage = read('app/cart/recover/page.tsx');
const fulfillmentApi = read('lib/buyer-fulfillment-api.ts');
const orderPage = read('app/order/[orderNo]/page.tsx');
const renderContext = read('lib/public-render-context.ts');
const blockRenderer = read('components/website-editor/block-renderer.tsx');
const publicApi = read('lib/public-website-api.ts');

describe('Phase 20 buyer commerce static contracts', () => {
  it('B-02 submits only the display order number through the safe server route', () => {
    expect(refundApi).toContain('/buyer/orders/${encodeURIComponent(orderNo)}/refund-requests');
    expect(refundPage).toContain("useState('')");
    expect(refundPage).toContain('orderNo: orderNo.trim()');
    expect(refundPage).not.toContain('订单内部 ID');
    expect(refundApi).not.toContain('orderId');
  });

  it('B-05 exposes only server-resolved candidates and explicit claim', () => {
    expect(cartApi).toContain("/buyer/carts/recover'");
    expect(cartApi).toContain('/buyer/carts/recover/${encodeURIComponent(cartId)}/claim');
    expect(recoveryPage).toContain('recoverBuyerCarts(signal)');
    expect(recoveryPage).toContain('claimBuyerCart(cartId, csrfToken)');
    expect(recoveryPage).toContain('conflictStrategy');
    expect(recoveryPage).not.toMatch(/buyerId\s*[:=]/);
    expect(cartPage).toContain('/cart/recover');
  });

  it('B-03 renders the server-authoritative fulfillment view only', () => {
    expect(fulfillmentApi).toContain('/buyer/orders/${encodeURIComponent(orderNo)}/fulfillment');
    expect(orderPage).toContain('getBuyerFulfillment(orderNo)');
    expect(orderPage).toContain('SERVER_AUTHORITATIVE');
    expect(orderPage).not.toContain('orderId');
  });

  it('B-01 uses the real public store slug for buy entries', () => {
    expect(publicApi).toContain('store_slug?: string');
    expect(renderContext).toContain('storeSlug?: string');
    expect(renderContext).toContain('site.store_slug');
    expect(blockRenderer).toContain('ctx.storeSlug');
    expect(blockRenderer).toContain('wb-buy-entry');
    expect(blockRenderer).toContain('/checkout/${encodeURIComponent(ctx.storeSlug)}');
  });
});
