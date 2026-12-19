"use client";

/**
 * B11 数字商品库 / 我的下载。
 * 唯一数据源：GET /buyer/orders（买家会话派生身份，服务端按 buyerRef+emailDigest 查询）。
 * 本页不造商品、不造下载链接，只列出服务端返回的订单并链接到已有订单详情；
 * 下载授权仍由 /public/orders/:orderNo/download-url 的服务端判定决定。
 *
 * B12 服务订单：当前没有已登记的真实买家服务订单读端点，明确标注 NOT_IMPLEMENTED，
 * 不建假页、不展示示例状态机。
 */
import Link from "next/link";
import { ArrowRight, Download, AlertTriangle, Info, Inbox } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import { EmptyHint } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { apiGet, API_PATHS, DEMO_MODE } from "@/lib/api-client";
import { describeError } from "@/lib/errors";
import { useEffect, useState } from "react";
import { formatBuyerDate, resolveBuyerLocale } from "../buyer-localization";
import { formatBuyerStatus } from "../buyer-status-locale";

interface BuyerOrderRow {
  order_no: string;
  status: string;
  product_name: string;
  pricing_currency: string;
  amount_minor: number;
  is_mock_payment: boolean;
  created_at: string;
}

type State = "loading" | "ready" | "error" | "auth_required";

export default function BuyerLibraryPage() {
  const locale = resolveBuyerLocale(typeof navigator !== "undefined" ? navigator.language : "zh-CN");
  const [state, setState] = useState<State>("loading");
  const [rows, setRows] = useState<BuyerOrderRow[]>([]);
  const [error, setError] = useState<{ code: string; message: string; requestId: string } | null>(
    null,
  );
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (DEMO_MODE) {
      setRows([]);
      setState("ready");
      return;
    }
    let active = true;
    setState("loading");
    apiGet<{ items?: BuyerOrderRow[] }>(API_PATHS.buyer.buyer_orders_get)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setError({
            code: res.error.code,
            message: describeError(res.error.code, res.error.message).message,
            requestId: res.error.request_id,
          });
          setState(res.error.code === "BUYER_SESSION_REQUIRED" || res.error.code === "UNAUTHORIZED" ? "auth_required" : "error");
          return;
        }
        setRows(Array.isArray(res.data?.items) ? res.data.items : []);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (!active) return;
        setError({
          code: "CLIENT_ERROR",
          message: e instanceof Error ? e.message : String(e),
          requestId: "client",
        });
        setState("error");
      });
    return () => {
      active = false;
    };
  }, [reloadKey]);

  // 只列服务端已支付订单；是否能下载取决于订单详情的授权判定，不在此处预判。
  const delivered = rows.filter((o) => o.status === "paid");

  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <PageHeader
        title="数字商品库"
        desc="已支付订单的数字交付入口。商品、金额与状态均来自 GET /buyer/orders，下载授权由订单详情服务端判定。"
        breadcrumb={["买家中心", "数字商品库"]}
      />

      {state === "auth_required" && (
        <Card className="border-amber-200">
          <CardBody className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <div className="text-[13px] font-medium text-amber-800">需要买家会话</div>
              <div className="mt-1 text-[12px] text-amber-700">
                当前会话无权读取订单列表。请登录后再查看数字商品；这里不会用示例订单替代。
              </div>
              {error && (
                <div className="mt-2 font-mono text-[10px] text-slate-500">
                  {error.code} · {error.requestId}
                </div>
              )}
            </div>
          </CardBody>
        </Card>
      )}

      {state === "error" && (
        <Card className="border-red-200">
          <CardBody className="flex flex-wrap items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium text-red-800">订单列表读取失败</div>
              <div className="mt-1 text-[12px] text-red-700">{error?.message}</div>
              <div className="mt-1 font-mono text-[10px] text-slate-500">
                {error?.code} · {error?.requestId}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setReloadKey((v) => v + 1)}
              className="rounded-lg border border-surface-line px-3 py-1.5 text-[12px] text-ink"
            >
              重试
            </button>
          </CardBody>
        </Card>
      )}

      {state === "loading" && <div className="mt-5 text-[12px] text-slate-500">正在从服务端读取订单…</div>}

      {state === "ready" && (
        <>
          <ResourceState
            status="ready"
            emptyLabel="服务端未返回可展示的数字商品订单"
          >
            {DEMO_MODE ? (
              <EmptyHint text="演示模式：不请求真实接口。这里不展示任何示例订单。" />
            ) : delivered.length === 0 ? (
              <EmptyHint text="当前账号下暂无已支付订单；未支付订单不进入数字商品库。" />
            ) : (
              <Card>
                <CardBody className="divide-y divide-surface-line">
                  {delivered.map((o) => (
                    <Link
                      key={o.order_no}
                      href={`/order/${encodeURIComponent(o.order_no)}`}
                      className="flex items-center gap-3 py-4 transition hover:bg-slate-50/60"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                        <Download className="h-4 w-4" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-[13px] font-medium text-ink">{o.product_name}</span>
                          <Badge tone="green">{formatBuyerStatus('paid', locale, 'order')}</Badge>
                          {o.is_mock_payment && <Badge tone="amber">模拟支付</Badge>}
                        </div>
                        <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">
                          {o.order_no} · {formatBuyerDate(o.created_at, locale)}
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-slate-300" />
                    </Link>
                  ))}
                </CardBody>
              </Card>
            )}
          </ResourceState>

          <div className="mt-4 flex items-start gap-2 rounded-xl border border-surface-line bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <span>
              本页只提供订单入口，不代表已获得下载授权。文件扫描、订单状态与交付授权由订单详情的服务端查询与
              <code className="font-mono"> /public/orders/&#123;orderNo&#125;/download-url</code> 判定。
            </span>
          </div>

          <Card className="mt-6 border-amber-200">
            <CardBody>
              <div className="flex flex-wrap items-center gap-2">
                <Inbox className="h-4 w-4 text-slate-400" />
                <span className="text-[13px] font-medium text-ink">服务订单</span>
                <Badge tone="amber">NOT_IMPLEMENTED</Badge>
              </div>
              <p className="mt-2 text-[11px] leading-5 text-slate-500">
                当前没有已登记的真实买家服务订单读端点（履约写链仍受 BLOCKED_MIGRATION_0043 约束）。
                这里不展示服务订单状态或示例时间线；端点登记并完成迁移后另行接线。
              </p>
            </CardBody>
          </Card>
        </>
      )}
    </div>
  );
}
