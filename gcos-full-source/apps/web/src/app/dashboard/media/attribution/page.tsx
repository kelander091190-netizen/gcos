"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader, Input } from "@/components/ui/primitives";
import { ConfirmButton, JsonView, MediaForm, MediaState, ResultNotice, SelectField, StatusBadge, TextField } from "@/components/media/MediaKit";
import { formatDateTime, formatMinorMoney, itemsOf } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest, queryString } from "@/lib/media-api";

type Row = Record<string, unknown>;

export default function AttributionPage() {
  const [campaigns, setCampaigns] = useState<Row[]>([]);
  const [links, setLinks] = useState<Row[]>([]);
  const [orders, setOrders] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [linkFeedback, setLinkFeedback] = useState("");
  const [linkError, setLinkError] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [model, setModel] = useState("");

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    Promise.all([
      mediaGet<Row>("/campaigns?page_size=50"),
      mediaGet<Row>("/tracking-links?page_size=50"),
      mediaGet<Row>("/attribution/orders" + queryString({ model, page_size: 50 })),
    ]).then((rs) => {
      const f = rs.find((r) => !r.ok);
      if (f && !f.ok) { setError(errorMessage(f)); setRid(f.error.request_id); return; }
      if (rs[0].ok) setCampaigns(itemsOf<Row>(rs[0].data));
      if (rs[1].ok) setLinks(itemsOf<Row>(rs[1].data));
      if (rs[2].ok) setOrders(itemsOf<Row>(rs[2].data));
    }).finally(() => setLoading(false));
  }, [model]);
  useEffect(load, [load, nonce]);

  const send = async (path: string, method: "POST" | "PATCH", body: unknown, successText = "操作成功") => {
    setBusy(true);
    setFormError("");
    setFeedback("");
    const r = await mediaRequest(path, method, body);
    setBusy(false);
    if (!r.ok) { setFormError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setFeedback(successText);
    load();
  };
  const campaign = async (v: Record<string, string | number | boolean>) => send("/campaigns", "POST", v, "活动已创建");
  const tracking = async (v: Record<string, string | number | boolean>) => {
    setBusy(true);
    setFormError("");
    setFeedback("");
    const body: Row = { ...v };
    // expires_at is optional ISO8601; empty means never expires.
    if (typeof body.expires_at === "string" && body.expires_at) body.expires_at = new Date(body.expires_at).toISOString();
    const r = await mediaRequest("/tracking-links", "POST", body);
    setBusy(false);
    if (!r.ok) { setFormError(errorMessage(r)); return; }
    setResult(r.data);
    setFeedback("追踪链接已创建（slug 由服务端生成）");
    load();
  };
  const toggleLink = async (row: Row) => {
    setLinkError("");
    setLinkFeedback("");
    setBusy(true);
    const next = row.is_active !== true;
    const r = await mediaRequest(`/tracking-links/${row.id}`, "PATCH", { is_active: next });
    setBusy(false);
    if (!r.ok) { setLinkError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setLinkFeedback(next ? "追踪链接已启用" : "追踪链接已停用（公开入口将返回 410 LINK_GONE）");
    load();
  };
  const compute = async (orderNo: string) => {
    const visitor = window.prompt("请输入 visitor_ref（可选，用于补算）");
    await send(`/attribution/orders/${encodeURIComponent(orderNo)}/compute`, "POST", visitor?.trim() ? { visitor_ref: visitor.trim() } : {}, "归因已重算");
  };

  return <>
    <PageHeader title="归因与营销活动" desc="金额为权威订单金额，按 minor units 转换为 CNY；FIRST_TOUCH / LAST_TOUCH / LINEAR 仅影响归因份额。" breadcrumb={["商户后台", "Media", "归因"]} />
    <div className="grid gap-4 xl:grid-cols-2">
      <Card>
        <CardHeader title="创建活动" />
        <CardBody>
          <MediaForm onSubmit={campaign} busy={busy} error={formError} feedback={feedback} submitLabel="创建活动">
            <TextField label="活动名称" name="name" required />
            <TextField label="目标" name="objective" />
            <TextField label="开始时间" name="starts_at" type="datetime-local" />
            <TextField label="结束时间" name="ends_at" type="datetime-local" />
          </MediaForm>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="创建追踪链接" desc="slug 由服务端生成（客户端不可指定）；destination_path 仅允许站点相对路径，禁止 scheme（http/https）、// 与 ..；expires_at 可选，留空表示不过期，填写时必须为未来时间（服务端校验）。" />
        <CardBody>
          <MediaForm onSubmit={tracking} busy={busy} error={formError} submitLabel="创建追踪链接">
            <SelectField label="活动（campaign_id，必填）" name="campaign_id" required options={campaigns.map((c) => ({ value: String(c.id), label: String(c.name) }))} />
            <TextField label="目的地路径（站点相对，如 /products/example）" name="destination_path" placeholder="/products/example" required />
            <label className="block"><span className="mb-1.5 block text-xs font-medium text-slate-700">过期时间 expires_at（可选）</span><Input name="expires_at" type="datetime-local" aria-label="过期时间" /></label>
            <TextField label="UTM Source" name="utm_source" />
            <TextField label="UTM Medium" name="utm_medium" />
            <TextField label="UTM Campaign" name="utm_campaign" />
          </MediaForm>
        </CardBody>
      </Card>
    </div>
    <div className="mt-4">
      <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!campaigns.length && !links.length && !orders.length}>
        <div className="grid gap-4 xl:grid-cols-2">
          <Card>
            <CardHeader title="活动" />
            <CardBody>
              <div className="space-y-3">
                {campaigns.map((c) => <div key={String(c.id)} className="rounded border border-surface-line p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2"><strong>{String(c.name)}</strong><StatusBadge status={String(c.status)} /></div>
                  <p className="text-xs text-slate-500">{String(c.objective ?? "")}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Link className="text-xs text-brand-600" href={`/dashboard/media/attribution/campaigns/${c.id}`}>表现详情</Link>
                    {["DRAFT", "PAUSED"].includes(String(c.status)) && <ConfirmButton label="启动" onConfirm={() => send(`/campaigns/${c.id}/status`, "POST", { status: "ACTIVE" }, "活动已启动")} />}
                    {c.status === "ACTIVE" && <ConfirmButton label="暂停" onConfirm={() => send(`/campaigns/${c.id}/status`, "POST", { status: "PAUSED" }, "活动已暂停")} />}
                    {c.status !== "ENDED" && <ConfirmButton label="结束" destructive onConfirm={() => send(`/campaigns/${c.id}/status`, "POST", { status: "ENDED" }, "活动已结束")} />}
                  </div>
                </div>)}
                {!campaigns.length && <p className="text-sm text-slate-400">暂无活动。</p>}
              </div>
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="追踪链接" desc="公开入口为 /t/:slug；过期、停用、点击与最后点击时间均以服务端字段为准。停用与过期在公开入口统一返回 410 LINK_GONE。" />
            <CardBody>
              {linkFeedback && <p role="status" className="mb-2 text-xs text-emerald-700">{linkFeedback}</p>}
              {linkError && <p role="alert" className="mb-2 text-xs text-red-700">{linkError}</p>}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[820px] text-sm">
                  <thead><tr className="text-left text-xs text-slate-400"><th className="py-2">Slug / 目标</th><th>状态</th><th>过期时间</th><th>点击数</th><th>最后点击</th><th>操作</th></tr></thead>
                  <tbody>
                    {links.map((l) => <tr key={String(l.id)} className="border-t border-surface-line align-top">
                      <td className="py-3">
                        <div className="font-mono text-xs text-brand-600">/t/{String(l.slug)}</div>
                        <div className="mt-1 break-all text-xs text-slate-500">{String(l.destination_path ?? l.tracking_url ?? "—")}</div>
                      </td>
                      <td>{l.is_active === false ? <span className="text-xs text-slate-500">已停用</span> : l.is_active === true ? <span className="text-xs text-emerald-700">启用</span> : <span className="text-xs text-slate-400">未提供</span>}</td>
                      <td>{formatDateTime(String(l.expires_at ?? ""))}</td>
                      <td>{String(l.click_count ?? 0)}</td>
                      <td>{formatDateTime(String(l.last_click_at ?? ""))}</td>
                      <td>
                        {typeof l.is_active === "boolean"
                          ? <ConfirmButton label={l.is_active ? "停用" : "启用"} destructive={l.is_active} disabled={busy} onConfirm={() => toggleLink(l)} />
                          : <span className="text-xs text-slate-400">服务端未返回 is_active</span>}
                      </td>
                    </tr>)}
                  </tbody>
                </table>
                {!links.length && <p className="text-sm text-slate-400">暂无追踪链接。</p>}
              </div>
            </CardBody>
          </Card>
        </div>
        <Card className="mt-4">
          <CardHeader title="归因订单" action={
            <select aria-label="归因模型" className="h-9 rounded border border-surface-line px-3 text-sm" value={model} onChange={(e) => setModel(e.target.value)}>
              <option value="">默认 LAST_TOUCH</option>
              {["FIRST_TOUCH", "LAST_TOUCH", "LINEAR"].map((m) => <option key={m}>{m}</option>)}
            </select>
          } />
          <CardBody>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-400"><th>订单号</th><th>权威金额</th><th>模型</th><th>计算时间</th><th>操作</th></tr></thead>
                <tbody>
                  {orders.map((o) => <tr key={String(o.order_no)} className="border-t border-surface-line">
                    <td className="py-3 font-mono text-xs">{String(o.order_no)}</td>
                    <td>{formatMinorMoney(o.attributed_revenue_minor ?? o.revenue_minor, String(o.currency ?? "CNY"))}</td>
                    <td>{String(o.model ?? "—")}</td>
                    <td>{String(o.computed_at ?? "")}</td>
                    <td><div className="flex flex-wrap gap-2">
                      <Link className="text-xs text-brand-600" href={`/dashboard/media/attribution/orders/${o.order_no}`}>详情</Link>
                      <ConfirmButton label="重算" onConfirm={() => compute(String(o.order_no))} />
                    </div></td>
                  </tr>)}
                </tbody>
              </table>
            </div>
          </CardBody>
        </Card>
      </MediaState>
    </div>
    <ResultNotice result={result} />
    <JsonView value={result} />
  </>;
}
