"use client";
import { useParams } from "next/navigation";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { DetailFields, MediaForm, MediaState, ResultNotice, SelectField, StatusBadge, TextAreaField, TextField } from "@/components/media/MediaKit";
import { formatDateTime, itemsOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";

type Row = Record<string, unknown>;

export default function LeadDetail() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    mediaGet<Row>(`/leads/${id}`).then((r) => {
      if (r.ok) { setData(r.data); setRid(r.request_id); }
      else { setError(`${r.error.code}: ${r.error.message}`); setRid(r.error.request_id); }
    }).finally(() => setLoading(false));
  }, [id]);
  useEffect(load, [load, nonce]);

  const send = async (path: string, method: "POST" | "PATCH", body: unknown) => {
    setFormError("");
    setFeedback("");
    const r = await mediaRequest(path, method, body);
    if (!r.ok) { setFormError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setFeedback("操作成功");
    load();
  };
  const lead = data ?? {};
  const dupOf = lead.duplicate_of_lead_id ?? null;
  const dupCount = Number(lead.duplicate_count ?? 0);

  return <>
    <Link href="/dashboard/media/leads" className="text-xs text-brand-600">← 返回线索列表</Link>
    <PageHeader title={String(lead.display_name ?? "线索详情")} desc={id} actions={<StatusBadge status={String(lead.status)} />} />
    <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!data}>
      {(dupOf || dupCount > 0) && <Card className="mb-4 border-amber-200"><CardBody><p role="status" className="text-xs text-amber-800">服务端重复检测：{dupOf ? `疑似重复于线索 ${String(dupOf)}` : ""}{dupCount > 0 ? ` · 重复计数 ${dupCount}` : ""}。仅标记不合并，也不会自动处置数据。</p></CardBody></Card>}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="线索信息" desc="过期/匿名化/重复标记均以服务端字段为准；保留策略默认禁用。" />
          <CardBody>
            <DetailFields data={lead} fields={["id", "display_name", "contact_email", "contact_phone", "contact_masked", "status", "consent_status", "consent_source", "assigned_to", "converted_order_no", "retention_until", "expired_at", "anonymized_at", "duplicate_of_lead_id", "duplicate_count", "first_seen_at", "last_seen_at"]} />
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="更新状态与负责人" />
          <CardBody>
            <MediaForm submitLabel="保存更新" error={formError} feedback={feedback} onSubmit={async (v) => send(`/leads/${id}`, "PATCH", { ...v, ...(v.assigned_to ? {} : { assigned_to: null }) })}>
              <SelectField label="状态" name="status" required defaultValue={String(lead.status ?? "")} options={["NEW", "CONTACTED", "QUALIFIED", "CONVERTED", "LOST"].map((s) => ({ value: s, label: s }))} />
              <TextField label="负责人" name="assigned_to" defaultValue={String(lead.assigned_to ?? "")} />
            </MediaForm>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="活动时间线" />
          <CardBody>
            <ol className="space-y-4">
              {itemsOf<Row>(lead.activities).map((a) => <li key={String(a.id)} className="border-l-2 border-brand-200 pl-3">
                <div className="text-sm font-medium">{String(a.activity_type)}</div>
                <div className="text-xs text-slate-400">{formatDateTime(String(a.created_at ?? a.occurred_at ?? ""))}</div>
                <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{String(a.note ?? "")}</p>
              </li>)}
              {!itemsOf(lead.activities).length && <li className="text-sm text-slate-400">暂无活动。</li>}
            </ol>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="添加跟进备注" />
          <CardBody>
            <MediaForm submitLabel="添加备注" error={formError} onSubmit={async (v) => { if (!String(v.note ?? "").trim()) throw new Error("备注不能为空"); await send(`/leads/${id}/notes`, "POST", v); }}>
              <TextAreaField label="备注" name="note" required />
            </MediaForm>
          </CardBody>
        </Card>
      </div>
      <ResultNotice result={result} />
    </MediaState>
  </>;
}
