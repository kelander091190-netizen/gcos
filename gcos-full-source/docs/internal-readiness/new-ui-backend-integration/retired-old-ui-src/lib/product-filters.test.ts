import { describe, it, expect } from 'vitest';
import type { ProductView } from './auth-api';
import {
  DEFAULT_PRODUCT_FILTERS,
  UNCATEGORIZED,
  categoryKey,
  categoryLabel,
  matchQuery,
  matchStatus,
  matchCategory,
  resolveIncludeArchived,
  sortProducts,
  filterProducts,
  buildCategoryOptions,
  parseProductFilters,
  serializeProductFilters,
  hasActiveFilters,
  formatProductAmount,
  productToCsvRow,
  PRODUCT_CSV_COLUMNS,
  type ProductFilterState,
} from './product-filters';

function product(overrides: Partial<ProductView> = {}): ProductView {
  return {
    id: 'P1',
    tenant_id: 'T1',
    store_id: 'S1',
    name: '商品A',
    description: null,
    cover_file_id: null,
    digital_file_id: null,
    category: '教程',
    amount_minor: 18800,
    pricing_currency: 'CNY',
    type: 'digital',
    status: 'active',
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-05T00:00:00.000Z',
    archived_at: null,
    ...overrides,
  };
}

const state = (o: Partial<ProductFilterState> = {}): ProductFilterState => ({
  ...DEFAULT_PRODUCT_FILTERS,
  ...o,
});

describe('B3 product filters', () => {
  // 1 + 2: name search + case-insensitive
  it('1. 名称搜索命中真实商品', () => {
    const items = [product({ name: 'Alpha课程' }), product({ id: 'P2', name: 'Beta教程' })];
    expect(filterProducts(items, state({ q: 'Alpha' })).map((p) => p.id)).toEqual(['P1']);
  });

  it('2. 大小写不敏感搜索', () => {
    const items = [product({ name: 'ProDesign 课程' })];
    expect(filterProducts(items, state({ q: 'prodesign' })).length).toBe(1);
    expect(filterProducts(items, state({ q: 'PRODESIGN' })).length).toBe(1);
  });

  // 3: category filter
  it('3. 分类筛选 + category 为 null/空时归入未分类', () => {
    const items = [
      product({ id: 'P1', category: '教程' }),
      product({ id: 'P2', category: null }),
      product({ id: 'P3', category: '   ' }),
    ];
    expect(filterProducts(items, state({ category: '教程' })).map((p) => p.id)).toEqual(['P1']);
    expect(categoryKey(items[1])).toBe(UNCATEGORIZED);
    expect(categoryKey(items[2])).toBe(UNCATEGORIZED);
    expect(categoryLabel(UNCATEGORIZED)).toBe('未分类');
    // selecting the uncategorized sentinel returns both null and blank
    // (sorted, since the default created_at desc + id tiebreak orders them)
    expect(
      filterProducts(items, state({ category: UNCATEGORIZED }))
        .map((p) => p.id)
        .sort(),
    ).toEqual(['P2', 'P3']);
    // empty category = all
    expect(filterProducts(items, state({ category: '' })).length).toBe(3);
  });

  // 4 + 5: status filter + archived inclusion
  it('4. 状态筛选 draft/active/archived', () => {
    const items = [
      product({ id: 'P1', status: 'draft' }),
      product({ id: 'P2', status: 'active' }),
      product({ id: 'P3', status: 'archived' }),
    ];
    expect(filterProducts(items, state({ status: 'draft' })).map((p) => p.id)).toEqual(['P1']);
    expect(filterProducts(items, state({ status: 'active' })).map((p) => p.id)).toEqual(['P2']);
    expect(filterProducts(items, state({ status: 'archived' })).map((p) => p.id)).toEqual(['P3']);
    expect(filterProducts(items, state({ status: 'all' })).length).toBe(3);
  });

  it('5. 归档商品显示：archived 状态强制 includeArchived，其他状态遵循切换', () => {
    expect(resolveIncludeArchived('archived', false)).toBe(true);
    expect(resolveIncludeArchived('archived', true)).toBe(true);
    // draft/active live in the non-archived set; no forced include
    expect(resolveIncludeArchived('draft', false)).toBe(false);
    expect(resolveIncludeArchived('active', false)).toBe(false);
    expect(resolveIncludeArchived('all', false)).toBe(false);
    expect(resolveIncludeArchived('all', true)).toBe(true);
  });

  // 6: combined conditions
  it('6. 搜索 / 分类 / 状态组合生效', () => {
    const items = [
      product({ id: 'P1', name: 'Alpha', category: '教程', status: 'active' }),
      product({ id: 'P2', name: 'Alpha', category: '教程', status: 'draft' }),
      product({ id: 'P3', name: 'Alpha', category: '工具', status: 'active' }),
      product({ id: 'P4', name: 'Beta', category: '教程', status: 'active' }),
    ];
    const out = filterProducts(items, state({ q: 'alpha', category: '教程', status: 'active' }));
    expect(out.map((p) => p.id)).toEqual(['P1']);
  });

  // 7 + 8: three sort fields
  it('7. 三种排序字段 created_at / updated_at / name', () => {
    const items = [
      product({
        id: 'A',
        name: 'Charlie',
        created_at: '2026-01-03T00:00:00Z',
        updated_at: '2026-01-01T00:00:00Z',
      }),
      product({
        id: 'B',
        name: 'Alpha',
        created_at: '2026-01-01T00:00:00Z',
        updated_at: '2026-01-03T00:00:00Z',
      }),
      product({
        id: 'C',
        name: 'Bravo',
        created_at: '2026-01-02T00:00:00Z',
        updated_at: '2026-01-02T00:00:00Z',
      }),
    ];
    expect(sortProducts(items, 'created_at', 'asc').map((p) => p.id)).toEqual(['B', 'C', 'A']);
    expect(sortProducts(items, 'updated_at', 'asc').map((p) => p.id)).toEqual(['A', 'C', 'B']);
    expect(sortProducts(items, 'name', 'asc').map((p) => p.id)).toEqual(['B', 'C', 'A']);
  });

  it('8. 升序与降序、默认 created_at desc', () => {
    const items = [
      product({ id: 'A', created_at: '2026-01-01T00:00:00Z' }),
      product({ id: 'B', created_at: '2026-01-03T00:00:00Z' }),
    ];
    expect(sortProducts(items, 'created_at', 'asc').map((p) => p.id)).toEqual(['A', 'B']);
    expect(sortProducts(items, 'created_at', 'desc').map((p) => p.id)).toEqual(['B', 'A']);
    expect(DEFAULT_PRODUCT_FILTERS.sort).toBe('created_at');
    expect(DEFAULT_PRODUCT_FILTERS.order).toBe('desc');
    expect(filterProducts(items, state()).map((p) => p.id)).toEqual(['B', 'A']);
  });

  // 9: stable sort with id as second key
  it('9. 相同排序值以商品 ID 作为第二排序条件，结果稳定', () => {
    const items = [
      product({ id: 'P3', name: 'Same', created_at: '2026-01-01T00:00:00Z' }),
      product({ id: 'P1', name: 'Same', created_at: '2026-01-01T00:00:00Z' }),
      product({ id: 'P2', name: 'Same', created_at: '2026-01-01T00:00:00Z' }),
    ];
    expect(sortProducts(items, 'created_at', 'asc').map((p) => p.id)).toEqual(['P1', 'P2', 'P3']);
    expect(sortProducts(items, 'created_at', 'desc').map((p) => p.id)).toEqual(['P3', 'P2', 'P1']);
    // repeated calls are deterministic and input array is not mutated
    const before = items.map((p) => p.id);
    sortProducts(items, 'name', 'asc');
    expect(items.map((p) => p.id)).toEqual(before);
  });

  // 10: URL parse
  it('10. URL 参数解析', () => {
    const s = parseProductFilters(
      '?q=alpha&status=draft&category=%E6%95%99%E7%A8%8B&sort=name&order=asc',
    );
    expect(s).toEqual({
      q: 'alpha',
      status: 'draft',
      category: '教程',
      sort: 'name',
      order: 'asc',
    });
  });

  // 11: invalid fallback
  it('11. URL 参数非法值安全回退默认值', () => {
    const s = parseProductFilters('?status=bogus&sort=evil&order=sideways');
    expect(s.status).toBe('all');
    expect(s.sort).toBe('created_at');
    expect(s.order).toBe('desc');
    expect(parseProductFilters('')).toEqual(DEFAULT_PRODUCT_FILTERS);
  });

  // 12: URL serialize
  it('12. URL 参数序列化仅保留非默认值', () => {
    expect(serializeProductFilters(state())).toBe('');
    expect(
      serializeProductFilters(
        state({ q: 'a b', status: 'active', category: '教程', sort: 'name', order: 'asc' }),
      ),
    ).toBe('q=a+b&status=active&category=%E6%95%99%E7%A8%8B&sort=name&order=asc');
    // round-trip
    const original = state({
      q: 'x',
      status: 'archived',
      category: UNCATEGORIZED,
      sort: 'updated_at',
      order: 'desc',
    });
    expect(parseProductFilters(`?${serializeProductFilters(original)}`)).toEqual(original);
  });

  // 13: empty filters restore
  it('13. 空筛选条件恢复全部并清理 URL', () => {
    const items = [product({ id: 'P1' }), product({ id: 'P2', status: 'draft' })];
    expect(filterProducts(items, state(DEFAULT_PRODUCT_FILTERS)).length).toBe(2);
    expect(hasActiveFilters(state())).toBe(false);
    expect(hasActiveFilters(state({ q: 'x' }))).toBe(true);
    expect(hasActiveFilters(state({ sort: 'name' }))).toBe(true);
    expect(serializeProductFilters(state())).toBe('');
  });

  // 14: CSV export of filtered result
  it('14. CSV 导出筛选结果：行映射与金额转换规则', () => {
    const filtered = filterProducts(
      [
        product({ id: 'P1', name: 'Alpha', status: 'active' }),
        product({ id: 'P2', name: 'Beta', status: 'draft' }),
      ],
      state({ q: 'alpha' }),
    );
    expect(filtered.length).toBe(1);
    const row = productToCsvRow(filtered[0]);
    expect(row.id).toBe('P1');
    expect(row.name).toBe('Alpha');
    expect(row.amount).toBe('188.00');
    expect(row.status).toBe('已上架');
    expect(row.category).toBe('教程');
    expect(PRODUCT_CSV_COLUMNS.map((c) => c.key)).toContain('amount');
    expect(formatProductAmount(18800)).toBe('188.00');
    expect(formatProductAmount(5)).toBe('0.05');
  });

  it('buildCategoryOptions 从已加载数据生成全部分类选项', () => {
    const items = [
      product({ id: 'P1', category: '教程' }),
      product({ id: 'P2', category: '教程' }),
      product({ id: 'P3', category: null }),
    ];
    const opts = buildCategoryOptions(items);
    // sorted by label via deterministic UTF-16 comparison ('教' < '未')
    expect(opts).toEqual([
      { key: '教程', label: '教程', count: 2 },
      { key: UNCATEGORIZED, label: '未分类', count: 1 },
    ]);
  });

  it('matchQuery / matchStatus / matchCategory 可独立复用', () => {
    const p = product({ name: 'HelloWorld', category: '工具', status: 'draft' });
    expect(matchQuery(p, 'helloworld')).toBe(true);
    expect(matchQuery(p, '   ')).toBe(true);
    expect(matchStatus(p, 'draft')).toBe(true);
    expect(matchCategory(p, '工具')).toBe(true);
  });
});
