"use client";

import { useParams } from "next/navigation";
import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, AlertTriangle, ShieldAlert, FileText } from "lucide-react";
import { apiPost, buyerCsrfHeaders, API_PATHS } from "@/lib/api-client";
import { fillPath } from "@/lib/api-endpoints";
import { useApiDetail } from "@/lib/use-api-list";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { EmptyHint } from "@/components/ui/Capability";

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
  status: string;
  reason: string;
  evidence: Evidence[];
  resolutionReason: string | null;
  resolvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

const canAppend = (s: string) => s === "OPEN" || s === "EVIDENCE_REQUESTED";

export default function BuyerDisputeDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params?.id ?? "";
  const detail = useApiDetail<DisputeView>(id ? fillPath(API_PATHS.ops.buyer_ops_disputes_id_get, { id }) : null);
  const [content, setContent] = useState("");
  const [cancelReason, setCancelReason] = useState("");

  return (
    <div className="mx-auto max-w-3xl px-5 py-10">
      <Link href="/disputes" className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> 返回争议列表
      </Link>
      <ResourceState
        status={detail.status}
        error={detail.error}
        requestId={detail.requestId ?? undefined}
        onRetry={detail.reload}
        emptyLabel="服务端未返回该争议案件"
      >
        {detail.data && (
          <>
            <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
              <h1 className="text-lg font-bold text-ink">争议 {detail.data.id}</h1>
              <Badge tone={detail.data.status === "RESOLVED_BUYER" ? "green" : "amber"}>{detail.data.status}</Badge>
            </div>
            <Card className="mt-4"><CardBody>
              <div className="text-[12px] text-slate-600">{detail.data.reason}</div>
              <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-slate-400">
                <span>订单 {detail.data.orderNo}</span>
                <span>创建 {detail.data.createdAt}</span>
                <span>更新 {detail.data.updatedAt}</span>
              </div>
              <Link href={`/order/${encodeURIComponent(detail.data.orderNo)}`} className="mt-3 inline-flex text-[12px] text-brand-600 hover:underline">查看关联订单</Link>
              {detail.data.resolutionReason && (
                <div className="mt-3 rounded-lg bg-slate-50 p-3 text-[11.5px] text-slate-600">裁决结果：{detail.data.resolutionReason}</div>
              )}
            </CardBody></Card>

            <Card className="mt-4"><CardBody>
              <div className="flex items-center gap-2"><FileText className="h-4 w-4 text-slate-400" /><h2 className="text-[13px] font-semibold text-ink">证据与历史（append-only）</h2></div>
              {detail.data.evidence.length === 0 ? (
                <div className="mt-3"><EmptyHint text="服务端尚未返回证据记录。" /></div>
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

            {canAppend(detail.data.status) ? (
              <Card className="mt-4"><CardBody>
                <div className="flex items-center gap-2"><ShieldAlert className="h-4 w-4 text-slate-400" /><h2 className="text-[13px] font-semibold text-ink">补充材料</h2></div>
                {detail.data.status === "EVIDENCE_REQUESTED" && (
                  <p className="mt-2 text-[11.5px] leading-5 text-amber-700">服务端已要求补充证据；请提交事实说明，内容会被计算 SHA-256 并追加到证据链。</p>
                )}
                <label className="mt-3 block">
                  <span className="mb-1 block text-xs font-medium text-slate-700">证据说明（3–4000 字符）*</span>
                  <textarea value={content} onChange={(e) => setContent(e.target.value)} rows={4} minLength={3} maxLength={4000} className="w-full rounded-lg border border-surface-line p-3 text-[13px]" />
                </label>
                <div className="mt-3">
                  <AsyncButton
                    disabled={content.trim().length < 3}
                    action={() => apiPost(fillPath(API_PATHS.ops.buyer_ops_disputes_id_evidence_post, { id }), { content: content.trim() }, buyerCsrfHeaders())}
                    onSuccess={() => { setContent(""); detail.reload(); }}
                  >提交证据</AsyncButton>
                </div>
              </CardBody></Card>
            ) : (
              <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> 当前状态 {detail.data.status} 不接受追加证据；如平台要求补充，状态会变为 EVIDENCE_REQUESTED。
              </div>
            )}

            {canAppend(detail.data.status) && (
              <Card className="mt-4"><CardBody>
                <h2 className="text-[13px] font-semibold text-ink">撤回争议</h2>
                <label className="mt-3 block">
                  <span className="mb-1 block text-xs font-medium text-slate-700">撤回原因（至少 3 字）*</span>
                  <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} minLength={3} maxLength={500} className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px]" />
                </label>
                <div className="mt-3">
                  <AsyncButton
                    variant="secondary"
                    confirmText="确认撤回该争议？"
                    disabled={cancelReason.trim().length < 3}
                    action={() => apiPost(fillPath(API_PATHS.ops.buyer_ops_disputes_id_cancel_post, { id }), { reason: cancelReason.trim() }, buyerCsrfHeaders())}
                    onSuccess={() => detail.reload()}
                  >撤回争议</AsyncButton>
                </div>
              </CardBody></Card>
            )}
          </>
        )}
      </ResourceState>
    </div>
  );
}
