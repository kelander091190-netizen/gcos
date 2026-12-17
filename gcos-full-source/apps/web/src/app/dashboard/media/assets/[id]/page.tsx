"use client";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ConfirmButton, DetailFields, JsonView, MediaForm, MediaState, ResultNotice, StatusBadge, TextAreaField, TextField } from "@/components/media/MediaKit";
import { asRecord, formatDateTime, itemsOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";

type Row = Record<string, unknown>;
export default function AssetDetail() {
  const { id } = useParams<{ id: string }>(); const router = useRouter();
  const [data, setData] = useState<Row | null>(null); const [loading, setLoading] = useState(true); const [error, setError] = useState(""); const [rid, setRid] = useState(""); const [nonce, setNonce] = useState(0);
  const [formError, setFormError] = useState(""); const [feedback, setFeedback] = useState(""); const [result, setResult] = useState<unknown>(null);
  const load = useCallback(() => { setLoading(true); mediaGet<Row>(`/assets/${id}`).then((r) => { if (r.ok) { setData(r.data); setRid(r.request_id); } else { setError(errorMessage(r)); setRid(r.error.request_id); } }).finally(() => setLoading(false)); }, [id]);
  useEffect(load, [load, nonce]);
  const mutate = async (fn: () => Promise<unknown>) => { try { const r = await fn(); setResult(r); setFeedback("操作成功"); load(); } catch (e) { setFormError(String(e)); throw e; } };
  const send = (path: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) => mutate(async () => { const r = await mediaRequest(path, method, body); if (!r.ok) throw new Error(errorMessage(r)); return r.data; });
  const versions = itemsOf<Row>(data?.versions); const asset = data ?? {};
  return <><Link href="/dashboard/media/assets" className="text-xs text-brand-600">← 返回资产列表</Link><PageHeader title={String(asset.title ?? "资产详情")} desc={`ID ${id}`} actions={<StatusBadge status={String(asset.status)} />} />
    <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!data}><div className="grid gap-4 lg:grid-cols-2"><Card><CardHeader title="资产元数据" /><CardBody><DetailFields data={asset} fields={["id", "title", "description", "category", "tags", "status", "review_status", "current_version", "current_scan_status", "content_type", "size_bytes", "file_name", "created_at"]} /><p className="mt-3 text-xs text-slate-500">当前扫描：<StatusBadge status={String(asset.current_scan_status)} />；{asset.current_scan_status === "CLEAN" ? "可创建分发" : "扫描未通过，不可创建分发"}</p><div className="mt-4 flex flex-wrap gap-2"><ConfirmButton label="归档" onConfirm={() => send(`/assets/${id}/archive`, "POST")} /><ConfirmButton label="软删除" destructive onConfirm={async () => { await send(`/assets/${id}`, "DELETE"); router.push("/dashboard/media/assets"); }} /></div></CardBody></Card>
      <Card><CardHeader title="编辑元数据" /><CardBody><MediaForm submitLabel="保存元数据" error={formError} feedback={feedback} onSubmit={async (v) => send(`/assets/${id}`, "PATCH", v)}><TextField label="标题" name="title" required defaultValue={String(asset.title ?? "")} /><TextField label="分类" name="category" defaultValue={String(asset.category ?? "")} /><TextAreaField label="描述" name="description" defaultValue={String(asset.description ?? "")} /><TextField label="标签（逗号分隔）" name="tags" defaultValue={Array.isArray(asset.tags) ? asset.tags.join(",") : ""} /></MediaForm></CardBody></Card>
      <Card><CardHeader title="版本与扫描" /><CardBody><div className="space-y-3">{versions.map((v) => <div key={String(v.id)} className="rounded-lg border border-surface-line p-3"><div className="flex justify-between"><strong>v{v.version_no as string}</strong><StatusBadge status={String(v.scan_status)} /></div><DetailFields data={v} fields={["file_id", "file_name", "content_type", "size_bytes", "sha256", "scan_status", "created_at"]} /></div>)}{!versions.length && <p className="text-sm text-slate-400">暂无版本。</p>}</div></CardBody></Card>
      <Card><CardHeader title="添加版本" /><CardBody><MediaForm submitLabel="添加版本" error={formError} onSubmit={async (v) => send(`/assets/${id}/versions`, "POST", { ...v, size_bytes: Number(v.size_bytes), ...(v.sha256 ? {} : { sha256: undefined }) })}><TextField label="文件 ID（ULID）" name="file_id" required /><TextField label="文件名" name="file_name" required /><TextField label="Content-Type" name="content_type" required /><TextField label="大小（字节）" name="size_bytes" type="number" min={0} required /><TextField label="SHA-256（可选）" name="sha256" /></MediaForm></CardBody></Card>
      <Card className="lg:col-span-2"><CardHeader title="内容审核" desc="审核操作不可逆，请确认扫描结果与内容合规" /><CardBody><div className="flex flex-wrap gap-2"><ConfirmButton label="审核通过" onConfirm={() => send(`/assets/${id}/review`, "POST", { decision: "APPROVED" })} /><ConfirmButton label="审核拒绝" destructive onConfirm={() => send(`/assets/${id}/review`, "POST", { decision: "REJECTED" })} /></div>{formError && <p role="alert" className="mt-3 text-xs text-red-700">{formError}</p>}<p className="mt-3 text-xs text-slate-400">创建时间：{formatDateTime(String(asset.created_at ?? ""))}</p></CardBody></Card></div><ResultNotice result={result} /></MediaState></>;
}
