"use client";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ConfirmButton, DetailFields, MediaForm, MediaState, ResultNotice, SelectField, StatusBadge, TextField } from "@/components/media/MediaKit";
import { asRecord, formatDateTime, itemsOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";

type Row = Record<string, unknown>;
export default function ChannelsPage() {
  const [rows, setRows] = useState<Row[]>([]); const [providers, setProviders] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [rid, setRid] = useState(""); const [nonce, setNonce] = useState(0);
  const [formError, setFormError] = useState(""); const [feedback, setFeedback] = useState(""); const [result, setResult] = useState<unknown>(null); const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setLoading(true); setError(""); Promise.all([mediaGet<{ items: Row[] }>("/channels"), mediaGet<{ items: Row[] }>("/channels/providers")]).then(([a, b]) => {
    if (!a.ok || !b.ok) { const f = !a.ok ? a : !b.ok ? b : null; if (f && !f.ok) { setError(`${f.error.code}: ${f.error.message}`); setRid(f.error.request_id); } return; }
    setRows(a.data.items ?? []); setProviders(b.data.items ?? []); setRid(a.request_id);
  }).finally(() => setLoading(false)); }, []);
  useEffect(load, [load, nonce]);
  const act = async (id: string, action: string) => { const r = await mediaRequest(`/channels/${id}/${action}`, "POST"); if (!r.ok) throw new Error(errorMessage(r)); setResult(r.data); setFeedback("渠道操作成功"); load(); };
  const bind = async (v: Record<string, string | number | boolean>) => { setFormError(""); setFeedback(""); setBusy(true); const r = await mediaRequest<Row>("/channels", "POST", { ...v, ...(v.external_account_ref ? {} : { external_account_ref: undefined }) }); setBusy(false); if (!r.ok) { setFormError(errorMessage(r)); return; } setResult(r.data); setFeedback("渠道已绑定"); load(); };
  return <><PageHeader title="渠道中心" desc="渠道连接、健康检查与生命周期。所有当前渠道均为内部 Mock。" breadcrumb={["商户后台", "Media", "渠道中心"]} />
    <Card className="mb-4 border-amber-200 bg-amber-50"><CardBody className="text-sm text-amber-800">内部 Mock 渠道，不会向真实社交平台发布。</CardBody></Card>
    <div className="grid gap-4 xl:grid-cols-2"><Card><CardHeader title="绑定 Mock 渠道" /><CardBody><MediaForm onSubmit={bind} busy={busy} error={formError} feedback={feedback} submitLabel="绑定渠道"><SelectField label="Provider" name="provider_code" required options={providers.map((p) => ({ value: String(p.code), label: `${String(p.display_name ?? p.code)} (${String(p.code)})` }))} /><TextField label="显示名称" name="display_name" required /><TextField label="外部账户引用（可选）" name="external_account_ref" /></MediaForm></CardBody></Card>
      <Card><CardHeader title="可用 Provider" /><CardBody><div className="space-y-3">{providers.map((p) => <div key={String(p.code)} className="rounded-lg border border-surface-line p-3"><div className="flex justify-between gap-2"><strong className="text-sm">{String(p.display_name ?? p.code)}</strong><Badge tone={p.enabled ? "green" : "slate"}>{p.enabled ? "启用" : "停用"}</Badge></div><pre className="mt-2 whitespace-pre-wrap text-[11px] text-slate-500">{JSON.stringify(p.capabilities, null, 2)}</pre></div>)}{!providers.length && <p className="text-sm text-slate-400">暂无 Provider。</p>}</div></CardBody></Card></div>
    <div className="mt-4"><MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((v) => v + 1)} empty={!rows.length}><div className="grid gap-4 lg:grid-cols-2">{rows.map((r) => <Card key={String(r.id)}><CardHeader title={String(r.display_name)} desc={String(r.provider_name ?? r.provider_code)} action={<StatusBadge status={String(r.status)} />} /><CardBody><DetailFields data={r} fields={["id", "status", "auth_mode", "granted_scopes", "token_expires_at", "last_health_at", "last_health_status", "last_error"]} /><div className="mt-3"><p className="mb-2 text-xs text-slate-400">能力</p><pre className="rounded bg-slate-50 p-2 text-[11px]">{JSON.stringify(r.capabilities, null, 2)}</pre></div><div className="mt-4 flex flex-wrap gap-2"><Button size="sm" variant="secondary" disabled={busy} onClick={() => { setBusy(true); act(String(r.id), "health-check").catch((e) => setFormError(String(e))).finally(() => setBusy(false)); }}>健康检查</Button><ConfirmButton label="暂停" disabled={r.status !== "CONNECTED"} onConfirm={() => act(String(r.id), "pause")} /><ConfirmButton label="恢复" disabled={r.status !== "PAUSED"} onConfirm={() => act(String(r.id), "resume")} /><ConfirmButton label="断开连接" destructive disabled={r.status === "DISCONNECTED"} onConfirm={() => act(String(r.id), "disconnect")} /></div></CardBody></Card>)}</div></MediaState></div>
    <ResultNotice result={result} /><p className="mt-3 text-xs text-slate-400">最近检查：{formatDateTime(String(rows[0]?.last_health_at ?? ""))}</p></>;
}
