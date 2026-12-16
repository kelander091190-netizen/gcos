"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, CardBody, CardHeader, Input } from "@/components/ui/primitives";
import { MediaForm, MediaState, RetentionPolicyPanel, ResultNotice, StatusBadge, TextField } from "@/components/media/MediaKit";
import { formatDateTime, itemsOf, paginationOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest, queryString } from "@/lib/media-api";

type Row = Record<string, unknown>;

export default function LeadsPage() {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("");
  const [consent, setConsent] = useState(false);
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Row>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [nonce, setNonce] = useState(0);
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  // Retention policy is read separately so a policy failure never masquerades as an empty lead list.
  const [policy, setPolicy] = useState<unknown>(null);
  const [policyLoaded, setPolicyLoaded] = useState(false);
  const [policyError, setPolicyError] = useState("");
  const [policyRid, setPolicyRid] = useState("");

  useEffect(() => {
    setLoading(true);
    setError("");
    mediaGet<Row>("/leads" + queryString({ q, status, page, page_size: 20 })).then((r) => {
      if (r.ok) { setData(r.data); setRid(r.request_id); }
      else { setError(`${r.error.code}: ${r.error.message}`); setRid(r.error.request_id); }
    }).finally(() => setLoading(false));
  }, [q, status, page, nonce]);

  useEffect(() => {
    setPolicyError("");
    mediaGet<Row>("/leads/retention-policy").then((r) => {
      if (r.ok) { setPolicy(r.data); setPolicyRid(r.request_id); }
      else { setPolicy(null); setPolicyError(`${r.error.code}: ${r.error.message}`); setPolicyRid(r.error.request_id); }
      setPolicyLoaded(true);
    });
  }, [nonce]);

  const rows = itemsOf<Row>(data);
  const pagination = paginationOf(data);
  const create = async (v: Record<string, string | number | boolean>) => {
    setBusy(true);
    setFormError("");
    setFeedback("");
    const body: Row = { ...v, consent_status: consent ? "CONSENTED" : "UNKNOWN" };
    if (!consent) { delete body.contact_email; delete body.contact_phone; }
    const r = await mediaRequest("/leads", "POST", body);
    setBusy(false);
    if (!r.ok) { setFormError(errorMessage(r)); return; }
    setResult(r.data);
    setFeedback("线索已创建");
    setNonce((x) => x + 1);
  };

  return <>
    <PageHeader title="线索管理" desc="仅在有明确同意时保存联系方式；未同意时不提交联系字段。保留策略默认禁用并处于 PENDING_BUSINESS_DECISION（需业务决策）。" breadcrumb={["商户后台", "Media", "线索"]} />

    <div className="mb-4">
      {!policyLoaded && <Card><CardBody><p className="text-sm text-slate-400">正在读取线索保留策略…</p></CardBody></Card>}
      {policyLoaded && policyError && <Card className="border-red-200"><CardBody>
        <p role="alert" className="text-sm text-red-700">读取保留策略失败（{policyError}）。本页不会伪造默认策略，也不提供任何过期/匿名化/删除操作。</p>
        {policyRid && <p className="mt-1 text-[11px] text-slate-400">request_id: {policyRid}</p>}
      </CardBody></Card>}
      {policyLoaded && !policyError && policy !== null && <>
        <RetentionPolicyPanel policy={policy} />
        <p className="mt-2 text-[11px] text-slate-400">说明：服务端提供 PATCH /media/leads/retention-policy 用于登记策略参数；在 decision_status 仍为 PENDING_BUSINESS_DECISION 时，本页刻意不提供启用自动过期或自动匿名化的写入入口（fail-closed），避免在业务批准前触发真实数据处置。</p>
      </>}
    </div>

    <div className="grid gap-4 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader title="创建线索" />
        <CardBody>
          <MediaForm onSubmit={create} busy={busy} error={formError} feedback={feedback} submitLabel="创建线索">
            <TextField label="显示名称" name="display_name" />
            <TextField label="邮箱（需同意）" name="contact_email" type="email" disabled={!consent} />
            <TextField label="电话（需同意）" name="contact_phone" disabled={!consent} />
            <TextField label="同意来源" name="consent_source" disabled={!consent} />
            <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-label="已获得联系同意" />我已获得该线索明确联系同意（CONSENTED）</label>
          </MediaForm>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="隐私与处置规则" />
        <CardBody className="space-y-2 text-sm text-slate-500">
          <p>未勾选同意时，后端接收 consent_status=UNKNOWN，邮箱与电话字段不会提交。列表联系方式由服务端脱敏。</p>
          <p>过期与匿名化状态以服务端返回的 expired_at / anonymized_at / retention_until 为准；前端不自行推断。</p>
          <p>重复线索仅由服务端标记（duplicate_of_lead_id / duplicate_count），不会自动合并或删除。</p>
        </CardBody>
      </Card>
    </div>

    <Card className="mt-4">
      <CardHeader title="线索列表" action={<Button size="sm" variant="secondary" onClick={() => setNonce((x) => x + 1)}>刷新</Button>} />
      <CardBody>
        <div className="mb-3 grid gap-2 sm:grid-cols-3">
          <Input aria-label="搜索线索" placeholder="搜索显示名称" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <select aria-label="线索状态" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
            <option value="">全部状态</option>
            {["NEW", "CONTACTED", "QUALIFIED", "CONVERTED", "LOST"].map((s) => <option key={s}>{s}</option>)}
          </select>
          <span className="self-center text-xs text-slate-400">共 {String(pagination.total)} 条</span>
        </div>
        <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!rows.length}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="text-left text-xs text-slate-400"><th>姓名</th><th>脱敏联系方式</th><th>状态</th><th>同意</th><th>数据状态</th><th>保留至</th><th>负责人</th><th>操作</th></tr></thead>
              <tbody>
                {rows.map((r) => {
                  const dupOf = r.duplicate_of_lead_id ?? r.duplicate_of_id ?? null;
                  const dupCount = Number(r.duplicate_count ?? (Array.isArray(r.duplicate_candidates) ? r.duplicate_candidates.length : 0));
                  const duplicated = Boolean(dupOf) || dupCount > 0;
                  return <tr key={String(r.id)} className="border-t border-surface-line">
                    <td className="py-3">
                      {String(r.display_name ?? "—")}
                      {duplicated && <p role="status" className="mt-1 text-[11px] text-amber-700">服务端检测到疑似重复{dupOf ? `：关联线索 ${String(dupOf)}` : ""}{dupCount > 0 ? ` · 重复计数 ${dupCount}` : ""}（仅标记不合并）</p>}
                    </td>
                    <td className="font-mono text-xs">{String(r.contact_email ?? r.contact_phone ?? r.contact_masked ?? "—")}</td>
                    <td><StatusBadge status={String(r.status)} /></td>
                    <td><StatusBadge status={String(r.consent_status)} /></td>
                    <td>{r.anonymized_at ? "已匿名化" : r.expired_at ? "已过期" : "保留中"}</td>
                    <td className="text-xs text-slate-500">{formatDateTime(String(r.retention_until ?? ""))}</td>
                    <td>{String(r.assigned_to ?? "未分配")}</td>
                    <td><Link className="text-xs text-brand-600" href={`/dashboard/media/leads/${r.id}`}>详情</Link></td>
                  </tr>;
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>上一页</Button>
            <Button size="sm" variant="secondary" disabled={!pagination.has_more} onClick={() => setPage((p) => p + 1)}>下一页</Button>
          </div>
        </MediaState>
      </CardBody>
    </Card>
    <ResultNotice result={result} />
  </>;
}
