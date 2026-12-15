"use client";

/** 买家争议列表：唯一数据源 GET /buyer/ops/disputes（BuyerSessionGuard + buyerRef 隔离）。 */
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, Inbox, Plus, ShieldAlert } from "lucide-react";
import { apiGet, API_PATHS, DEMO_MODE } from "@/lib/api-client";
import { describeError } from "@/lib/errors";
import { Badge, Button, Card, CardBody } from "@/components/ui/primitives";
import { EmptyHint } from "@/components/ui/Capability";

interface DisputeRow {
  id: string;
  orderNo: string;
  status: string;
  reason: string;
  resolutionReason: string | null;
  createdAt: string;
  updatedAt: string;
}

type State = "loading" | "ready" | "error" | "auth_required";
type Failure = { code: string; message: string; requestId: string };

export default function BuyerDisputesPage() {
  const [state, setState] = useState<State>("loading");
  const [rows, setRows] = useState<DisputeRow[]>([]);
  const [error, setError] = useState<Failure | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (DEMO_MODE) {
      setRows([]);
      setState("ready");
      return;
    }
    let active = true;
    setState("loading");
    apiGet<DisputeRow[]>(API_PATHS.ops.buyer_ops_disputes_get)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setError({ code: res.error.code, message: describeError(res.error.code, res.error.message).message, requestId: res.error.request_id });
          setState(["BUYER_SESSION_INVALID", "AUTH_UNAUTHENTICATED", "UNAUTHORIZED"].includes(res.error.code) ? "auth_required" : "error");
          return;
        }
        setRows(Array.isArray(res.data) ? res.data : []);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError({ code: "CLIENT_ERROR", message: e instanceof Error ? e.message : String(e), requestId: "client" });
        setState("error");
      });
    return () => { active = false; };
  }, [reloadKey]);

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-ink">我的争议</h1>
          <p className="mt-1 text-[12px] text-slate-500">争议案件与证据链均来自服务端，不展示示例记录。</p>
        </div>
        <Link href="/disputes/new">
          <Button><Plus className="mr-1.5 h-4 w-4" />新建争议</Button>
        </Link>
      </div>

      {state === "loading" && <div className="mt-6 text-[12px] text-slate-500">正在读取争议列表…</div>}
      {state === "auth_required" && (
        <Card className="mt-6 border-amber-200"><CardBody className="text-[12px] text-amber-800">
          需要买家会话。请登录后再查看争议。{error && <span className="ml-2 font-mono text-[10px]">{error.code}</span>}
        </CardBody></Card>
      )}
      {state === "error" && error && (
        <Card className="mt-6 border-red-200"><CardBody className="flex flex-wrap items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
          <div className="min-w-0 flex-1 text-[12px] text-red-700">{error.message}
            <div className="mt-1 font-mono text-[10px]">{error.code} · {error.requestId}</div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setReloadKey((v) => v + 1)}>重试</Button>
        </CardBody></Card>
      )}
      {state === "ready" && (DEMO_MODE || rows.length === 0) && (
        <div className="mt-6"><EmptyHint text={DEMO_MODE ? "演示模式：不请求真实接口。" : "当前账号下暂无争议案件。"} /></div>
      )}
      {state === "ready" && rows.length > 0 && (
        <Card className="mt-6"><CardBody className="divide-y divide-surface-line">
          {rows.map((d) => (
            <Link key={d.id} href={`/disputes/${encodeURIComponent(d.id)}`} className="flex flex-wrap items-center gap-3 py-4 transition hover:bg-slate-50/60">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><ShieldAlert className="h-4 w-4" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-[13px] font-medium text-ink">{d.reason}</span>
                  <Badge tone={d.status === "RESOLVED_BUYER" ? "green" : d.status === "RESOLVED_MERCHANT" || d.status === "CANCELLED" ? "red" : "amber"}>{d.status}</Badge>
                </div>
                <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">{d.id} · 订单 {d.orderNo} · {d.updatedAt}</div>
                {d.resolutionReason && <div className="mt-1 text-[11px] text-slate-500">裁决：{d.resolutionReason}</div>}
              </div>
            </Link>
          ))}
        </CardBody></Card>
      )}

      <div className="mt-6 flex items-center gap-2 text-[11px] text-slate-400">
        <Inbox className="h-3.5 w-3.5" /> 数据源：GET /buyer/ops/disputes · 补充证据与结果见案件详情
      </div>
    </div>
  );
}
