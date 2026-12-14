"use client";

import { useState } from "react";
import Link from "next/link";
import { Trash2, ArrowRight, AlertTriangle, ShoppingBag, RotateCcw } from "lucide-react";

export interface CartLine {
  id: string;
  name: string;
  type: string;
  price: string;
  qty: number;
}

/**
 * 购物车行项目。数量变更与移除为真实交互。
 * 契约要求：变更需携带 expectedVersion（CART_VERSION_CONFLICT），
 * 因此此处维护本地版本号用于演示并发保护，接入后端后改由服务端返回版本。
 */
export function CartItems({ cartId: _cartId, initial }: { cartId: string; initial: CartLine[] }) {
  const [lines, setLines] = useState<CartLine[]>(initial);
  const [version, setVersion] = useState(1);
  const [conflict] = useState(false);

  function changeQty(id: string, delta: number) {
    setLines((ls) =>
      ls.map((l) =>
        l.id === id ? { ...l, qty: Math.min(99, Math.max(1, l.qty + delta)) } : l
      )
    );
    setVersion((v) => v + 1);
  }

  function remove(id: string) {
    setLines((ls) => ls.filter((l) => l.id !== id));
    setVersion((v) => v + 1);
  }

  const subtotal = lines.reduce((s, i) => s + Number(i.price) * i.qty, 0).toFixed(2);

  if (lines.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-surface-line p-12 text-center">
        <ShoppingBag className="mx-auto h-8 w-8 text-slate-200" />
        <p className="mt-3 text-[13px] text-slate-500">购物车是空的</p>
        <Link
          href="/s/koto"
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2 text-[12.5px] font-medium text-white"
        >
          去逛逛 <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    );
  }

  return (
    <>
      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-3">
          {lines.map((i) => (
            <div key={i.id} className="flex items-center gap-4 rounded-2xl border border-surface-line p-4">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-[16px] font-bold text-brand-600">
                {i.name.slice(0, 1)}
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-medium text-ink">{i.name}</div>
                <div className="mt-0.5 text-[11px] text-slate-400">{i.type}</div>
              </div>
              <div className="flex items-center gap-1 rounded-lg border border-surface-line">
                <button
                  onClick={() => changeQty(i.id, -1)}
                  disabled={i.qty <= 1}
                  className="h-7 w-7 text-slate-500 transition hover:bg-slate-50 disabled:opacity-30"
                  aria-label="减少数量"
                >
                  −
                </button>
                <span className="w-6 text-center text-[12px] tabular-nums">{i.qty}</span>
                <button
                  onClick={() => changeQty(i.id, 1)}
                  disabled={i.qty >= 99}
                  className="h-7 w-7 text-slate-500 transition hover:bg-slate-50 disabled:opacity-30"
                  aria-label="增加数量"
                >
                  +
                </button>
              </div>
              <div className="w-20 text-right text-[13px] font-semibold tabular-nums text-ink">
                ${(Number(i.price) * i.qty).toFixed(2)}
              </div>
              <button
                onClick={() => remove(i.id)}
                className="text-slate-300 transition hover:text-up"
                aria-label="移除商品"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
            <p className="text-[11px] leading-5 text-slate-500">
              购物车与商品版本绑定（当前版本号 v{version}）。若商品在结算前调价或下架，
              结算时会提示价格变更（PRICE_CHANGED）或商品不可售。
            </p>
          </div>

          {conflict && (
            <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[11.5px] text-red-800">
              版本冲突（CART_VERSION_CONFLICT）：购物车已被其他设备修改，请刷新后重试。
            </div>
          )}
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <div className="rounded-2xl border border-surface-line p-5">
            <div className="text-[13px] font-semibold text-ink">小计</div>
            <div className="mt-3 space-y-2 text-[12px]">
              <div className="flex justify-between">
                <span className="text-slate-500">商品数量</span>
                <span className="tabular-nums text-ink">{lines.reduce((s, i) => s + i.qty, 0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">小计</span>
                <span className="tabular-nums text-ink">${subtotal} USD</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">税费</span>
                <span className="text-slate-400">结算时计算</span>
              </div>
            </div>
            <Link
              href={`/checkout/koto/${lines[0].id}`}
              className="mt-4 flex h-11 items-center justify-center gap-2 rounded-xl bg-ink text-[13.5px] font-semibold text-white hover:bg-ink-soft"
            >
              去结算 <ArrowRight className="h-4 w-4" />
            </Link>
            <div className="mt-3 flex items-center justify-between text-[10.5px] text-slate-400">
              <span className="flex items-center gap-1.5">
                <ShoppingBag className="h-3 w-3" /> 支持跨设备恢复
              </span>
              <Link href="/cart/recover" className="inline-flex items-center gap-1 text-brand-600 hover:underline">
                <RotateCcw className="h-3 w-3" /> 恢复
              </Link>
            </div>
          </div>
        </aside>
      </div>

      <p className="mt-6 text-[10.5px] text-slate-400">
        示例购物车 · 未连接运行态接口，数量变更不写回服务端。
      </p>
    </>
  );
}
