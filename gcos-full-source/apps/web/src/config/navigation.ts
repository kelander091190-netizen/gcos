import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard, Store, Globe, Package, ShoppingBag, Truck, Users,
  RotateCcw, Wallet, BarChart3, ShieldCheck, Bell, Settings, LayoutTemplate,
  Building2, UserCheck, Tags, ArrowLeftRight,
  LifeBuoy, AlertTriangle, Coins, Plug, Activity,
  ScrollText, SlidersHorizontal, Zap, PenTool, Layers, FileText, Gavel,
  Fingerprint, UserCog, ReceiptText, Scale, Archive, Calculator, MailCheck,
  Radio, Images, Send, TrendingUp, Target, UserPlus, Inbox,
} from "lucide-react";

/**
 * 导航配置严格对齐 Frontend Handoff Package 的 77 页真实路由清单
 * （02_ROUTE_AND_PAGE_MANIFEST.csv）。
 * 不得新增非契约路由；契约外功能（Provider / 套餐 / 模板）以页面内 Tab 承载。
 */

export interface NavItem {
  label: string;
  href: string;
  icon: LucideIcon;
  badge?: string;
  /** 该模块的能力状态（用于 UI 收敛标识） */
  cap?: string;
  children?: NavItem[];
}

export interface NavGroup {
  title: string;
  items: NavItem[];
}

/** 商户后台导航 —— /dashboard/*，26 条契约路由 */
export const merchantNav: NavGroup[] = [
  {
    title: "概览",
    items: [{ label: "经营仪表盘", href: "/dashboard", icon: LayoutDashboard, cap: "ANALYTICS" }],
  },
  {
    title: "交易",
    items: [
      { label: "商品管理", href: "/dashboard/products", icon: Package },
      { label: "订单管理", href: "/dashboard/orders", icon: ShoppingBag, badge: "4" },
      { label: "履约中心", href: "/dashboard/fulfillment", icon: Truck, cap: "DIGITAL_FULFILLMENT" },
      { label: "数字文件", href: "/dashboard/files", icon: FileText, cap: "CLAMAV" },
    ],
  },
  {
    title: "客户与售后",
    items: [
      { label: "客户管理", href: "/dashboard/customers", icon: Users, cap: "BUYER_IDENTITY" },
      { label: "售后退款", href: "/dashboard/refunds", icon: RotateCcw, badge: "1", cap: "REFUND" },
      { label: "售后工单", href: "/dashboard/tickets", icon: LifeBuoy, cap: "OPS_TICKET" },
      { label: "争议处理", href: "/dashboard/disputes", icon: Gavel, cap: "DISPUTE" },
    ],
  },
  {
    title: "内容与流量 Media",
    items: [
      { label: "Media 总览", href: "/dashboard/media", icon: Radio },
      { label: "渠道中心", href: "/dashboard/media/channels", icon: Target },
      { label: "内容资产", href: "/dashboard/media/assets", icon: Images },
      { label: "分发中心", href: "/dashboard/media/distributions", icon: Send },
      { label: "流量分析", href: "/dashboard/media/analytics", icon: TrendingUp },
      { label: "增长洞察", href: "/dashboard/media/growth", icon: TrendingUp },
      { label: "线索管理", href: "/dashboard/media/leads", icon: UserPlus },
      { label: "归因与活动", href: "/dashboard/media/attribution", icon: Target },
    ],
  },
  {
    title: "资金与数据",
    items: [
      { label: "交易与财务", href: "/dashboard/transactions", icon: ArrowLeftRight },
      { label: "收款结算", href: "/dashboard/settlement", icon: Wallet, cap: "PAYOUT" },
      { label: "经营报表", href: "/dashboard/reports", icon: BarChart3, cap: "ANALYTICS" },
    ],
  },
  {
    title: "店铺与建站",
    items: [
      { label: "店铺设置", href: "/dashboard/store", icon: Store },
      { label: "建站工作台", href: "/dashboard/website", icon: Globe, badge: "W1–W3", cap: "W3_EDITOR" },
    ],
  },
  {
    title: "设置",
    items: [
      { label: "设置总览", href: "/dashboard/settings", icon: Settings },
      { label: "商户资料", href: "/dashboard/settings/profile", icon: Building2 },
      { label: "身份认证", href: "/dashboard/settings/identity", icon: Fingerprint, cap: "KYC_KYB" },
      { label: "Provider 账户", href: "/dashboard/settings/provider", icon: Plug, cap: "PROVIDER" },
      { label: "团队权限", href: "/dashboard/settings/team", icon: UserCog, cap: "TEAM" },
      { label: "账户安全", href: "/dashboard/settings/account", icon: ShieldCheck, cap: "MFA" },
      { label: "订阅与权益", href: "/dashboard/settings/subscription", icon: ReceiptText, cap: "ENTITLEMENT" },
      { label: "费率模拟", href: "/dashboard/settings/fee-simulation", icon: Calculator, cap: "FEE_RULES" },
      { label: "租户导出与关闭", href: "/dashboard/settings/tenant-lifecycle", icon: Archive, cap: "ENTITLEMENT" },
      { label: "通知偏好", href: "/dashboard/settings/notification-preferences", icon: MailCheck, cap: "OPS" },
      { label: "通知中心", href: "/dashboard/notifications", icon: Bell },
    ],
  },
];

/** 平台后台导航 —— /platform/*，24 条契约路由（/platform/login 独立于应用壳） */
export const platformNav: NavGroup[] = [
  {
    title: "概览",
    items: [{ label: "平台总览", href: "/platform", icon: LayoutDashboard, cap: "ANALYTICS" }],
  },
  {
    title: "主体与合规",
    items: [
      { label: "商户管理", href: "/platform/merchants", icon: Building2, cap: "MERCHANT_REVIEW" },
      { label: "商户审核", href: "/platform/merchant-reviews", icon: Scale, cap: "MERCHANT_REVIEW" },
      { label: "身份审核", href: "/platform/identity/cases", icon: Fingerprint, cap: "KYC_KYB" },
      { label: "店铺监管", href: "/platform/stores", icon: Store },
      { label: "商品观察", href: "/platform/products", icon: Tags },
      { label: "用户管理", href: "/platform/users", icon: UserCheck, cap: "BUYER_IDENTITY" },
    ],
  },
  {
    title: "交易与信任",
    items: [
      { label: "订单观察", href: "/platform/orders", icon: ShoppingBag },
      { label: "退款审批", href: "/platform/refunds", icon: RotateCcw, cap: "REFUND" },
      { label: "争议与 T&S", href: "/platform/disputes", icon: Gavel, badge: "3", cap: "DISPUTE" },
      { label: "运营任务中心", href: "/platform/tickets", icon: LifeBuoy, cap: "OPS_TICKET" },
      { label: "SLA 超时", href: "/platform/sla", icon: AlertTriangle, cap: "RISK_SLA" },
      { label: "风险与 SLA", href: "/platform/risk", icon: AlertTriangle, cap: "RISK_SLA" },
    ],
  },
  {
    title: "财务",
    items: [
      { label: "财务账本", href: "/platform/ledger", icon: Coins, cap: "LEDGER" },
      { label: "对账观察", href: "/platform/reconciliation", icon: ReceiptText, cap: "RECONCILIATION" },
    ],
  },
  {
    title: "治理与运维",
    items: [
      { label: "审计查询", href: "/platform/audit", icon: ScrollText, cap: "AUDIT" },
      { label: "操作审计", href: "/platform/operations-audit", icon: ScrollText, cap: "AUDIT" },
      { label: "角色权限", href: "/platform/roles", icon: Scale, cap: "RBAC" },
      { label: "运营报表", href: "/platform/reports", icon: BarChart3 },
      { label: "通知管理", href: "/platform/notifications", icon: Bell },
      { label: "事故中心", href: "/platform/incidents", icon: AlertTriangle, cap: "OPS" },
      { label: "系统运维", href: "/platform/system", icon: Activity, cap: "RUNTIME" },
      { label: "任务中心", href: "/platform/ops/tasks", icon: Activity, cap: "OPS" },
      { label: "Outbox 自动化", href: "/platform/outbox", icon: Inbox, cap: "OPS" },
      { label: "SLA 自动化", href: "/platform/sla/automation", icon: Activity, cap: "OPS" },
      { label: "Media 监控", href: "/platform/media", icon: Activity, cap: "OPS" },
      { label: "平台设置", href: "/platform/settings", icon: SlidersHorizontal },
      { label: "功能开关", href: "/platform/settings/feature-flags", icon: SlidersHorizontal, cap: "OPS" },
    ],
  },
];

/** 建站工作台内部导航（/dashboard/website/*） */
export const siteNav: NavItem[] = [
  { label: "建站总览", href: "/dashboard/website", icon: LayoutDashboard },
  { label: "W1 快速建站", href: "/dashboard/website/quick", icon: Zap },
  { label: "W2 模板建站", href: "/dashboard/website/template", icon: Layers },
  { label: "W3 可视化编辑", href: "/dashboard/website/editor", icon: PenTool, badge: "核心", cap: "W3_EDITOR" },
  { label: "模板中心", href: "/dashboard/website/templates", icon: LayoutTemplate },
];

/** 页面—API 依赖的唯一来源：Frontend Handoff Package 08_PAGE_API_MAPPING.csv */
