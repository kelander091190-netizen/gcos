"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, ShieldCheck, CreditCard, CheckCircle2 } from "lucide-react";
import { presentMoney } from "@gcos/shared";
import { apiPost, DEMO_MODE } from "@/lib/api-client";
import { API_PATHS, fillPath } from "@/lib/api-endpoints";
import { describeError } from "@/lib/errors";
import { readOrderAccessToken } from "@/lib/buyer-order-credential";

/**
 * 公开支付入口。契约：POST /public/orders/:orderNo/pay 与 /query。
 * 权威金额/商品名只在持有订单 accessToken 时来自 /query；凭据来自 sessionStorage，
 * 绝不进 URL / 日志 / 假数据。支付为 MOCK_ONLY，界面必须明确标注，绝不显示为真实成功。
 */

interface QueriedOrder {
  order_no: string;
  product_name: string;
  amount_minor: number;
  pricing_currency: string;
  status: string;
  is_mock_payment: boolean;
}

type QueryState =
  | { status: "no_token" }
  | { status: "loading" }
  | { status: "ready"; order: QueriedOrder }
  | { status: "error"; code: string; message: string; requestId: string };

export function PayPanel({
  orderNo,
  amount,
  currency,
  productName,
}: {
  orderNo: string;
  /**
   * 保留旧签名以兼容其它调用点；本页不再硬编码任何值。
   * 只有服务端权威查询结果才展示；两者都不可用时保持中性文案。
   */
  amount?: string | null;
  currency?: string | null;
  productName?: string | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "paying" | "error" | "mock_done">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);
  const [query, setQuery] = useState<QueryState>({ status: "no_token" });

  // 只从 sessionStorage 读取该订单的 accessToken；token 放在 POST body，不进 URL。
  useEffect(() => {
    if (!orderNo) return;
    const token = readOrderAccessToken(orderNo);
    if (!token) {
      setQuery({ status: "no_token" });
      return;
    }
    let active = true;
    setQuery({ status: "loading" });
    apiPost<QueriedOrder>(
      fillPath(API_PATHS.order.public_orders_orderNo_query_post, { orderNo }),
      { accessToken: token },
    )
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          const meta = describeError(res.error.code, res.error.message);
          setQuery({
            status: "error",
            code: res.error.code,
            message: meta.message,
            requestId: res.error.request_id,
          });
          return;
        }
        setQuery({ status: "ready", order: res.data });
      })
      .catch((e: unknown) => {
        if (!active) return;
        setQuery({
          status: "error",
          code: "CLIENT_ERROR",
          message: e instanceof Error ? e.message : String(e),
          requestId: "client",
        });
      });
    return () => {
      active = false;
    };
  }, [orderNo]);

  async function pay() {
    setErr(null);
    // MockPayDto 要求 body {accessToken}（服务端凭 token_hash 定位订单，不信任其它输入）。
    // 凭据只从 sessionStorage 读取、只放 POST body，不进 URL/日志；缺失时不发请求、不伪造成功。
    const token = readOrderAccessToken(orderNo);
    if (!token) {
      setErr({
        code: "ORDER_INVALID_ACCESS",
        message: "缺少该订单的访问凭据，无法发起模拟支付；请从下单完成的同一浏览器会话进入。",
        requestId: "client",
      });
      setState("error");
      return;
    }
    setState("paying");
    const res = await apiPost(
      fillPath(API_PATHS.order.public_orders_orderNo_pay_post, { orderNo }),
      { accessToken: token }
    );
    if (res.ok) {
      // 模拟支付成功后保留该订单在 sessionStorage 中的访问凭据，
      // 使同一浏览器上下文可立即打开订单详情并完成下载；凭据在下载成功后由订单页清除。
      setState("mock_done");
      return;
    }
    const meta = describeError(res.error.code, res.error.message);
    setErr({ code: res.error.code, message: meta.message, requestId: res.error.request_id });
    setState("error");
  }

  const order = query.status === "ready" ? query.order : null;
  const presentation = order
    ? presentMoney(order.amount_minor, order.pricing_currency)
    : null;
  // 权威金额：服务端金额状态不合法时不显示任何数字，也不回退示例价格。
  const authoritativeAmount = presentation?.valid ? presentation.displayAmount : null;
  const amountLabel = authoritativeAmount ?? amount ?? null;
  const productLabel = order?.product_name ?? productName ?? null;
  const amountIssue = order && !presentation?.valid ? (presentation?.issue ?? "UNKNOWN") : null;

  return (
    <div className="mx-auto max-w-lg px-5 py-12">
      <div className="mb-6 text-center">
        <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-ink text-white">
          <CreditCard className="h-5 w-5" />
        </span>
        <h1 className="mt-4 text-xl font-bold tracking-tight text-ink">完成支付</h1>
        <p className="mt-1 text-[12px] text-slate-500">订单号 {orderNo}</p>
      </div>

      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
        <div className="flex items-start gap-2.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="text-[11.5px] leading-6 text-amber-800">
            <strong>模拟支付（MOCK_ONLY）。</strong>
            此环境不接入真实资金通道，点击支付不会产生任何真实扣款，
            也不会向支付服务商发起请求。真实支付需 Provider 书面批准并完成逐市场审查后开放。
          </div>
        </div>
      </div>

      <div className="mt-5 rounded-2xl border border-surface-line p-5">
        <div className="flex items-start justify-between border-b border-surface-line pb-4">
          <div>
            <div className="text-[12.5px] font-medium text-ink">
              {productLabel ?? "商品名称需凭订单访问凭据查询"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">订单 {orderNo}</div>
          </div>
          <div className="text-right">
            {amountLabel ? (
              <>
                <div className="text-xl font-semibold tabular-nums text-ink">{amountLabel}</div>
                <div className="text-[10px] text-slate-400">
                  {order?.pricing_currency ?? currency ?? ""}
                </div>
              </>
            ) : (
              <div className="text-[12px] font-medium text-slate-500">金额未展示</div>
            )}
          </div>
        </div>

        {query.status === "loading" && (
          <div className="mt-4 flex items-center gap-2 text-[11px] text-slate-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在凭订单凭据查询服务端金额…
          </div>
        )}

        {query.status === "no_token" && !amountLabel && (
          <div className="mt-4 rounded-xl border border-surface-line bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
            权威金额与商品名需通过订单查询接口（<code className="font-mono">POST /public/orders/&#123;orderNo&#125;/query</code>）
            凭订单访问凭据（accessToken）取得；本页当前不持有该凭据，因此不展示任何金额或商品名，
            也不会用示例价格代替。
          </div>
        )}

        {query.status === "error" && (
          <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-[11px] leading-5 text-red-700">
            订单查询失败：{query.message}
            <div className="mt-1 font-mono text-[10px] text-red-500">
              {query.code} · {query.requestId}
            </div>
            <div className="mt-1">未展示任何金额或商品名，支付仍为 MOCK_ONLY。</div>
          </div>
        )}

        {amountIssue && (
          <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] leading-5 text-amber-800">
            金额不可用（服务端状态：{amountIssue}）。已隐藏金额数字，不以示例或默认币种代替。
          </div>
        )}

        <div className="mt-4 space-y-2 text-[12px]">
          <div className="flex justify-between">
            <span className="text-slate-500">支付方式</span>
            <span className="text-ink">模拟支付通道</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">支付状态</span>
            <span className="text-amber-600">{state === "mock_done" ? "已模拟（非真实）" : "待支付"}</span>
          </div>
        </div>

        {state === "mock_done" ? (
          <div className="mt-5">
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-[12.5px] font-semibold text-amber-800">
                <CheckCircle2 className="h-4 w-4" /> 已提交模拟支付请求
              </div>
              <p className="mt-1.5 text-[11px] leading-5 text-amber-700">
                后端的模拟通道已受理该请求。这<strong>不是真实收款成功</strong>，
                订单履约与交付仍取决于服务端状态与文件扫描结果。订单访问凭据保留在本次浏览器会话中，
                可直接查看订单并下载；下载成功后凭据会被清除。
              </p>
            </div>
            <button
              onClick={() => router.push(`/order/${orderNo}`)}
              className="mt-4 flex h-11 w-full items-center justify-center rounded-xl bg-ink text-[13.5px] font-semibold text-white hover:bg-ink-soft"
            >
              查看订单
            </button>
          </div>
        ) : (
          <button
            onClick={pay}
            disabled={state === "paying"}
            className="mt-5 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[13.5px] font-semibold text-white transition hover:bg-ink-soft disabled:opacity-60"
          >
            {state === "paying" ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> 提交中
              </>
            ) : (
              "模拟支付"
            )}
          </button>
        )}

        {state === "error" && err && (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3">
            <div className="text-[11.5px] font-medium text-red-800">{err.message}</div>
            <div className="mt-1 font-mono text-[10px] text-red-500">
              {err.code} · {err.requestId}
            </div>
          </div>
        )}

        <div className="mt-4 flex items-center justify-center gap-1.5 text-[10.5px] text-slate-400">
          <ShieldCheck className="h-3 w-3" /> 当前为模拟支付通道，不接入真实资金，不收集卡信息
        </div>
      </div>

      <div className="mt-6 flex justify-center gap-4 text-[11.5px] text-slate-500">
        <Link href={`/order/${orderNo}`} className="hover:text-ink">订单详情</Link>
        <Link href={`/pay/${orderNo}/dispute`} className="hover:text-ink">支付遇到问题</Link>
        <Link href="/support/new" className="hover:text-ink">联系商户</Link>
      </div>

      {DEMO_MODE && (
        <p className="mt-6 text-center text-[10.5px] leading-5 text-slate-400">
          演示构型：未配置后端时点击会返回真实的连接失败提示，不会显示为支付成功。
        </p>
      )}
    </div>
  );
}
