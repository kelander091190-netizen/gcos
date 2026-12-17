"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { DetailFields, JsonView, MediaState, StatusBadge } from "@/components/media/MediaKit";
import { errorMessage, mediaGet } from "@/lib/media-api";
type Row = Record<string, unknown>;
export default function CampaignPerformance() {
  const { id } = useParams<{ id: string }>(); const [data, setData] = useState<Row | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [rid, setRid] = useState(""); const [nonce, setNonce] = useState(0);
  const load = useCallback(() => { setLoading(true); mediaGet<Row>(`/campaigns/${id}/performance`).then((r) => { if (r.ok) { setData(r.data); setRid(r.request_id); } else { setError(errorMessage(r)); setRid(r.error.request_id); } }).finally(() => setLoading(false)); }, [id]); useEffect(load, [load, nonce]);
  return <><Link href="/dashboard/media/attribution" className="text-xs text-brand-600">← 返回归因</Link><PageHeader title="活动表现" desc={id} /><MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!data}><Card><CardHeader title="服务端归因表现" action={<StatusBadge status={String(data?.status)} />} /><CardBody><DetailFields data={data} fields={["id", "name", "status", "objective", "starts_at", "ends_at", "impressions", "clicks", "visits", "leads", "orders", "revenue_minor", "currency"]} /><div className="mt-4"><JsonView value={data} /></div></CardBody></Card></MediaState></>;
}
