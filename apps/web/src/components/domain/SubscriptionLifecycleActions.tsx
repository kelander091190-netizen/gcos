'use client';

/**
 * Phase33 D 组新增真实动作接线：
 * - POST /merchant/subscription/renewals        模拟续费意图（幂等，服务端裁决）
 * - POST /merchant/subscription/plan-change     服务端校验的套餐变更（含权益回收）
 *
 * 两者均为 INTERNAL_SIMULATION：不扣款、不开票、不调用 Provider。
 * 按钮只在表单必填项齐备时可点，提交走 csrfHeaders() 双提交；结果原样展示服务端返回。
 */
import { useState } from 'react';
import { Card, CardHeader, CardBody, Badge, Field, Input } from '@/components/ui/primitives';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { CapabilityBanner } from '@/components/ui/Capability';
import { API_PATHS, apiPost, csrfHeaders } from '@/lib/api-client';
import { asText, describeStatus } from '@/lib/phase33-facts';

const BILLING_PERIOD = /^\d{4}-\d{2}$/;
const EVENT_KEY = /^[A-Za-z0-9_.:-]{1,120}$/;

function ServerResult({ title, data }: { title: string; data: Record<string, unknown> | null }) {
  if (!data) return null;
  const entries = Object.entries(data).filter(
    ([, v]) => v === null || ['string', 'number', 'boolean'].includes(typeof v),
  );
  return (
    <div className="mt-3 rounded-lg border border-surface-line bg-slate-50/60 p-3">
      <div className="text-[12px] font-semibold text-ink">{title}</div>
      {entries.length === 0 ? (
        <div className="mt-1 text-[11px] text-slate-500">服务端未返回可展示标量字段</div>
      ) : (
        <div className="mt-2 space-y-1.5">
          {entries.map(([k, v]) => (
            <div
              key={k}
              className="flex flex-wrap justify-between gap-2 border-b border-surface-line/60 pb-1.5 last:border-0"
            >
              <span className="font-mono text-[10.5px] text-slate-500">{k}</span>
              <span className="break-all text-right text-[11.5px] text-ink">
                {k.toLowerCase().includes('status') || k.toLowerCase() === 'state'
                  ? describeStatus(v).label
                  : asText(v)}
              </span>
            </div>
          ))}
        </div>
      )}
      <p className="mt-2 text-[11px] leading-5 text-slate-500">
        以上为服务端模拟事实记录，不代表真实扣款、发票或资金到账；幂等与权益裁决均由服务端执行。
      </p>
    </div>
  );
}

function commaList(value: string): string[] {
  return value
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function SubscriptionLifecycleActions({ onChanged }: { onChanged: () => void }) {
  const [event, setEvent] = useState<'RENEW_SUCCEEDED' | 'RENEW_FAILED'>('RENEW_SUCCEEDED');
  const [eventKey, setEventKey] = useState('');
  const [billingPeriodKey, setBillingPeriodKey] = useState('');
  const [nextExpiresAt, setNextExpiresAt] = useState('');
  const [renewReason, setRenewReason] = useState('');
  const [renewalResult, setRenewalResult] = useState<Record<string, unknown> | null>(null);

  const [targetPlanId, setTargetPlanId] = useState('');
  const [targetVersion, setTargetVersion] = useState('v1');
  const [features, setFeatures] = useState('');
  const [entitlements, setEntitlements] = useState('');
  const [direction, setDirection] = useState<'UPGRADE' | 'DOWNGRADE'>('UPGRADE');
  const [changeReason, setChangeReason] = useState('');
  const [changeResult, setChangeResult] = useState<Record<string, unknown> | null>(null);

  const renewValid =
    EVENT_KEY.test(eventKey.trim()) &&
    BILLING_PERIOD.test(billingPeriodKey.trim()) &&
    (event === 'RENEW_FAILED' ||
      nextExpiresAt.trim() === '' ||
      !Number.isNaN(Date.parse(nextExpiresAt.trim())));

  const changeValid =
    /^[a-z0-9][a-z0-9_.-]{1,63}$/.test(targetPlanId.trim()) &&
    /^v\d+(\.\d+){0,3}$/.test(targetVersion.trim()) &&
    commaList(features).length > 0 &&
    commaList(entitlements).length > 0;

  function submitRenewal() {
    const body: Record<string, unknown> = {
      event,
      eventKey: eventKey.trim(),
      billingPeriodKey: billingPeriodKey.trim(),
    };
    if (renewReason.trim()) body.reason = renewReason.trim();
    if (event === 'RENEW_SUCCEEDED' && nextExpiresAt.trim())
      body.nextExpiresAt = nextExpiresAt.trim();
    return apiPost<Record<string, unknown>>(
      API_PATHS.subscription.merchant_subscription_renewals_post,
      body,
      csrfHeaders(),
    );
  }

  function submitPlanChange() {
    return apiPost<Record<string, unknown>>(
      API_PATHS.subscription.merchant_subscription_plan_change_post,
      {
        targetPlanId: targetPlanId.trim(),
        targetVersion: targetVersion.trim(),
        features: commaList(features),
        entitlements: commaList(entitlements),
        direction,
        ...(changeReason.trim() ? { reason: changeReason.trim() } : {}),
      },
      csrfHeaders(),
    );
  }

  return (
    <div className="max-w-3xl space-y-5">
      <CapabilityBanner
        cap="COMMERCIAL"
        detail="以下两个写操作均为 INTERNAL_SIMULATION：只记录模拟续费意图与服务端校验后的套餐快照，不扣款、不开票、不调用 Provider。事件重放与权益裁决由服务端幂等执行。"
      />

      <Card>
        <CardHeader
          title="模拟续费意图"
          desc="POST /merchant/subscription/renewals · eventKey 由服务端幂等去重"
          action={<Badge tone="amber">INTERNAL_SIMULATION · 不扣款</Badge>}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="事件类型">
              <select
                value={event}
                onChange={(e) => setEvent(e.target.value as typeof event)}
                className="h-10 w-full rounded-lg border border-surface-line bg-white px-3 text-sm"
              >
                <option value="RENEW_SUCCEEDED">RENEW_SUCCEEDED（模拟成功）</option>
                <option value="RENEW_FAILED">RENEW_FAILED（模拟失败）</option>
              </select>
            </Field>
            <Field label="eventKey（幂等键）" required>
              <Input
                value={eventKey}
                onChange={(e) => setEventKey(e.target.value)}
                placeholder="renew-2026-12-001"
              />
            </Field>
            <Field label="billingPeriodKey" required hint="格式 YYYY-MM；不触发真实账单">
              <Input
                value={billingPeriodKey}
                onChange={(e) => setBillingPeriodKey(e.target.value)}
                placeholder="2026-12"
              />
            </Field>
            <Field label="nextExpiresAt（模拟成功时可选）" hint="ISO-8601；不写入真实支付到期事实">
              <Input
                value={nextExpiresAt}
                onChange={(e) => setNextExpiresAt(e.target.value)}
                placeholder="2027-01-01T00:00:00.000Z"
              />
            </Field>
          </div>
          <Field label="原因（可选，写入审计）">
            <Input
              value={renewReason}
              onChange={(e) => setRenewReason(e.target.value)}
              placeholder="例如：隔离环境续费演练"
            />
          </Field>
          <AsyncButton
            disabled={!renewValid}
            action={submitRenewal}
            onSuccess={(data) => {
              setRenewalResult(
                data && typeof data === 'object' ? (data as Record<string, unknown>) : null,
              );
              onChanged();
            }}
            title={renewValid ? undefined : '请填写合法 eventKey 与 YYYY-MM 账期'}
          >
            提交模拟续费意图
          </AsyncButton>
          <ServerResult title="服务端续费结果（模拟）" data={renewalResult} />
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="套餐变更"
          desc="POST /merchant/subscription/plan-change · 后端重算预览并执行权益回收"
          action={<Badge tone="amber">INTERNAL_SIMULATION · 不收费</Badge>}
        />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="targetPlanId" required hint="小写 plan key">
              <Input
                value={targetPlanId}
                onChange={(e) => setTargetPlanId(e.target.value)}
                placeholder="growth"
              />
            </Field>
            <Field label="targetVersion" required hint="例如 v1">
              <Input
                value={targetVersion}
                onChange={(e) => setTargetVersion(e.target.value)}
                placeholder="v1"
              />
            </Field>
            <Field label="features（逗号分隔）" required>
              <Input
                value={features}
                onChange={(e) => setFeatures(e.target.value)}
                placeholder="basic_orders,advanced_reports"
              />
            </Field>
            <Field label="entitlements（逗号分隔）" required>
              <Input
                value={entitlements}
                onChange={(e) => setEntitlements(e.target.value)}
                placeholder="reports.read,team.invite"
              />
            </Field>
            <Field label="direction" required>
              <select
                value={direction}
                onChange={(e) => setDirection(e.target.value as typeof direction)}
                className="h-10 w-full rounded-lg border border-surface-line bg-white px-3 text-sm"
              >
                <option value="UPGRADE">UPGRADE</option>
                <option value="DOWNGRADE">DOWNGRADE</option>
              </select>
            </Field>
            <Field label="原因（可选，写入审计）">
              <Input
                value={changeReason}
                onChange={(e) => setChangeReason(e.target.value)}
                placeholder="例如：隔离环境变更演练"
              />
            </Field>
          </div>
          <AsyncButton
            disabled={!changeValid}
            action={submitPlanChange}
            onSuccess={(data) => {
              setChangeResult(
                data && typeof data === 'object' ? (data as Record<string, unknown>) : null,
              );
              onChanged();
            }}
            title={changeValid ? undefined : '请填写合法的套餐 ID、版本、features 与 entitlements'}
          >
            提交套餐变更
          </AsyncButton>
          <ServerResult title="服务端变更结果（模拟）" data={changeResult} />
        </CardBody>
      </Card>
    </div>
  );
}
