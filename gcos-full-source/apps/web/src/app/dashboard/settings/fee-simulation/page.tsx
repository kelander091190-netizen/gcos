'use client';

/**
 * FEE-007 费率模拟 —— 内部模拟入口。
 *
 * 接线契约：POST /merchant/fees/simulate
 *   body: FeeSimulationInput { orderAmountMinor, currency, platformFeeBps, planFeeMinor,
 *                              refundScenario, refundAmountMinor?, feeBearer, ruleVersion }
 *   response: { mode:'INTERNAL_SIMULATION', ruleVersion, ... }（服务端计算，前端不自行算费）
 *
 * 硬性约束：
 *  1. 显著标注 INTERNAL_SIMULATION：不产生真实计费、不写权威账本、不开票、不扣款。
 *  2. 金额一律整数 minor + 显式币种，前端不做任何金额运算，只展示服务端返回字段。
 *  3. 后端未就位时如实显示错误态，不用静态数据冒充模拟结果。
 */
import { useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { CapabilityBanner } from '@/components/ui/Capability';
import { apiPost, API_PATHS } from '@/lib/api-client';

type SimResult = Record<string, unknown> & { mode?: string; ruleVersion?: string };

const CURRENCIES = ['USD', 'CNY', 'EUR'];
const REFUND_SCENARIOS = ['NONE', 'FULL', 'PARTIAL'];
const FEE_BEARERS = ['MERCHANT', 'BUYER'];

export default function FeeSimulationPage() {
  const [orderAmountMinor, setOrderAmountMinor] = useState('10000');
  const [currency, setCurrency] = useState('USD');
  const [platformFeeBps, setPlatformFeeBps] = useState('500');
  const [planFeeMinor, setPlanFeeMinor] = useState('0');
  const [refundScenario, setRefundScenario] = useState('NONE');
  const [refundAmountMinor, setRefundAmountMinor] = useState('');
  const [feeBearer, setFeeBearer] = useState('MERCHANT');
  const [ruleVersion, setRuleVersion] = useState('v1');
  const [result, setResult] = useState<SimResult | null>(null);

  const amountOk = /^[0-9]{1,15}$/.test(orderAmountMinor);
  const bpsOk = /^[0-9]{1,5}$/.test(platformFeeBps);
  const planOk = /^[0-9]{1,15}$/.test(planFeeMinor);
  const refundOk =
    refundScenario !== 'PARTIAL' || /^[0-9]{1,15}$/.test(refundAmountMinor);

  const body = {
    orderAmountMinor: Number(orderAmountMinor),
    currency,
    platformFeeBps: Number(platformFeeBps),
    planFeeMinor: Number(planFeeMinor),
    refundScenario,
    ...(refundScenario === 'PARTIAL' && refundOk ? { refundAmountMinor: Number(refundAmountMinor) } : {}),
    feeBearer,
    ruleVersion,
  };

  const inputCls = 'h-10 rounded-lg border border-surface-line px-3 text-sm';
  const labelCls = 'flex flex-col gap-1';

  return (
    <>
      <PageHeader
        title="费率模拟（FEE-007）"
        desc="基于版本化规则的费率试算。仅内部模拟，不产生真实计费、不写权威账本。"
        breadcrumb={['商户后台', '设置', '费率模拟']}
        actions={<Badge tone="amber">INTERNAL_SIMULATION</Badge>}
      />
      <CapabilityBanner
        cap="FEE_RULES"
        detail="费率模拟为内部试算（INTERNAL_SIMULATION）：结果不产生真实计费、不写权威账本、不开票、不扣款；金额按整数 minor + 显式币种展示，前端不参与计算。"
      />

      <Card className="max-w-3xl">
        <CardHeader
          title="模拟输入"
          desc="POST /merchant/fees/simulate · 所有金额字段为整数 minor，币种显式"
        />
        <CardBody className="space-y-5">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
            <Badge tone="amber">INTERNAL_SIMULATION</Badge>
            <span className="text-[12px] text-amber-800">
              这是内部模拟，不产生真实计费、不写权威账本、不开票、不扣款。真实费用以服务端权威结果为准。
            </span>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">订单金额（整数 minor）</span>
              <input value={orderAmountMinor} onChange={(e) => setOrderAmountMinor(e.target.value)} inputMode="numeric" className={inputCls} />
            </label>
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">币种</span>
              <select value={currency} onChange={(e) => setCurrency(e.target.value)} className={inputCls}>
                {CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">平台费率（bps）</span>
              <input value={platformFeeBps} onChange={(e) => setPlatformFeeBps(e.target.value)} inputMode="numeric" className={inputCls} />
            </label>
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">套餐费（整数 minor）</span>
              <input value={planFeeMinor} onChange={(e) => setPlanFeeMinor(e.target.value)} inputMode="numeric" className={inputCls} />
            </label>
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">退款场景</span>
              <select value={refundScenario} onChange={(e) => setRefundScenario(e.target.value)} className={inputCls}>
                {REFUND_SCENARIOS.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </label>
            {refundScenario === 'PARTIAL' && (
              <label className={labelCls}>
                <span className="text-[11px] text-slate-500">退款金额（整数 minor）</span>
                <input value={refundAmountMinor} onChange={(e) => setRefundAmountMinor(e.target.value)} inputMode="numeric" className={inputCls} />
              </label>
            )}
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">费用承担方</span>
              <select value={feeBearer} onChange={(e) => setFeeBearer(e.target.value)} className={inputCls}>
                {FEE_BEARERS.map((b) => <option key={b} value={b}>{b}</option>)}
              </select>
            </label>
            <label className={labelCls}>
              <span className="text-[11px] text-slate-500">规则版本（ruleVersion）</span>
              <input value={ruleVersion} onChange={(e) => setRuleVersion(e.target.value)} className={`${inputCls} font-mono`} />
            </label>
          </div>
          {(!amountOk || !bpsOk || !planOk || !refundOk) && (
            <div className="text-[12px] text-up">金额/费率字段需为非负整数；PARTIAL 退款场景需填写退款金额。</div>
          )}

          <AsyncButton
            disabled={!amountOk || !bpsOk || !planOk || !refundOk || ruleVersion.trim().length === 0}
            action={() => apiPost<SimResult>(API_PATHS.fees.merchant_fees_simulate_post, body)}
            onSuccess={(data) => setResult(data as SimResult)}
          >
            运行模拟
          </AsyncButton>

          {result && (
            <div className="space-y-2 rounded-lg border border-surface-line p-4 text-[12px]">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge tone="amber">{result.mode ?? 'MODE?'}</Badge>
                <Badge tone="slate">ruleVersion: {result.ruleVersion ?? '—'}</Badge>
              </div>
              {Object.entries(result)
                .filter(([k, v]) => k !== 'mode' && (v === null || ['string', 'number', 'boolean'].includes(typeof v)))
                .map(([k, v]) => (
                  <div key={k} className="flex justify-between border-b border-surface-line/60 pb-1">
                    <span className="font-mono text-[11px] text-slate-500">{k}</span>
                    <span className="tabular-nums text-ink">{String(v)}</span>
                  </div>
                ))}
              <div className="pt-1 text-[11px] text-slate-400">
                服务端模拟结果 · 不产生真实计费、不写权威账本 · 前端不参与金额计算
              </div>
            </div>
          )}
          <div className="text-[11px] leading-5 text-slate-400">
            事实来源：POST /merchant/fees/simulate。后端未就位时按钮会显示服务端错误态，不会展示伪造结果。
          </div>
        </CardBody>
      </Card>
    </>
  );
}
