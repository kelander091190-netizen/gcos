/**
 * Outbox / SLA 运维视图的纯函数（无 React、无网络），便于单测与复用。
 *
 * 口径：
 * - 状态枚举一律以服务端 DTO 白名单为准（多余值会被 ValidationPipe 400 拒绝）。
 * - 服务端尚未返回的字段必须显示为「未返回」，绝不补 0、绝不伪造。
 */

export type Row = Record<string, unknown>;

/** 与后端 `OUTBOX_STATUSES` / `OutboxListQueryDto` 完全一致。 */
export const OUTBOX_STATUSES = ["PENDING", "SENT", "DEAD_LETTER"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

/** 投递尝试结果（后端投递尝试记录落地后使用）。 */
export const DELIVERY_ATTEMPT_STATUSES = [
  "IN_PROGRESS",
  "SUCCEEDED",
  "FAILED",
  "UNKNOWN",
  "FENCED",
] as const;

/** 与 `OpsReasonDto` 一致：3–500 字符。 */
export const REASON_MIN_LENGTH = 3;
export const REASON_MAX_LENGTH = 500;

export function asRecord(value: unknown): Row {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Row) : {};
}

/** 返回错误文案；合法返回 null。空 reason 永远不能提交重放。 */
export function validateReason(raw: unknown): string | null {
  const reason = typeof raw === "string" ? raw.trim() : "";
  if (reason.length === 0) return "必须填写原因（reason），重放会写入平台审计。";
  if (reason.length < REASON_MIN_LENGTH) return `原因至少 ${REASON_MIN_LENGTH} 个字符。`;
  if (reason.length > REASON_MAX_LENGTH) return `原因最多 ${REASON_MAX_LENGTH} 个字符。`;
  return null;
}

export interface DeliveryAttemptRow {
  readonly id: string;
  readonly status: string;
  readonly idempotencyKey: string | null;
  readonly generation: string | null;
  readonly externalRef: string | null;
  readonly createdAt: string | null;
  readonly error: string | null;
}

const ATTEMPT_KEYS = ["delivery_attempts", "deliveryAttempts", "attempts_log", "attempt_history"];

function firstString(row: Row, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value !== "") return value;
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return null;
}

/**
 * 从 Outbox 详情中读取投递尝试记录。
 * 服务端未返回时 available=false —— 页面必须如实显示「服务端未返回」，不得显示空表暗示「无失败」。
 */
export function readDeliveryAttempts(detail: unknown): {
  available: boolean;
  rows: DeliveryAttemptRow[];
} {
  const row = asRecord(detail);
  for (const key of ATTEMPT_KEYS) {
    const value = row[key];
    if (!Array.isArray(value)) continue;
    return {
      available: true,
      rows: value.map((item, index) => {
        const attempt = asRecord(item);
        return {
          id: firstString(attempt, ["id", "attempt_id"]) ?? `#${index + 1}`,
          status: firstString(attempt, ["status", "state"]) ?? "UNKNOWN",
          idempotencyKey: firstString(attempt, ["idempotency_key", "idempotencyKey"]),
          generation: firstString(attempt, ["generation", "fencing_generation"]),
          externalRef: firstString(attempt, ["external_ref", "externalRef", "provider_ref"]),
          createdAt: firstString(attempt, ["created_at", "createdAt", "attempted_at"]),
          error: firstString(attempt, ["error", "last_error", "error_message"]),
        };
      }),
    };
  }
  return { available: false, rows: [] };
}

export interface HealthSignal {
  readonly key: string;
  readonly label: string;
  readonly available: boolean;
  readonly value: string;
}

function readPath(source: unknown, path: readonly string[]): unknown {
  let current: unknown = source;
  for (const segment of path) {
    if (!current || typeof current !== "object") return undefined;
    current = (current as Row)[segment];
  }
  return current;
}

const HEALTH_SIGNALS: ReadonlyArray<{
  key: string;
  label: string;
  paths: ReadonlyArray<readonly string[]>;
}> = [
  {
    key: "expired_leases",
    label: "过期租约",
    paths: [["expired_leases"], ["metrics", "expired_leases"], ["leases", "expired"]],
  },
  {
    key: "dead_letter",
    label: "死信",
    paths: [["dead_letter"], ["backlog", "dead_letter"], ["metrics", "dead_lettered"]],
  },
  {
    key: "fenced_rejections",
    label: "Fenced 拒绝数",
    paths: [
      ["fenced_rejections"],
      ["metrics", "fenced_rejections"],
      ["metrics", "fenced"],
    ],
  },
  {
    key: "audit_failures",
    label: "审计写入失败",
    paths: [["audit_failures"], ["auditFailures"], ["metrics", "audit_failures"]],
  },
];

/** 逐项读取 health 指标；缺失项标记 available=false，绝不补 0。 */
export function readOutboxHealthSignals(health: unknown): HealthSignal[] {
  return HEALTH_SIGNALS.map((signal) => {
    for (const path of signal.paths) {
      const value = readPath(health, path);
      if (typeof value === "number" && Number.isFinite(value)) {
        return { key: signal.key, label: signal.label, available: true, value: String(value) };
      }
    }
    return { key: signal.key, label: signal.label, available: false, value: "服务端未返回" };
  });
}

/** Outbox 条目列表：兼容 camelCase / snake_case，缺失显示为 —。 */
export function outboxRowFields(row: Row): {
  id: string;
  type: string;
  status: string;
  attempts: string;
  createdAt: string;
} {
  return {
    id: firstString(row, ["id"]) ?? "—",
    type: firstString(row, ["type", "event_type", "topic"]) ?? "—",
    status: firstString(row, ["status"]) ?? "—",
    attempts: firstString(row, ["attempts", "attempt_count"]) ?? "—",
    createdAt: firstString(row, ["createdAt", "created_at"]) ?? "—",
  };
}

/** 只有 DEAD_LETTER 才允许重放；其余状态由服务端 409 NOT_DEAD_LETTER 兜底。 */
export function canReplay(status: unknown): boolean {
  return String(status ?? "") === "DEAD_LETTER";
}
