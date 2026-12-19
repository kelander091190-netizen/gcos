'use client';

/**
 * BUY-010 / SUP-002 — buyer support ticket list.
 * Real data source: GET /buyer/ops/tickets (BuyerSessionGuard derives identity).
 * No static example tickets; locale/timezone are rendered by buyer-localization.
 */
import Link from 'next/link';
import { LifeBuoy, Plus } from 'lucide-react';
import { Badge, Card, CardBody } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { API_PATHS, DEMO_MODE } from '@/lib/api-client';
import { useApiList } from '@/lib/use-api-list';
import { asText, describeStatus } from '@/lib/phase33-facts';
import { formatBuyerTime, resolveBuyerLocale } from '../../buyer-localization';

interface BuyerTicket {
  id?: string;
  subject?: string;
  body?: string;
  status?: string;
  assigneeId?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export default function BuyerTicketsPage() {
  const locale = resolveBuyerLocale(typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  const { rows, status, error, requestId, reload } = useApiList<BuyerTicket>(
    DEMO_MODE ? null : API_PATHS.ops.buyer_ops_tickets_get,
  );

  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">售后工单</h1>
          <p className="mt-1 text-[12px] text-slate-500">
            工单来自服务端，仅显示当前买家身份下的记录；时间按您的语言与时区展示。
          </p>
        </div>
        <Link
          href="/support/new"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-ink px-3.5 text-[12px] font-medium text-white hover:bg-ink-soft"
        >
          <Plus className="h-3.5 w-3.5" /> 新建工单
        </Link>
      </div>

      <div className="mt-6">
        <ResourceState
          status={DEMO_MODE ? 'empty' : status}
          error={error}
          requestId={requestId ?? undefined}
          onRetry={reload}
          emptyLabel={
            DEMO_MODE
              ? '演示模式未连接运行态接口，不展示示例工单'
              : '服务端暂无工单（不代表没有订单或交付问题）'
          }
        >
          <Card>
            <div className="divide-y divide-surface-line">
              {rows.map((ticket, index) => (
                <CardBody key={ticket.id ?? `ticket-${index}`} className="p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <LifeBuoy className="h-4 w-4 text-slate-400" />
                    <span className="text-[13px] font-semibold text-ink">
                      {asText(ticket.subject)}
                    </span>
                    {ticket.status && <Badge tone="slate">{describeStatus(ticket.status).label}</Badge>}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-5 text-slate-500">{asText(ticket.body)}</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[10.5px] text-slate-400">
                    <span>创建：{formatBuyerTime(ticket.createdAt, locale)}</span>
                    <span>更新：{formatBuyerTime(ticket.updatedAt, locale)}</span>
                    {ticket.assigneeId && <span>处理人：{asText(ticket.assigneeId)}</span>}
                    <span>编号：{asText(ticket.id)}</span>
                  </div>
                </CardBody>
              ))}
            </div>
          </Card>
        </ResourceState>
      </div>

      <p className="mt-6 text-[10.5px] text-slate-400">
        真实后端数据 · GET {API_PATHS.ops.buyer_ops_tickets_get} · 共 {rows.length} 条 · {locale}
      </p>
    </div>
  );
}
