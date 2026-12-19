import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const webRoot = fileURLToPath(new URL('..', import.meta.url));
const cartPage = readFileSync(resolve(webRoot, 'app/cart/[cartId]/page.tsx'), 'utf8');
const productPage = readFileSync(resolve(webRoot, 'app/s/[slug]/products/[id]/page.tsx'), 'utf8');

describe('buyer cart page bindings (static)', () => {
  it('wires every button to the real buyer-scoped API', () => {
    for (const call of [
      'getBuyerCart(params.cartId',
      'updateBuyerCartItem(cart.cartId',
      'removeBuyerCartItem(cart.cartId',
      'cancelBuyerCart(cart.cartId',
      'ensureBuyerCartSession(email',
    ]) {
      expect(cartPage).toContain(call);
    }
    // CSRF is attached by the client module, never hardcoded in the page.
    expect(cartPage).not.toContain("'x-csrf-token': '");
    expect(cartPage).not.toMatch(/price\s*[:=]\s*['"]?\d/);
  });

  it('renders only server-owned amounts and currency', () => {
    for (const field of [
      'view.checkoutInput?.subtotalMinor',
      'view.amounts?.productAmountMinor',
      'view.amounts?.buyerPlatformFeeMinor',
      'view.amounts?.buyerPayableTotalMinor',
      'view.pricingCurrency',
    ]) {
      expect(cartPage).toContain(field);
    }
  });

  it('requires explicit confirmation before cancelling the cart for checkout', () => {
    expect(cartPage).toContain('onClick={askCheckout}');
    expect(cartPage).toContain('确认并继续结算');
    expect(cartPage).toContain('暂不结算');
    expect(cartPage).toContain('会先取消当前购物车');
    expect(cartPage).toContain('返回商品页重新加入购物车');
  });

  it('has loading / error / empty states and a real checkout hand-off', () => {
    expect(cartPage).toContain('AsyncLoading');
    expect(cartPage).toContain('AsyncError');
    expect(cartPage).toContain('AsyncEmpty');
    expect(cartPage).toContain(
      'router.push(`/checkout/${view.storeSlug}/${view.anchorProductId}`)',
    );
  });

  it('states the one-product-per-checkout limit on both entry points', () => {
    expect(cartPage).toContain('当前单笔结算仅支持一件数字商品');
    expect(productPage).toContain('当前单笔结算仅支持一件数字商品');
    expect(cartPage).toContain('view.cart.items.length > 1');
  });

  it('adds a cart entry on the public product page without removing frozen checkout', () => {
    expect(productPage).toContain('prepareBuyerCart({');
    expect(productPage).toContain('router.push(`/cart/${prepared.cartId}`)');
    expect(productPage).toContain('href={`/checkout/${params.slug}/${product.id}`}');
  });
});
