"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { DisputeForm } from "@/components/buyer/DisputeForm";

/** 新建争议：输入服务端返回的订单号后走 DisputeForm（POST /buyer/ops/disputes）。 */
export default function NewDisputePage() {
  const [orderNo, setOrderNo] = useState("");
  return (
    <div className="mx-auto max-w-2xl px-5 py-10">
      <Link href="/disputes" className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> 返回争议列表
      </Link>
      <h1 className="mt-4 text-xl font-bold tracking-tight text-ink">新建争议</h1>
      <p className="mt-1 text-[12px] text-slate-500">订单号请从「我的订单」复制；服务端会按买家身份校验订单归属。</p>
      <label className="mt-5 block">
        <span className="mb-1.5 block text-xs font-medium text-slate-700">订单号 *</span>
        <input
          required
          value={orderNo}
          onChange={(e) => setOrderNo(e.target.value)}
          placeholder="从 /orders 复制订单号"
          className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-[12.5px]"
        />
      </label>
      {orderNo.trim() ? (
        <div className="mt-5"><DisputeForm orderNo={orderNo.trim()} /></div>
      ) : (
        <p className="mt-5 rounded-lg bg-slate-50 p-3 text-[11px] leading-5 text-slate-500">填写订单号后显示争议原因与说明表单。</p>
      )}
    </div>
  );
}
