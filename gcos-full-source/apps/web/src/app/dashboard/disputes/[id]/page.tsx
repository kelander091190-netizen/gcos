"use client";

/** 商户争议详情：GET /merchant/ops/disputes/:id + POST .../respond（AppendEvidenceDto）。 */
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, AlertTriangle, FileText } from "lucide-react";
import { apiPost, csrfHeaders, API_PATHS } from "@/lib/api-client";
import { fillPath } from "@/lib/api-endpoints";
import { useApiDetail } from "@/lib/use-api-list";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { EmptyHint, CapabilityBanner } from "@/components/ui/Capability";

interface Evidence {
  id: string;
  authorScope: string;
  sha256: string;
  content: string;
  createdAt: string;
}
interface DisputeView {
  id: string;
  orderNo: string;
  tenantId: string | null;
  status: string;
  reason: string;
  evidence: Evidence[];
  resolutionReason: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export default function MerchantDisputeDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const detail = useApiDetail<DisputeView>(id ? fillPath(API_PATHS.ops.merchant_ops_disputes_id_get, { id }) : null);
  const [content, setContent] = useState("");

  return (
    <>
      <PageHeader title="争议详情" desc="争议事实、证据历史与回复均来自服务端；商户只能补充证据，不执行平台裁决。" breadcrumb={["商户后台", "交易与信任", "争议处理", id]} />
      <div className="mb-4"><Link href="/dashboard/disputes" className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"><ArrowLeft className="h-3.5 w-3.5" /> 返回争议列表</Link></div>
      <CapabilityBanner cap="DISPUTE" detail="SLA 超时字段尚未由服务端提供（NOT_IMPLEMENTED）；本页只展示服务端 status/updatedAt，不由前端计算 SLA。" />
      <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel="服务端未返回该争议案件">
        {detail.data && (
          <>
            <Card className="mt-5"><CardBody>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h1 className="text-lg font-bold text-ink">争议 {detail.data.id}</h1>
                <Badge tone="amber">{detail.data.status}</Badge>
              </div>
              <p className="mt-3 text-[12px] leading-6 text-slate-600">{detail.data.reason}</p>
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span>订单 {detail.data.orderNo}</span>
                <span>创建 {detail.data.createdAt}</span>
                <span>更新 {detail.data.updatedAt}</span>
              </div>
              <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                <span className="rounded-lg bg-slate-50 px-3 py-1.5 text-slate-500">SLA 状态：NOT_IMPLEMENTED（服务端未提供字段）</span>
                {detail.data.resolutionReason && <span className="rounded-lg bg-emerald-50 px-3 py-1.5 text-emerald-700">裁决：{detail.data.resolutionReason}</span>}
              </div>
            </CardBody></Card>

            <Card className="mt-4"><CardBody>
              <div className="flex items-center gap-2"><FileText className="h-4 w-4 text-slate-400" /><h2 className="text-[13px] font-semibold text-ink">证据 / 历史记录（append-only）</h2></div>
              {detail.data.evidence.length === 0 ? (
                <div className="mt-3"><EmptyHint text="服务端未返回证据记录。" /></div>
              ) : (
                <ul className="mt-3 space-y-2">
                  {detail.data.evidence.map((e) => (
                    <li key={e.id} className="rounded-lg border border-surface-line p-3 text-[11.5px] leading-5 text-slate-600">
                      <div className="flex flex-wrap justify-between gap-2">
                        <span className="font-medium text-ink">{e.authorScope}</span>
                        <span className="font-mono text-[10px] text-slate-400">{e.createdAt} · {e.sha256.slice(0, 16)}…</span>
                      </div>
                      <div className="mt-1 whitespace-pre-wrap">{e.content}</div>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody></Card>

            {detail.data.status === "EVIDENCE_REQUESTED" ? (
              <Card className="mt-4"><CardBody>
                <h2 className="text-[13px] font-semibold text-ink">提交证据 / 回复</h2>
                <p className="mt-1 text-[11px] leading-5 text-slate-500">服务端要求补充材料；提交内容将计算 SHA-256 并追加到证据链，不会直接改变裁决结果。</p>
                <label className="mt-3 block">
                  <span className="mb-1 block text-xs font-medium text-slate-700">说明（3–4000 字符）*</span>
                  <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} minLength={3} maxLength={4000} className="w-full rounded-lg border border-surface-line p-3 text-[13px]" />
                </label>
                <div className="mt-3">
                  <AsyncButton
                    disabled={content.trim().length < 3}
                    action={() => apiPost(fillPath(API_PATHS.ops.merchant_ops_disputes_id_respond_post, { id }), { content: content.trim() }, csrfHeaders())}
                    onSuccess={() => { setContent(""); detail.reload(); }}
                  >提交回复</AsyncButton>
                </div>
              </CardBody></Card>
            ) : (
              <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> 当前状态 {detail.data.status} 不接受商户回复；仅 EVIDENCE_REQUESTED 状态可补充证据。
              </div>
            )}
          </>
        )}
      </ResourceState>
    </>
  );
}
