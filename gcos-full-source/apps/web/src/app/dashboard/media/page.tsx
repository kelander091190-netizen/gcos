"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { JsonView, MediaState, StatusBadge } from "@/components/media/MediaKit";
import { asRecord, formatDateTime, formatMinorMoney, itemsOf, percent, sourceLabel } from "@/lib/media-format";
import { errorMessage, mediaGet } from "@/lib/media-api";

type Payload = { overview: Record<string, unknown> };
export default function MediaHome() {
  const [data, setData] = useState<Payload | null>(null); const [loading, setLoading] = useState(true);
  const [error, setError] = useState(""); const [requestId, setRequestId] = useState(""); const [nonce, setNonce] = useState(0);
  const load = useCallback(() => { setLoading(true); setError(""); mediaGet<Payload>("/home/overview").then((r) => { if (r.ok) { setData(r.data); setRequestId(r.request_id); } else { setError(errorMessage(r)); setRequestId(r.error.request_id); } }).finally(() => setLoading(false)); }, []);
  useEffect(load, [load, nonce]);
  const o = data ? asRecord(asRecord(data).overview) : {};
  const traffic = asRecord(o.traffic), dist = asRecord(o.distributions), content = asRecord(o.content), attr = asRecord(o.attribution);
  const num = (v: unknown) => Number(v ?? 0);
  const cards = [
    ["展示", num(traffic.impressions)], ["点击", num(traffic.clicks)], ["访问", num(traffic.visits)],
    ["分发成功", num(dist.succeeded)], ["待处理分发", num(dist.in_flight)], ["线索", num(asRecord(o.leads).total)],
    ["归因订单", num(attr.orders)], ["资产", num(content.assets)],
  ];
  const usage = asRecord(o.usage);
  const empty = cards.every(([, v]) => v === 0) && Object.values(usage).every((v) => v === null || v === 0) && !itemsOf(o.todos).length && !itemsOf(o.trends).some((t) => num(asRecord(t).visits) || num(asRecord(t).clicks));
  return <><PageHeader title="Media 内容与流量" desc="服务端租户隔离的真实经营、内容与渠道视图；Mock 流量来源明确标注。" breadcrumb={["商户后台", "Media"]} />
    <MediaState loading={loading} error={error} requestId={requestId} onRetry={() => setNonce((v) => v + 1)} empty={empty}>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{cards.map(([label, value]) => <Card key={String(label)} className="p-4"><div className="text-xs text-slate-500">{String(label)}</div><div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div></Card>)}</div>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card><CardHeader title="流量来源" desc="Mock 不会向真实社交平台发布" /><CardBody><div className="space-y-3">{itemsOf<Record<string, unknown>>(traffic.by_source).map((s) => <div key={String(s.source_type)} className="flex flex-wrap justify-between gap-2 border-b border-surface-line pb-2 text-sm"><span>{sourceLabel(String(s.source_type))}</span><span className="tabular-nums">展示 {String(s.impressions)} · 点击 {String(s.clicks)} · 访问 {String(s.visits)}</span></div>)}{!itemsOf(traffic.by_source).length && <p className="text-sm text-slate-400">暂无流量事件。</p>}</div></CardBody></Card>
        <Card><CardHeader title="分发质量" /><CardBody><dl className="grid grid-cols-2 gap-3 text-sm"><div>总数<dd className="text-xl font-semibold">{String(dist.total ?? 0)}</dd></div><div>成功率<dd className="text-xl font-semibold">{percent(num(dist.succeeded), num(dist.total))}</dd></div><div>失败率<dd className="text-xl font-semibold">{percent(num(dist.failed), num(dist.total))}</dd></div><div>已取消<dd className="text-xl font-semibold">{String(dist.cancelled ?? 0)}</dd></div></dl><p className="mt-4 text-sm">渠道 {String(asRecord(o.channels).total ?? 0)} / 已连接 {String(asRecord(o.channels).connected ?? 0)} / 待关注 {String(asRecord(o.channels).attention ?? 0)}</p><p className="text-sm">内容 {String(content.assets ?? 0)} / 清洁 {String(content.clean_assets ?? 0)} / 待扫描 {String(content.pending_scan ?? 0)}</p></CardBody></Card>
        <Card className="xl:col-span-2"><CardHeader title="最近 14 天趋势（UTC 日）" /><CardBody><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-400"><th className="py-2">日期</th><th>展示</th><th>点击</th><th>访问</th><th>相对访问量</th></tr></thead><tbody>{itemsOf<Record<string, unknown>>(o.trends).map((t) => <tr key={String(t.day)} className="border-t border-surface-line"><td className="py-2">{String(t.day)}</td><td>{String(t.impressions ?? 0)}</td><td>{String(t.clicks ?? 0)}</td><td>{String(t.visits ?? 0)}</td><td><div className="h-2 min-w-24 rounded bg-slate-100"><div className="h-2 rounded bg-brand-500" style={{ width: `${Math.min(100, num(t.visits) / Math.max(1, ...itemsOf<Record<string, unknown>>(o.trends).map((x) => num(x.visits))) * 100)}%` }} /></div></td></tr>)}</tbody></table></div></CardBody></Card>
        <Card><CardHeader title="待办" action={<Link className="text-xs text-brand-600" href="/dashboard/media/distributions">分发中心</Link>} /><CardBody><ul className="space-y-2 text-sm">{itemsOf<Record<string, unknown>>(o.todos).map((t, i) => <li key={i} className="flex justify-between gap-3"><span>{String(t.label ?? t.code ?? JSON.stringify(t))}</span><StatusBadge status={String(t.severity ?? t.status ?? "INFO")} /></li>)}</ul></CardBody></Card>
        <Card><CardHeader title="Campaign、归因与用量" /><CardBody><p className="text-sm">Campaign：{String(asRecord(o.usage).campaigns ?? 0)} 个</p><p className="mt-1 text-sm">权威订单金额：<strong>{formatMinorMoney(attr.revenue_minor, String(attr.currency ?? "CNY"))}</strong></p><p className="mt-1 text-xs text-slate-400">归因模型 {String(attr.model ?? "—")} · 归因订单 {String(attr.orders ?? 0)} · 生成于 {formatDateTime(String(o.generated_at ?? ""))}</p><dl className="mt-4 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">{["assets", "asset_versions", "distributions_month", "leads", "channel_accounts", "campaigns"].map((key) => <div key={key} className="rounded border border-surface-line p-2"><dt className="text-slate-400">{key}</dt><dd className="mt-1 text-base font-semibold text-ink">{String(asRecord(o.usage)[key] ?? 0)}</dd></div>)}</dl><p className="mt-3 text-xs text-slate-500">套餐限制：{asRecord(o.usage).limits === null || asRecord(o.usage).limits === undefined ? "服务端未登记（不伪造额度）" : JSON.stringify(asRecord(o.usage).limits)}</p></CardBody></Card>
      </div>
    </MediaState></>;
}
