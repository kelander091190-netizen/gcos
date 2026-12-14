/** 平台后台辅助页面的配置（示例数据，标注来源与契约依赖） */
export interface SimpleTablePage {
  title: string;
  desc: string;
  breadcrumb: string[];
  cap?: string;
  stats: { label: string; value: string }[];
  columns: string[];
  rows: string[][];
  banner?: string;
  /** 该页应对接的契约端点（METHOD path），用于接口依赖清单与验收核对 */
  apiDeps?: string[];
}

export const compliancePage: SimpleTablePage = {
  title: "身份合规",
  desc: "KYC / KYB 同步 Provider-hosted 状态。GCOS 不自行复制不必要证件；敏感资料 PII 遮罩。",
  breadcrumb: ["平台后台", "主体与合规", "身份合规"],
  stats: [
    { label: "已验证", value: "96" }, { label: "待补件", value: "21" },
    { label: "审核中", value: "14" }, { label: "受限", value: "3" },
  ],
  columns: ["商户", "国家", "KYC/KYB", "requirements_due", "review status", "来源"],
  rows: [
    ["Studio Koto", "JP", "verified", "无", "enabled", "Provider webhook"],
    ["Pixel Forge", "SG", "action_required", "银行证明", "review", "Provider retrieve"],
    ["北纬设计", "CN-HK", "pending", "受益所有人", "draft", "Provider-hosted form"],
    ["Craft & Co.", "AU", "verified", "无", "enabled", "Provider webhook"],
  ],
};

export const storesPage: SimpleTablePage = {
  title: "店铺监管",
  desc: "店铺列表、slug 保留词检查、封禁/恢复。软删除后 slug 进入 90 天冷却期。",
  breadcrumb: ["平台后台", "主体与合规", "店铺监管"],
  stats: [
    { label: "已发布", value: "132" }, { label: "未发布", value: "16" },
    { label: "降级域名", value: "2" }, { label: "已封禁", value: "1" },
  ],
  columns: ["店铺", "slug", "域名", "状态", "风险标记"],
  rows: [
    ["Studio Koto", "koto.gcos.shop", "自定义域名", "已发布", "无"],
    ["Pixel Forge", "pixelforge.gcos.shop", "平台子域名", "已发布", "无"],
    ["Craft & Co.", "craftco.gcos.shop", "自定义域名", "DEGRADED", "DNS 未验证"],
    ["Meridian Art", "meridian.gcos.shop", "平台子域名", "已封禁", "商标投诉"],
  ],
};

export const modProductsPage: SimpleTablePage = {
  title: "商品监管",
  desc: "商品审核、类目准入与内容合规。支持按商品/文件/交付物定位的具体投诉。",
  breadcrumb: ["平台后台", "交易与信任", "商品监管"],
  stats: [
    { label: "在售商品", value: "842" }, { label: "待审核", value: "18" },
    { label: "受限", value: "5" }, { label: "已下架", value: "32" },
  ],
  columns: ["商品", "商户", "类目", "状态", "版本"],
  rows: [
    ["品牌视觉设计套件", "Studio Koto", "设计服务", "已发布", "v4"],
    ["数字插画资源包", "Studio Koto", "数字商品", "受限", "v2"],
    ["UI/UX 委托服务", "Pixel Forge", "设计服务", "已发布", "v7"],
    ["字体授权包", "Craft & Co.", "数字商品", "待审核", "v1"],
  ],
};

export const transactionsPage: SimpleTablePage = {
  title: "交易管理",
  desc: "交易、支付 Intent 与领域事件。金额只显示服务端返回值，支付状态冲突禁止盲重试。",
  breadcrumb: ["平台后台", "交易与信任", "交易管理"],
  cap: "PAYMENT_MOCK",
  stats: [
    { label: "今日交易", value: "428" }, { label: "成功", value: "396" },
    { label: "待处理", value: "24" }, { label: "失败", value: "8" },
  ],
  columns: ["交易参考", "商户", "金额", "币种", "支付状态", "provider"],
  rows: [
    ["txn_8Xk2...a1", "Studio Koto", "299.00", "USD", "succeeded", "Mock"],
    ["txn_7Jm9...c4", "Pixel Forge", "1,200.00", "USD", "processing", "Mock"],
    ["txn_6Hd1...f8", "Studio Koto", "79.00", "USD", "succeeded", "Mock"],
    ["txn_5Gc0...e2", "Craft & Co.", "450.00", "USD", "failed", "Mock"],
  ],
  banner: "当前所有交易为 Mock Provider 模拟，非真实资金流。真实交易需 Provider 书面批准与逐市场审查。",
};

export const disputesPage: SimpleTablePage = {
  title: "工单争议",
  desc: "Ops Ticket / Dispute 完整状态机。当前未 E2E，仅可浏览演示状态。",
  breadcrumb: ["平台后台", "交易与信任", "工单争议"],
  cap: "DISPUTE",
  stats: [
    { label: "开放", value: "7" }, { label: "等待商户", value: "3" },
    { label: "等待 Provider", value: "2" }, { label: "本月关闭", value: "24" },
  ],
  columns: ["工单", "类型", "关联订单", "状态", "升级", "创建"],
  rows: [
    ["DP-0481", "退款争议", "01J8V...L8", "evidence_pending", "support", "2026-11-20"],
    ["DP-0479", "Chargeback", "01J8T...R2", "provider_review", "finance", "2026-11-19"],
    ["OP-0476", "商户工单", "—", "waiting_merchant", "support", "2026-11-18"],
    ["DP-0470", "退款争议", "01J8S...N1", "awaiting_settlement", "finance", "2026-11-15"],
  ],
  banner: "Ops Ticket / Dispute 完整状态机未在 Phase24 E2E 重跑（UNVERIFIED）。可浏览状态，不得标记为已完成。",
};

export const riskPage: SimpleTablePage = {
  title: "风险中心",
  desc: "风险评分、SLA 与告警。Risk/SLA 持久化未接入公开 API，无可用评分不得显示无风险。",
  breadcrumb: ["平台后台", "交易与信任", "风险中心"],
  cap: "RISK_SLA",
  stats: [
    { label: "高风险商户", value: "3" }, { label: "待复核", value: "9" },
    { label: "SLA 预警", value: "2" }, { label: "可用评分", value: "0" },
  ],
  columns: ["对象", "类型", "信号", "评分", "状态"],
  rows: [
    ["Meridian Art", "商户", "商标投诉 x2", "无可用评分", "待复核"],
    ["txn_5Gc0...e2", "交易", "支付失败集中", "无可用评分", "监控中"],
    ["TC-2079", "案件", "Critical 侵权", "无可用评分", "升级 Legal"],
  ],
  banner: "无可用风险评分（不代表无风险）。需 Risk/SLA 持久化接入公开 API 后解除（BLOCKED）。",
};

export const financePage: SimpleTablePage = {
  title: "财务与对账",
  desc: "不可变账本、交易—Provider—settlement 三方对账与差异工单。账本只作审计性子账，不创建可支配商户余额。",
  breadcrumb: ["平台后台", "资金与生态", "财务对账"],
  stats: [
    { label: "本月 GMV", value: "$1,284,930.00" }, { label: "GCOS 收入", value: "$64,246.00" },
    { label: "Provider fee", value: "$18,320.00" }, { label: "差异待处理", value: "2" },
  ],
  columns: ["批次", "交易数", "GMV", "Provider 报告", "差异", "状态"],
  rows: [
    ["REC-2026-11-W4", "312", "$284,930.00", "$284,930.00", "$0.00", "已对账"],
    ["REC-2026-11-W3", "298", "$271,540.00", "$271,320.00", "$220.00", "差异工单"],
    ["REC-2026-11-W2", "286", "$259,880.00", "$259,880.00", "$0.00", "已对账"],
  ],
  banner: "GMV 不得误称 GCOS 营收。金额全部为服务端返回值，前端不参与计算。",
};

export const usersPage: SimpleTablePage = {
  title: "用户管理",
  desc: "Buyer 与平台用户。Buyer Master ID 全链绑定当前返回 401，需邮箱验证 + 显式 Claim + 审计。",
  breadcrumb: ["平台后台", "主体与合规", "用户管理"],
  cap: "BUYER_IDENTITY",
  stats: [
    { label: "注册用户", value: "12,840" }, { label: "已验证", value: "9,210" },
    { label: "待认领订单", value: "23" }, { label: "Guest 会话", value: "148" },
  ],
  columns: ["用户", "邮箱", "身份状态", "订单数", "Master ID"],
  rows: [
    ["Lin Wei", "lin***@mail.com", "verified", "12", "已绑定"],
    ["Guest-8Xk2", "a.ta***@mail.com", "claim_pending", "1", "待验证"],
    ["Chen Yu", "chen***@mail.com", "verified", "8", "已绑定"],
    ["S. Kim", "kim***@mail.com", "claim_pending", "2", "待验证"],
  ],
  banner: "Buyer Master ID 全链绑定当前 401：需邮箱验证、显式 Claim 与账户绑定审计后解除。",
};

export const plansPage: SimpleTablePage = {
  title: "套餐订阅",
  desc: "套餐与费率政策版本化。旧订单继续引用创建时的快照，政策更新记录生效时间。",
  breadcrumb: ["平台后台", "资金与生态", "套餐订阅"],
  stats: [
    { label: "活跃订阅", value: "96" }, { label: "月费收入", value: "$28,400.00" },
    { label: "试用中", value: "18" }, { label: "费率版本", value: "v7" },
  ],
  columns: ["套餐", "月费", "费率", "订阅数", "状态"],
  rows: [
    ["Starter", "$0.00", "抽成 5%", "62", "活跃"],
    ["Growth", "$29.00", "抽成 3.5%", "28", "活跃"],
    ["Scale", "$99.00", "抽成 2%", "6", "活跃"],
    ["Enterprise", "定制", "定制", "0", "P2 未开放"],
  ],
};

export const notificationsPage: SimpleTablePage = {
  title: "通知管理",
  desc: "平台通知模板与投递。邮件/非关键通知最多 5 次指数退避重试，失败进入 DLQ。",
  breadcrumb: ["平台后台", "系统", "通知管理"],
  stats: [
    { label: "今日投递", value: "3,420" }, { label: "成功", value: "3,398" },
    { label: "重试中", value: "18" }, { label: "DLQ", value: "4" },
  ],
  columns: ["模板", "渠道", "触发事件", "状态", "投递率"],
  rows: [
    ["订单付款成功", "email", "first_paid_order", "启用", "99.6%"],
    ["退款状态更新", "email", "refund.decided", "启用", "98.9%"],
    ["商户待补件", "in-app", "provider.action_required", "启用", "100%"],
    ["结算失败告警", "email", "payout.failed", "启用", "97.2%"],
  ],
};

export const auditPage: SimpleTablePage = {
  title: "权限审计",
  desc: "审计日志与越权检测。管理员跨租户访问须有明确权限、原因、限时授权与审计。",
  breadcrumb: ["平台后台", "系统", "权限审计"],
  stats: [
    { label: "今日事件", value: "8,420" }, { label: "高风险操作", value: "12" },
    { label: "越权拦截", value: "3" }, { label: "maker-checker", value: "6" },
  ],
  columns: ["时间", "操作者", "动作", "资源", "风险"],
  rows: [
    ["2026-11-22 09:14", "admin_03", "merchant.review.approve", "T-1036", "中"],
    ["2026-11-22 08:52", "admin_01", "owner.transfer.initiate", "T-1042", "高"],
    ["2026-11-21 17:30", "system", "rls.denied", "order:01J8X...K3", "高"],
    ["2026-11-21 16:08", "finance_02", "refund.approve", "RF-0029", "高"],
  ],
};
