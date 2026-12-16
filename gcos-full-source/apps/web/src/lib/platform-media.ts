/**
 * 平台 Media 只读监控的契约与纯函数。
 *
 * 后端权威来源：`apps/api/src/media/platform-media.controller.ts`
 * - `@Controller('platform/media')` → 满路径 `/api/v1/platform/media/<subdomain>`
 * - 8 条只读 GET：overview / channels / assets / distributions / analytics / growth / leads / attribution
 * - 每条 handler 均为 `@RequirePlatform('platform:ops:media:read')`
 * - 响应信封 `{ ok: true, data: PlatformMediaEnvelope, request_id }`，其中
 *   `data = { subdomain, read_only: true, cross_tenant: true, tenant_scoped: true, items: unknown[], not_implemented: boolean }`
 * - 每行均带 `tenant_id`；`not_implemented = items.length === 0`（空子域不是错误）
 *
 * 口径：
 * - 字段名一律以 controller 的 SELECT 列名为准（snake_case）。
 * - 字段缺失显示「服务端未返回」；null 显示 null；绝不补 0、不推断。
 * - 金额只用 `@gcos/shared` 的 `presentMoney`（按显式币种小数位），不固定除以 100。
 */
import { presentMoney } from "@gcos/shared";

export type Row = Record<string, unknown>;

export const PLATFORM_MEDIA_PERMISSION = "platform:ops:media:read";

export const PLATFORM_MEDIA_ENDPOINTS = Object.freeze({
  overview: "/platform/media/overview",
  channels: "/platform/media/channels",
  assets: "/platform/media/assets",
  distributions: "/platform/media/distributions",
  analytics: "/platform/media/analytics",
  growth: "/platform/media/growth",
  leads: "/platform/media/leads",
  attribution: "/platform/media/attribution",
});

export type PlatformMediaSubdomain = keyof typeof PLATFORM_MEDIA_ENDPOINTS;

export interface PlatformMediaEnvelope {
  readonly subdomain: string;
  readonly readOnly: boolean | null;
  readonly crossTenant: boolean | null;
  readonly tenantScoped: boolean | null;
  readonly items: Row[];
  readonly notImplemented: boolean;
}

export interface PlatformMediaColumn {
  readonly key: string;
  readonly label: string;
  readonly kind?: "money";
}

export interface PlatformMediaSection {
  readonly subdomain: PlatformMediaSubdomain;
  readonly title: string;
  readonly purpose: string;
  readonly columns: readonly PlatformMediaColumn[];
}

const TENANT: PlatformMediaColumn = { key: "tenant_id", label: "租户" };

/** 列与 controller SELECT 列表逐列对应。 */
export const PLATFORM_MEDIA_SECTIONS: readonly PlatformMediaSection[] = [
  {
    subdomain: "overview",
    title: "总览（跨租户计数）",
    purpose: "各租户渠道/素材/分发/线索/流量事件计数与风险信号",
    columns: [
      TENANT,
      { key: "channels", label: "渠道数" },
      { key: "connected_channels", label: "已连接渠道" },
      { key: "assets", label: "素材数" },
      { key: "distributions", label: "分发数" },
      { key: "in_flight", label: "进行中" },
      { key: "reconciliation_required", label: "待对账" },
      { key: "dead_letter", label: "死信" },
      { key: "leads", label: "线索数" },
      { key: "traffic_events", label: "流量事件" },
    ],
  },
  {
    subdomain: "channels",
    title: "渠道健康",
    purpose: "各租户渠道账号连接态与最近健康检查时间",
    columns: [
      TENANT,
      { key: "id", label: "渠道 ID" },
      { key: "provider_code", label: "Provider" },
      { key: "status", label: "状态" },
      { key: "display_name", label: "名称" },
      { key: "auth_mode", label: "授权方式" },
      { key: "last_health_check_at", label: "最近健康检查" },
      { key: "created_at", label: "创建时间" },
    ],
  },
  {
    subdomain: "assets",
    title: "素材与文件扫描",
    purpose: "素材状态、版本与分类（只读；不含文件内容）",
    columns: [
      TENANT,
      { key: "id", label: "素材 ID" },
      { key: "title", label: "标题" },
      { key: "status", label: "状态" },
      { key: "current_version", label: "当前版本" },
      { key: "category", label: "分类" },
      { key: "created_at", label: "创建时间" },
      { key: "updated_at", label: "更新时间" },
    ],
  },
  {
    subdomain: "distributions",
    title: "分发积压 / 失败 / 待对账",
    purpose: "分发状态、尝试次数、代次、外部状态与错误码（只读）",
    columns: [
      TENANT,
      { key: "id", label: "分发 ID" },
      { key: "asset_id", label: "素材 ID" },
      { key: "channel_account_id", label: "渠道 ID" },
      { key: "status", label: "状态" },
      { key: "attempt_count", label: "已尝试" },
      { key: "max_attempts", label: "最大尝试" },
      { key: "generation", label: "代次" },
      { key: "reconciliation_required", label: "需对账" },
      { key: "external_status", label: "外部状态" },
      { key: "error_code", label: "错误码" },
      { key: "next_attempt_at", label: "下次尝试" },
      { key: "updated_at", label: "更新时间" },
    ],
  },
  {
    subdomain: "analytics",
    title: "流量与异常",
    purpose: "曝光/点击/访问、MOCK 事件数、去重前后事件数（只读）",
    columns: [
      TENANT,
      { key: "impressions", label: "曝光" },
      { key: "clicks", label: "点击" },
      { key: "visits", label: "访问" },
      { key: "mock_events", label: "MOCK 事件" },
      { key: "raw_events", label: "原始事件" },
      { key: "distinct_events", label: "去重后事件" },
      { key: "deduplicated_events", label: "去重剔除" },
    ],
  },
  {
    subdomain: "growth",
    title: "增长转化",
    purpose: "线索数、已转化数、归因订单数（只读）",
    columns: [
      TENANT,
      { key: "leads", label: "线索数" },
      { key: "converted", label: "已转化" },
      { key: "attributed_orders", label: "归因订单" },
    ],
  },
  {
    subdomain: "leads",
    title: "Lead 处理",
    purpose: "线索同意/过期/匿名化计数（只读；不含联系人明文）",
    columns: [
      TENANT,
      { key: "leads", label: "线索数" },
      { key: "consented", label: "已同意" },
      { key: "expired", label: "已过期" },
      { key: "anonymized", label: "已匿名化" },
    ],
  },
  {
    subdomain: "attribution",
    title: "归因收入",
    purpose: "按归因模型汇总的订单数与归因收入（最小货币单位 + 显式币种）",
    columns: [
      TENANT,
      { key: "model", label: "归因模型" },
      { key: "orders", label: "订单数" },
      { key: "attributed_revenue_minor", label: "归因收入", kind: "money" },
      { key: "currency", label: "币种" },
    ],
  },
];

/** 严格解析信封：items 不是数组即视为契约不符（fail-closed → 交给页面显示错误）。 */
export function parsePlatformMediaEnvelope(raw: unknown): PlatformMediaEnvelope | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Row;
  if (!Array.isArray(row.items)) return null;
  const items: Row[] = [];
  for (const item of row.items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return null;
    items.push(item as Row);
  }
  return {
    subdomain: typeof row.subdomain === "string" ? row.subdomain : "",
    readOnly: typeof row.read_only === "boolean" ? row.read_only : null,
    crossTenant: typeof row.cross_tenant === "boolean" ? row.cross_tenant : null,
    tenantScoped: typeof row.tenant_scoped === "boolean" ? row.tenant_scoped : null,
    items,
    // 服务端语义：not_implemented = items.length === 0；服务端未返回该字段时按 items 是否为空如实推导为显示提示，不伪造数据。
    notImplemented: typeof row.not_implemented === "boolean" ? row.not_implemented : items.length === 0,
  };
}

/** 缺失字段显示「服务端未返回」；null 原样显示 null；对象/数组序列化。 */
export function cellText(row: Row, key: string): string {
  if (!Object.prototype.hasOwnProperty.call(row, key)) return "服务端未返回";
  const value = row[key];
  if (value === undefined) return "服务端未返回";
  if (value === null) return "null";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

/** 归因收入：bigint 可能以字符串返回；只用 presentMoney，非法则如实标注。 */
export function moneyCellText(row: Row, key: string, currencyKey = "currency"): string {
  if (!Object.prototype.hasOwnProperty.call(row, key) || row[key] === undefined) return "服务端未返回";
  const raw = row[key];
  if (raw === null) return "null";
  const numeric = typeof raw === "number" ? raw : typeof raw === "string" && /^-?\d+$/.test(raw) ? Number(raw) : NaN;
  if (!Number.isFinite(numeric) || !Number.isSafeInteger(numeric)) {
    return `金额不可用（原值：${String(raw)}）`;
  }
  const currency = row[currencyKey];
  const presented = presentMoney(numeric, currency);
  if (presented.valid && presented.displayAmount) return presented.displayAmount;
  return `金额不可用（${presented.issue ?? "INVALID"}）`;
}

/** 信封级只读标记缺失时显示「服务端未返回」，不假设 true。 */
export function envelopeFlag(value: boolean | null | undefined): string {
  if (value === true) return "是";
  if (value === false) return "否";
  return "服务端未返回";
}
