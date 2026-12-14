"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, AlertTriangle, Check, Info } from "lucide-react";
import { Card, CardHeader, CardBody, Button, Input, Field, Badge } from "@/components/ui/primitives";
import { apiPost, apiPatch, API_PATHS, DEMO_MODE } from "@/lib/api-client";
import { describeError } from "@/lib/errors";

export interface ProductFormValues {
  id?: string;
  name: string;
  type: "digital" | "service";
  price: string;
  currency: string;
  summary: string;
  status: "draft" | "published" | "archived";
}

const EMPTY: ProductFormValues = {
  name: "",
  type: "digital",
  price: "",
  currency: "USD",
  summary: "",
  status: "draft",
};

/**
 * 商品表单。字段与 ProductDto 对齐：
 *  - 金额以字符串提交，不做前端换算；币种由服务端校验
 *  - 草稿与已发布版本分离，已发布版本不因编辑而改变
 * 契约：POST /products/ ，PATCH /products/:id
 */
export function ProductForm({ initial, mode }: { initial?: ProductFormValues; mode: "new" | "edit" }) {
  const router = useRouter();
  const [v, setV] = useState<ProductFormValues>(initial ?? EMPTY);
  const [state, setState] = useState<"idle" | "saving" | "ok" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  const errors: Record<string, string> = {};
  if (!v.name.trim()) errors.name = "请输入商品名称";
  if (v.name.length > 120) errors.name = "名称不得超过 120 字符";
  if (!/^\d+(\.\d{1,2})?$/.test(v.price)) errors.price = "金额须为数字，最多两位小数";
  if (!v.summary.trim()) errors.summary = "请填写商品简介";
  const valid = Object.keys(errors).length === 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) return;
    setState("saving");
    setErr(null);

    const payload = {
      name: v.name.trim(),
      type: v.type,
      priceAmount: v.price,
      currency: v.currency,
      summary: v.summary.trim(),
    };

    const res =
      mode === "new"
        ? await apiPost(API_PATHS.product.products_post, payload)
        : await apiPatch(
            API_PATHS.product.products_id_patch.replace(":id", initial?.id ?? ""),
            payload
          );

    if (res.ok) {
      setState("ok");
      router.push("/dashboard/products");
      return;
    }
    const meta = describeError(res.error.code, res.error.message);
    setErr({ code: res.error.code, message: meta.message, requestId: res.error.request_id });
    setState("error");
  }

  return (
    <>
      <Link
        href="/dashboard/products"
        className="mb-4 inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> 返回商品列表
      </Link>

      {DEMO_MODE && (
        <div className="mb-5 flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <p className="text-[11.5px] leading-6 text-amber-800">
            当前未配置后端 <span className="font-mono">API_UPSTREAM</span>，提交将返回真实的连接失败提示，
            <strong>不会伪造创建成功</strong>。表单校验与字段约束已按契约生效。
          </p>
        </div>
      )}

      <form onSubmit={submit} className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card>
            <CardHeader title="基本信息" desc="名称与简介将展示在公开店铺页" />
            <CardBody className="space-y-4">
              <Field label="商品名称" required error={errors.name} hint="建议 20 字以内，突出核心交付物">
                <Input
                  value={v.name}
                  maxLength={120}
                  onChange={(e) => setV({ ...v, name: e.target.value })}
                  placeholder="例如：品牌视觉设计套件"
                />
              </Field>
              <Field label="商品简介" required error={errors.summary} hint="用于商品详情页首屏说明">
                <textarea
                  value={v.summary}
                  rows={4}
                  maxLength={500}
                  onChange={(e) => setV({ ...v, summary: e.target.value })}
                  placeholder="说明你交付什么、适合谁、交付形式与周期…"
                  className="w-full resize-none rounded-lg border border-surface-line p-3 text-[13px] outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                />
              </Field>
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="交付类型" desc="类型决定履约语义，创建后不可更改" />
            <CardBody>
              <div className="grid gap-3 sm:grid-cols-2">
                {[
                  { k: "digital" as const, t: "数字商品", d: "文件、资源包、授权内容。支付后安全下载，扫描通过方可交付。" },
                  { k: "service" as const, t: "委托服务", d: "按里程碑交付的服务。多态履约流程，支持修改额度与验收。" },
                ].map((o) => (
                  <button
                    key={o.k}
                    type="button"
                    disabled={mode === "edit"}
                    onClick={() => setV({ ...v, type: o.k })}
                    className={`rounded-xl border p-4 text-left transition ${
                      v.type === o.k
                        ? "border-brand-400 bg-brand-50/50 ring-2 ring-brand-100"
                        : "border-surface-line hover:bg-slate-50"
                    } ${mode === "edit" ? "cursor-not-allowed opacity-70" : ""}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[13px] font-semibold text-ink">{o.t}</span>
                      {v.type === o.k && <Check className="h-4 w-4 text-brand-600" />}
                    </div>
                    <p className="mt-1.5 text-[11.5px] leading-5 text-slate-500">{o.d}</p>
                  </button>
                ))}
              </div>
              {mode === "edit" && (
                <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-5 text-slate-500">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  已存在的商品不可更改交付类型：历史订单绑定的版本与履约语义必须保持不变。
                </p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="定价" desc="金额由服务端校验与存储；前端不参与任何换算" />
            <CardBody className="grid gap-4 sm:grid-cols-[1fr_140px]">
              <Field label="价格" required error={errors.price} hint="含税展示价，结算金额以 Provider 回报为准">
                <Input
                  value={v.price}
                  inputMode="decimal"
                  onChange={(e) => setV({ ...v, price: e.target.value })}
                  placeholder="299.00"
                />
              </Field>
              <Field label="币种" required>
                <select
                  value={v.currency}
                  onChange={(e) => setV({ ...v, currency: e.target.value })}
                  className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                >
                  {["USD", "JPY", "SGD", "HKD", "EUR"].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </Field>
            </CardBody>
          </Card>
        </div>

        <div className="space-y-5">
          <Card>
            <CardHeader title="发布" desc="草稿不对外可见" />
            <CardBody className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[12px] text-slate-500">当前状态</span>
                <Badge tone={v.status === "published" ? "green" : v.status === "draft" ? "slate" : "red"}>
                  {v.status === "published" ? "已发布" : v.status === "draft" ? "草稿" : "已下架"}
                </Badge>
              </div>
              <Button type="submit" className="w-full" disabled={!valid || state === "saving"}>
                {state === "saving" ? "保存中…" : mode === "new" ? "创建商品" : "保存修改"}
              </Button>
              <Button type="button" variant="secondary" className="w-full" onClick={() => router.push("/dashboard/products")}>
                取消
              </Button>
              {state === "error" && err && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3">
                  <div className="text-[11.5px] font-medium text-red-800">{err.message}</div>
                  <div className="mt-1 font-mono text-[10px] text-red-500">
                    {err.code} · {err.requestId}
                  </div>
                </div>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader title="版本说明" />
            <CardBody>
              <p className="text-[11.5px] leading-6 text-slate-500">
                保存草稿不会影响已发布版本。发布时生成不可变版本，历史订单继续引用其下单时的版本快照。
              </p>
            </CardBody>
          </Card>
        </div>
      </form>
    </>
  );
}
