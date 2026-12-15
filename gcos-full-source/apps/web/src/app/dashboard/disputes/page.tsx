"use client";

/** 商户争议列表：GET /merchant/ops/disputes（租户隔离的服务端事实）。 */
import Link from "next/link";
import { AlertTriangle, Inbox } from "lucide-react";
import { API_PATHS } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";

interface DisputeRow {
  id: string;
  orderNo: string;
  status: string;
  reason: string;
  createdAt: string;
  updatedAt: string;
}

export default function MerchantDisputesPage() {
  const { rows, status, error, requestId, reload } = useApiList<DisputeRow>(
    API_PATHS.ops.merchant_ops_disputes_get,
  );
  return (
    <>
      <PageHeader title="争议处理" desc="争议案件与证据链由服务端返回；商户只可补充证据，不执行平台裁决。" breadcrumb={["商户后台", "交易与信任", "争议处理"]} />
      <ResourceState status={status} error={error} requestId={requestId ?? undefined} onRetry={reload} emptyLabel="服务端未返回争议案件">
        {rows.length === 0 ? (
          <Card className="mt-5"><CardBody className="flex flex-col items-center gap-2 py-12 text-slate-400"><Inbox className="h-6 w-6" /><span className="text-[12px]">当前租户暂无争议案件</span></CardBody></Card>
        ) : (
          <Card className="mt-5"><CardBody className="divide-y divide-surface-line">
            {rows.map((d) => (
              <Link key={d.id} href={`/dashboard/disputes/${encodeURIComponent(d.id)}`} className="flex flex-wrap items-center gap-3 py-4 transition hover:bg-slate-50/60">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[13px] font-medium text-ink">{d.reason}</span>
                    <Badge tone={d.status === "EVIDENCE_REQUESTED" ? "amber" : "slate"}>{d.status}</Badge>
                  </div>
                  <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">{d.id} · 订单 {d.orderNo} · {d.updatedAt}</div>
                </div>
                <span className="text-[12px] text-brand-600">查看详情 →</span>
              </Link>
            ))}
          </CardBody></Card>
        )}
      </ResourceState>
      <div className="mt-4 flex items-center gap-2 text-[10.5px] text-slate-400"><AlertTriangle className="h-3.5 w-3.5" /> 数据源：GET /merchant/ops/disputes · SLA 超时字段服务端未提供（NOT_IMPLEMENTED）</div>
    </>
  );
}
