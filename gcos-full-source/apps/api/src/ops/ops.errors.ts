/** API-local error codes for the internal-ops bounded context (additive only). */
export const OPS_ERROR_CODES = [
  'OPS_NOT_FOUND',
  'OPS_FORBIDDEN',
  'OPS_STATE_CONFLICT',
  'OPS_TERMINAL_STATE',
  'OPS_DUPLICATE',
  'OPS_MUTATIONS_DISABLED',
  'OPS_OWNER_REQUIRED',
  'OPS_SETTING_KEY_FORBIDDEN',
  'OPS_INVALID_INPUT',
  'OPS_IDEMPOTENCY_CONFLICT',
  'OPS_DISPUTE_NOT_FOUND',
  'OPS_DISPUTE_STATE_CONFLICT',
  'OPS_TICKET_NOT_FOUND',
  'OPS_TICKET_STATE_CONFLICT',
  'OPS_TICKET_FORBIDDEN',
  'OPS_NOTIFICATION_NOT_FOUND',
  'OPS_NOTIFICATION_FORBIDDEN',
  'OPS_STATUS_REQUIRED',
  'OPS_DEPENDENCY_UNAVAILABLE',
  // Phase31 WS-B ADM-006 feature-flag domain.
  'FLAG_PERSISTENCE_UNAVAILABLE',
  'FLAG_NOT_FOUND',
  'FLAG_DUPLICATE',
  'FLAG_INVALID_INPUT',
  'FLAG_STATE_CONFLICT',
  'FLAG_VERSION_CONFLICT',
  'FLAG_APPROVAL_REQUIRED',
  'FLAG_SELF_APPROVAL_FORBIDDEN',
  'FLAG_ROLE_FORBIDDEN',
  'FLAG_CAPABILITY_DISABLED',
] as const;

export type OpsErrorCode = (typeof OPS_ERROR_CODES)[number];

/** Domain failures carry a stable code; controllers map it to HTTP. */
export class OpsDomainError extends Error {
  constructor(
    readonly code: OpsErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'OpsDomainError';
  }
}

export const opsNotFound = (what: string): OpsDomainError =>
  new OpsDomainError('OPS_NOT_FOUND', `${what} 不存在或无权访问`);

export const opsForbidden = (message: string): OpsDomainError =>
  new OpsDomainError('OPS_FORBIDDEN', message);

export const opsStateConflict = (from: string, to: string): OpsDomainError =>
  new OpsDomainError('OPS_STATE_CONFLICT', `非法状态转换：${from} -> ${to}`);

export const opsTerminal = (): OpsDomainError =>
  new OpsDomainError('OPS_TERMINAL_STATE', '终态记录不可变更');

export const opsInvalidInput = (message: string): OpsDomainError =>
  new OpsDomainError('OPS_INVALID_INPUT', message);

export const opsDependencyUnavailable = (detail: string): OpsDomainError =>
  new OpsDomainError('OPS_DEPENDENCY_UNAVAILABLE', `依赖不可用：${detail}`);

export const flagInvalid = (message: string): OpsDomainError =>
  new OpsDomainError('FLAG_INVALID_INPUT', message);

export const flagNotFound = (): OpsDomainError =>
  new OpsDomainError('FLAG_NOT_FOUND', 'Feature flag 不存在或无权访问');

export const flagConflict = (message: string, code: 'FLAG_STATE_CONFLICT' | 'FLAG_VERSION_CONFLICT' = 'FLAG_STATE_CONFLICT'): OpsDomainError =>
  new OpsDomainError(code, message);
