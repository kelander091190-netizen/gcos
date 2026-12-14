import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Check, Download, ShieldCheck, Clock, FileText, Award } from "lucide-react";
import { Badge } from "@/components/ui/primitives";

const ITEMS: Record<string, {
  name: string; type: "数字商品" | "委托服务"; price: string; cur: string;
  desc: string; tone: string; includes: string[]; delivery: string;
}> = {
  "PRD-001": {
    name: "品牌视觉设计套件", type: "数字商品", price: "299.00", cur: "USD",
    desc: "一套可直接落地的品牌视觉系统：Logo 组合规范、色彩体系、字体层级与 40+ 版式模板。全部提供源文件，可用于商业项目。",
    tone: "from-brand-500 to-brand-700",
    includes: ["Logo 主副组合（AI / SVG / PNG）", "色彩与字体规范 PDF", "40+ 社媒与印刷版式", "商用授权说明"],
    delivery: "支付确认后立即开放下载，链接有效期 72 小时，可重复生成。",
  },
  "PRD-002": {
    name: "数字插画资源包", type: "数字商品", price: "79.00", cur: "USD",
    desc: "120 幅高分辨率插画，覆盖人物、场景与抽象图形，适用于网页、社媒与印刷品。",
    tone: "from-slate-600 to-slate-800",
    includes: ["120 幅 PNG（透明底）", "矢量 SVG 源文件", "使用场景示例", "商用授权说明"],
    delivery: "支付确认后立即开放下载。",
  },
  "PRD-003": {
    name: "UI/UX 委托服务", type: "委托服务", price: "1200.00", cur: "USD",
    desc: "从信息架构到高保真交付的完整设计服务，含 2 次修改额度与可交付的设计规范。",
    tone: "from-brand-400 to-brand-600",
    includes: ["需求与范围确认（1 次）", "信息架构与线框", "高保真界面设计", "设计规范与切图交付", "2 次修改额度"],
    delivery: "下单后进入范围确认，按里程碑推进，最终交付需买家验收。",
  },
  "PRD-005": {
    name: "字体授权包", type: "数字商品", price: "59.00", cur: "USD",
    desc: "3 款可变字体，覆盖标题与正文场景，含网页与桌面授权说明。",
    tone: "from-amber-500 to-orange-600",
    includes: ["3 款可变字体（WOFF2 / OTF）", "授权范围说明", "排版示例"],
    delivery: "支付确认后立即开放下载。",
  },
};

export default async function BuyerProductPage({
  params,
}: {
  params: Promise<{ slug: string; id: string }>;
}) {
  const { slug, id } = await params;
  const p = ITEMS[id];
  if (!p) notFound();

  return (
    <div className="mx-auto max-w-6xl px-5 py-8">
      <Link href={`/s/${slug}`} className="inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink">
        <ArrowLeft className="h-3.5 w-3.5" /> 返回店铺
      </Link>

      <div className="mt-6 grid gap-8 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <div className={`flex h-72 items-center justify-center rounded-2xl bg-gradient-to-br ${p.tone}`}>
            <span className="text-[80px] font-bold text-white/20">{p.name.slice(0, 1)}</span>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-3">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                style={{ opacity: 0.75 - i * 0.18 }}
                className={`flex h-20 items-center justify-center rounded-xl bg-gradient-to-br ${p.tone}`}
              >
                <span className="text-[10px] text-white/70">预览 {i + 1}</span>
              </div>
            ))}
          </div>
        </div>

        <div>
          <div className="flex items-center gap-2">
            <Badge tone={p.type === "委托服务" ? "brand" : "slate"}>{p.type}</Badge>
            <span className="text-[11px] text-slate-400">Studio Koto</span>
          </div>
          <h1 className="mt-3 text-2xl font-bold tracking-tight text-ink">{p.name}</h1>
          <p className="mt-3 text-[13px] leading-7 text-slate-600">{p.desc}</p>

          <div className="mt-5 flex items-baseline gap-2">
            <span className="text-3xl font-bold tabular-nums text-ink">${p.price}</span>
            <span className="text-[12px] text-slate-400">{p.cur}</span>
          </div>

          <div className="mt-6 space-y-2.5 rounded-xl border border-surface-line p-4">
            <div className="text-[12px] font-semibold text-ink">包含内容</div>
            {p.includes.map((x) => (
              <div key={x} className="flex items-start gap-2 text-[12px] leading-5 text-slate-600">
                <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand-600" /> {x}
              </div>
            ))}
          </div>

          <Link
            href={`/checkout/${slug}/${id}`}
            className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-ink text-[14px] font-semibold text-white transition hover:bg-ink-soft"
          >
            立即购买 <ArrowRightIcon />
          </Link>

          <div className="mt-4 grid gap-2 text-[11px] text-slate-500">
            <span className="flex items-center gap-1.5"><Download className="h-3 w-3" /> {p.delivery}</span>
            <span className="flex items-center gap-1.5"><ShieldCheck className="h-3 w-3" /> 支付由持牌服务商处理，商户不接触卡信息</span>
            <span className="flex items-center gap-1.5"><Clock className="h-3 w-3" /> 售后通过店铺工单联系，工作日 24 小时内响应</span>
          </div>
        </div>
      </div>

      <div className="mt-12 grid gap-4 border-t border-surface-line pt-8 sm:grid-cols-3">
        {[
          { icon: FileText, t: "交付形式", d: p.type === "数字商品" ? "数字文件下载 + 授权说明" : "里程碑交付 + 验收确认" },
          { icon: Award, t: "授权范围", d: "商用授权，具体条款见授权说明附件" },
          { icon: ShieldCheck, t: "退款政策", d: "数字商品交付后一般不支持退款；委托服务按里程碑约定" },
        ].map((x) => {
          const Icon = x.icon;
          return (
            <div key={x.t} className="rounded-xl border border-surface-line p-4">
              <Icon className="h-4 w-4 text-slate-400" />
              <div className="mt-2 text-[12px] font-medium text-ink">{x.t}</div>
              <div className="mt-1 text-[11px] leading-5 text-slate-500">{x.d}</div>
            </div>
          );
        })}
      </div>

      <p className="mt-8 text-[10.5px] text-slate-400">
        演示商品：价格与库存为示例内容，下单不会产生真实扣款。
      </p>
    </div>
  );
}

function ArrowRightIcon() {
  return (
    <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M5 12h14M13 6l6 6-6 6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
