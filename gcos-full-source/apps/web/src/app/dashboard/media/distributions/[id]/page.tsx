"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ConfirmButton, DetailFields, JsonView, MediaState, ResultNotice, StatusBadge } from "@/components/media/MediaKit";
import { itemsOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";
type Row = Record<string, unknown>;
export default function DistributionDetail() {
  const { id } = useParams<{ id: string }>(); const [data, setData] = useState<Row | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [rid, setRid] = useState(""); const [result, setResult] = useState<unknown>(null); const [actionError, setActionError] = useState(""); const [nonce, setNonce] = useState(0);
  const load = useCallback(() => { setLoading(true); mediaGet<Row>(`/distributions/${id}`).then((r) => { if (r.ok) { setData(r.data); setRid(r.request_id); } else { setError(`${r.error.code}: ${r.error.message}`); setRid(r.error.request_id); } }).finally(() => setLoading(false)); }, [id]); useEffect(load, [load, nonce]);
  const act = async (action: string) => { const r = await mediaRequest(`/distributions/${id}/${action}`, "POST"); if (!r.ok) { setActionError(errorMessage(r)); throw new Error(errorMessage(r)); } setResult(r.data); setActionError(""); load(); };
  return <><Link href="/dashboard/media/distributions" className="text-xs text-brand-600">← 返回分发中心</Link><PageHeader title="分发详情" desc={id} actions={<StatusBadge status={String(data?.status)} />} /><MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!data}><div className="grid gap-4 lg:grid-cols-2"><Card><CardHeader title="状态与结果" /><CardBody><DetailFields data={data} fields={["id", "asset_id", "channel_account_id", "campaign_id", "status", "caption", "schedule_at", "attempt_count", "max_attempts", "next_attempt_at", "error_code", "error_message", "result", "created_at", "updated_at"]} /><div className="mt-4 flex gap-2">{["FAILED", "DEAD_LETTER", "CANCELLED"].includes(String(data?.status)) && <ConfirmButton label="重试" onConfirm={() => act("retry")} />}{["DRAFT", "QUEUED", "RETRY_WAIT"].includes(String(data?.status)) && <ConfirmButton label="取消" destructive onConfirm={() => act("cancel")} />}</div>{actionError && <p role="alert" className="mt-3 text-xs text-red-700">{actionError}</p>}</CardBody></Card><Card><CardHeader title="尝试与日志" /><CardBody><JsonView value={data?.attempts ?? data?.logs ?? []} /></CardBody></Card></div><ResultNotice result={result} /></MediaState></>;
}
