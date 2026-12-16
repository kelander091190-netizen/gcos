"use client";

import { useState, type ReactNode, type FormEvent } from "react";
import { Badge, Button, Card, CardBody, Input } from "@/components/ui/primitives";
import { ErrorState, LoadingState, EmptyState } from "@/components/ui/ResourceState";
import { asRecord, statusTone } from "@/lib/media-format";

export function StatusBadge({ status }: { status?: string | null }) {
  return <Badge tone={statusTone(status)}>{status || "—"}</Badge>;
}
export function MediaState({ loading, error, requestId, onRetry, empty, children }: {
  loading: boolean; error?: string | null; requestId?: string | null; onRetry: () => void; empty?: boolean; children: ReactNode;
}) {
  if (loading) return <LoadingState rows={4} label="正在读取 Media 服务端数据…" />;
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
