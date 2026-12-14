'use client';

/**
 * ORD-007 验收确认判定（只读）—— 不提供任何状态变更按钮。
 *
 * 接线契约：POST /merchant/orders/:orderNo/acceptance/evaluate
 *   请求体仅 { orderNo }：绝不提交 orderState/dispute/refund 等可伪造事实字段。
 *   fail-closed 响应：{ code:'UNVERIFIED', accepted:false, reason:'NO_AUTHORITATIVE_ORDER_SOURCE' }
 *   历史判定码：ACCEPT / WAIT_FOR_DELIVERY / WAIT_FOR_AUTO_ACCEPT_WINDOW /
 *               PROTECTED_BY_DISPUTE / PROTECTED_BY_REFUND / INVALID_STATE_TRANSITION
 *
 * 硬性约束：
 *  1. 这是【只读判定】，绝不改变订单状态，绝不绕过 fact.to 唯一履约出口。
 *  2. 本组件不渲染任何「确认验收 / 自动完成」写按钮；后端 evaluate 只返回判定。
 *  3. 如实展示 UNVERIFIED：服务端无权威订单数据时不得给出可验收/可自动完成结论。
 */
import { useState } from 'react';
import { Card, CardHeader, CardBody, Badge } from '@/components/ui/primitives';
import { AsyncButton } from '@/components/ui/AsyncButton';
import { apiPost, API_PATHS, endpoint } from '@/lib/api-client';

type Evaluation = {
  code?: string;
  accepted?: boolean;
  reason?: string;
  orderNo?: string;
  [key: string]: unknown;
};

const CODE_META: Record<string, { label: string; tone: 'green' | 'amber' | 'red' | 'slate'; hint: string }> = {
  UNVERIFIED: {
    label: '无法核验',
    tone: 'amber',
    hint: '服务端暂无权威订单数据源，无法给出可信验收判定；不表示可验收，也不表示可自动完成。',
  },
  // 历史 ACCEPT 码不得渲染为「可验收/可自动完成」：fail-closed 口径下一律按未核验提示，防止伪造可验收结论。
  ACCEPT: { label: '未核验（历史码）', tone: 'amber', hint: '判定码未通过权威订单数据源核验；本组件不执行验收、不改变订单状态，也不暗示可自动完成。' },
  WAIT_FOR_DELIVERY: { label: '等待交付', tone: 'amber', hint: '尚未交付，不可验收。' },
  WAIT_FOR_AUTO_ACCEPT_WINDOW: { label: '等待自动验收窗口', tone: 'amber', hint: '需等待自动验收时间窗口；不默认静默完成。' },
  PROTECTED_BY_DISPUTE: { label: '争议保护中', tone: 'red', hint: '存在争议，验收被保护性阻断。' },
  PROTECTED_BY_REFUND: { label: '退款保护中', tone: 'red', hint: '存在退款流程，验收被保护性阻断。' },
  INVALID_STATE_TRANSITION: { label: '状态转换无效', tone: 'slate', hint: '当前订单状态不允许该判定，服务端已拒绝。' },
};

export function AcceptanceEvaluator({ orderNo }: { orderNo: string }) {
  const [result, setResult] = useState<Evaluation | null>(null);

  const code = result?.code;
  const meta = code ? CODE_META[code] : undefined;
  const unverified = code === 'UNVERIFIED' || result?.accepted === false;

  return (
    <Card className="max-w-3xl">
      <CardHeader
        title="验收判定（只读）"
        desc="POST /merchant/orders/:orderNo/acceptance/evaluate · 仅返回判定，不改变订单状态"
        action={<Badge tone="slate">READ_ONLY · 不绕过 fact.to</Badge>}
      />
      <CardBody className="space-y-4">
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
          <span className="text-[12px] text-slate-600">
            订单 <span className="font-mono">{orderNo}</span>：下方仅展示服务端验收判定，
            <strong>不提供确认验收/自动完成按钮</strong>，不产生任何状态变更；请求只携带 orderNo，不提交可伪造事实。
          </span>
        </div>

        <AsyncButton
          variant="secondary"
          action={() =>
            apiPost<Evaluation>(
              endpoint(API_PATHS.orderAcceptance.merchant_orders_orderNo_acceptance_evaluate_post, { orderNo }),
              { orderNo },
            )
          }
          onSuccess={(data) => setResult(data as Evaluation)}
        >
          查询验收判定
        </AsyncButton>

        {result && (
          <div className="space-y-2 rounded-lg border border-surface-line p-4 text-[12px]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] text-slate-500">AcceptanceCode</span>
              <Badge tone={meta?.tone ?? 'slate'}>{code ?? 'UNKNOWN'}</Badge>
              {meta && <span className="text-ink">{meta.label}</span>}
            </div>
            {typeof result.accepted === 'boolean' && (
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-slate-500">accepted</span>
                <Badge tone={result.accepted ? 'green' : 'amber'}>{String(result.accepted)}</Badge>
              </div>
            )}
            {unverified ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-800">
                服务端暂无权威订单数据源，<strong>无法给出可信验收判定（UNVERIFIED）</strong>
                。这不表示可验收，也不表示订单可被自动完成。
                {result.reason && <span className="ml-1 font-mono text-[11px]">reason: {result.reason}</span>}
              </div>
            ) : (
              meta && <div className="text-[12px] text-slate-600">{meta.hint}</div>
            )}
            <div className="flex justify-between border-t border-surface-line/60 pt-2">
              <span className="font-mono text-[11px] text-slate-500">服务端判定 · 只读，不含写操作</span>
              <span className="font-mono text-[11px] text-slate-400">fact.to 唯一履约出口未触碰</span>
            </div>
          </div>
        )}
        <div className="text-[11px] leading-5 text-slate-400">
          事实来源：POST /merchant/orders/:orderNo/acceptance/evaluate。后端未就位或权威订单数据源缺失时如实显示
          UNVERIFIED，不伪造判定码，也不提供绕过冻结语义的写按钮。
        </div>
      </CardBody>
    </Card>
  );
}
