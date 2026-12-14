import { describe, it, expect } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { Pool } from 'pg';
import { OrderService } from './order.service';

/**
 * P0-C public catalog defense-in-depth unit coverage.
 *
 * This test does not need PostgreSQL/MinIO/Redis: it verifies that the public
 * list/detail queries apply the category-policy INNER JOIN and that restricted
 * keeps its previously approved behaviour (visible/transactable), while all
 * non-admitted categories are suppressed.
 */

type Row = Record<string, unknown>;
type QueryParams = unknown[] | undefined;

interface QueryCall {
  text: string;
  params: QueryParams;
}

interface ProductRow extends Row {
  id: string;
  category: string | null;
  name: string;
  description: string | null;
  amount_minor: number;
  pricing_currency: string;
  digital_file_id: string | null;
}

const TENANT_ID = '01M95R20000000000000000000';
const STORE_ID = '01M95R20000000000000000001';
const SLUG = 'p0-c-public-catalog';

const PRODUCTS: ProductRow[] = [
  {
    id: 'p-allowed',
    category: '  ALLOWED-CAT  ',
    name: 'Allowed product',
    description: null,
    amount_minor: 100,
    pricing_currency: 'USD',
    digital_file_id: 'file-1',
  },
  {
    id: 'p-restricted',
    category: 'restricted-cat',
    name: 'Restricted product',
    description: null,
    amount_minor: 200,
    pricing_currency: 'USD',
    digital_file_id: 'file-2',
  },
  {
    id: 'p-prohibited',
    category: 'prohibited-cat',
    name: 'Prohibited product',
    description: null,
    amount_minor: 300,
    pricing_currency: 'USD',
    digital_file_id: 'file-3',
  },
  {
    id: 'p-review',
    category: 'review-cat',
    name: 'Review product',
    description: null,
    amount_minor: 400,
    pricing_currency: 'USD',
    digital_file_id: 'file-4',
  },
  {
    id: 'p-unknown',
    category: 'unknown-cat',
    name: 'Unknown product',
    description: null,
    amount_minor: 500,
    pricing_currency: 'USD',
    digital_file_id: 'file-5',
  },
  {
    id: 'p-null',
    category: null,
    name: 'Missing category product',
    description: null,
    amount_minor: 600,
    pricing_currency: 'USD',
    digital_file_id: 'file-6',
  },
];

const POLICY: Record<string, string> = {
  'allowed-cat': 'allowed',
  'restricted-cat': 'restricted',
  'prohibited-cat': 'prohibited',
  'review-cat': 'review_required',
};

function normalizeCategory(value: string | null): string | null {
  if (value === null) return null;
  const normalized = value.trim().toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

function publicVisible(row: ProductRow): boolean {
  const category = normalizeCategory(row.category);
  if (category === null) return false;
  return POLICY[category] === 'allowed' || POLICY[category] === 'restricted';
}

function result(rows: Row[]) {
  return { rows, rowCount: rows.length };
}

class FakeClient {
  readonly calls: QueryCall[] = [];

  constructor(private readonly productQueries: QueryCall[]) {}

  async query(textOrConfig: string | { text: string; values?: unknown[] }, params?: unknown[]) {
    const text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
    const values = typeof textOrConfig === 'string' ? params : textOrConfig.values;
    this.calls.push({ text, params: values });

    if (/BEGIN|COMMIT|ROLLBACK/i.test(text)) return result([]);
    if (text.includes('set_config')) return result([]);
    if (text.includes('public_store_index')) {
      return result([{ tenant_id: TENANT_ID, store_id: STORE_ID, is_public: true }]);
    }
    if (text.includes('gcos_tenant_is_active')) return result([{ active: true }]);
    if (/FROM store\b/i.test(text)) return result([{ id: STORE_ID }]);
    if (/FROM product\b/i.test(text)) {
      this.productQueries.push({ text, params: values });
      const isDetail = /product\.id=\$1/i.test(text);
      const requestedId = isDetail ? String(values?.[0]) : null;
      return result(
        PRODUCTS.filter((p) => (isDetail ? p.id === requestedId : true))
          .filter((p) => publicVisible(p))
          .map((p) => ({ ...p })),
      );
    }
    return result([]);
  }

  release(): void {
    // no-op for the fake pool
  }
}

class FakePool {
  readonly clients: FakeClient[] = [];

  constructor(private readonly productQueries: QueryCall[]) {}

  async query(textOrConfig: string | { text: string; values?: unknown[] }) {
    const text = typeof textOrConfig === 'string' ? textOrConfig : textOrConfig.text;
    if (text.includes('public_store_index')) {
      return result([{ tenant_id: TENANT_ID, store_id: STORE_ID, is_public: true }]);
    }
    if (text.includes('gcos_tenant_is_active')) return result([{ active: true }]);
    return result([]);
  }

  async connect() {
    const client = new FakeClient(this.productQueries);
    this.clients.push(client);
    return client;
  }
}

function makeService() {
  const productQueries: QueryCall[] = [];
  const pool = new FakePool(productQueries) as unknown as Pool;
  const service = new OrderService(pool, {} as never, 'test-bucket');
  return { service, productQueries };
}

describe('P0-C public catalog category defense-in-depth', () => {
  it('PC-01 listPublicProducts only exposes allowed and restricted categories', async () => {
    const { service } = makeService();
    const listed = await service.listPublicProducts(SLUG);
    expect(listed.map((p) => p.id).sort()).toEqual(['p-allowed', 'p-restricted']);
  });

  it('PC-02 getPublicProduct preserves restricted visibility', async () => {
    const { service } = makeService();
    const product = await service.getPublicProduct(SLUG, 'p-restricted');
    expect(product.id).toBe('p-restricted');
    expect(product.category).toBe('restricted-cat');
  });

  it('PC-03 prohibited, review_required, unknown and missing categories are hidden on detail', async () => {
    const { service } = makeService();
    for (const id of ['p-prohibited', 'p-review', 'p-unknown', 'p-null']) {
      await expect(service.getPublicProduct(SLUG, id)).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it('PC-04 list and detail queries both use the fail-closed category policy JOIN', async () => {
    const { service, productQueries } = makeService();
    await service.listPublicProducts(SLUG);
    await service.getPublicProduct(SLUG, 'p-allowed');

    expect(productQueries).toHaveLength(2);
    for (const query of productQueries) {
      expect(query.text).toContain('product_category_policy pcp');
      expect(query.text).toContain('pcp.category_code = lower(trim(product.category))');
      expect(query.text).toContain("pcp.status IN ('allowed', 'restricted')");
    }
  });

  it('PC-05 public list supports parameterized q/category filters without tenant input', async () => {
    const { service, productQueries } = makeService();
    await service.listPublicProducts(SLUG, { q: '  50%_off  ', category: ' allowed-cat ' });
    expect(productQueries).toHaveLength(1);
    const query = productQueries[0];
    expect(query.text).toContain('product.name ILIKE $3 ESCAPE');
    expect(query.text).toContain('product.category = $4');
    expect(query.params).toEqual([TENANT_ID, STORE_ID, '%50\\%\\_off%', 'allowed-cat']);
  });
});
