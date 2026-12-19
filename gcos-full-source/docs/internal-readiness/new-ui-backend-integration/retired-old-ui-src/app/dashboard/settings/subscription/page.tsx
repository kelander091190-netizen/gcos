'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { me, logout, isOk } from '../../../../lib/auth-api';
import { MerchantShell } from '../../../../components/merchant-shell';
import { Badge, Card, Empty, Table, Toast } from '../../../../components/merchant-ui';
import {
  SubscriptionApiError,
  checkEntitlement,
  createTrialSubscription,
  getSubscription,
  getUsageBill,
  getUsageQuota,
  listSubscriptionEvents,
  transitionSubscription,
  type EntitlementResponse,
  type QuotaDecision,
  type SubscriptionEvent,
  type SubscriptionEventRecord,
  type SubscriptionView,
  type UsageBill,
} from '../../../../lib/subscription-api';

const STATE_LABEL: Record<string, string> = {
  TRIALING: '试用中',
  ACTIVE: '生效中',
  PAUSED: '已暂停',
  EXPIRED: '已到期',
  CANCELED: '已取消',
};

const EVENT_LABEL: Record<string, string> = {
  CREATE: '创建',
  ACTIVATE: '激活',
  PAUSE: '暂停',
  RESUME: '恢复',
  CANCEL: '取消',
  EXPIRE: '到期',
};

const ALLOWED_NEXT: Record<string, SubscriptionEvent[]> = {
  TRIALING: ['ACTIVATE', 'CANCEL', 'EXPIRE'],
  ACTIVE: ['PAUSE', 'CANCEL', 'EXPIRE'],
  PAUSED: ['RESUME', 'CANCEL', 'EXPIRE'],
  EXPIRED: [],
  CANCELED: [],
};

function formatTime(value: string | null): string {
  if (!value) return '—';
  const parsed = Date.parse(value);
  if (!Number.isFinite(parsed)) return value;
  return new Date(parsed).toLocaleString('zh-CN', { hour12: false });
}

/**
 * Merchant subscription and usage surface.
 *
 * Real calls go to /merchant/subscription and /merchant/usage; the tenant is
 * resolved server-side from the session. Nothing on this page charges money:
 * the plan is a snapshot and usage statements stay NOT_PRICED.
 */
export default function SubscriptionPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<string | undefined>();
  const [view, setView] = useState<SubscriptionView | null>(null);
  const [missing, setMissing] = useState(false);
  const [events, setEvents] = useState<SubscriptionEventRecord[]>([]);
  const [quota, setQuota] = useState<QuotaDecision | null>(null);
  const [bill, setBill] = useState<UsageBill | null>(null);
  const [entitlement, setEntitlement] = useState<EntitlementResponse | null>(null);
  const [featureProbe, setFeatureProbe] = useState('');
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [trialPlan, setTrialPlan] = useState('starter');
  const [trialFeature, setTrialFeature] = useState('storefront');

  const loadUsage = useCallback(async (metrics: string[]) => {
    if (metrics.length === 0) return;
    const now = Date.now();
    const from = new Date(now - 30 * 86_400_000).toISOString();
    const to = new Date(now + 86_400_000).toISOString();
    const [q, b] = await Promise.all([
      getUsageQuota({ metric: metrics[0], from, to, limit: 100 }),
      getUsageBill({ from, to, metrics }),
    ]);
    setQuota(q);
    setBill(b);
  }, []);

  const reload = useCallback(async () => {
    try {
      const current = await getSubscription();
      setView(current);
      setMissing(false);
      setEvents(await listSubscriptionEvents());
      const metrics = current.subscription.plan.features.slice(0, 3);
      await loadUsage(metrics.length > 0 ? metrics : ['api_calls']);
    } catch (error) {
      if (error instanceof SubscriptionApiError && error.code === 'SUBSCRIPTION_NOT_FOUND') {
        setView(null);
        setMissing(true);
        setEvents([]);
        setQuota(null);
        setBill(null);
        return;
      }
      throw error;
    }
  }, [loadUsage]);

  useEffect(() => {
    let active = true;
    async function load() {
      const who = await me();
      if (!active) return;
      if (!isOk(who)) {
        router.replace('/login?next=/dashboard/settings/subscription');
        return;
      }
      setEmail(who.data.email);
      setRole(who.data.role);
      try {
        await reload();
      } catch (error) {
        setToast({ ok: false, text: error instanceof Error ? error.message : '加载失败' });
      }
      if (active) setLoading(false);
    }
    void load();
    return () => {
      active = false;
    };
  }, [router, reload]);

  async function signOut() {
    await logout();
    router.replace('/login');
    router.refresh();
  }

  function flash(ok: boolean, text: string) {
    setToast({ ok, text });
    window.setTimeout(() => setToast(null), 4000);
  }

  async function act(fn: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await fn();
      await reload();
      flash(true, success);
    } catch (error) {
      flash(false, error instanceof Error ? error.message : '操作失败');
    } finally {
      setBusy(false);
    }
  }

  const state = view?.subscription.state;
  const nextEvents = state ? (ALLOWED_NEXT[state] ?? []) : [];
  const isOwner = role === 'MERCHANT_OWNER';

  if (loading) {
    return (
      <MerchantShell email="" onLogout={signOut}>
        <p className="loading">
          <span className="spinner" /> 加载中…
        </p>
      </MerchantShell>
    );
  }

  return (
    <MerchantShell email={email} role={role} onLogout={signOut}>
      <Toast msg={toast} />
      <div className="ui-page-head">
        <div>
          <h1 className="ui-title">订阅与用量</h1>
          <p className="ui-subtitle">
            套餐快照、权益判定与用量计量（内部模拟，不产生任何扣款或账单）
          </p>
        </div>
        <div className="ui-head-actions">
          <Badge tone="amber">INTERNAL_SIMULATION</Badge>
          <Badge tone="gray">NOT_PRICED</Badge>
        </div>
      </div>

      {missing ? (
        <Card title="尚未建立订阅">
          <p className="muted">
            当前租户还没有订阅记录。创建试用只会写入一份套餐快照与一条审计记录，不会发起支付。
          </p>
          {isOwner ? (
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void act(
                  () =>
                    createTrialSubscription({
                      planId: trialPlan,
                      planVersion: 'v1',
                      features: [trialFeature],
                      entitlements: [`${trialFeature}_export`],
                      usageLimits: { [trialFeature]: 100 },
                      trialDays: 14,
                    }),
                  '试用订阅已创建',
                );
              }}
            >
              <label>
                套餐标识{' '}
                <input
                  value={trialPlan}
                  onChange={(event) => setTrialPlan(event.target.value)}
                  maxLength={64}
                  required
                />
              </label>{' '}
              <label>
                首个功能{' '}
                <input
                  value={trialFeature}
                  onChange={(event) => setTrialFeature(event.target.value)}
                  maxLength={64}
                  required
                />
              </label>{' '}
              <button type="submit" disabled={busy}>
                创建 14 天试用
              </button>
            </form>
          ) : (
            <p className="muted">仅所有者可以创建订阅。</p>
          )}
        </Card>
      ) : (
        <>
          <Card title="当前套餐">
            <Table<{ label: string; value: string }>
              columns={[
                { title: '项目', key: 'label' },
                { title: '值', key: 'value' },
              ]}
              rows={[
                {
                  label: '套餐',
                  value: `${view!.subscription.plan.planId} · ${view!.subscription.plan.version}`,
                },
                {
                  label: '状态',
                  value: STATE_LABEL[view!.subscription.state] ?? view!.subscription.state,
                },
                { label: '生效时间', value: formatTime(view!.subscription.effectiveFrom) },
                { label: '到期时间', value: formatTime(view!.subscription.expiresAt) },
                { label: '功能', value: view!.subscription.plan.features.join('、') || '—' },
                { label: '权益', value: view!.subscription.plan.entitlements.join('、') || '—' },
                {
                  label: '用量上限',
                  value:
                    Object.entries(view!.subscription.plan.usageLimits)
                      .map(([key, value]) => `${key}=${value}`)
                      .join('、') || '—',
                },
                { label: '可暂停', value: view!.subscription.plan.allowPause ? '是' : '否' },
                { label: '可降级', value: view!.subscription.plan.allowDowngrade ? '是' : '否' },
                { label: '计费状态', value: view!.simulation.chargeStatus },
                { label: '资金影响', value: view!.simulation.monetaryEffect },
              ]}
            />
          </Card>

          <Card title="状态变更">
            {nextEvents.length === 0 ? (
              <Empty text="当前为终态，无可执行的变更" />
            ) : isOwner ? (
              <div className="ui-head-actions">
                {nextEvents.map((event) => (
                  <button
                    key={event}
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      act(
                        () => transitionSubscription(event, 'UI_ACTION'),
                        `已执行${EVENT_LABEL[event]}`,
                      )
                    }
                  >
                    {EVENT_LABEL[event]}
                  </button>
                ))}
              </div>
            ) : (
              <p className="muted">仅所有者可以变更订阅状态。</p>
            )}
          </Card>

          <Card title="权益判定">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void act(async () => {
                  setEntitlement(await checkEntitlement(featureProbe));
                }, '权益已评估');
              }}
            >
              <label>
                功能键{' '}
                <input
                  value={featureProbe}
                  onChange={(event) => setFeatureProbe(event.target.value)}
                  maxLength={64}
                  required
                />
              </label>{' '}
              <button type="submit" disabled={busy}>
                评估
              </button>
            </form>
            {entitlement && (
              <p>
                结果：
                <Badge tone={entitlement.decision.allowed ? 'mint' : 'red'}>
                  {entitlement.decision.code}
                </Badge>{' '}
                <span className="muted">mode={entitlement.decision.mode}</span>
              </p>
            )}
          </Card>

          <Card title="用量与配额（最近 30 天）">
            {quota ? (
              <>
                <p>
                  配额状态：
                  <Badge
                    tone={
                      quota.state === 'EXCEEDED'
                        ? 'red'
                        : quota.state === 'WARNING'
                          ? 'amber'
                          : 'mint'
                    }
                  >
                    {quota.state}
                  </Badge>{' '}
                  已用 {quota.used} / 上限 {quota.limit}（预警阈值 {quota.threshold}）
                </p>
                {bill && (
                  <p className="muted">
                    计量口径：
                    {Object.entries(bill.unitsByMetric)
                      .map(([k, v]) => `${k}=${v}`)
                      .join('、') || '—'}
                    ；计费状态 {bill.chargeStatus}；资金影响 {bill.monetaryEffect}
                  </p>
                )}
              </>
            ) : (
              <Empty text="暂无用量数据" />
            )}
          </Card>

          <Card title="订阅审计记录（只追加）">
            {events.length === 0 ? (
              <Empty text="暂无记录" />
            ) : (
              <Table<SubscriptionEventRecord>
                columns={[
                  { title: '时间', render: (row) => formatTime(row.occurredAt) },
                  { title: '事件', render: (row) => EVENT_LABEL[row.event] ?? row.event },
                  {
                    title: '状态迁移',
                    render: (row) =>
                      `${row.fromState ? STATE_LABEL[row.fromState] : '∅'} → ${STATE_LABEL[row.toState]}`,
                  },
                  { title: '原因', render: (row) => row.reason ?? '—' },
                ]}
                rows={events}
              />
            )}
          </Card>
        </>
      )}
    </MerchantShell>
  );
}
