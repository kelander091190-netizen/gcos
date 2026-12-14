/**
 * 能力状态标识系统 —— README §5 规则 9 与 §1 证据口径的前端落地。
 *
 * 数据来源：07_EVIDENCE/evidence/UNFINISHED_CAPABILITIES.md（11 项未完成能力）。
 * 任何 Mock / Memory / NOOP / INTERNAL_SIMULATION / BLOCKED 都必须如实标注，
 * 不得伪装成真实业务成功。空履约数组、空 ClamAV 结果、空风险评分
 * 不得显示为「已完成 / 安全 / 无风险」。
 *
 * 注意：本包为 source-extracted 证据，唯一态为 SOURCE_EXTRACTED，
 * 不存在任何可标记为 LIVE 的能力。COMMERCIAL_RELEASE: NOT_READY。
 */

export type CapabilityState =
  | 'LIVE' // 契约覆盖且运行态已验证 —— 当前不存在
  | 'SOURCE_EXTRACTED' // 源码静态提取，未在当前交接任务运行验证
  | 'DEMO' // 演示数据 / 示例态
  | 'MOCK_ONLY' // 模拟支付或投递
  | 'NOOP' // 内部模拟 / 空操作
  | 'BLOCKED' // 授权、Migration 或外部依赖未闭合
  | 'UNVERIFIED'; // 材料不足，不得升级为 PASS

export interface CapabilityMeta {
  state: CapabilityState;
  label: string;
  /** 解除条件；BLOCKED / DEMO / MOCK_ONLY 必须给出 */
  release?: string;
  /** 对应 UNFINISHED_CAPABILITIES.md 的能力名 */
  ref?: string;
}

export const CAPABILITY: Record<string, CapabilityMeta> = {
  // ---- 运行证据类 ----
  ANALYTICS: {
    state: 'SOURCE_EXTRACTED',
    label: '聚合指标 · 源码提取，未运行验证',
    release: '需在隔离环境跑通报表聚合接口并留存证据',
    ref: 'merchant/reports/*',
  },
  PAYOUT: {
    state: 'SOURCE_EXTRACTED',
    label: '结算数据 · 仅展示 Provider 回报值',
    release: '未批准 capability 一律 DISABLED；estimated 必须标注为估计值',
    ref: 'Creator Payout Center',
  },
  LEDGER: {
    state: 'SOURCE_EXTRACTED',
    label: '账本投影 · 源码提取',
    release: '需并发与锁定后写入限制的负向 E2E 证据',
    ref: '财务并发 / 解锁 / 锁定后写入限制',
  },
  RECONCILIATION: {
    state: 'SOURCE_EXTRACTED',
    label: '对账观察 · 账本只读 + 三方差异只读（OBSERVATION_ONLY）',
    release:
      '账本 GET /platform/ledger 与三方差异 GET /platform/reconciliation/differences 已接线（差异须显式 tenantId 作用域）；差异永不修正/不放行，需人工处置全链 E2E 后才可升级',
    ref: '对账观察',
  },
  AUDIT: {
    state: 'SOURCE_EXTRACTED',
    label: '审计查询 · 继承 Phase23 fail-closed 证据',
    release: '需确认审计写入不可篡改与保留期策略',
    ref: '平台审计',
  },
  RBAC: {
    state: 'SOURCE_EXTRACTED',
    label: '权限矩阵 · 契约提取',
    release: '前端仅做 UI 收敛；最终由服务端 Guard 与 RLS 执行',
    ref: 'RBAC 与租户边界',
  },
  TEAM: {
    state: 'SOURCE_EXTRACTED',
    label: '团队邀请 · 持久化已重启验证',
    release: '真实邮件投递未授权，邀请仅落库不发送',
    ref: '团队邀请',
  },
  RUNTIME: {
    state: 'NOOP',
    label: '运行时信息 · 内部模拟',
    release: '真实运维接口与探针接入前不得视为健康证明',
    ref: '系统运维',
  },
  MFA: {
    state: 'SOURCE_EXTRACTED',
    label: 'MFA 与 step-up · 契约提取',
    release: '需在隔离环境验证绑定、校验与恢复全流程',
    ref: 'MFA / step-up',
  },
  MERCHANT_REVIEW: {
    state: 'SOURCE_EXTRACTED',
    label: '商户审核 · 契约提取',
    release: '需审核决定与状态变更的 E2E 与审计证据',
    ref: '商户准入',
  },
  PROVIDER: {
    state: 'BLOCKED',
    label: '真实 Provider · 未授权',
    release: '需合同、Sandbox 与逐市场法律/税务批准后单独授权',
    ref: '真实 Provider / 资金 / 身份 / 邮件',
  },

  // ---- P0 阻塞 ----
  REFUND: {
    state: 'BLOCKED',
    label: '退款全链 · 未接入',
    release:
      '需权威 binding / settlement evidence；在证据链闭合前保持 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING 冻结语义，不得放宽',
    ref: '退款申请全链',
  },
  BUYER_IDENTITY: {
    state: 'BLOCKED',
    label: 'Buyer 身份绑定 · 401',
    release: '完成邮箱验证 + 显式 Claim + 账户绑定审计后解除',
    ref: 'Buyer Master ID 全链绑定',
  },
  DIGITAL_FULFILLMENT: {
    state: 'BLOCKED',
    label: '数字服务履约 · Migration 未执行',
    release: 'Migration 0043 单独授权并执行登记后解除（BLOCKED_MIGRATION_0043）',
    ref: '数字服务履约',
  },
  MIGRATION: {
    state: 'BLOCKED',
    label: 'Migration 0028/0042/0043 · 未执行',
    release: 'Registry / Current / Attempt 均为 0 行；需独立 Migration 执行申请',
    ref: 'Migration 0028/0042/0043',
  },
  CLAMAV: {
    state: 'BLOCKED',
    label: '文件扫描 · 外部依赖未接入',
    release: '需隔离扫描环境 + Worker + 测试样本（BLOCKED_EXTERNAL）',
    ref: 'ClamAV 实际扫描',
  },

  // ---- P1 未验证 ----
  OPS_TICKET: {
    state: 'UNVERIFIED',
    label: '工单状态机 · 仅创建/列表',
    release: '分配、状态变更、备注、关联与审计 E2E 通过后解除',
    ref: 'Ops Ticket 完整状态机',
  },
  DISPUTE: {
    state: 'UNVERIFIED',
    label: '争议状态机 · 仅创建/列表',
    release: '证据关联、处理、决策与审计 E2E 通过后解除',
    ref: 'Dispute 完整状态机',
  },
  RISK_SLA: {
    state: 'BLOCKED',
    label: '风险与 SLA · 未持久化接线',
    release: 'Risk/SLA Repository 与 API 及分页过滤负向 E2E 通过后解除',
    ref: 'Risk/SLA 持久化',
  },
  W3_EDITOR: {
    state: 'UNVERIFIED',
    label: 'W3 编辑器 · D2 矩阵未重跑',
    release: '嵌套拖放、参考线、响应式 Token、键盘顺序在 Phase24 重跑',
    ref: 'W3 编辑器 D2 全矩阵',
  },
  WEB_BUILD: {
    state: 'SOURCE_EXTRACTED',
    label: '建站内核 · 契约提取',
    release: 'W1/W2/W3 必须复用同一 Website/Page/Block/Renderer/Version/Release/Publish 内核',
    ref: 'W1/W2/W3 统一内核',
  },
  KYC_KYB: {
    state: 'SOURCE_EXTRACTED',
    label: '身份审核 · 契约提取',
    release: '需审核决定、申诉与对象存储下载的隔离环境证据',
    ref: 'KYC / KYB',
  },

  // ---- 全局 ----
  PAYMENT_MOCK: {
    state: 'MOCK_ONLY',
    label: '模拟支付 · 非真实交易',
    release: '需真实 Provider 书面批准 + corridor review 后才能 Live',
    ref: '真实资金',
  },
  COMMERCIAL: {
    state: 'BLOCKED',
    label: '商业发布 · NOT_READY',
    release: '需 LTP（真实交易证明）+ Commercial Pilot Exit',
    ref: '商业发布就绪',
  },
  // ---- Phase33 前端缺口：端点未落地，一律 fail-closed，不提供本地假数据 ----
  ENTITLEMENT: {
    state: 'SOURCE_EXTRACTED',
    label: '权益判定 · 服务端裁决',
    release: '权益只由 GET /merchant/subscription/entitlement 裁决；前端不缓存、不绕过',
    ref: 'merchant/subscription/entitlement',
  },
  OPS: {
    state: 'NOOP',
    label: '运维信息 · 内部模拟（NOOP）',
    release: '真实运维接口与探针接入前不得视为健康证明',
    ref: '系统运维',
  },
  PLAN_CATALOG: {
    state: 'BLOCKED',
    label: '套餐目录 · 独立端点未接入',
    release:
      '后端提供套餐目录只读端点并登记 operationId 后补接；此前只展示当前订阅返回的 plan 快照，不硬编码套餐数组',
    ref: '订阅套餐目录',
  },
  BILLING_HISTORY: {
    state: 'BLOCKED',
    label: '订阅账单历史 · 无计费端点（仅提供未计价用量对账单）',
    release:
      '真实账单/发票/扣费端点仍未接入：订阅生命周期为 INTERNAL_SIMULATION，不收费不开票。Phase36 仅接为 GET /merchant/usage/bill 未计价用量对账单（NOT_PRICED / monetaryEffect NONE），不命名为账单或支付历史',
    ref: '订阅账单历史（unpriced usage statement）',
  },
  FEE_RULES: {
    state: 'BLOCKED',
    label: '费用规则 · 端点未接入（仅 INTERNAL_SIMULATION）',
    release: 'C 组版本化费用规则只读端点落地并登记契约后补接；禁止硬编码 2% 或任何默认生产费率',
    ref: '费用规则管理',
  },
  PLATFORM_PROVIDER: {
    state: 'BLOCKED',
    label: 'Provider 能力与环境 · 平台端点未提供（NOT_LIVE）',
    release: '后端提供 /platform/providers 类只读端点后才展示真实能力；LIVE 能力一律 DISABLED',
    ref: 'Provider 能力与环境状态',
  },
  PLATFORM_SUBSCRIPTION: {
    state: 'BLOCKED',
    label: '平台订阅管理 · 端点未提供',
    release: '后端提供平台订阅只读端点后补接；权益判定始终由服务端裁决，前端不绕过',
    ref: '平台订阅管理',
  },
};

export const STATE_STYLE: Record<
  CapabilityState,
  { dot: string; text: string; bg: string; border: string }
> = {
  LIVE: { dot: 'bg-down', text: 'text-down', bg: 'bg-down/10', border: 'border-down/30' },
  SOURCE_EXTRACTED: {
    dot: 'bg-brand-500',
    text: 'text-brand-600',
    bg: 'bg-brand-50',
    border: 'border-brand-200',
  },
  DEMO: { dot: 'bg-warn', text: 'text-amber-700', bg: 'bg-amber-50', border: 'border-amber-200' },
  MOCK_ONLY: {
    dot: 'bg-warn',
    text: 'text-amber-700',
    bg: 'bg-amber-50',
    border: 'border-amber-200',
  },
  NOOP: {
    dot: 'bg-slate-400',
    text: 'text-slate-600',
    bg: 'bg-slate-100',
    border: 'border-slate-200',
  },
  BLOCKED: { dot: 'bg-up', text: 'text-up', bg: 'bg-red-50', border: 'border-red-200' },
  UNVERIFIED: {
    dot: 'bg-slate-400',
    text: 'text-slate-600',
    bg: 'bg-slate-100',
    border: 'border-slate-200',
  },
};

export function getCapability(key?: string): CapabilityMeta | undefined {
  return key ? CAPABILITY[key] : undefined;
}
