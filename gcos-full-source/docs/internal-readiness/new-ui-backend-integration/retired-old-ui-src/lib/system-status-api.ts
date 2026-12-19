/**
 * Phase 12 — read-only platform system status API client.
 *
 * Health endpoints are public liveness/readiness probes and return a flat
 * body (not the { ok, data } envelope), hence opsRawCall. No permission or
 * business state is inferred here; every displayed value comes from a
 * confirmed response. Unknown values stay "未启用/无数据".
 */
import { opsRawCall, OpsApiError } from './ops-api';

export interface HealthProbeView {
  ok: boolean;
  status: string;
  version: string;
  request_id: string;
}

export interface HealthReadyView extends HealthProbeView {
  dependencies: Readonly<Record<string, string>>;
}

export const SYSTEM_STATUS_NOTICE =
  '健康探针仅表示进程存活/就绪；它不证明任何支付、结算、账务或外部投递事实。';

/** Source-declared boundaries, not runtime assertions. */
export const PLATFORM_DEFAULT_MODE_BOUNDARIES: ReadonlyArray<{
  key: string;
  value: string;
  note: string;
}> = Object.freeze([
  {
    key: '支付默认模式',
    value: 'MOCK_PAYMENT',
    note: '由 /platform/dashboard 的 payment_mode 返回值确认；接口未返回时显示无数据。',
  },
  {
    key: 'Provider 环境',
    value: 'SANDBOX_ONLY',
    note: '源码层拒绝 LIVE Provider 绑定；本页不提供任何环境切换入口。',
  },
  {
    key: '通知 / Outbox 投递',
    value: 'NOOP_NO_EXTERNAL_IO',
    note: '源码声明的 NOOP sink；不表示外部系统已收到任何消息。',
  },
  {
    key: '资金操作',
    value: 'NOT_SUPPORTED',
    note: '本页不显示可提现余额，也不提供提现、退款、结算或任何资金操作。',
  },
]);

export type HealthResult<T> = { ok: true; data: T } | { ok: false; error: OpsApiError };

async function asResult<T>(call: () => Promise<T>): Promise<HealthResult<T>> {
  try {
    return { ok: true, data: await call() };
  } catch (error) {
    const e =
      error instanceof OpsApiError
        ? error
        : new OpsApiError(String(error), { status: 0, code: 'INTERNAL_ERROR', retryable: false });
    return { ok: false, error: e };
  }
}

export const systemStatusApi = {
  live: (): Promise<HealthProbeView> => opsRawCall<HealthProbeView>('/health/live'),
  ready: (): Promise<HealthReadyView> => opsRawCall<HealthReadyView>('/health/ready'),
};

export const systemStatusResult = {
  live: () => asResult(() => systemStatusApi.live()),
  ready: () => asResult(() => systemStatusApi.ready()),
};
