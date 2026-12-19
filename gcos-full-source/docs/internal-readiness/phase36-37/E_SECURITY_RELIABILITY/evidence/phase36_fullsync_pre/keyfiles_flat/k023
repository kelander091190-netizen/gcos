/**
 * PAY-SM 支付状态机纯逻辑 Reducer — GCOS-PAY-SM-IMPLEMENTATION-001
 *
 * 冻结边界（不得越界）：
 *  - 仅实现状态转换纯逻辑；无 IO / DB / 网络 / 文件 / 时钟 / 随机数 / 外部状态依赖。
 *  - 不新增 PaymentState、不新增 ErrorCode；复用 ./payment 冻结枚举。
 *  - 不修改 ./payment.ts / ./amount.ts / ./webhook.ts。
 *  - 不实现退款 / 拒付 / requires_action / buyer action 完整流程。
 *  - 不生成履约授权、不签名 URL、不写 Order / Delivery / Ledger。
 *  - CANDIDATE 是事实信号，不是发货授权（ADR-004 / M1A2 §7.6）。
 *
 * 可追溯：
 *  - GCOS_PAY_SM_DESIGN_REVIEW_003_REPORT.md (R2) §4–§11
 *  - docs/06_STATE_MACHINES.md §2 / §7
 *  - docs/M1A2_ENGINEERING_PLAN.md §6.1 / §6.2 / §7.4
 *  - 创始人正式决策 DEC-003-1：方案 A（EVENT_ID_CONFLICT → needs_review）
 */

import type { Ulid, CurrencyCode, PaymentState } from './payment';

// —— 4.1 事件类型（内部状态机输入，非 webhook DTO）——
export const PAYMENT_EVENT_TYPES = [
  'INTENT_CREATED',
  'PROVIDER_SUCCEEDED',
  'PROVIDER_FAILED',
  'TIMEOUT',
  'RETRIEVE_RESULT',
  'CANCELLED',
  'REQUIRES_ACTION',
  'BUYER_ACTION_COMPLETED', // 仅枚举，reducer 拒绝/不实现
] as const;
export type PaymentEventType = (typeof PAYMENT_EVENT_TYPES)[number];

/**
 * Retrieve 权威结果（事件载荷，非 PaymentState 枚举）。
 *
 * DEC-IMPL-001：R2 §7 的 PaymentEvent 未定义权威结果字段，但 R2 §9 #10–#12
 * 要求同一 RETRIEVE_RESULT 事件能映射到 succeeded / failed / needs_review。
 * 该字段仅表达 Provider retrieve 返回的权威结论，不新增任何 PaymentState 值，
 * 也不是新的状态转换——所有目标态均来自冻结文档 docs/06 §2。
 */
export type RetrieveAuthorityState = 'processing' | 'succeeded' | 'failed' | 'needs_review';

/** 审计/业务原因枚举——稳定字符串，不是错误码（D3）。 */
export type PaymentTransitionReason =
  | 'INTENT_SUBMITTED'
  | 'PROVIDER_AUTHORITATIVE_SUCCESS'
  | 'PROVIDER_AUTHORITATIVE_FAILED'
  | 'TIMEOUT_NO_AUTHORITATIVE_RESULT'
  | 'RETRIEVE_AUTHORITATIVE_RESULT'
  | 'CANCEL_REQUESTED'
  | 'EVIDENCE_INCONSISTENT'
  | 'ILLEGAL_TRANSITION'
  | 'DUPLICATE_DELIVERY'
  | 'EVENT_ID_CONTENT_CONFLICT'
  | 'UNSUPPORTED_EVENT';

/** 证据不一致字段（稳定字符串，不含错误码）。 */
export type EvidenceMismatchField =
  | 'AMOUNT_MINOR'
  | 'CURRENCY'
  | 'TRANSACTION_CURRENCY'
  | 'ORDER_REFERENCE'
  | 'PROVIDER_REFERENCE'
  | 'TENANT';

/**
 * 权威成功事件必须携带的证据。account_reference 为未来 Provider 扩展，
 * 本阶段不比较（Mock A 路径无 Connected Account）。
 */
export interface PaymentEvidence {
  readonly amount_minor: number;
  readonly currency: CurrencyCode;
  readonly transaction_currency: CurrencyCode;
  readonly order_reference: string;
  readonly provider_reference: string;
  readonly tenant_id: Ulid;
  readonly account_reference?: Ulid;
  readonly is_authoritative: true;
}

export interface PaymentEvent {
  readonly type: PaymentEventType;
  readonly external_event_id: string;
  readonly payment_intent_id: Ulid;
  readonly tenant_id: Ulid;
  /** 仅作审计参考；reducer 绝不以其为状态来源（任务书 §2.2）。 */
  readonly from: PaymentState;
  readonly occurred_at?: string;
  readonly evidence?: PaymentEvidence;
  /** 仅 RETRIEVE_RESULT 使用，见 DEC-IMPL-001。 */
  readonly retrieve_result?: RetrieveAuthorityState;
}

/** 不可变快照：调用方持有，reducer 只返回更新建议，自身不存储。 */
export interface PaymentReducerState {
  readonly state: PaymentState;
  readonly seenEventIds: ReadonlySet<string>;
  readonly seenEventDigests: Readonly<Record<string, string>>;
}

/** 唯一状态事实出口（D1）：result.fact.to 是唯一权威目标状态。 */
export interface PaymentTransitionFact {
  readonly from: PaymentState;
  readonly to: PaymentState;
  readonly event: PaymentEventType;
  readonly reason: PaymentTransitionReason;
  readonly tenant_id: Ulid;
  readonly payment_intent_id: Ulid;
  readonly external_event_id: string;
  readonly occurred_at?: string;
}

export type FulfillmentSignal = 'NONE' | 'CANDIDATE'; // 事实，非授权（§5）

interface ResultBase {
  readonly fact: PaymentTransitionFact; // 不再有顶层 to / error_code
  readonly fulfillment_signal: FulfillmentSignal;
  readonly state: PaymentReducerState; // 更新后的不可变快照建议
}

export interface AppliedResult extends ResultBase {
  readonly kind: 'APPLIED';
}
export interface RejectedIllegalResult extends ResultBase {
  readonly kind: 'REJECTED_ILLEGAL';
}
export interface EvidenceMismatchQuarantineResult extends ResultBase {
  readonly kind: 'EVIDENCE_MISMATCH_QUARANTINE';
  readonly mismatches: readonly EvidenceMismatchField[];
  readonly requires_alert: true;
}
export interface DuplicateNoopResult extends ResultBase {
  readonly kind: 'DUPLICATE_NOOP';
}
export interface EventIdConflictResult extends ResultBase {
  readonly kind: 'EVENT_ID_CONFLICT';
  readonly requires_alert: true;
  // DEC-IMPL-002：DEC-003-1 方案 A 已决，fact.to='needs_review' 为唯一出口；
  // 不设置 NEEDS_CONFIRMATION 伪状态字段（它不是合法 PaymentState）。
}
export type PaymentTransitionResult =
  | AppliedResult
  | RejectedIllegalResult
  | EvidenceMismatchQuarantineResult
  | DuplicateNoopResult
  | EventIdConflictResult;

// —— 规范化编码（任务书 §2.5）——

type Encodable = string | number | boolean | null | undefined;

/**
 * 单射编码：类型标记 + 长度前缀。
 * 明确区分 undefined / null / 字符串 / 十进制整数 / 布尔，不依赖属性遍历顺序。
 */
function encodeComponent(value: Encodable): string {
  if (value === undefined) return 'U';
  if (value === null) return 'N';
  if (typeof value === 'boolean') return value ? 'B1' : 'B0';
  if (typeof value === 'number') return `I${String(value)}`;
  return `S${value.length}:${value}`;
}

/**
 * 确定性规范化事件键（内部去重/冲突判定用）。
 *  - 固定字段顺序，不依赖对象属性遍历顺序。
 *  - 不信任调用方传入的任何摘要字段；仅从事件语义字段计算（D5）。
 *  - 不含 occurred_at（投递时间不是事件内容，避免时间戳差异误判冲突）。
 *  - 不含 event.from（reducer 不信任 from 字段）。
 *  - 包含全部语义证据字段（含 account_reference），但证据一致性比较不含它（§2.6）。
 */
export function canonicalEventKey(event: PaymentEvent): string {
  const parts: Encodable[] = [
    event.external_event_id,
    event.payment_intent_id,
    event.tenant_id,
    event.type,
    event.retrieve_result,
    event.evidence ? 'EV' : 'NE',
  ];
  if (event.evidence) {
    const e = event.evidence;
    parts.push(
      e.amount_minor,
      e.currency,
      e.transaction_currency,
      e.order_reference,
      e.provider_reference,
      e.tenant_id,
      e.account_reference,
      e.is_authoritative,
    );
  }
  return parts.map(encodeComponent).join('|');
}

// —— 内部构造辅助 ——

function makeFact(
  current: PaymentReducerState,
  event: PaymentEvent,
  to: PaymentState,
  reason: PaymentTransitionReason,
): PaymentTransitionFact {
  return {
    from: current.state,
    to,
    event: event.type,
    reason,
    tenant_id: event.tenant_id,
    payment_intent_id: event.payment_intent_id,
    external_event_id: event.external_event_id,
    occurred_at: event.occurred_at,
  };
}

/** 写入事件 ID + 规范化内容记录（APPLIED / EVIDENCE_MISMATCH_QUARANTINE）。 */
function recordState(
  current: PaymentReducerState,
  event: PaymentEvent,
  key: string,
  to: PaymentState,
): PaymentReducerState {
  const ids = new Set<string>(current.seenEventIds);
  ids.add(event.external_event_id);
  return {
    state: to,
    seenEventIds: ids,
    seenEventDigests: {
      ...current.seenEventDigests,
      [event.external_event_id]: key,
    },
  };
}

/** 只推进状态、不写 seen（REJECTED_ILLEGAL / EVENT_ID_CONFLICT）。 */
function unchangedState(current: PaymentReducerState, to: PaymentState): PaymentReducerState {
  return to === current.state ? current : { ...current, state: to };
}

function applied(
  current: PaymentReducerState,
  event: PaymentEvent,
  key: string,
  to: PaymentState,
  reason: PaymentTransitionReason,
  fulfillment: FulfillmentSignal,
): AppliedResult {
  return {
    kind: 'APPLIED',
    fact: makeFact(current, event, to, reason),
    fulfillment_signal: fulfillment,
    state: recordState(current, event, key, to),
  };
}

function rejected(
  current: PaymentReducerState,
  event: PaymentEvent,
  reason: PaymentTransitionReason,
): RejectedIllegalResult {
  return {
    kind: 'REJECTED_ILLEGAL',
    fact: makeFact(current, event, current.state, reason),
    fulfillment_signal: 'NONE',
    state: current, // 非法事件不写 seen（§6.3 问题 1）
  };
}

function quarantined(
  current: PaymentReducerState,
  event: PaymentEvent,
  key: string,
  to: PaymentState,
  mismatches: readonly EvidenceMismatchField[],
): EvidenceMismatchQuarantineResult {
  return {
    kind: 'EVIDENCE_MISMATCH_QUARANTINE',
    fact: makeFact(current, event, to, 'EVIDENCE_INCONSISTENT'),
    fulfillment_signal: 'NONE',
    state: recordState(current, event, key, to), // 隔离事件作为已消费事实写 seen（§6.3 问题 2）
    mismatches,
    requires_alert: true,
  };
}

function duplicate(current: PaymentReducerState, event: PaymentEvent): DuplicateNoopResult {
  return {
    kind: 'DUPLICATE_NOOP',
    fact: makeFact(current, event, current.state, 'DUPLICATE_DELIVERY'),
    fulfillment_signal: 'NONE',
    state: current, // 保持原记录，不覆盖
  };
}

function conflict(current: PaymentReducerState, event: PaymentEvent): EventIdConflictResult {
  return {
    kind: 'EVENT_ID_CONFLICT',
    fact: makeFact(current, event, 'needs_review', 'EVENT_ID_CONTENT_CONFLICT'),
    fulfillment_signal: 'NONE',
    state: unchangedState(current, 'needs_review'), // 不写 seen，保留首次摘要
    requires_alert: true,
  };
}

/** 证据一致性比较：缺失 ≠ 匹配；非权威视为全字段不可信；不比较 account_reference。 */
function findEvidenceMismatches(
  event: PaymentEvent,
  expected: PaymentEvidence,
): EvidenceMismatchField[] {
  const e = event.evidence;
  const all: EvidenceMismatchField[] = [
    'AMOUNT_MINOR',
    'CURRENCY',
    'TRANSACTION_CURRENCY',
    'ORDER_REFERENCE',
    'PROVIDER_REFERENCE',
    'TENANT',
  ];
  if (!e || e.is_authoritative !== true) return all;

  const mismatches: EvidenceMismatchField[] = [];
  if (e.amount_minor !== expected.amount_minor) mismatches.push('AMOUNT_MINOR');
  if (e.currency !== expected.currency) mismatches.push('CURRENCY');
  if (e.transaction_currency !== expected.transaction_currency) {
    mismatches.push('TRANSACTION_CURRENCY');
  }
  if (e.order_reference !== expected.order_reference) {
    mismatches.push('ORDER_REFERENCE');
  }
  if (e.provider_reference !== expected.provider_reference) {
    mismatches.push('PROVIDER_REFERENCE');
  }
  if (e.tenant_id !== expected.tenant_id) mismatches.push('TENANT');
  if (event.tenant_id !== expected.tenant_id && !mismatches.includes('TENANT')) {
    mismatches.push('TENANT');
  }
  return mismatches;
}

function reduceProviderSucceeded(
  current: PaymentReducerState,
  event: PaymentEvent,
  key: string,
  expected: PaymentEvidence,
): PaymentTransitionResult {
  if (current.state === 'processing') {
    const mismatches = findEvidenceMismatches(event, expected);
    if (mismatches.length === 0) {
      return applied(
        current,
        event,
        key,
        'succeeded',
        'PROVIDER_AUTHORITATIVE_SUCCESS',
        'CANDIDATE',
      );
    }
    return quarantined(current, event, key, 'unknown_review', mismatches);
  }
  if (current.state === 'succeeded') {
    // 新 id 的重复成功：终态不回退，拒绝（同 id 去重已在主函数处理）。
    return rejected(current, event, 'ILLEGAL_TRANSITION');
  }
  if (current.state === 'cancelled') {
    // 迟到成功：隔离到 needs_review，不履约（docs/06 §6.2 L233 / 任务书 §3）。
    return applied(current, event, key, 'needs_review', 'EVIDENCE_INCONSISTENT', 'NONE');
  }
  // failed 及其他状态：迟到成功不回退，要求先 retrieve（情境8）。
  return rejected(current, event, 'ILLEGAL_TRANSITION');
}

function reduceRetrieveResult(
  current: PaymentReducerState,
  event: PaymentEvent,
  key: string,
  expected: PaymentEvidence,
): PaymentTransitionResult {
  if (current.state === 'processing') {
    // 情境2：retrieve 仍为非终态 → 保持 processing（不新增冻结外转换）。
    return applied(current, event, key, 'processing', 'RETRIEVE_AUTHORITATIVE_RESULT', 'NONE');
  }
  if (current.state === 'unknown_review') {
    switch (event.retrieve_result) {
      case 'succeeded': {
        const mismatches = findEvidenceMismatches(event, expected);
        if (mismatches.length === 0) {
          return applied(
            current,
            event,
            key,
            'succeeded',
            'RETRIEVE_AUTHORITATIVE_RESULT',
            'CANDIDATE',
          );
        }
        return quarantined(current, event, key, 'unknown_review', mismatches);
      }
      case 'failed':
        return applied(current, event, key, 'failed', 'RETRIEVE_AUTHORITATIVE_RESULT', 'NONE');
      case 'needs_review':
        return applied(
          current,
          event,
          key,
          'needs_review',
          'RETRIEVE_AUTHORITATIVE_RESULT',
          'NONE',
        );
      case 'processing':
        return applied(
          current,
          event,
          key,
          'unknown_review',
          'RETRIEVE_AUTHORITATIVE_RESULT',
          'NONE',
        );
      default:
        // 未声明权威结果：安全默认，保持隔离态，不履约。
        return applied(
          current,
          event,
          key,
          'needs_review',
          'RETRIEVE_AUTHORITATIVE_RESULT',
          'NONE',
        );
    }
  }
  // 其余状态（含终态）：禁止通过 retrieve 改写，拒绝。
  return rejected(current, event, 'ILLEGAL_TRANSITION');
}

export function reducePayment(
  current: PaymentReducerState,
  event: PaymentEvent,
  expected: PaymentEvidence,
): PaymentTransitionResult {
  const key = canonicalEventKey(event);

  // 1) 幂等/冲突：external_event_id 全局唯一，先于任何转换判定。
  if (current.seenEventIds.has(event.external_event_id)) {
    return current.seenEventDigests[event.external_event_id] === key
      ? duplicate(current, event)
      : conflict(current, event);
  }

  // 2) 状态转换：以 current.state 为唯一权威状态，忽略 event.from。
  switch (event.type) {
    case 'INTENT_CREATED':
      if (current.state === 'requires_payment') {
        return applied(current, event, key, 'processing', 'INTENT_SUBMITTED', 'NONE');
      }
      return rejected(current, event, 'ILLEGAL_TRANSITION');

    case 'PROVIDER_SUCCEEDED':
      return reduceProviderSucceeded(current, event, key, expected);

    case 'PROVIDER_FAILED':
      if (current.state === 'processing') {
        return applied(current, event, key, 'failed', 'PROVIDER_AUTHORITATIVE_FAILED', 'NONE');
      }
      return rejected(current, event, 'ILLEGAL_TRANSITION');

    case 'TIMEOUT':
      if (current.state === 'processing') {
        return applied(
          current,
          event,
          key,
          'unknown_review',
          'TIMEOUT_NO_AUTHORITATIVE_RESULT',
          'NONE',
        );
      }
      return rejected(current, event, 'ILLEGAL_TRANSITION');

    case 'CANCELLED':
      if (current.state === 'processing') {
        return applied(current, event, key, 'cancelled', 'CANCEL_REQUESTED', 'NONE');
      }
      return rejected(current, event, 'ILLEGAL_TRANSITION');

    case 'RETRIEVE_RESULT':
      return reduceRetrieveResult(current, event, key, expected);

    case 'REQUIRES_ACTION':
    case 'BUYER_ACTION_COMPLETED':
      return rejected(current, event, 'UNSUPPORTED_EVENT');
  }

  // 联合已穷尽；未知 type（运行时注入的退款/拒付等）一律拒绝，不写 seen。
  return rejected(current, event, 'UNSUPPORTED_EVENT');
}

export function stateOf(result: PaymentTransitionResult): PaymentState {
  return result.fact.to;
}

export function stateChanged(result: PaymentTransitionResult): boolean {
  return result.fact.from !== result.fact.to;
}
