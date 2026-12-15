"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, AlertTriangle, Check, Info } from "lucide-react";
import { Card, CardHeader, CardBody, Button, Input, Field, Badge } from "@/components/ui/primitives";
import { apiPost, apiPatch, API_PATHS, DEMO_MODE } from "@/lib/api-client";
import { describeError } from "@/lib/errors";
import { currencyExponent, decimalStringToMinor, type DecimalParseReason } from "@gcos/shared";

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

/** 币种下拉只列 `@gcos/shared` 明确支持小数位的 ISO-4217 币种。 */
const CURRENCIES = ["USD", "EUR", "JPY", "SGD", "HKD", "KWD"] as const;

const PRICE_REASON_TEXT: Record<DecimalParseReason, string> = {
  EMPTY: "请输入价格",
  INVALID_FORMAT: "金额须为纯数字（可含小数点），例如 299.00",
  INVALID_CURRENCY: "币种不受支持，请选择列表中的 ISO-4217 币种",
  TOO_MANY_DECIMALS: "小数位数超出该币种支持的精度",
  OVERFLOW: "金额超出安全整数范围，请调低价格",
};

/**
 * 商品表单。字段与后端 CreateProductDto / UpdateProductDto 严格对齐：
 *  - 金额以整数最小单位（amountMinor）提交，绝不提交十进制主单位或自行换算；
 *  - 展示价 ↔ minor 的换算只经由 `@gcos/shared` 的 decimalStringToMinor /
 *    minorToDecimalString，按币种小数位进行（USD=2 / JPY=0 / KWD=3）；
 *  - 后端启用了 whitelist + forbidNonWhitelisted，任何多余字段都会 400，
 *    因此这里只发送 DTO 中存在的字段。
 * 契约：POST /products/ （新建），PATCH /products/:id （编辑）
 */
export function ProductForm({
  initial,
  mode,
  storeId,
  onSaved,
}: {
  initial?: ProductFormValues;
  mode: "new" | "edit";
  /** 新建模式必需：来自 GET /store/ 的真实店铺 id；缺失时禁止提交，不伪造。 */
  storeId?: string | null;
  /** 保存成功后由调用方重新拉取服务端权威数据；未提供时回列表页。 */
  onSaved?: () => void;
}) {
  const router = useRouter();
  const [v, setV] = useState<ProductFormValues>(initial ?? EMPTY);
  const [state, setState] = useState<"idle" | "saving" | "ok" | "error">("idle");
  const [err, setErr] = useState<{ code: string; message: string; requestId: string } | null>(null);

  const exponent = currencyExponent(v.currency);
  const parsedPrice = decimalStringToMinor(v.price, v.currency);

  const errors: Record<string, string> = {};
  if (!v.name.trim()) errors.name = "请输入商品名称";
  if (v.name.length > 120) errors.name = "名称不得超过 120 字符";
  if (!parsedPrice.ok) {
    errors.price =
      parsedPrice.reason === "TOO_MANY_DECIMALS" && exponent !== null
        ? `该币种最多支持 ${exponent} 位小数`
        : PRICE_REASON_TEXT[parsedPrice.reason];
  }
  if (!v.summary.trim()) errors.summary = "请填写商品简介";
  // 后端 CreateProductDto 的 type 只接受 'digital' | 'physical'，委托服务尚未开放。
  if (v.type === "service") errors.type = "服务端当前未开放委托服务类型";
  if (mode === "new" && !storeId) errors.store = "尚未取得当前租户店铺，无法创建商品";

  const valid = Object.keys(errors).length === 0;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid || !parsedPrice.ok) return;
    setState("saving");
    setErr(null);

    const amountMinor = parsedPrice.amountMinor;
    const pricingCurrency = parsedPrice.currency;

    const payload =
      mode === "new"
        ? {
            name: v.name.trim(),
            description: v.summary.trim(),
            storeId: storeId as string,
            amountMinor,
            pricingCurrency,
            type: "digital" as const,
            status: "draft" as const,
          }
        : {
            name: v.name.trim(),
            description: v.summary.trim(),
            amountMinor,
            pricingCurrency,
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
      if (onSaved) {
        // 不静默成功：交由调用方重新拉取权威数据后再渲染。
        onSaved();
        return;
      }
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
                  { k: "service" as const, t: "委托服务", d: "服务端当前未开放该类型，创建请求会被拒绝。" },
                ].map((o) => {
                  const locked = mode === "edit" || o.k === "service";
                  return (
                    <button
                      key={o.k}
                      type="button"
                      disabled={locked}
                      onClick={() => setV({ ...v, type: o.k })}
                      className={`rounded-xl border p-4 text-left transition ${
                        v.type === o.k
                          ? "border-brand-400 bg-brand-50/50 ring-2 ring-brand-100"
                          : "border-surface-line hover:bg-slate-50"
                      } ${locked ? "cursor-not-allowed opacity-70" : ""}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[13px] font-semibold text-ink">{o.t}</span>
                        {v.type === o.k && <Check className="h-4 w-4 text-brand-600" />}
                      </div>
                      <p className="mt-1.5 text-[11.5px] leading-5 text-slate-500">{o.d}</p>
                    </button>
                  );
                })}
              </div>
              {errors.type && (
                <p className="mt-3 text-[11px] leading-5 text-red-600">{errors.type}</p>
              )}
              {mode === "edit" && (
                <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-slate-50 p-2.5 text-[11px] leading-5 text-slate-500">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  已存在的商品不可更改交付类型：历史订单绑定的版本与履约语义必须保持不变。
                </p>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader
              title="定价"
              desc="金额以整数最小单位提交，由服务端校验与存储；换算按币种小数位进行"
            />
            <CardBody className="grid gap-4 sm:grid-cols-[1fr_140px]">
              <Field
                label="价格"
                required
                error={errors.price}
                hint={
                  exponent === null
                    ? "请先选择受支持的币种"
                    : `以 ${v.currency} 主单位填写，最多 ${exponent} 位小数；提交时换算为整数最小单位`
                }
              >
                <Input
                  value={v.price}
                  inputMode="decimal"
                  onChange={(e) => setV({ ...v, price: e.target.value })}
                  placeholder={exponent === 0 ? "299" : exponent === 3 ? "1.234" : "299.00"}
                />
              </Field>
              <Field label="币种" required>
                <select
                  value={v.currency}
                  onChange={(e) => setV({ ...v, currency: e.target.value })}
                  className="h-10 w-full rounded-lg border border-surface-line px-3 text-[13px] outline-none transition focus:border-brand-400 focus:ring-2 focus:ring-brand-100"
                >
                  {CURRENCIES.map((c) => (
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
              {errors.store && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11.5px] leading-5 text-amber-800">
                  {errors.store}
                </div>
              )}
              <Button type="submit" className="w-full" disabled={!valid || state === "saving"}>
                {state === "saving" ? "保存中…" : mode === "new" ? "创建商品" : "保存修改"}
              </Button>
              <Button type="button" variant="secondary" className="w-full" onClick={() => router.push("/dashboard/products")}>
                取消
              </Button>
              {state === "ok" && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[11.5px] leading-5 text-emerald-800">
                  已保存，正在重新拉取服务端权威数据…
                </div>
              )}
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
