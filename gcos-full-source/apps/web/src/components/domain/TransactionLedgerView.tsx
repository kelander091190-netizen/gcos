'use client';

/**
 * Phase33 商户交易列表 + 详情（真实端点：GET /merchant/transactions）。
 *
 * 后端没有独立的 transaction detail 端点，因此详情严格从同一份服务端列表按
 * reference 定位；找不到就显示「未找到」，绝不构造占位交易。
 * 桌面端为表格，移动端为卡片/分段布局。
 */
import { useEffect, useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardHeader, CardBody, Badge, Button } from '@/components/ui/primitives';
import { CapabilityBanner } from '@/components/ui/Capability';
import { ResourceState } from '@/components/ui/ResourceState';
import { API_PATHS } from '@/lib/api-client';
import { useApiList } from '@/lib/use-api-list';
import {
  STATUS_TONE,
  TRANSACTION_COLUMNS,
  asText,
  buildTransactionFacts,
  describeStatus,
  describeTransactionType,
  displayMinorAmount,
  findTransaction,
} from '@/lib/phase33-facts';

function StatusBadge({ raw }: { raw: unknown }) {
  const described = describeStatus(raw);
  return <Badge tone={STATUS_TONE[described.kind]}>{described.label}</Badge>;
}

export function TransactionLedgerView() {
  const { rows, status, error, requestId, reload } = useApiList<Record<string, unknown>>(
    API_PATHS.merchant.merchant_transactions_get,
  );
  const [selectedRef, setSelectedRef] = useState<string | null>(null);

  // 深链只读 query 参数；不依赖 useSearchParams，避免静态渲染的 Suspense 要求。
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const ref = new URLSearchParams(window.location.search).get('ref');
    if (ref) setSelectedRef(ref);
  }, []);

  function select(reference: string) {
    setSelectedRef(reference);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.set('ref', reference);
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }

  function clearSelection() {
    setSelectedRef(null);
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete('ref');
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }

  const selected = findTransaction(rows, selectedRef);

  return (
    <>
      <PageHeader
        title="交易与财务"
        desc="GET /merchant/transactions · 只读流水；列表进入详情，金额与状态全部来自服务端返回值。"
        breadcrumb={['商户后台', '资金与数据', '交易与财务']}
        cap="PAYMENT_MOCK"
        actions={
          <>
            <Badge tone="slate">OBSERVATION_ONLY</Badge>
            <Badge tone="slate">NOT_LIVE</Badge>
          </>
        }
      />
      <CapabilityBanner
        cap="PAYMENT_MOCK"
        detail="当前交易均为 Mock Provider 模拟，非真实资金流。状态文字仅映射服务端状态码，不代表资金已入账；金额以整数 minor + 显式币种展示，前端不换算、不跨币种相加。"
      />

      <Card>
        <CardHeader
          title="交易流水"
          desc={`点击参考号查看详情 · 服务端列表共 ${rows.length} 条`}
          action={<Badge tone="slate">GET /merchant/transactions</Badge>}
        />
        <ResourceState
          status={status}
          error={error}
          requestId={requestId ?? undefined}
          onRetry={reload}
          emptyLabel="服务端暂无交易记录（不代表无交易）"
        >
          {/* 桌面端表格 */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full text-left text-[13px]">
              <thead>
                <tr className="border-b border-surface-line bg-slate-50/70 text-[11px] font-medium text-slate-500">
                  {TRANSACTION_COLUMNS.map((c) => (
                    <th key={c.key} className="whitespace-nowrap px-5 py-2.5">
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, i) => {
                  const reference = asText(row.reference);
                  return (
                    <tr
                      key={`${reference}-${i}`}
                      className={`border-b border-surface-line/70 last:border-0 ${selectedRef === reference ? 'bg-brand-50/60' : 'hover:bg-slate-50/50'}`}
                    >
                      <td className="px-5 py-3 font-medium text-ink">
                        <button
                          type="button"
                          onClick={() => select(reference)}
                          className="text-left text-brand-700 underline-offset-2 hover:underline"
                          aria-label={`查看交易 ${reference} 详情`}
                        >
                          {reference}
                        </button>
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                        {describeTransactionType(row.type)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 tabular-nums text-slate-600">
                        {displayMinorAmount(row.amount_minor, row.currency ?? row.pricing_currency)}
                      </td>
                      <td className="whitespace-nowrap px-5 py-3">
                        <StatusBadge raw={row.status} />
                      </td>
                      <td className="whitespace-nowrap px-5 py-3 text-slate-600">
                        <StatusBadge raw={row.ledger_status} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* 移动端卡片 / 分段布局 */}
          <div className="grid gap-3 p-4 md:hidden">
            {rows.map((row, i) => {
              const reference = asText(row.reference);
              return (
                <section
                  key={`mobile-${reference}-${i}`}
                  className="rounded-xl border border-surface-line bg-white p-4"
                  aria-label={`交易 ${reference}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => select(reference)}
                      className="break-all text-left text-[13px] font-semibold text-brand-700 underline-offset-2 hover:underline"
                    >
                      {reference}
                    </button>
                    <StatusBadge raw={row.status} />
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
                    <div>
                      <dt className="text-[10px] text-slate-400">类型</dt>
                      <dd className="mt-0.5 text-ink">{describeTransactionType(row.type)}</dd>
                    </div>
                    <div>
                      <dt className="text-[10px] text-slate-400">账本记录</dt>
                      <dd className="mt-0.5">
                        <StatusBadge raw={row.ledger_status} />
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className="text-[10px] text-slate-400">金额（minor · 币种）</dt>
                      <dd className="mt-0.5 tabular-nums text-ink">
                        {displayMinorAmount(row.amount_minor, row.currency ?? row.pricing_currency)}
                      </dd>
                    </div>
                  </dl>
                </section>
              );
            })}
          </div>
        </ResourceState>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-line px-5 py-3">
          <span className="text-[11px] text-slate-400">
            真实后端数据 · 仅显示服务端返回字段 · 不同币种不混加
          </span>
          <span className="text-[11px] text-slate-400">共 {rows.length} 条（服务端）</span>
        </div>
      </Card>

      {selectedRef && !selected && status === 'ready' && (
        <Card className="mt-5">
          <CardBody className="text-[13px] text-slate-600">
            未在 GET /merchant/transactions 的当前返回中找到参考号「{selectedRef}」。
            后端无独立详情端点，因此不构造占位记录。
            <Button variant="secondary" size="sm" className="ml-3" onClick={clearSelection}>
              返回列表
            </Button>
          </CardBody>
        </Card>
      )}

      {selected && (
        <div id="transaction-detail" className="mt-5">
          <Card>
            <CardHeader
              title={`交易详情 · ${asText(selected.reference)}`}
              desc="服务端事实字段（非事件时间线）· 无独立 detail 端点，按参考号从列表定位"
              action={
                <Button variant="secondary" size="sm" onClick={clearSelection}>
                  返回列表
                </Button>
              }
            />
            <CardBody>
              <div className="grid gap-5 lg:grid-cols-2">
                <div>
                  <div className="text-[12px] font-semibold text-ink">金额与状态</div>
                  <div className="mt-3 rounded-xl border border-surface-line p-4">
                    <div className="text-[11px] text-slate-500">金额（整数 minor + 币种）</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-ink">
                      {displayMinorAmount(
                        selected.amount_minor,
                        selected.currency ?? selected.pricing_currency,
                      )}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-slate-500">状态：</span>
                      <StatusBadge raw={selected.status} />
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <span className="text-[11px] text-slate-500">账本记录：</span>
                      <StatusBadge raw={selected.ledger_status} />
                    </div>
                  </div>
                  <p className="mt-3 text-[11px] leading-5 text-slate-500">
                    状态文字来自服务端状态码映射，仅供阅读；最终支付与资金事实以 Provider
                    回报与服务端记录为准。 前端不判断支付成功，不显示资金到账承诺。
                  </p>
                </div>
                <div>
                  <div className="text-[12px] font-semibold text-ink">服务端事实清单</div>
                  <div className="mt-3 space-y-2">
                    {buildTransactionFacts(selected).map((fact) => (
                      <div
                        key={fact.label}
                        className="flex flex-wrap items-start justify-between gap-2 border-b border-surface-line/60 pb-2 last:border-0"
                      >
                        <span className="text-[11px] text-slate-500">{fact.label}</span>
                        <span className="break-all text-right text-[12px] text-ink">
                          {fact.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </CardBody>
          </Card>
        </div>
      )}

      <Card className="mt-5 p-5">
        <div className="text-[12px] font-semibold text-ink">接口依赖（真实契约）</div>
        <div className="mt-2 font-mono text-[11px] text-slate-500">
          GET {API_PATHS.merchant.merchant_transactions_get}
        </div>
        <div className="mt-2 text-[11px] leading-5 text-slate-500">
          详情页不调用任何自造端点；无独立交易详情端点时如实披露，不伪造时间线事件。
        </div>
      </Card>
    </>
  );
}
