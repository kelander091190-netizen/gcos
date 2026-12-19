/**
 * Merchant product-list filter helpers (MVP-04.2A-B3, candidate A).
 *
 * Pure, presentation-layer functions only: no data access, no business rules,
 * no tenant decisions. Everything here operates on values already present in
 * the browser or already returned by `listProducts()`.
 *
 * FULL-DATA CONTRACT
 * ------------------
 * The current `/products` API returns the COMPLETE product set (no LIMIT /
 * OFFSET, no server-side q/status/category/sort). All filtering, searching
 * and sorting below therefore runs on that full in-memory array. When the
 * product catalogue grows, server-side search/filter/sort/pagination must be
 * introduced as a separate effort; this module deliberately does not fake a
 * paginated experience or hide products behind an arbitrary threshold.
 *
 * ARCHIVE SEMANTICS
 * -----------------
 * Backend `listProducts({ includeArchived })`:
 *   - includeArchived=false -> status <> 'archived' (draft + active)
 *   - includeArchived=true  -> all products (draft + active + archived)
 * The status filter is applied to that loaded set. Choosing the `archived`
 * status MUST force includeArchived=true, otherwise the target rows would
 * never be loaded and the filter would silently return nothing.
 */

import type { ProductView } from './auth-api';

export type ProductStatusFilter = 'all' | 'draft' | 'active' | 'archived';
export type ProductSortField = 'created_at' | 'updated_at' | 'name';
export type SortOrder = 'asc' | 'desc';

export interface ProductFilterState {
  q: string;
  status: ProductStatusFilter;
  /** '' means "all categories"; UNCATEGORIZED means null/empty category. */
  category: string;
  sort: ProductSortField;
  order: SortOrder;
}

export const DEFAULT_PRODUCT_FILTERS: ProductFilterState = {
  q: '',
  status: 'all',
  category: '',
  sort: 'created_at',
  order: 'desc',
};

/** Sentinel used to represent products whose category is null or empty. */
export const UNCATEGORIZED = '__uncategorized__';

const STATUS_VALUES: ProductStatusFilter[] = ['all', 'draft', 'active', 'archived'];
const SORT_VALUES: ProductSortField[] = ['created_at', 'updated_at', 'name'];
const ORDER_VALUES: SortOrder[] = ['asc', 'desc'];

/** Deterministic UTF-16 code-unit comparison (no locale ambiguity). */
function cmpStr(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

function isOneOf<T extends string>(value: string, values: T[]): value is T {
  return (values as string[]).includes(value);
}

/** Canonical category key for a product (null / blank -> UNCATEGORIZED). */
export function categoryKey(p: ProductView): string {
  const c = p.category;
  return c == null || c.trim() === '' ? UNCATEGORIZED : c.trim();
}

/** Human label for a category key. */
export function categoryLabel(key: string): string {
  return key === UNCATEGORIZED ? '未分类' : key;
}

/** Case-insensitive substring search over name + category (enhances, does
 * not remove, the pre-existing product search behaviour). */
export function matchQuery(p: ProductView, q: string): boolean {
  const term = q.trim().toLowerCase();
  if (!term) return true;
  return `${p.name} ${p.category ?? ''}`.toLowerCase().includes(term);
}

export function matchStatus(p: ProductView, status: ProductStatusFilter): boolean {
  if (status === 'all') return true;
  return p.status === status;
}

export function matchCategory(p: ProductView, category: string): boolean {
  if (!category) return true;
  return categoryKey(p) === category;
}

/**
 * Whether the list request must include archived products. Selecting the
 * `archived` status always wins over the "view archived" toggle so the
 * target rows are actually loaded; any other status follows the toggle.
 */
export function resolveIncludeArchived(
  status: ProductStatusFilter,
  showArchived: boolean,
): boolean {
  return status === 'archived' || showArchived;
}

function compareField(a: ProductView, b: ProductView, field: ProductSortField): number {
  if (field === 'name') return cmpStr(a.name, b.name);
  const ta = Date.parse(a[field]);
  const tb = Date.parse(b[field]);
  if (!Number.isNaN(ta) && !Number.isNaN(tb)) return ta - tb;
  return cmpStr(a[field], b[field]);
}

/**
 * Sort a COPY of the array. Primary key is the chosen field; product id is
 * always the deterministic second key so equal values keep a stable order.
 * `sortProducts` is also exported for direct testing of stable ordering.
 */
export function sortProducts(
  items: ProductView[],
  sort: ProductSortField,
  order: SortOrder,
): ProductView[] {
  const dir = order === 'asc' ? 1 : -1;
  return [...items].sort((a, b) => {
    const primary = compareField(a, b, sort);
    if (primary !== 0) return primary * dir;
    return cmpStr(a.id, b.id) * dir;
  });
}

/** Apply all three conditions, then sort. Never mutates the input array. */
export function filterProducts(items: ProductView[], state: ProductFilterState): ProductView[] {
  const matched = items.filter(
    (p) =>
      matchQuery(p, state.q) && matchStatus(p, state.status) && matchCategory(p, state.category),
  );
  return sortProducts(matched, state.sort, state.order);
}

export interface CategoryOption {
  key: string;
  label: string;
  count: number;
}

/** Build category options from the already-loaded products (all categories). */
export function buildCategoryOptions(items: ProductView[]): CategoryOption[] {
  const counts = new Map<string, number>();
  for (const p of items) {
    const key = categoryKey(p);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([key, count]) => ({ key, label: categoryLabel(key), count }))
    .sort((a, b) => cmpStr(a.label, b.label));
}

/** Parse the five URL parameters; any invalid/unknown value falls back to the
 * documented default rather than being trusted. */
export function parseProductFilters(search: string): ProductFilterState {
  const p = new URLSearchParams(search);
  const status = p.get('status') ?? '';
  const sort = p.get('sort') ?? '';
  const order = p.get('order') ?? '';
  return {
    q: p.get('q') ?? '',
    status: isOneOf(status, STATUS_VALUES) ? status : 'all',
    category: p.get('category') ?? '',
    sort: isOneOf(sort, SORT_VALUES) ? sort : 'created_at',
    order: isOneOf(order, ORDER_VALUES) ? order : 'desc',
  };
}

/** Serialize non-default values only, so clearing filters cleans the URL. */
export function serializeProductFilters(state: ProductFilterState): string {
  const p = new URLSearchParams();
  if (state.q.trim()) p.set('q', state.q);
  if (state.status !== 'all') p.set('status', state.status);
  if (state.category) p.set('category', state.category);
  if (state.sort !== 'created_at') p.set('sort', state.sort);
  if (state.order !== 'desc') p.set('order', state.order);
  return p.toString();
}

/** True when no filter is active (used to decide whether to show "clear"). */
export function hasActiveFilters(state: ProductFilterState): boolean {
  return (
    state.q.trim() !== '' ||
    state.status !== 'all' ||
    state.category !== '' ||
    state.sort !== DEFAULT_PRODUCT_FILTERS.sort ||
    state.order !== DEFAULT_PRODUCT_FILTERS.order
  );
}

const PRODUCT_STATUS_LABEL: Record<string, string> = {
  active: '已上架',
  draft: '草稿',
  archived: '已归档',
};

/** minor currency unit -> major unit string (same /100 rule as the page and
 * the order module; no change to price conversion semantics). */
export function formatProductAmount(amountMinor: number): string {
  return (amountMinor / 100).toFixed(2);
}

export const PRODUCT_CSV_COLUMNS: { key: string; label: string }[] = [
  { key: 'id', label: '商品ID' },
  { key: 'name', label: '商品名称' },
  { key: 'category', label: '分类' },
  { key: 'type', label: '类型' },
  { key: 'amount', label: '价格' },
  { key: 'pricing_currency', label: '计价币种' },
  { key: 'status', label: '状态' },
  { key: 'created_at', label: '创建时间' },
  { key: 'updated_at', label: '更新时间' },
];

/** Map one API product to one CSV record. Only real ProductView fields are
 * used; no invented fees, balances or payment data. */
export function productToCsvRow(p: ProductView): Record<string, string> {
  return {
    id: p.id,
    name: p.name,
    category: p.category || '',
    type: p.type === 'digital' ? '数字商品' : '实体商品',
    amount: formatProductAmount(p.amount_minor),
    pricing_currency: p.pricing_currency,
    status: PRODUCT_STATUS_LABEL[p.status] ?? p.status,
    created_at: p.created_at,
    updated_at: p.updated_at,
  };
}
