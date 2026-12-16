"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, CardBody, CardHeader, Input } from "@/components/ui/primitives";
import { ConfirmButton, DetailFields, JsonView, MediaState, ResultNotice } from "@/components/media/MediaKit";
import { formatMinorMoney, itemsOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";
type Row = Record<string, unknown>;
export default function OrderAttribution() {
  const { orderNo } = useParams<{ orderNo: string }>(); const [data, setData] = useState<Row | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [rid, setRid] = useState(""); const [nonce, setNonce] = useState(0); const [result, setResult] = useState<unknown>(null); const [actionError, setActionError] = useState("");
  const load = useCallback(() => { setLoading(true); mediaGet<Row>(`/attribution/orders/${encodeURIComponent(orderNo)}`).then((r) => { if (r.ok) { setData(r.data); setRid(r.request_id); } else { setError(`${r.error.code}: ${r.error.message}`); setRid(r.error.request_id); } }).finally(() => setLoading(false)); }, [orderNo]); useEffect(load, [load, nonce]);
  const compute = async () => { const visitor = window.prompt("visitor_ref（可选，用于补算）"); setActionError(""); const r = await mediaRequest(`/attribution/orders/${encodeURIComponent(orderNo)}/compute`, "POST", visitor?.trim() ? { visitor_ref: visitor.trim() } : {}); if (!r.ok) { setActionError(errorMessage(r)); throw new Error(errorMessage(r)); } setResult(r.data); load(); };
  const touches = itemsOf<Row>(data?.touches); const shares = itemsOf<Row>(data?.shares);
  return <><Link href="/dashboard/media/attribution" className="text-xs text-brand-600">← 返回归因</Link><PageHeader title="订单归因详情" desc={orderNo} actions={<ConfirmButton label="重新计算归因" onConfirm={compute} />} /><MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!data}><Card><CardHeader title="权威订单与模型" /><CardBody><DetailFields data={data} fields={["order_no", "model", "currency", "amount_minor", "attributed_revenue_minor", "revenue_minor", "computed_at"]} /><p className="mt-3 text-sm">权威订单金额：<strong>{formatMinorMoney(data?.attributed_revenue_minor ?? data?.revenue_minor, String(data?.currency ?? "CNY"))}</strong></p>{actionError && <p role="alert" className="mt-3 text-xs text-red-700">{actionError}</p>}</CardBody></Card><div className="mt-4 grid gap-4 lg:grid-cols-2"><Card><CardHeader title="触点" /><CardBody><JsonView value={touches} /></CardBody></Card><Card><CardHeader title="FIRST_TOUCH / LAST_TOUCH / LINEAR 份额" /><CardBody><JsonView value={shares.length ? shares : data?.attributions ?? data?.allocations ?? data} /></CardBody></Card></div><ResultNotice result={result} /></MediaState></>;
}
