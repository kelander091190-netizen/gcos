"use client";
import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ConfirmButton, FunnelPanel, JsonView, LeadSourcesPanel, MediaState, ResultNotice, StatusBadge } from "@/components/media/MediaKit";
import { analyticsQuery, buildIsoWindow, itemsOf, recentWindowDates } from "@/lib/media-format";
import { errorMessage, mediaGet, mediaRequest, queryString } from "@/lib/media-api";

type Row = Record<string, unknown>;
const initialWindow = recentWindowDates(7);

export default function GrowthPage() {
  const [status, setStatus] = useState("");
  const [severity, setSeverity] = useState("");
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [rid, setRid] = useState("");
  const [nonce, setNonce] = useState(0);
  const [actionError, setActionError] = useState("");
  const [feedback, setFeedback] = useState("");
  const [result, setResult] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  // Growth funnel + lead-sources share one explicit from/to window (ISO8601, always sent as a pair).
  const [startDate, setStartDate] = useState(initialWindow.startDate);
  const [endDate, setEndDate] = useState(initialWindow.endDate);
  const [windowError, setWindowError] = useState("");
  const [funnel, setFunnel] = useState<Row | null>(null);
  const [funnelLoading, setFunnelLoading] = useState(true);
  const [funnelError, setFunnelError] = useState("");
  const [funnelRid, setFunnelRid] = useState("");
  const [sources, setSources] = useState<Row | null>(null);
  const [sourcesLoading, setSourcesLoading] = useState(true);
  const [sourcesError, setSourcesError] = useState("");
  const [sourcesRid, setSourcesRid] = useState("");
  const [growthNonce, setGrowthNonce] = useState(0);

  const load = useCallback(() => {
    setLoading(true);
    setError("");
    mediaGet<Row>("/growth/insights" + queryString({ status, severity, page_size: 50 })).then((r) => {
      if (r.ok) { setRows(itemsOf<Row>(r.data)); setRid(r.request_id); }
      else { setError(errorMessage(r)); setRid(r.error.request_id); }
    }).finally(() => setLoading(false));
  }, [status, severity]);
  useEffect(load, [load, nonce]);

  useEffect(() => {
    const win = buildIsoWindow(startDate, endDate);
    if (!win.ok) {
      setWindowError(win.message);
      setFunnel(null); setSources(null);
      setFunnelError(""); setSourcesError("");
      setFunnelLoading(false); setSourcesLoading(false);
      return;
    }
    setWindowError("");
    const qs = analyticsQuery({ from: win.from, to: win.to });
    setFunnelLoading(true); setSourcesLoading(true);
    setFunnelError(""); setSourcesError("");
    mediaGet<Row>(`/growth/funnel${qs}`).then((r) => {
      if (r.ok) { setFunnel(r.data); setFunnelRid(r.request_id); }
      else { setFunnel(null); setFunnelError(errorMessage(r)); setFunnelRid(r.error.request_id); }
    }).finally(() => setFunnelLoading(false));
    mediaGet<Row>(`/growth/lead-sources${qs}`).then((r) => {
      if (r.ok) { setSources(r.data); setSourcesRid(r.request_id); }
      else { setSources(null); setSourcesError(errorMessage(r)); setSourcesRid(r.error.request_id); }
    }).finally(() => setSourcesLoading(false));
  }, [startDate, endDate, growthNonce]);

  const run = async (path: string, body?: unknown) => {
    setBusy(true);
    setActionError("");
    setFeedback("");
    const r = await mediaRequest(path, "POST", body);
    setBusy(false);
    if (!r.ok) { setActionError(errorMessage(r)); throw new Error(errorMessage(r)); }
    setResult(r.data);
    setFeedback("操作成功");
    load();
  };

  return <>
    <PageHeader title="增长智能" desc="规则版本、证据与处理动作均由服务端记录；转化漏斗与线索来源按显式 from/to 窗口从服务端读取。" breadcrumb={["商户后台", "Media", "增长智能"]} actions={<Button loading={busy} onClick={() => run("/growth/insights/recompute").catch(() => undefined)}>重新计算</Button>} />

    <Card className="mb-4">
      <CardHeader title="漏斗与来源统计窗口（from / to）" desc="两个参数必须成对；转换为 UTC ISO8601 后请求 GET /media/growth/funnel 与 /media/growth/lead-sources。" action={<Button size="sm" variant="secondary" onClick={() => setGrowthNonce((x) => x + 1)}>刷新漏斗与来源</Button>} />
      <CardBody>
        <div className="flex flex-wrap items-center gap-2">
          <input aria-label="开始日期（UTC）" type="date" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          <span className="text-xs text-slate-400">至</span>
          <input aria-label="结束日期（UTC）" type="date" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </div>
        {windowError && <p role="alert" className="mt-2 text-xs text-amber-700">{windowError}</p>}
      </CardBody>
    </Card>

    <div className="mb-4 grid gap-4 xl:grid-cols-2">
      {funnelLoading
        ? <Card><CardBody><p className="text-sm text-slate-400">正在读取转化漏斗…</p></CardBody></Card>
        : funnelError
          ? <Card className="border-red-200"><CardBody><p role="alert" className="text-sm text-red-700">读取转化漏斗失败（{funnelError}）</p>{funnelRid && <p className="mt-1 text-[11px] text-slate-400">request_id: {funnelRid}</p>}<p className="mt-2 text-xs text-slate-500">未伪造漏斗数据。</p></CardBody></Card>
          : <FunnelPanel data={funnel} />}
      {sourcesLoading
        ? <Card><CardBody><p className="text-sm text-slate-400">正在读取线索来源…</p></CardBody></Card>
        : sourcesError
          ? <Card className="border-red-200"><CardBody><p role="alert" className="text-sm text-red-700">读取线索来源失败（{sourcesError}）</p>{sourcesRid && <p className="mt-1 text-[11px] text-slate-400">request_id: {sourcesRid}</p>}<p className="mt-2 text-xs text-slate-500">未伪造来源数据。</p></CardBody></Card>
          : <LeadSourcesPanel data={sources} />}
    </div>

    <div className="mb-4 flex flex-wrap gap-2">
      <select aria-label="洞察状态" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={status} onChange={(e) => setStatus(e.target.value)}>
        <option value="">全部状态</option>
        {["OPEN", "ACKNOWLEDGED", "ACTIONED", "DISMISSED"].map((s) => <option key={s}>{s}</option>)}
      </select>
      <select aria-label="严重度" className="h-10 rounded-lg border border-surface-line px-3 text-sm" value={severity} onChange={(e) => setSeverity(e.target.value)}>
        <option value="">全部严重度</option>
        {["INFO", "WARN", "CRITICAL"].map((s) => <option key={s}>{s}</option>)}
      </select>
    </div>
    {actionError && <p role="alert" className="mb-3 text-xs text-red-700">{actionError}</p>}
    {feedback && <p role="status" className="mb-3 text-xs text-emerald-700">{feedback}</p>}
    <MediaState loading={loading} error={error} requestId={rid} onRetry={() => setNonce((x) => x + 1)} empty={!rows.length}>
      <div className="space-y-4">
        {rows.map((r) => <Card key={String(r.id)}>
          <CardHeader title={String(r.title ?? r.rule_code)} desc={`${String(r.rule_code)} · v${String(r.rule_version)}`} action={<div className="flex gap-2"><StatusBadge status={String(r.severity)} /><StatusBadge status={String(r.status)} /></div>} />
          <CardBody>
            <p className="text-sm text-slate-600">{String(r.message ?? r.summary ?? "")}</p>
            <details className="mt-3"><summary className="cursor-pointer text-xs text-brand-600">查看证据 JSON</summary><JsonView value={r.evidence} /></details>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" loading={busy} onClick={() => run(`/growth/insights/${r.id}/acknowledge`).catch(() => undefined)}>确认知悉</Button>
              <ConfirmButton label="标记已行动" onConfirm={async () => { const note = window.prompt("请输入行动说明（1-2000 字）"); if (!note?.trim()) throw new Error("行动说明不能为空"); await run(`/growth/insights/${r.id}/action`, { note }); }} />
              <ConfirmButton label="忽略" destructive onConfirm={async () => { const note = window.prompt("请输入忽略原因（可选）"); await run(`/growth/insights/${r.id}/dismiss`, note?.trim() ? { note } : {}); }} />
            </div>
          </CardBody>
        </Card>)}
      </div>
    </MediaState>
    <ResultNotice result={result} />
  </>;
}
