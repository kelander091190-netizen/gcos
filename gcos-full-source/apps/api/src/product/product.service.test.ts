import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { ProductService } from './product.service';
import { AuthService } from '../auth/auth.service';
import { StoreService } from '../store/store.service';
import { loadTestDbConfig } from '../db/test-db.config';

/**
 * Integration tests for product management against REAL PostgreSQL 16 (gcos_test)
 * with RLS ENFORCED under gcos_app. Gated by RUN_DB_TESTS=1.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('ProductService integration (real PG, RLS enforced)', () => {
  let pool: Pool;
  let admin: Pool;
  let products: ProductService;
  let auth: AuthService;
  let stores: StoreService;
  // No-op file service: file-attachability tests live in file.service.test.ts.
  const filesStub = { assertAttachable: async () => undefined } as never;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    pool = new Pool({ connectionString: testDb.appConnectionString, max: 5 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 2 });
    products = new ProductService(pool, filesStub, {
      check: async () => ({ category: null, status: 'allowed', policyVersion: 'test' }),
    } as never);
    auth = new AuthService(pool);
    stores = new StoreService(pool);
  });

  afterAll(async () => {
    await pool.end();
    await admin.end();
  });

  beforeEach(async () => {
    await admin.query(
      `TRUNCATE product, file_object, store, merchant_profile, membership, tenant, app_session, app_user RESTART IDENTITY CASCADE`,
    );
  });

  const uniq = (t: string) => `${t}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;

  async function tenantWithStore(tag: string) {
    const reg = await auth.register(uniq(tag), 'Passw0rd!1', tag);
    const store = await stores.create(reg.view.user_id, reg.view.tenant_id, {
      name: `${tag}店铺`,
      slug: `store-${tag}-${Date.now()}`,
    });
    return { ...reg.view, storeId: store.id };
  }

  it('creates, reads, updates a product with integer minor money (invariant 12)', async () => {
    const t = await tenantWithStore('p1');
    const created = await products.create(t.user_id, t.tenant_id, {
      name: '模板',
      storeId: t.storeId,
      amountMinor: 1999,
      pricingCurrency: 'TWD',
      type: 'digital',
      // P25-FIX-01: creation is draft-only; publishing is a separate gated
      // transition. This test covers money integrity, not publish admission.
      category: '设计',
    } as never);
    expect(created.amount_minor).toBe(1999);
    expect(created.pricing_currency).toBe('TWD');
    expect(created.status).toBe('draft');
    const read = await products.get(t.user_id, t.tenant_id, created.id);
    expect(read.id).toBe(created.id);
    const upd = await products.update(t.user_id, t.tenant_id, created.id, {
      amountMinor: 2500,
      name: '模板v2',
    });
    expect(upd.amount_minor).toBe(2500);
    expect(upd.name).toBe('模板v2');
    const row = await admin.query(
      `SELECT amount_minor, pricing_currency FROM product WHERE id=$1`,
      [created.id],
    );
    expect(Number(row.rows[0].amount_minor)).toBe(2500);
  });

  it('P1: product views expose currency_exponent / display_amount / amount_status', async () => {
    const t = await tenantWithStore('p1m');
    const cases: [number, string, number, string][] = [
      [29900, 'USD', 2, '$299.00'],
      [299, 'JPY', 0, '\u00a5299'],
      [1234, 'KWD', 3, 'KWD\u00a01.234'],
    ];
    for (const [amountMinor, pricingCurrency, exponent, display] of cases) {
      const created = await products.create(t.user_id, t.tenant_id, {
        name: `m-${pricingCurrency}`,
        storeId: t.storeId,
        amountMinor,
        pricingCurrency,
        type: 'digital',
      } as never);
      expect(created.currency_exponent).toBe(exponent);
      expect(created.display_amount).toBe(display);
      expect(created.amount_status).toBe('OK');
      const read = await products.get(t.user_id, t.tenant_id, created.id);
      expect(read.display_amount).toBe(display);
      expect(read.amount_status).toBe('OK');
    }
  });

  it('rejects float amount and lowercase currency', async () => {
    const t = await tenantWithStore('p2');
    await expect(
      products.create(t.user_id, t.tenant_id, {
        name: 'x',
        storeId: t.storeId,
        amountMinor: 19.99,
        pricingCurrency: 'TWD',
        type: 'digital',
      } as never),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      products.create(t.user_id, t.tenant_id, {
        name: 'x',
        storeId: t.storeId,
        amountMinor: 100,
        pricingCurrency: 'twd',
        type: 'digital',
      } as never),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('P1: rejects non-ISO currencies on create/update and keeps the stored money intact', async () => {
    const t = await tenantWithStore('p1cur');
    for (const bad of ['ABC', 'XXX']) {
      await expect(
        products.create(t.user_id, t.tenant_id, {
          name: 'x',
          storeId: t.storeId,
          amountMinor: 100,
          pricingCurrency: bad,
          type: 'digital',
        } as never),
      ).rejects.toMatchObject({
        status: 400,
        message: expect.stringContaining('PRODUCT_INVALID_MONEY'),
      });
    }

    const usd = await products.create(t.user_id, t.tenant_id, {
      name: 'usd-item',
      storeId: t.storeId,
      amountMinor: 1999,
      pricingCurrency: 'USD',
      type: 'digital',
    } as never);
    expect(usd.currency_exponent).toBe(2);
    expect(usd.display_amount).toBe('$19.99');
    expect(usd.amount_status).toBe('OK');

    // update to a non-ISO currency is rejected and the stored row is untouched.
    await expect(
      products.update(t.user_id, t.tenant_id, usd.id, { pricingCurrency: 'ABC' }),
    ).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('PRODUCT_INVALID_MONEY'),
    });
    const still = await products.get(t.user_id, t.tenant_id, usd.id);
    expect(still.pricing_currency).toBe('USD');
    expect(still.amount_minor).toBe(1999);
    expect(still.display_amount).toBe('$19.99');

    const jpy = await products.create(t.user_id, t.tenant_id, {
      name: 'jpy-item',
      storeId: t.storeId,
      amountMinor: 500,
      pricingCurrency: 'JPY',
      type: 'digital',
    } as never);
    expect(jpy.currency_exponent).toBe(0);
    expect(jpy.display_amount).toBe('\u00a5500');
    expect(jpy.amount_status).toBe('OK');

    const kwd = await products.create(t.user_id, t.tenant_id, {
      name: 'kwd-item',
      storeId: t.storeId,
      amountMinor: 1234,
      pricingCurrency: 'KWD',
      type: 'digital',
    } as never);
    expect(kwd.currency_exponent).toBe(3);
    expect(kwd.display_amount).toBe('KWD\u00a01.234');
    expect(kwd.amount_status).toBe('OK');

    // re-pricing an existing USD product to JPY (exponent 2 -> 0) succeeds.
    const repriced = await products.update(t.user_id, t.tenant_id, usd.id, {
      pricingCurrency: 'JPY',
      amountMinor: 500,
    });
    expect(repriced.pricing_currency).toBe('JPY');
    expect(repriced.amount_minor).toBe(500);
    expect(repriced.currency_exponent).toBe(0);
    expect(repriced.display_amount).toBe('\u00a5500');
  });

  it('rejects a storeId from another tenant (composite FK + RLS)', async () => {
    const a = await tenantWithStore('p3a');
    const b = await tenantWithStore('p3b');
    await expect(
      products.create(a.user_id, a.tenant_id, {
        name: 'forged',
        storeId: b.storeId,
        amountMinor: 100,
        pricingCurrency: 'USD',
        type: 'digital',
      } as never),
    ).rejects.toMatchObject({ status: 404 });
  });

  it('enforces tenant isolation on read/update and validates state machine', async () => {
    const a = await tenantWithStore('p4a');
    const b = await tenantWithStore('p4b');
    const p = await products.create(a.user_id, a.tenant_id, {
      name: 'A商品',
      storeId: a.storeId,
      amountMinor: 500,
      pricingCurrency: 'USD',
      type: 'digital',
    } as never);
    await expect(products.get(b.user_id, b.tenant_id, p.id)).rejects.toMatchObject({ status: 404 });
    await expect(
      products.update(b.user_id, b.tenant_id, p.id, { name: 'hacked' }),
    ).rejects.toMatchObject({ status: 404 });
    const listB = await products.list(b.user_id, b.tenant_id);
    expect(listB.length).toBe(0);
    // state machine
    const archived = await products.changeStatus(a.user_id, a.tenant_id, p.id, 'archived');
    expect(archived.status).toBe('archived');
    expect(archived.archived_at).not.toBeNull();
    await expect(
      products.changeStatus(a.user_id, a.tenant_id, p.id, 'active'),
    ).rejects.toMatchObject({ status: 400 });
    const restored = await products.changeStatus(a.user_id, a.tenant_id, p.id, 'draft');
    expect(restored.status).toBe('draft');
    expect(restored.archived_at).toBeNull();
  });

  it('P25-FIX-01: create-as-active cannot bypass the publish gate', async () => {
    const t = await tenantWithStore('p25-gate');
    const denying = new ProductService(pool, filesStub, {
      check: async () => {
        throw Object.assign(new Error('CATEGORY_NOT_ADMITTED'), { status: 403 });
      },
    } as never);
    await expect(
      denying.create(t.user_id, t.tenant_id, {
        name: '绕过上架门禁',
        storeId: t.storeId,
        amountMinor: 100,
        pricingCurrency: 'USD',
        type: 'digital',
        digitalFileId: '01J0000000000000000000FILE1',
        status: 'active',
      } as never),
    ).rejects.toMatchObject({ status: 403 });
    // Nothing was persisted by the rejected request.
    expect((await products.list(t.user_id, t.tenant_id)).length).toBe(0);
    // Draft creation remains allowed without the gate.
    const draft = await products.create(t.user_id, t.tenant_id, {
      name: '正常草稿',
      storeId: t.storeId,
      amountMinor: 100,
      pricingCurrency: 'USD',
      type: 'digital',
    } as never);
    expect(draft.status).toBe('draft');
  });
});
