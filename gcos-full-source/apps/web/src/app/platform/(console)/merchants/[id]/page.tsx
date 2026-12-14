"use client";

/** 平台商户详情：GET /platform/merchants/:id；状态变更走真实 POST + 二次验证字段。 */
import { use, useState } from "react";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { DetailScaffold, DetailSection, FieldList } from "@/components/domain/DetailScaffold";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint, apiPost } from "@/lib/api-client";

export default function PlatformMerchantDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(endpoint(API_PATHS.platform.platform_merchants_id_get, { id }));
  const [reason, setReason] = useState("");
  const [password, setPassword] = useState("");

  return (
    <DetailScaffold
      backHref="/platform/merchants" backLabel="返回商户列表"
      title={String(detail.data?.name ?? detail.data?.display_name ?? `商户 ${id}`)}
      desc="GET /platform/merchants/:id · 准入与经营状态来自服务端"
      breadcrumb={["平台后台", "商户管理", id]}
      status={<Badge tone="slate">{String(detail.data?.status ?? "—")}</Badge>}
      main={
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到商户 ${id}`}>
          <>
            <DetailSection title="服务端事实" desc="只读字段，前端不计算状态">
              <Card><CardBody>
                <FieldList rows={[
                  { k: "商户 ID", v: id },
                  ...Object.entries(detail.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => ({ k, v: String(v) })),
                ]} />
              </CardBody></Card>
            </DetailSection>
            <DetailSection title="状态变更" desc="POST /platform/merchants/:id/status · 服务端校验 reason 与 step-up">
              <Card><CardBody className="space-y-3">
                <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="变更理由" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="当前登录密码（step-up）" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                <div className="flex flex-wrap gap-3">
                  {(["suspend", "activate"] as const).map((status) => (
                    <AsyncStatusButton key={status} id={id} status={status} reason={reason} password={password} onDone={() => detail.reload()} />
                  ))}
                </div>
              </CardBody></Card>
            </DetailSection>
          </>
        </ResourceState>
      }
      aside={<Card><CardHeader title="请求追踪" /><CardBody className="font-mono text-[11px] text-slate-500">request_id: {detail.requestId ?? "client"}</CardBody></Card>}
    />
  );
}

function AsyncStatusButton({ id, status, reason, password, onDone }: { id: string; status: string; reason: string; password: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col gap-1">
      <button disabled={busy} onClick={async () => {
        setBusy(true); setErr(null);
        const res = await apiPost(endpoint(API_PATHS.platform.platform_merchants_id_status_post, { id }), { status, reason, confirmPassword: password });
        if (!res.ok) setErr(`${res.error.code}: ${res.error.message}`); else onDone();
        setBusy(false);
      }} className="rounded-lg border border-surface-line px-3 py-2 text-xs text-slate-700 hover:bg-slate-50 disabled:opacity-50">
        {busy ? "提交中…" : status === "suspend" ? "暂停商户" : "启用商户"}
      </button>
      {err && <span className="text-[11px] text-up" role="alert">{err}</span>}
    </span>
  );
}
