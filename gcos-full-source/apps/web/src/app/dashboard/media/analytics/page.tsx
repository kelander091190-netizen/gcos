"use client";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { DetailFields, JsonView, MediaState, ResultNotice, StatusBadge } from "@/components/media/MediaKit";
import { analyticsQuery, asRecord, buildIsoWindow, formatMinorMoney, itemsOf, percent, recentWindowDates, sourceLabel } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest } from "@/lib/media-api";

type Row = Record<string, unknown>;
const initialWindow = recentWindowDates(14);

export default function AnalyticsPage() {
  // Server contract: `days` (7|14|30) and the explicit `from`/`to` ISO window are mutually exclusive; from/to only travel as a pair.
  const [mode, setMode] = useState<"days" | "range">("days");
  const [days, setDays] = useState(14);
  const [startDate, setStartDate] = useState(initialWindow.startDate);
  const [endDate, setEndDate] = useState(initialWindow.endDate);
  const [rangeError, setRangeError] = useState("");
  const [data, setData] = useState<Record<string, Row>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [nonce, setNonce] = useState(0);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<unknown>(null);
  const [actionError, setActionError] = useState("");
  const [requestedQuery, setRequestedQuery] = useState("");

  const load = useCallback(() => {
    setError("");
    let qs = "";
    if (mode === "range") {
      const win = buildIsoWindow(startDate, endDate);
      if (!win.ok) { setRangeError(win.message); setData({}); setError(""); setLoading(false); return; }
      setRangeError("");
      qs = analyticsQuery({ from: win.from, to: win.to });
    } else {
      setRangeError("");
      qs = analyticsQuery({ days });
    }
    setRequestedQuery(qs);
    setLoading(true);
    Promise.all([
      mediaGet<Row>(`/analytics/overview${qs}`),
      mediaGet<Row>(`/analytics/channels${qs}`),
      mediaGet<Row>(`/analytics/content${qs}`),
      mediaGet<Row>(`/analytics/quality${qs}`),
      mediaGet<Row>(`/analytics/anomalies${qs}`),
    ]).then((rs) => {
      const failed = rs.find((r) => !r.ok);
      if (failed && !failed.ok) { setError(errorMessage(failed)); setRid(failed.error.request_id); return; }
      const next: Record<string, Row> = {};
      rs.forEach((r, i) => { if (r.ok) next[["overview", "channels", "content", "quality", "anomalies"][i]] = r.data; });
      setData(next);
    }).finally(() => setLoading(false));
  }, [mode, days, startDate, endDate]);
  useEffect(load, [load, nonce]);

  // RefreshAnalyticsDto only accepts days (1..90) / day — never send it for a custom from/to window.
  const refresh = async () => {
    if (mode !== "days") { setActionError("自定义 from/to 区间下不提供刷新：服务端 /analytics/refresh 仅接受 days/day。"); return; }
    setBusy(true);
    setActionError("");
    const r = await mediaRequest("/analytics/refresh", "POST", { days });
    setBusy(false);
    if (!r.ok) { setActionError(errorMessage(r)); return; }
    setResult(r.data);
    setNonce((x) => x + 1);
  };

  const overview = asRecord(data.overview);
  const totals = asRecord(overview.totals);
  const rawTraffic = asRecord(overview.traffic);
  // Current server shape: totals + top-level by_source; older shape nested everything under `traffic`.
  const traffic = Object.keys(rawTraffic).length
    ? rawTraffic
    : { impressions: totals.impressions, clicks: totals.clicks, visits: totals.visits, by_source: overview.by_source ?? [] };
  const quality = asRecord(data.quality);
  const window = asRecord(overview.window);
  const rawEvents = overview.raw_events;
  const dedupEvents = overview.deduplicated_events;
  const dedupKey = overview.dedup_key;

  return <>
    <PageHeader
      title="流量分析"
      desc="统计口径为 UTC 日；时间范围使用服务端真实参数（days 或 from/to 互斥，from/to 必须成对）。来源明确区分 MOCK_ADAPTER、GCOS_STORE 与 INTERNAL。"
      breadcrumb={["商户后台", "Media", "流量分析"]}
      actions={<>
        <select aria-label="时间范围模式" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={mode} onChange={(e) => setMode(e.target.value === "range" ? "range" : "days")}>
          <option value="days">最近 N 天（days）</option>
          <option value="range">自定义区间（from / to）</option>
        </select>
        {mode === "days"
          ? <select aria-label="时间范围" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={days} onChange={(e) => setDays(Number(e.target.value))}>{[7, 14, 30].map((d) => <option key={d} value={d}>最近 {d} 天</option>)}</select>
          : <>
            <input aria-label="开始日期（UTC）" type="date" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
            <span className="self-center text-xs text-slate-400">至</span>
            <input aria-label="结束日期（UTC）" type="date" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </>}
        <Button loading={busy} onClick={refresh} disabled={mode !== "days"}>刷新分析</Button>
      </>}
    />
    <p className="mb-3 text-[11px] text-slate-400">当前请求参数：<code className="font-mono">{requestedQuery || "（未发出：时间区间无效）"}</code>{mode === "range" && "（from/to 已转换为 UTC ISO8601，成对发送）"}</p>
    {rangeError && <p role="alert" className="mb-3 text-xs text-amber-700">{rangeError}</p>}
    {actionError && <p role="alert" className="mb-3 text-xs text-red-700">{actionError}</p>}
    <MediaState loading={loading} error={rangeError ? rangeError : error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!Object.keys(data).length}>
      <Card className="mb-4"><CardHeader title="统计窗口与事件去重" desc="窗口由服务端回显（window）；去重按事件幂等键在 24h 窗口内进行，原始量与去重量均由服务端返回。" /><CardBody>
        <DetailFields data={{ window_from: window.from ?? null, window_to: window.to ?? null, raw_events: rawEvents ?? null, deduplicated_events: dedupEvents ?? null, dedup_key: dedupKey ?? null }} fields={["window_from", "window_to", "raw_events", "deduplicated_events", "dedup_key"]} />
        <p className="mt-3 text-xs text-slate-500">去重说明：服务端按 <code className="font-mono">metadata.event_idempotency_key</code> 对流量事件去重（窗口 24 小时）；raw_events 为去重前原始事件数，deduplicated_events 为去重后计数。若上述字段为 null，表示服务端当前响应未返回该字段，前端不自行推算。</p>
      </CardBody></Card>

      <div className="grid gap-3 sm:grid-cols-3">{[["展示", traffic.impressions], ["点击", traffic.clicks], ["访问", traffic.visits]].map(([label, v]) => <Card key={String(label)} className="p-4"><div className="text-xs text-slate-500">{String(label)}</div><div className="mt-2 text-2xl font-semibold">{String(v ?? 0)}</div></Card>)}</div>
      <Card className="mt-4"><CardHeader title="来源拆分" desc="MOCK_ADAPTER 为内部模拟数据，GCOS_STORE 为店铺第一方数据，INTERNAL 为内部归因，三者不混算。" /><CardBody>{itemsOf<Row>(traffic.by_source).map((s) => <div key={String(s.source_type)} className="flex justify-between border-b border-surface-line py-2 text-sm"><span>{sourceLabel(String(s.source_type))}</span><span>展示 {String(s.impressions)} · 点击 {String(s.clicks)} · 访问 {String(s.visits)}</span></div>)}{!itemsOf(traffic.by_source).length && <p className="text-sm text-slate-400">服务端未返回来源拆分。</p>}</CardBody></Card>
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Card><CardHeader title="渠道对比" /><CardBody><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-400"><th>渠道</th><th>访问</th><th>线索</th><th>订单</th><th>金额</th></tr></thead><tbody>{itemsOf<Row>(data.channels).map((r) => <tr key={String(r.channel_account_id)} className="border-t border-surface-line"><td className="py-2">{String(r.display_name)}</td><td>{String(r.visits)}</td><td>{String(r.leads)}</td><td>{String(r.orders)}</td><td>{formatMinorMoney(r.revenue_minor, String(r.currency ?? "CNY"))}</td></tr>)}</tbody></table></div></CardBody></Card>
        <Card><CardHeader title="内容对比" /><CardBody><div className="max-h-80 overflow-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs text-slate-400"><th>内容</th><th>扫描</th><th>访问</th><th>订单</th></tr></thead><tbody>{itemsOf<Row>(data.content).map((r) => <tr key={String(r.asset_id)} className="border-t border-surface-line"><td className="py-2">{String(r.title)}</td><td><StatusBadge status={String(r.current_scan_status)} /></td><td>{String(r.visits)}</td><td>{String(r.orders)}</td></tr>)}</tbody></table></div></CardBody></Card>
      </div>
      <Card className="mt-4"><CardHeader title="质量" /><CardBody><DetailFields data={quality} fields={["total", "succeeded", "failed", "cancelled", "success_rate", "failure_rate"]} /><p className="mt-3 text-xs text-slate-400">成功率 {percent(Number(quality.succeeded), Number(quality.total))} · 失败率 {percent(Number(quality.failed), Number(quality.total))}</p><div className="mt-3"><JsonView value={quality.error_codes ?? quality.by_error_code ?? quality.sources ?? quality} /></div></CardBody></Card>
      <Card className="mt-4"><CardHeader title="异常" /><CardBody>{itemsOf<Row>(data.anomalies).length ? itemsOf<Row>(data.anomalies).map((a, i) => <div key={i} className="mb-3 rounded border border-amber-200 p-3"><StatusBadge status={String(a.severity ?? "WARN")} /><JsonView value={a} /></div>) : <p className="text-sm text-slate-400">当前窗口无异常。</p>}</CardBody></Card>
      <ResultNotice result={result} />
    </MediaState>
  </>;
}
