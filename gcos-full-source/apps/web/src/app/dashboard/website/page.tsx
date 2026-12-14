import Link from "next/link";
import { Zap, Layers, PenTool, ArrowRight, Globe } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";

export default function SiteHome() {
  return (
    <>
      <PageHeader
        title="建站中心"
        desc="选择适合你的建站方式。W1/W2/W3 共享同一个建站内核：Website / Page / Block / Renderer / Version / Release / Publish。"
        breadcrumb={["建站中心", "站点概览"]}
        cap="WEB_BUILD"
        actions={<Badge tone="brand">统一内核</Badge>}
      />
      <CapabilityBanner cap="WEB_BUILD" />

      <div className="grid gap-5 lg:grid-cols-3">
        {[
          { icon: Zap, tag: "最快", title: "W1 快速建站", desc: "回答几个关于你业务的问题，系统自动生成完整站点。适合想立刻上线的创作者。", href: "/dashboard/website/quick", color: "from-amber-500 to-orange-600", steps: "约 2 分钟" },
          { icon: Layers, tag: "省心", title: "W2 模板建站", desc: "从专业设计的模板中挑选，替换为你的品牌和内容，即可发布。", href: "/dashboard/website/template", color: "from-blue-500 to-indigo-600", steps: "约 10 分钟" },
          { icon: PenTool, tag: "最灵活", title: "W3 可视化编辑", desc: "从模板起步，拖拽组件、调整属性、实时预览、版本管理与发布。完全掌控每个细节。", href: "/dashboard/website/editor", color: "from-brand-500 to-brand-700", steps: "自由掌控" },
        ].map((m) => (
          <Link key={m.href} href={m.href}>
            <Card className="group h-full overflow-hidden transition hover:-translate-y-1 hover:shadow-pop">
              <div className={`relative flex h-32 items-center justify-center bg-gradient-to-br ${m.color} text-white`}>
                <m.icon className="h-12 w-12 opacity-80 transition group-hover:scale-110" />
                <span className="absolute right-3 top-3 rounded-full bg-white/20 px-2.5 py-1 text-[10px] font-medium backdrop-blur">{m.tag}</span>
              </div>
              <CardBody>
                <div className="flex items-center justify-between">
                  <h3 className="text-base font-semibold text-ink">{m.title}</h3>
                  <Badge tone="slate">{m.steps}</Badge>
                </div>
                <p className="mt-2 text-[13px] leading-6 text-slate-500">{m.desc}</p>
                <div className="mt-4 inline-flex items-center gap-1.5 text-[13px] font-medium text-brand-600">
                  开始使用 <ArrowRight className="h-4 w-4 transition group-hover:translate-x-1" />
                </div>
              </CardBody>
            </Card>
          </Link>
        ))}
      </div>

      <Card className="mt-6">
        <CardHeaderSimple title="当前站点" />
        <CardBody>
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-surface-line p-4">
            <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-brand-50 text-brand-600"><Globe className="h-6 w-6" /></span>
            <div className="min-w-[200px] flex-1">
              <div className="text-[14px] font-medium text-ink">Studio Koto 官方站</div>
              <div className="text-[11px] text-slate-400">studio-koto.gcos.shop · 已发布</div>
            </div>
            <Badge tone="green">已发布</Badge>
            <Link href="/dashboard/website/editor">
              <button className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-[13px] font-medium text-white hover:bg-brand-700">
                <PenTool className="h-4 w-4" /> 进入编辑器
              </button>
            </Link>
          </div>
        </CardBody>
      </Card>
    </>
  );
}

function CardHeaderSimple({ title }: { title: string }) {
  return <div className="border-b border-surface-line px-5 py-4"><h3 className="text-[15px] font-semibold text-ink">{title}</h3></div>;
}
