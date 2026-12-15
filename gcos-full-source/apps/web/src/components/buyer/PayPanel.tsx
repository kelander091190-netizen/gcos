"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, ShieldCheck, CreditCard, CheckCircle2 } from "lucide-react";
import { apiPost, DEMO_MODE } from "@/lib/api-client";
import { API_PATHS, fillPath } from "@/lib/api-endpoints";
import { describeError } from "@/lib/errors";

/**
 * 公开支付入口。契约：POST /public/orders/:orderNo/pay 与 /query。
 * 重要：支付为 MOCK_ONLY，界面必须明确标注，绝不显示为真实成功。
 */
export function PayPanel({
  orderNo,
  amount,
  currency,
  productName,
}: {
  orderNo: string;
  /**
   * 以下三项只接受「服务端权威查询」得到的值（POST /public/orders/:orderNo/query，
   * 需要订单 accessToken 凭据）。拿不到时必须为 null/undefined —— 页面显示中性状态，
   * 绝不硬编码示例金额或示例商品名。
   */
  amount?: string | null;
  currency?: string | null;
  productName?: string | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "paying" | "error" | "mock_done">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  async function pay() {
    setState("paying");
    setErr(null);
    const res = await apiPost(
      fillPath(API_PATHS.order.public_orders_orderNo_pay_post, { orderNo }),
      {}
    );
    if (res.ok) {
      setState("mock_done");
      return;
    }
    const meta = describeError(res.error.code, res.error.message);
    setErr({ code: res.error.code, message: meta.message, requestId: res.error.request_id });
    setState("error");
  }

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
              {productName ?? "商品名称需凭订单访问凭据查询"}
            </div>
            <div className="mt-0.5 text-[11px] text-slate-400">订单 {orderNo}</div>
          </div>
          <div className="text-right">
            {amount ? (
              <>
                <div className="text-xl font-semibold tabular-nums text-ink">{amount}</div>
                <div className="text-[10px] text-slate-400">{currency ?? ""}</div>
              </>
            ) : (
              <div className="text-[12px] font-medium text-slate-500">金额未展示</div>
            )}
          </div>
        </div>
        {!amount && (
          <div className="mt-4 rounded-xl border border-surface-line bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">
            权威金额与商品名需通过订单查询接口（<code className="font-mono">POST /public/orders/&#123;orderNo&#125;/query</code>）
            凭订单访问凭据（accessToken）取得；本页当前不持有该凭据，因此不展示任何金额或商品名，
            也不会用示例价格代替。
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
                订单履约与交付仍取决于服务端状态与文件扫描结果。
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
