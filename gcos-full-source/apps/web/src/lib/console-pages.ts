import type { SimpleTablePage } from "./admin-pages";

/**
 * 缺失页面配置。所有 apiDeps 均取自 03_API_CONTRACT.json 的真实路径，
 * 不含任何自造端点。rows 为示例数据，界面已标注。
 */

// ============ 商户后台 ============

export const merchantDisputesPage: SimpleTablePage = {
  title: "争议处理",
  desc: "买家争议与证据提交。当前仅创建与列表有证据，完整处理与决策状态机未 E2E。",
  breadcrumb: ["商户后台", "客户与售后", "争议处理"],
  cap: "DISPUTE",
  banner:
    "Dispute 完整状态机（证据关联、处理、决策、审计）未完成 E2E，界面为展示态。涉及资金处置的裁决须由平台侧执行。",
  stats: [
    { label: "待响应", value: "2" },
    { label: "处理中", value: "1" },
    { label: "本月已结", value: "5" },
    { label: "涉及金额", value: "$1,940" },
  ],
  columns: ["争议编号", "订单", "类型", "买家", "金额", "状态"],
  rows: [
    ["DSP-2041", "ORD-88213", "未收到交付", "S. Kim", "$158.00", "待响应"],
    ["DSP-2038", "ORD-88190", "商品描述不符", "A. Tanaka", "$316.00", "待响应"],
    ["DSP-2031", "ORD-88102", "重复扣款", "Chen Yu", "$1,200.00", "处理中"],
    ["DSP-2018", "ORD-88044", "服务范围分歧", "Lin Wei", "$266.00", "已结案"],
  ],
  apiDeps: ["GET /merchant/ops/disputes", "GET /merchant/ops/disputes/:id"],
};

export const merchantFilesPage: SimpleTablePage = {
  title: "数字文件",
  desc: "数字商品交付文件与扫描状态。空扫描结果不得视为安全，被隔离文件不可下载。",
  breadcrumb: ["商户后台", "交易", "数字文件"],
  cap: "CLAMAV",
  banner:
    "ClamAV 实际扫描未接入（BLOCKED_EXTERNAL）：当前无隔离扫描环境与 Worker，扫描状态不可视为安全检查结论。",
  stats: [
    { label: "文件总数", value: "128" },
    { label: "已确认", value: "104" },
    { label: "待扫描", value: "21" },
    { label: "已隔离", value: "3" },
  ],
  columns: ["文件", "关联商品", "类型", "大小", "扫描状态"],
  rows: [
    ["brand-kit-v3.zip", "品牌视觉设计套件", "ZIP", "184 MB", "已确认"],
    ["font-license.pdf", "字体授权包", "PDF", "2.1 MB", "已确认"],
    ["illustration-pack.7z", "数字插画资源包", "7Z", "—", "待扫描"],
    ["legacy-icon-set.zip", "图标合集", "ZIP", "96 MB", "已隔离"],
  ],
  apiDeps: [
    "GET /files/",
    "GET /files/:id",
    "POST /files/upload-intent",
    "POST /files/:id/confirm",
    "POST /files/:id/rescan",
    "GET /files/:id/download-url",
  ],
};

export const merchantTicketsPage: SimpleTablePage = {
  title: "售后工单",
  desc: "买家售后请求与商户响应。工单完整状态机（分配、变更、备注）尚未 E2E。",
  breadcrumb: ["商户后台", "客户与售后", "售后工单"],
  cap: "OPS_TICKET",
  banner:
    "Ops Ticket 目前仅有创建、列表与重启读取有证据；分配、状态变更、备注与关联的完整流程未 E2E。",
  stats: [
    { label: "待处理", value: "3" },
    { label: "处理中", value: "2" },
    { label: "今日新增", value: "4" },
    { label: "平均响应", value: "3.2h" },
  ],
  columns: ["工单号", "主题", "买家", "优先级", "状态", "更新时间"],
  rows: [
    ["TK-5521", "下载链接失效", "S. Kim", "高", "待处理", "12 分钟前"],
    ["TK-5518", "服务交付延期咨询", "Lin Wei", "中", "处理中", "1 小时前"],
    ["TK-5509", "发票信息修改", "A. Tanaka", "低", "待处理", "3 小时前"],
    ["TK-5490", "请求重新发送授权文件", "Chen Yu", "中", "已解决", "昨天"],
  ],
  apiDeps: [
    "GET /merchant/ops/tickets",
    "GET /merchant/ops/tickets/:id",
    "POST /merchant/ops/tickets/:id/reply",
    "POST /merchant/ops/tickets/:id/reopen",
  ],
};

export const merchantTransactionsPage: SimpleTablePage = {
  title: "交易与财务",
  desc: "交易流水与财务观察。金额一律展示服务端返回值，前端不参与任何计算。",
  breadcrumb: ["商户后台", "资金与数据", "交易与财务"],
  cap: "LEDGER",
  stats: [
    { label: "本月交易", value: "186" },
    { label: "成交额", value: "$28,410.00" },
    { label: "退款额", value: "$1,940.00" },
    { label: "待结算", value: "$6,220.00" },
  ],
  columns: ["交易号", "订单", "类型", "金额", "币种", "状态"],
  rows: [
    ["TXN-99012", "ORD-88213", "支付", "$158.00", "USD", "已捕获"],
    ["TXN-99010", "ORD-88190", "支付", "$316.00", "USD", "已捕获"],
    ["TXN-99004", "ORD-88102", "退款", "−$1,200.00", "USD", "处理中"],
    ["TXN-98991", "ORD-88044", "支付", "$266.00", "USD", "已捕获"],
  ],
  apiDeps: ["GET /merchant/transactions"],
};

export const merchantIdentityPage: SimpleTablePage = {
  title: "身份认证",
  desc: "KYC / KYB 状态与身份案例。GCOS 不复制不必要证件，敏感资料 PII 遮罩。",
  breadcrumb: ["商户后台", "设置", "身份认证"],
  cap: "KYC_KYB",
  stats: [
    { label: "KYC 状态", value: "已验证" },
    { label: "KYB 状态", value: "审核中" },
    { label: "待补件", value: "1" },
    { label: "案例", value: "2" },
  ],
  columns: ["事项", "类型", "状态", "更新时间", "来源"],
  rows: [
    ["受益所有人声明", "KYB", "审核中", "2 天前", "Provider-hosted form"],
    ["银行账户证明", "KYB", "待补件", "5 天前", "Provider retrieve"],
    ["身份文件核验", "KYC", "已验证", "上月", "Provider webhook"],
    ["地址证明", "KYC", "已验证", "上月", "Provider webhook"],
  ],
  apiDeps: [
    "GET /merchant/kyb/status",
    "GET /merchant/kyb/history",
    "GET /merchant/identity/cases",
    "GET /merchant/identity/binding",
    "POST /merchant/kyb/resubmit",
  ],
};

export const merchantProfilePage: SimpleTablePage = {
  title: "商户资料",
  desc: "商户主体信息与对外展示资料。修改主体信息可能触发重新审核。",
  breadcrumb: ["商户后台", "设置", "商户资料"],
  stats: [
    { label: "商户名称", value: "Studio Koto" },
    { label: "主体类型", value: "个体事业主" },
    { label: "所属市场", value: "日本" },
    { label: "资料完整度", value: "92%" },
  ],
  columns: ["字段", "当前值", "可见性", "更新时间"],
  rows: [
    ["商户名称", "Studio Koto", "公开", "3 天前"],
    ["联系邮箱", "owner@studio.com", "仅平台", "3 天前"],
    ["经营类目", "数字商品 / 设计服务", "公开", "上月"],
    ["注册地址", "Tokyo, JP", "仅平台", "上月"],
  ],
  apiDeps: ["GET /merchant/profile", "PATCH /merchant/profile", "GET /merchant/overview"],
};

export const merchantProviderPage: SimpleTablePage = {
  title: "Provider 账户",
  desc: "支付服务商账户绑定与能力。真实资金流需逐市场批准，未批准能力一律不可用。",
  breadcrumb: ["商户后台", "设置", "Provider 账户"],
  cap: "PROVIDER",
  banner:
    "真实 Provider 未授权：账户绑定与激活需合同、Sandbox 与逐市场法律/税务批准后单独授权，当前不发起真实资金流。",
  stats: [
    { label: "绑定状态", value: "未激活" },
    { label: "能力", value: "0 项" },
    { label: "结算币种", value: "USD" },
    { label: "账户", value: "1" },
  ],
  columns: ["能力", "状态", "市场", "说明"],
  rows: [
    ["card_payments", "未批准", "JP", "需支付服务商书面批准"],
    ["bank_transfer", "未批准", "JP", "需完成 KYB 复审"],
    ["payout", "未批准", "—", "需激活绑定后评估"],
    ["refund", "未批准", "—", "依赖权威证据链"],
  ],
  apiDeps: [
    "GET /merchant/provider-account/",
    "POST /merchant/provider-account/",
    "GET /merchant/provider-account/binding",
    "POST /merchant/provider-account/binding/activate",
    "GET /merchant/provider-account/capabilities",
  ],
};

// ============ 平台后台 ============

export const platformLedgerPage: SimpleTablePage = {
  title: "财务账本",
  desc: "账本条目与投影。财务并发与锁定后写入限制尚未完整运行态验证。",
  breadcrumb: ["平台后台", "财务", "财务账本"],
  cap: "LEDGER",
  stats: [
    { label: "今日入账", value: "$84,210" },
    { label: "今日出账", value: "$12,640" },
    { label: "待对账", value: "37" },
    { label: "异常", value: "2" },
  ],
  columns: ["条目号", "账户", "方向", "金额", "币种", "状态"],
  rows: [
    ["LE-77120", "PLATFORM_FEE", "入", "$1,284.00", "USD", "已过账"],
    ["LE-77118", "MERCHANT_PAYABLE", "入", "$26,400.00", "USD", "已过账"],
    ["LE-77110", "PROVIDER_SETTLE", "出", "$9,860.00", "USD", "待确认"],
    ["LE-77102", "REFUND_HOLD", "出", "$1,940.00", "USD", "冻结"],
  ],
  apiDeps: ["GET /platform/ledger", "GET /platform/ledger/projection", "GET /platform/financial-observation"],
};

export const platformReportsPage: SimpleTablePage = {
  title: "运营报表",
  desc: "平台运营指标汇总。所有指标来自服务端聚合，前端不做二次计算。",
  breadcrumb: ["平台后台", "治理与运维", "运营报表"],
  cap: "ANALYTICS",
  stats: [
    { label: "活跃商户", value: "142" },
    { label: "今日 GMV", value: "$96,850" },
    { label: "订单量", value: "318" },
    { label: "退款率", value: "1.8%" },
  ],
  columns: ["指标", "本周期", "上周期", "变化", "口径"],
  rows: [
    ["GMV", "$96,850", "$88,120", "+9.9%", "已捕获支付"],
    ["订单数", "318", "296", "+7.4%", "不含已取消"],
    ["新客数", "84", "77", "+9.1%", "首单完成"],
    ["退款率", "1.8%", "2.1%", "−0.3pt", "退款额/GMV"],
  ],
  apiDeps: ["GET /platform/dashboard", "GET /merchant/reports/overview", "GET /merchant/reports/ops/governance"],
};

export const platformRolesPage: SimpleTablePage = {
  title: "角色权限",
  desc: "平台角色与权限位。前端仅做 UI 收敛，最终由服务端 Guard 与 RLS 执行。",
  breadcrumb: ["平台后台", "治理与运维", "角色权限"],
  cap: "RBAC",
  stats: [
    { label: "角色数", value: "4" },
    { label: "权限位", value: "38" },
    { label: "平台成员", value: "17" },
    { label: "近 30 天变更", value: "6" },
  ],
  columns: ["角色", "成员数", "关键权限", "Step-up 要求", "范围"],
  rows: [
    ["PLATFORM_OWNER", "2", "全部", "高风控操作必填", "全局"],
    ["PLATFORM_ADMIN", "5", "商户/订单/退款审批", "退款审批必填", "全局"],
    ["PLATFORM_SUPPORT", "8", "工单/争议查看与响应", "无", "只读 + 工单"],
    ["PLATFORM_FINANCE", "2", "账本/对账/结算", "锁定与放款必填", "财务域"],
  ],
  apiDeps: ["GET /platform/ops/roles", "GET /platform/ops/audit", "GET /platform/audit"],
};

export const platformTicketsPage: SimpleTablePage = {
  title: "工单处理",
  desc: "平台侧工单队列。完整状态机（分配、变更、备注、关联）尚未 E2E。",
  breadcrumb: ["平台后台", "交易与信任", "工单处理"],
  cap: "OPS_TICKET",
  banner:
    "Ops Ticket 仅创建、列表与重启读取有证据；分配、状态变更、备注与关联的 E2E 未完成，当前为展示态。",
  stats: [
    { label: "未分配", value: "6" },
    { label: "处理中", value: "11" },
    { label: "今日关闭", value: "9" },
    { label: "超 SLA", value: "2" },
  ],
  columns: ["工单号", "来源", "主题", "优先级", "负责人", "状态"],
  rows: [
    ["TK-8812", "商户 / Studio Koto", "结算周期疑问", "中", "未分配", "待处理"],
    ["TK-8808", "买家 / S. Kim", "下载授权失败", "高", "ops.chen", "处理中"],
    ["TK-8801", "商户 / Pixel Forge", "KYB 补件指导", "中", "ops.lin", "处理中"],
    ["TK-8790", "买家 / A. Tanaka", "发票信息更正", "低", "ops.chen", "已关闭"],
  ],
  apiDeps: [
    "GET /platform/ops/tickets",
    "GET /platform/ops/tickets/:id",
    "POST /platform/ops/tickets/:id/reply",
    "GET /platform/ops/notifications",
  ],
};
