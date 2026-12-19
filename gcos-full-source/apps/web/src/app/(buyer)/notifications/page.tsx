'use client';

/**
 * Phase33 事实标注审计：移除原静态资金成功示例通知。
 * 数据源改为真实 GET /buyer/ops/notifications；无 buyer 会话时显示错误态，
 * 不用示例行冒充服务端通知，也不展示假的资金成功状态。
 */
import { Bell } from 'lucide-react';
import { Badge, Card, CardBody } from '@/components/ui/primitives';
import { ResourceState } from '@/components/ui/ResourceState';
import { API_PATHS, DEMO_MODE } from '@/lib/api-client';
import { useApiList } from '@/lib/use-api-list';
import { asText, describeStatus } from '@/lib/phase33-facts';
import { formatBuyerTime, resolveBuyerLocale } from '../buyer-localization';

interface BuyerNotification {
  id?: string;
  type?: string;
  title?: string;
  body?: string;
  sourceId?: string | null;
  readAt?: string | null;
  createdAt?: string;
  status?: string;
}

export default function BuyerNotificationsPage() {
  const locale = resolveBuyerLocale(typeof navigator !== 'undefined' ? navigator.language : 'zh-CN');
  const { rows, status, error, requestId, reload } = useApiList<BuyerNotification>(
    DEMO_MODE ? null : API_PATHS.ops.buyer_ops_notifications_get,
  );

  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <div className="flex items-center gap-2">
        <Bell className="h-4 w-4 text-slate-400" />
        <h1 className="text-xl font-bold tracking-tight text-ink">通知</h1>
      </div>
      <p className="mt-1 text-[12px] text-slate-500">
        订单、支付与售后通知。标题、正文与已读时间全部来自服务端，前端不生成任何资金成功事实。
      </p>

      <div className="mt-6">
        <ResourceState
          status={DEMO_MODE ? 'empty' : status}
          error={error}
          requestId={requestId ?? undefined}
          onRetry={reload}
          emptyLabel={
            DEMO_MODE
              ? '演示模式未连接运行态接口，不展示示例通知'
              : '服务端暂无通知（不代表无订单或无支付）'
          }
        >
          <Card>
            <div className="divide-y divide-surface-line">
              {rows.map((n, i) => (
                <CardBody key={`${n.id ?? 'notification'}-${i}`} className="p-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[13px] font-semibold text-ink">{asText(n.title)}</span>
                    <Badge tone={n.readAt ? 'slate' : 'brand'}>{n.readAt ? '已读' : '未读'}</Badge>
                    {n.status && <Badge tone="slate">{describeStatus(n.status).label}</Badge>}
                  </div>
                  <p className="mt-1 text-[11.5px] leading-5 text-slate-500">{asText(n.body)}</p>
                  <div className="mt-1 flex flex-wrap gap-x-3 text-[10.5px] text-slate-400">
                    <span>类型：{asText(n.type)}</span>
                    <span>创建：{formatBuyerTime(n.createdAt, locale)}</span>
                    <span>已读时间：{formatBuyerTime(n.readAt, locale)}</span>
                    {n.sourceId && <span>来源：{asText(n.sourceId)}</span>}
                  </div>
                </CardBody>
              ))}
            </div>
          </Card>
        </ResourceState>
      </div>

      <p className="mt-6 text-[10.5px] text-slate-400">
        真实后端数据 · GET {API_PATHS.ops.buyer_ops_notifications_get} · 共 {rows.length} 条
      </p>
    </div>
  );
}
