import { describe, it, expect, afterEach } from 'vitest';
import type { MerchantOrderView } from './order-api';
import {
  parseDateRange,
  buildOrderQuery,
  formatAmountMinor,
  orderToCsvRow,
  ORDER_CSV_COLUMNS,
} from './order-filters';
import { toCSV } from './export-csv';

const originalTZ = process.env.TZ;
afterEach(() => {
  if (originalTZ === undefined) delete process.env.TZ;
  else process.env.TZ = originalTZ;
});

function sampleOrder(overrides: Partial<MerchantOrderView> = {}): MerchantOrderView {
  return {
    id: '01JTEST',
    order_no: 'GC-20261123-C67F1F84',
    status: 'paid',
    buyer_email: 'buyer@example.com',
    amount_minor: 18800,
    pricing_currency: 'CNY',
    product_name: '测试商品,含"引号"\n与换行',
    product_description: null,
    is_mock_payment: true,
    has_entitlement: true,
    entitlement_status: 'active',
    digital_file_id: null,
    paid_at: '2026-11-23T08:15:30.000Z',
    created_at: '2026-11-23T08:10:00.000Z',
    ...overrides,
  };
}

describe('订单时间范围筛选 (功能 A)', () => {
  it('1. 开始日期和结束日期均存在 -> from 为当日 00:00:00.000，to 为当日 23:59:59.999（UTC ISO）', () => {
    process.env.TZ = 'Asia/Shanghai'; // UTC+8
    const r = parseDateRange('2026-11-23', '2026-11-24');
    expect(r.error).toBeNull();
    expect(r.opts.from).toBe('2026-11-22T16:00:00.000Z');
    expect(r.opts.to).toBe('2026-11-24T15:59:59.999999Z');
  });

  it('2. 只有开始日期 -> 仅设置 from', () => {
    const r = parseDateRange('2026-11-23', '');
    expect(r.error).toBeNull();
    expect(r.opts.from).toBeDefined();
    expect(r.opts.to).toBeUndefined();
  });

  it('3. 只有结束日期 -> 仅设置 to', () => {
    const r = parseDateRange('', '2026-11-23');
    expect(r.error).toBeNull();
    expect(r.opts.from).toBeUndefined();
    expect(r.opts.to).toBeDefined();
  });

  it('4. 开始日期晚于结束日期 -> 返回错误且不产生任何请求参数', () => {
    const r = parseDateRange('2026-11-24', '2026-11-23');
    expect(r.error).toMatch(/开始日期不能晚于结束日期/);
    expect(r.opts).toEqual({});
    const q = buildOrderQuery('GC-1', 'paid', '2026-11-24', '2026-11-23');
    expect(q.opts).toBeNull();
    expect(q.error).toBeTruthy();
  });

  it('5. 清除日期后请求参数恢复（不含 from/to）', () => {
    const r = parseDateRange('', '');
    expect(r.error).toBeNull();
    expect(r.opts).toEqual({});
    const q = buildOrderQuery('GC-1', 'paid', '', '');
    expect(q.opts).toEqual({ orderNo: 'GC-1', status: 'paid' });
  });

  it('6. 日期筛选与订单号筛选同时生效（叠加而非覆盖）', () => {
    process.env.TZ = 'Asia/Shanghai';
    const q = buildOrderQuery('GC-20261123-C67F1F84', '', '2026-11-23', '2026-11-23');
    expect(q.error).toBeNull();
    expect(q.opts!.orderNo).toBe('GC-20261123-C67F1F84');
    expect(q.opts!.from).toBe('2026-11-22T16:00:00.000Z');
    expect(q.opts!.to).toBe('2026-11-23T15:59:59.999999Z');
    expect(q.opts!.status).toBeUndefined();
  });

  it('7. 日期筛选与状态筛选同时生效（叠加而非覆盖）', () => {
    const q = buildOrderQuery('', 'paid', '2026-11-23', '2026-11-23');
    expect(q.error).toBeNull();
    expect(q.opts!.status).toBe('paid');
    expect(q.opts!.from).toBeDefined();
    expect(q.opts!.to).toBeDefined();
    expect(q.opts!.orderNo).toBeUndefined();
  });

  it('时区边界：相同日期在不同浏览器时区映射到不同 UTC 时刻；to 覆盖完整自然日', () => {
    process.env.TZ = 'UTC';
    const utc = parseDateRange('2026-11-23', '2026-11-23');
    expect(utc.opts.from).toBe('2026-11-23T00:00:00.000Z');
    expect(utc.opts.to).toBe('2026-11-23T23:59:59.999999Z');

    process.env.TZ = 'America/Los_Angeles'; // UTC-8
    const la = parseDateRange('2026-11-23', '2026-11-23');
    expect(la.opts.from).toBe('2026-11-23T08:00:00.000Z');
    expect(la.opts.to).toBe('2026-11-24T07:59:59.999999Z');
  });
});

/**
 * 微秒精度专项核验。
 *
 * JS Date 只有毫秒精度，因此这里：
 *  1) 用整数微秒（而非 JS number/字符串）模拟 PostgreSQL timestamptz 的比较；
 *  2) 手工保留本地时间的 6 位微秒，再按浏览器 UTC offset 换算为 UTC ISO，
 *     避免 new Date().toISOString() 把 .999500 截成 .999 而掩盖差异。
 */
const ISO_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d+)Z$/;
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{6})$/;

/** ISO（任意 1-6 位小数）-> 自 epoch 起的整数微秒，等价于 timestamptz 比较。 */
function isoToMicros(iso: string): number {
  const m = ISO_RE.exec(iso);
  if (!m) throw new Error(`invalid ISO: ${iso}`);
  const fraction = m[7].padEnd(6, '0').slice(0, 6);
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) * 1000 + Number(fraction);
}

/** 本地民事时间(6 位微秒) -> 精确 UTC ISO(6 位微秒)。 */
function localMicrosToUtcIso(local: string): string {
  const m = LOCAL_RE.exec(local);
  if (!m) throw new Error(`invalid local ISO: ${local}`);
  // 无 Z 的字符串由 JS 按浏览器本地时区解析，getTime() 已是正确 UTC 时刻；
  // 只需把被 Date 截断的 6 位微秒重新拼回，不再另加 offset。
  const second = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`);
  return second.toISOString().replace(/\.\d{3}Z$/, `.${m[7]}Z`);
}

describe('日期结束边界微秒精度专项核验', () => {
  const zones: { label: string; tz: string }[] = [
    { label: 'UTC', tz: 'UTC' },
    { label: 'UTC+8', tz: 'Asia/Shanghai' },
    { label: 'UTC-8', tz: 'America/Los_Angeles' },
  ];

  // [说明, 本地民事时间(微秒), 是否应被当日筛选纳入]
  const points: { label: string; local: string; expected: boolean }[] = [
    { label: '当日 00:00:00.000000', local: '2026-11-23T00:00:00.000000', expected: true },
    { label: '当日 23:59:59.999000', local: '2026-11-23T23:59:59.999000', expected: true },
    { label: '当日 23:59:59.999500', local: '2026-11-23T23:59:59.999500', expected: true },
    { label: '当日 23:59:59.999999', local: '2026-11-23T23:59:59.999999', expected: true },
    { label: '次日 00:00:00.000000', local: '2026-11-24T00:00:00.000000', expected: false },
  ];

  for (const zone of zones) {
    it(`${zone.label}: 五个时间点在 timestamptz 微秒比较下均得到预期结果`, () => {
      process.env.TZ = zone.tz;
      const { opts, error } = parseDateRange('2026-11-23', '2026-11-23');
      expect(error).toBeNull();
      expect(opts.to).toMatch(/\.999999Z$/);

      const fromMicros = isoToMicros(opts.from!);
      const toMicros = isoToMicros(opts.to!);
      // 本地次日零点恰好比结束边界晚 1 微秒（末微秒 vs 次秒起点）。
      const nextMidnightMicros = isoToMicros(localMicrosToUtcIso('2026-11-24T00:00:00.000000'));
      expect(nextMidnightMicros - toMicros).toBe(1);

      for (const point of points) {
        const utc = localMicrosToUtcIso(point.local);
        const included = isoToMicros(utc) >= fromMicros && isoToMicros(utc) <= toMicros;
        expect(included, `${point.label} -> ${utc} (${zone.label})`).toBe(point.expected);
      }
    });
  }

  it('旧边界 .999 确实遗漏 .999500 与 .999999（回归证据）', () => {
    process.env.TZ = 'UTC';
    const oldToMicros = isoToMicros('2026-11-23T23:59:59.999Z');
    for (const point of points.slice(2, 4)) {
      const utc = localMicrosToUtcIso(point.local);
      expect(isoToMicros(utc) <= oldToMicros).toBe(false);
    }
  });

  it('禁止方案：结束边界改为次日零点且沿用 <= 会错误纳入次日零点（回归证据）', () => {
    process.env.TZ = 'UTC';
    const badToMicros = isoToMicros('2026-11-24T00:00:00.000Z');
    expect(isoToMicros(localMicrosToUtcIso('2026-11-24T00:00:00.000000')) <= badToMicros).toBe(
      true,
    );
  });
});

describe('订单 CSV 导出 (功能 B)', () => {
  it('8. CSV 导出使用当前筛选条件（同一 query 对象携带 from/to/orderNo/status）', () => {
    const q = buildOrderQuery('GC-1', 'paid', '2026-11-23', '2026-11-24');
    // 页面用同一个 q.opts 调用 listMerchantOrders 展示并再次调用导出，条件完全一致
    expect(q.opts).toEqual({
      orderNo: 'GC-1',
      status: 'paid',
      from: expect.any(String),
      to: expect.any(String),
    });
  });

  it('9. CSV 中文、逗号、双引号、换行与公式注入转义正确', () => {
    const csv = toCSV(
      [{ v: '测试,商品"新"\n第二行', f: '=1+1' }],
      [
        { key: 'v', label: '商品名称' },
        { key: 'f', label: '公式' },
      ],
    );
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('"测试,商品""新""\n第二行"');
    expect(csv).toContain('"\'=1+1"');
  });

  it('10. CSV 金额与币种格式正确（18800 minor -> 188.00，币种独立列）', () => {
    expect(formatAmountMinor(18800)).toBe('188.00');
    const row = orderToCsvRow(sampleOrder());
    expect(row.amount).toBe('188.00');
    expect(row.pricing_currency).toBe('CNY');

    const csv = toCSV([row], ORDER_CSV_COLUMNS);
    expect(csv).toContain('"188.00"');
    expect(csv).toContain('"CNY"');
    expect(csv).not.toContain('"18800"');
  });

  it('11. 空数据时不产生错误导出', () => {
    expect(toCSV([], ORDER_CSV_COLUMNS)).toBe('');
  });

  it('12. 导出字段不包含未核实的资金数据', () => {
    const labels = ORDER_CSV_COLUMNS.map((c) => c.label).join('|');
    for (const banned of ['手续费', '服务费', '净额', '可提现', '退款', '分账', '结算']) {
      expect(labels).not.toContain(banned);
    }
    const row = orderToCsvRow(sampleOrder());
    expect(Object.keys(row).sort()).toEqual(
      [
        'order_no',
        'status',
        'buyer_email',
        'product_name',
        'amount',
        'pricing_currency',
        'payment_type',
        'paid_at',
        'created_at',
        'entitlement_status',
      ].sort(),
    );
  });

  it('CSV 字段来自真实 API 视图：中文标签、状态、交付权益、支付方式', () => {
    const row = orderToCsvRow(sampleOrder());
    expect(row.status).toBe('已支付');
    expect(row.entitlement_status).toBe('有效');
    expect(row.payment_type).toBe('模拟支付');
    expect(row.order_no).toBe('GC-20261123-C67F1F84');
    expect(row.created_at).toBe('2026-11-23T08:10:00.000Z');

    const unentitled = orderToCsvRow(
      sampleOrder({ has_entitlement: false, entitlement_status: null }),
    );
    expect(unentitled.entitlement_status).toBe('无');
    const revoked = orderToCsvRow(sampleOrder({ entitlement_status: 'revoked' }));
    expect(revoked.entitlement_status).toBe('已撤销');
    const unpaid = orderToCsvRow(sampleOrder({ paid_at: null, is_mock_payment: false }));
    expect(unpaid.paid_at).toBe('');
    expect(unpaid.payment_type).toBe('—');
  });
});

/** MERCHANT-ORDER-CENTER-001: payment-status filter + pagination helpers.
 *  Pure presentation-layer tests; no DB / no network. */
import {
  PAYMENT_STATUS_OPTIONS,
  paymentStatusLabel,
  normalizePage,
  normalizePageSize,
  totalPages,
  pageWindow,
} from './order-filters';

describe('商户订单中心：支付状态展示与筛选（派生自订单状态）', () => {
  it('PAYMENT_STATUS_OPTIONS 含全部值且首项为“全部”', () => {
    expect(PAYMENT_STATUS_OPTIONS[0]).toEqual({ value: '', label: '全部支付状态' });
    const values = PAYMENT_STATUS_OPTIONS.map((o) => o.value);
    expect(values).toContain('paid');
    expect(values).toContain('pending_payment');
    expect(values).toContain('payment_failed');
    expect(values).toContain('cancelled');
  });

  it('支付状态标签复用订单状态口径，不虚构新状态', () => {
    expect(paymentStatusLabel('paid')).toBe('已支付');
    expect(paymentStatusLabel('pending_payment')).toBe('待支付');
    expect(paymentStatusLabel('payment_failed')).toBe('支付失败');
    expect(paymentStatusLabel('cancelled')).toBe('已取消');
    expect(paymentStatusLabel('some_unknown')).toBe('some_unknown');
  });

  it('支付状态作为附加筛选与订单号/状态/日期叠加', () => {
    process.env.TZ = 'UTC';
    const q = buildOrderQuery('GC-20261123-C67F1F84', 'paid', '2026-11-23', '2026-11-23', 'paid');
    expect(q.error).toBeNull();
    expect(q.opts!.orderNo).toBe('GC-20261123-C67F1F84');
    expect(q.opts!.status).toBe('paid');
    expect(q.opts!.paymentStatus).toBe('paid');
    expect(q.opts!.from).toBe('2026-11-23T00:00:00.000Z');
  });

  it('空支付状态不写入查询参数', () => {
    const q = buildOrderQuery('', '', '', '', '   ');
    expect(q.opts).toEqual({});
  });
});

describe('商户订单中心：分页边界与页码窗口', () => {
  it('normalizePage：非法/0/负数 -> 1，合法原样返回', () => {
    expect(normalizePage(0)).toBe(1);
    expect(normalizePage(-3)).toBe(1);
    expect(normalizePage(NaN)).toBe(1);
    expect(normalizePage(2.5)).toBe(1);
    expect(normalizePage(3)).toBe(3);
  });

  it('normalizePageSize：1..100 夹紧，非法 -> 20', () => {
    expect(normalizePageSize(0)).toBe(20);
    expect(normalizePageSize(-1)).toBe(20);
    expect(normalizePageSize(101)).toBe(100);
    expect(normalizePageSize(100)).toBe(100);
    expect(normalizePageSize(20)).toBe(20);
  });

  it('totalPages：0 行为 0 页，按 pageSize 向上取整', () => {
    expect(totalPages(0, 20)).toBe(0);
    expect(totalPages(1, 20)).toBe(1);
    expect(totalPages(20, 20)).toBe(1);
    expect(totalPages(21, 20)).toBe(2);
    expect(totalPages(201, 100)).toBe(3);
  });

  it('pageWindow：少量页全列出，多页用省略号，始终含首尾与当前', () => {
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(1, 0)).toEqual([]);
    const w = pageWindow(5, 10, 1);
    expect(w[0]).toBe(1);
    expect(w[w.length - 1]).toBe(10);
    expect(w).toContain(5);
    expect(w).toContain(null);
  });
});
