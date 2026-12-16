"use client";

import { useState, type ReactNode, type FormEvent } from "react";
import { Badge, Button, Card, CardBody, CardHeader, Input } from "@/components/ui/primitives";
import { ErrorState, LoadingState, EmptyState, PermissionDeniedState } from "@/components/ui/ResourceState";
import { asRecord, retentionActionsAllowed, sourceLabel, statusLabel, statusTone } from "@/lib/media-format";

export function StatusBadge({ status }: { status?: string | null }) {
  const value = status ? String(status) : "";
  return <Badge tone={statusTone(value)}>{statusLabel(value)}{value && statusLabel(value) !== value ? ` (${value})` : ""}</Badge>;
}
export function MediaState({ loading, error, requestId, onRetry, empty, children }: {
  loading: boolean; error?: string | null; requestId?: string | null; onRetry: () => void; empty?: boolean; children: ReactNode;
}) {
  if (loading) return <LoadingState rows={4} label="正在读取 Media 服务端数据…" />;
  if (error && /MEDIA_FORBIDDEN|HTTP_401|HTTP_403|SESSION|UNAUTHENTICATED/i.test(error)) return <PermissionDeniedState error={error} requestId={requestId ?? undefined} onRetry={onRetry} hint="当前商户会话无权读取或执行该 Media 操作；请使用具备对应权限的账户重试。" />;
  if (error) return <ErrorState error={error} requestId={requestId ?? undefined} onRetry={onRetry} />;
  if (empty) return <EmptyState label="暂无业务数据；完成配置或创建后即可在这里查看。" />;
  return <>{children}</>;
}
export function JsonView({ value }: { value: unknown }) {
  return <pre className="max-h-80 overflow-auto rounded-lg bg-slate-950 p-3 text-[11px] leading-5 text-slate-100">{JSON.stringify(value, null, 2)}</pre>;
}
export function DetailFields({ data, fields }: { data: unknown; fields: string[] }) {
  const row = asRecord(data);
  return <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{fields.map((key) => <div key={key} className="min-w-0"><dt className="text-[11px] text-slate-400">{key}</dt><dd className="break-words text-sm text-ink">{row[key] === null ? "null" : row[key] === undefined ? "—" : typeof row[key] === "object" ? JSON.stringify(row[key]) : String(row[key])}</dd></div>)}</dl>;
}
export function MediaForm({ onSubmit, children, submitLabel = "提交", busy = false, error, feedback }: {
  onSubmit: (data: Record<string, string | number | boolean>) => Promise<void>; children: ReactNode; submitLabel?: string; busy?: boolean; error?: string | null; feedback?: string | null;
}) {
  const [pending, setPending] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault(); setPending(true);
    const values: Record<string, string | number | boolean> = {};
    for (const el of Array.from(e.currentTarget.elements)) {
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) continue;
      if (el instanceof HTMLInputElement && el.type === "checkbox") values[el.name] = el.checked;
      else if (el.value !== "") values[el.name] = el.value;
    }
    try { await onSubmit(values); } finally { setPending(false); }
  };
  return <form onSubmit={submit} className="space-y-4"><div className="grid gap-3 sm:grid-cols-2">{children}</div>
    {error && <p role="alert" className="text-xs text-red-700">{error}</p>}{feedback && <p role="status" className="text-xs text-emerald-700">{feedback}</p>}
    <Button type="submit" loading={busy || pending} disabled={busy || pending}>{submitLabel}</Button></form>;
}
export function TextField({ label, name, type = "text", required, placeholder, defaultValue, min, max, step, disabled }: {
  label: string; name: string; type?: string; required?: boolean; placeholder?: string; defaultValue?: string | number; min?: number; max?: number; step?: number; disabled?: boolean;
}) {
  return <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-700">{label}{required ? " *" : ""}</span><Input name={name} type={type} required={required} placeholder={placeholder} defaultValue={defaultValue} min={min} max={max} step={step} disabled={disabled} aria-label={label} />{type === "number" && name.endsWith("_bytes") && <span className="mt-1 block text-[11px] text-slate-400">整数，单位字节</span>}</label>;
}
export function TextAreaField({ label, name, required, defaultValue, rows = 3 }: { label: string; name: string; required?: boolean; defaultValue?: string; rows?: number }) {
  return <label className="block sm:col-span-2"><span className="mb-1.5 block text-xs font-medium text-slate-700">{label}{required ? " *" : ""}</span><textarea name={name} required={required} defaultValue={defaultValue} rows={rows} aria-label={label} className="w-full rounded-lg border border-surface-line px-3 py-2 text-sm focus:border-brand-400 focus:outline-none" /></label>;
}
export function SelectField({ label, name, options, required, defaultValue }: { label: string; name: string; options: { value: string; label: string }[]; required?: boolean; defaultValue?: string }) {
  return <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-700">{label}{required ? " *" : ""}</span><select name={name} required={required} defaultValue={defaultValue} aria-label={label} className="h-10 w-full rounded-lg border border-surface-line bg-white px-3 text-sm"><option value="">请选择</option>{options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
}
export function ConfirmButton({ onConfirm, label, destructive = false, disabled }: { onConfirm: () => Promise<void>; label: string; destructive?: boolean; disabled?: boolean }) {
  const [open, setOpen] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  return <span className="inline-flex flex-wrap items-center gap-2">{open && <span className="flex items-center gap-2" role="alertdialog" aria-label={`确认${label}`}><span className="text-xs text-slate-600">确认{label}？</span><Button size="sm" variant={destructive ? "danger" : "primary"} loading={busy} onClick={async () => { setBusy(true); setError(""); try { await onConfirm(); setOpen(false); } catch (e) { setError(String(e)); } finally { setBusy(false); } }}>确认</Button><Button size="sm" variant="ghost" onClick={() => setOpen(false)}>取消</Button></span>}{!open && <Button size="sm" variant={destructive ? "danger" : "secondary"} disabled={disabled} onClick={() => setOpen(true)}>{label}</Button>}{error && <span className="text-xs text-red-700">{error}</span>}</span>;
}
export function ResultNotice({ result }: { result: unknown }) {
  return result ? <Card className="mt-3 border-emerald-200"><CardBody><p role="status" className="mb-2 text-xs text-emerald-700">操作成功</p><JsonView value={result} /></CardBody></Card> : null;
}

/**
 * Read-only policy view. The policy is fail-closed until approved AND enabled by a
 * business decision, so this panel never exposes delete / expire / anonymize actions.
 */
export function RetentionPolicyPanel({ policy }: { policy: unknown }) {
  const row = asRecord(policy);
  const hasRecord = row.policy_id !== null && row.policy_id !== undefined && row.policy_id !== "";
  const decision = String(row.decision_status ?? "PENDING_BUSINESS_DECISION");
  const pending = row.pending_business_decision === true || decision === "PENDING_BUSINESS_DECISION";
  const effective: Record<string, unknown> = {
    policy_id: row.policy_id ?? null,
    retention_days: row.retention_days ?? null,
    auto_expire_enabled: row.auto_expire_enabled === true,
    auto_anonymize_enabled: row.auto_anonymize_enabled === true,
    purge_mode: row.purge_mode ?? "MARK_EXPIRED",
    decision_status: decision,
    pending_business_decision: pending,
    updated_at: row.updated_at ?? null,
  };
  return <Card><CardHeader title="线索保留策略" desc="保留策略由服务端登记，前端不推断；未获业务批准前不提供任何会修改真实线索数据的按钮。" action={<StatusBadge status={decision} />} /><CardBody>
    {pending && <div role="alert" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900"><strong>需业务决策（PENDING_BUSINESS_DECISION）：</strong>策略尚未批准，自动过期与自动匿名化默认禁用；本页不提供过期、匿名化或删除操作。</div>}
    {!hasRecord && <p className="mb-3 text-xs text-slate-500">服务端尚未登记策略记录（policy_id = null）：按默认值展示为全部禁用。</p>}
    {!retentionActionsAllowed(effective) && <p className="mb-3 text-xs text-slate-500">当前为 fail-closed：仅当服务端返回 enabled=true 且已记录业务决策（APPROVED / BUSINESS_DECISION_RECORDED）时才允许数据处置动作（本页仍只读展示）。</p>}
    <DetailFields data={effective} fields={["policy_id", "retention_days", "auto_expire_enabled", "auto_anonymize_enabled", "purge_mode", "decision_status", "pending_business_decision", "updated_at"]} />
  </CardBody></Card>;
}

const STAGE_LABELS: Record<string, string> = { IMPRESSION: "展示", CLICK: "点击", LEAD: "线索", CONVERSION: "转化" };

/** Growth funnel response: `{ window, stages: [{ stage, count, conversion_rate }], mock_events }`. */
export function FunnelPanel({ data }: { data: unknown }) {
  const payload = asRecord(data);
  const stages = Array.isArray(payload.stages) ? payload.stages as Record<string, unknown>[] : [];
  const window = asRecord(payload.window);
  const max = Math.max(1, ...stages.map((r) => Number(r.count ?? 0)));
  return <Card><CardHeader title="转化漏斗" desc="每阶段转化率 = 当前阶段 / 上一阶段（首阶段为 0）；Mock 模拟事件永不混入 stages。" /><CardBody>
    <p className="mb-3 text-[11px] text-slate-400">窗口：{String(window.from ?? "—")} → {String(window.to ?? "—")}</p>
    <div className="space-y-3">{stages.map((row) => {
      const value = Number(row.count ?? 0);
      const rate = Number(row.conversion_rate ?? 0);
      return <div key={String(row.stage)}><div className="flex justify-between gap-3 text-sm"><span>{STAGE_LABELS[String(row.stage)] ?? String(row.stage)} <span className="font-mono text-[11px] text-slate-400">{String(row.stage)}</span></span><span className="tabular-nums">{value} · {(Number.isFinite(rate) ? rate * 100 : 0).toFixed(2)}%</span></div><div className="mt-1 h-2 rounded bg-slate-100"><div className="h-2 rounded bg-brand-500" style={{ width: `${(Number.isFinite(value) ? value : 0) / max * 100}%` }} /></div></div>;
    })}{!stages.length && <p className="text-sm text-slate-400">服务端未返回漏斗阶段。</p>}</div>
    <div className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">MOCK_ADAPTER 模拟事件（不混入漏斗）：<code className="font-mono">{payload.mock_events === undefined || payload.mock_events === null ? "服务端未返回（—）" : JSON.stringify(payload.mock_events)}</code></div>
  </CardBody></Card>;
}

/** Growth lead-sources response: `{ window, sources: [{ source, count, share }] }`. */
export function LeadSourcesPanel({ data }: { data: unknown }) {
  const payload = asRecord(data);
  const rows = Array.isArray(payload.sources) ? payload.sources as Record<string, unknown>[] : [];
  const window = asRecord(payload.window);
  return <Card><CardHeader title="线索来源" desc="source 取自线索来源渠道的 provider_code，缺省 UNKNOWN；MOCK_ADAPTER 显式标记为内部模拟。" /><CardBody>
    <p className="mb-3 text-[11px] text-slate-400">窗口：{String(window.from ?? "—")} → {String(window.to ?? "—")}</p>
    <div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-400"><th className="py-2">来源</th><th>线索数</th><th>占比</th></tr></thead><tbody>{rows.map((row, index) => {
      const rawShare = Number(row.share ?? 0);
      const shareText = Number.isFinite(rawShare) ? `${(rawShare <= 1 ? rawShare * 100 : rawShare).toFixed(2)}%` : "—";
      return <tr key={`${String(row.source ?? "UNKNOWN")}-${index}`} className="border-t border-surface-line"><td className="py-2">{sourceLabel(String(row.source ?? "UNKNOWN"))}</td><td>{String(row.count ?? 0)}</td><td>{shareText}</td></tr>;
    })}</tbody></table>{!rows.length && <p className="text-sm text-slate-400">服务端未返回线索来源。</p>}</div>
  </CardBody></Card>;
}
