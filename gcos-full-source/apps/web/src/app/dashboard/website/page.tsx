"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Zap, Layers, PenTool, ArrowRight, Globe, AlertTriangle, PackageOpen, Loader2 } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { listSites, type SiteSummary } from "@/lib/w3/api";

type SiteState =
  | { status: "loading" }
  | { status: "ready"; site: SiteSummary }
  | { status: "empty" }
  | { status: "error"; code: string; message: string; requestId: string };

export default function SiteHome() {
  // 当前站点只来自真实接口 GET /website/（契约见 lib/w3/api.ts listSites）。
  // 加载中 / 失败 / 空数据时显示中性状态，不再展示虚构站点名、假域名或假「已发布」状态。
  const [site, setSite] = useState<SiteState>({ status: "loading" });

  useEffect(() => {
    let active = true;
    listSites()
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setSite({ status: "error", code: res.error.code, message: res.error.message, requestId: res.error.request_id });
          return;
        }
        const first = res.data[0];
        setSite(first ? { status: "ready", site: first } : { status: "empty" });
      })
      .catch((e: unknown) => {
        if (!active) return;
        setSite({ status: "error", code: "CLIENT_ERROR", message: e instanceof Error ? e.message : String(e), requestId: "client" });
      });
    return () => {
      active = false;
    };
  }, []);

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
              <SiteSummaryBlock state={site} />
            </div>
            {site.status === "ready" && <Badge tone="slate">{site.site.status}</Badge>}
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

function SiteSummaryBlock({ state }: { state: SiteState }) {
  if (state.status === "loading") {
    return (
      <div className="flex items-center gap-2 text-[12.5px] text-slate-500">
        <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在读取站点（GET /website/）…
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <>
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-amber-700">
          <AlertTriangle className="h-4 w-4" /> 站点信息读取失败
        </div>
        <div className="mt-0.5 font-mono text-[10.5px] text-slate-400">{state.code} · {state.requestId}</div>
      </>
    );
  }
  if (state.status === "empty") {
    return (
      <>
        <div className="flex items-center gap-1.5 text-[13px] font-medium text-slate-600">
          <PackageOpen className="h-4 w-4" /> 尚未创建站点
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400">GET /website/ 返回空；可从上方的建站方式开始创建。</div>
      </>
    );
  }
  return (
    <>
      <div className="text-[14px] font-medium text-ink">{state.site.name}</div>
      <div className="mt-0.5 text-[11px] text-slate-400">
        /w/{state.site.slug} · 状态以服务端返回为准
      </div>
    </>
  );
}

function CardHeaderSimple({ title }: { title: string }) {
  return <div className="border-b border-surface-line px-5 py-4"><h3 className="text-[15px] font-semibold text-ink">{title}</h3></div>;
}
