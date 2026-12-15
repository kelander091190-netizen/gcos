/**
 * 演示数据层。所有数据仅为 UI 展示，标注 DEMO_SEED。
 * 契约正文（03_API_CONTRACT.json）到位后，由 api-client 的真实实现替换。
 * 金额均为服务端格式的字符串，前端不参与计算。
 */
export const DEMO_SEED = "DEMO_SEED · 非真实业务数据";

export const merchantStats = [
  { label: "GMV（商品交易额）", value: "$128,430.00", delta: "+12.4%", hint: "近 30 天 · 非 GCOS 营收", icon: "wallet" },
  { label: "有效订单", value: "1,284", delta: "+8.1%", hint: "含 Mock 支付", icon: "bag" },
  { label: "买家平台服务费", value: "$6,421.50", delta: "+12.4%", hint: "服务端返回值", icon: "percent" },
  { label: "待处理事项", value: "7", delta: undefined, hint: "3 项被 BLOCKED", icon: "bell" },
];

export type OrderStatus =
  | "PENDING_PAYMENT"
  | "PAID"
  | "IN_PROGRESS"
  | "WAITING_BUYER_REVIEW"
  | "DELIVERED_ACCEPTED"
  | "REFUND_REQUESTED";

export interface OrderRow {
  id: string;
  customer: string;
  product: string;
  amount: string;
  currency: string;
  status: OrderStatus;
  created: string;
}

export const orders: OrderRow[] = [
  { id: "01J8X...K3", customer: "Lin Wei", product: "品牌视觉设计套件", amount: "299.00", currency: "USD", status: "PAID", created: "2026-11-20 14:32" },
  { id: "01J8X...K9", customer: "A. Tanaka", product: "数字插画资源包", amount: "79.00", currency: "USD", status: "IN_PROGRESS", created: "2026-11-20 11:08" },
  { id: "01J8W...Q1", customer: "Chen Yu", product: "UI/UX 委托服务", amount: "1,200.00", currency: "USD", status: "WAITING_BUYER_REVIEW", created: "2026-11-19 09:47" },
  { id: "01J8W...P7", customer: "M. Singh", product: "电商产品摄影", amount: "450.00", currency: "USD", status: "PENDING_PAYMENT", created: "2026-11-19 08:15" },
  { id: "01J8V...M2", customer: "Nguyen T.", product: "字体授权包", amount: "59.00", currency: "USD", status: "DELIVERED_ACCEPTED", created: "2026-11-18 16:20" },
  { id: "01J8V...L8", customer: "S. Kim", product: "数字插画资源包", amount: "79.00", currency: "USD", status: "REFUND_REQUESTED", created: "2026-11-18 13:05" },
];

export const statusTone: Record<OrderStatus, "slate" | "brand" | "green" | "amber" | "red" | "blue"> = {
  PENDING_PAYMENT: "amber",
  PAID: "blue",
  IN_PROGRESS: "brand",
  WAITING_BUYER_REVIEW: "amber",
  DELIVERED_ACCEPTED: "green",
  REFUND_REQUESTED: "red",
};

export const statusLabel: Record<OrderStatus, string> = {
  PENDING_PAYMENT: "待付款",
  PAID: "已付款",
  IN_PROGRESS: "制作中",
  WAITING_BUYER_REVIEW: "待买家验收",
  DELIVERED_ACCEPTED: "已验收",
  REFUND_REQUESTED: "退款申请中",
};

export interface ProductRow {
  id: string;
  name: string;
  type: "数字商品" | "委托服务";
  price: string;
  currency: string;
  status: "已发布" | "草稿" | "已下架";
  version: string;
}

export const products: ProductRow[] = [
  { id: "PRD-001", name: "品牌视觉设计套件", type: "数字商品", price: "299.00", currency: "USD", status: "已发布", version: "v4" },
  { id: "PRD-002", name: "数字插画资源包", type: "数字商品", price: "79.00", currency: "USD", status: "已发布", version: "v2" },
  { id: "PRD-003", name: "UI/UX 委托服务", type: "委托服务", price: "1,200.00", currency: "USD", status: "已发布", version: "v7" },
  { id: "PRD-004", name: "电商产品摄影", type: "委托服务", price: "450.00", currency: "USD", status: "草稿", version: "draft-3" },
  { id: "PRD-005", name: "字体授权包", type: "数字商品", price: "59.00", currency: "USD", status: "已下架", version: "v1" },
];

export interface MerchantRow {
  id: string;
  name: string;
  slug: string;
  country: string;
  onboarding: "draft" | "action_required" | "enabled";
  gcosReview: "通过" | "待审" | "拒绝";
  store: "已发布" | "未发布";
}

export const platformMerchants: MerchantRow[] = [
  { id: "示例租户", name: "示例商户", slug: "example.invalid", country: "JP", onboarding: "enabled", gcosReview: "通过", store: "已发布" },
  { id: "T-1039", name: "Pixel Forge", slug: "shop-b.example.invalid", country: "SG", onboarding: "action_required", gcosReview: "通过", store: "已发布" },
  { id: "T-1036", name: "北纬设计", slug: "shop-e.example.invalid", country: "CN-HK", onboarding: "draft", gcosReview: "待审", store: "未发布" },
  { id: "T-1031", name: "Craft & Co.", slug: "shop-c.example.invalid", country: "AU", onboarding: "enabled", gcosReview: "通过", store: "已发布" },
  { id: "T-1028", name: "Meridian Art", slug: "shop-d.example.invalid", country: "US", onboarding: "enabled", gcosReview: "拒绝", store: "未发布" },
];

export interface TrustCaseRow {
  id: string;
  subject: string;
  type: string;
  status: string;
  severity: "Critical" | "High" | "Normal";
  filed: string;
}

export const trustCases: TrustCaseRow[] = [
  { id: "TC-2081", subject: "疑似未授权使用插画作品", type: "版权侵权", status: "triage", severity: "High", filed: "2026-11-20" },
  { id: "TC-2079", subject: "品牌商标冒用投诉", type: "商标", status: "merchant_notified", severity: "Critical", filed: "2026-11-19" },
  { id: "TC-2076", subject: "数字文件内容不符", type: "内容合规", status: "needs_information", severity: "Normal", filed: "2026-11-18" },
  { id: "TC-2070", subject: "重复侵权复核", type: "版权侵权", status: "under_review", severity: "High", filed: "2026-11-15" },
];

export interface PayoutRow {
  reference: string;
  date: string;
  amount: string;
  currency: string;
  status: "completed" | "pending" | "failed";
  source: "Provider reported";
}

export const payouts: PayoutRow[] = [
  { reference: "po_8Xk2...a1", date: "2026-11-15", amount: "8,420.00", currency: "USD", status: "completed", source: "Provider reported" },
  { reference: "po_7Jm9...c4", date: "2026-11-08", amount: "6,180.00", currency: "USD", status: "completed", source: "Provider reported" },
  { reference: "po_6Hd1...f8", date: "2026-11-22", amount: "2,940.00", currency: "USD", status: "pending", source: "Provider reported" },
];

// 委托服务 8 态（PRD D4）
export const serviceStates = [
  "PENDING_CONFIRMATION",
  "READY_TO_START",
  "IN_PROGRESS",
  "WAITING_BUYER_REVIEW",
  "REVISION_REQUESTED",
  "REVISION_EXHAUSTED",
  "DELIVERED_ACCEPTED",
] as const;

// Trust 案件 13 态（PRD J3）
export const trustStates = [
  "submitted", "needs_information", "triage", "temporarily_restricted",
  "merchant_notified", "counter_notice_received", "under_review",
  "upheld", "reinstated", "appealed", "closed",
] as const;
