"use client";

/** W1 快速建站入口：只加载真实 templateGallery() 数据并跳转到统一 W3 模板/编辑内核，不自建第二套引擎。 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Zap } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, Button, Badge } from "@/components/ui/primitives";
import { CapabilityBadge } from "@/components/ui/Capability";
import { ResourceState, type ResourceStatus } from "@/components/ui/ResourceState";
import { templateGallery, type TemplateSummary } from "@/lib/w3/api";

export default function QuickSitePage() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [status, setStatus] = useState<ResourceStatus>("loading");
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    templateGallery().then((res) => {
      if (!active) return;
      if (!res.ok) {
        setStatus("error");
        setError(`${res.error.code}: ${res.error.message}`);
        setRequestId(res.error.request_id);
        return;
      }
      setTemplates(res.data);
      setStatus(res.data.length === 0 ? "empty" : "ready");
      setRequestId(res.request_id);
    });
    return () => { active = false; };
  }, []);

  return (
    <>
      <PageHeader title="W1 快速建站" desc="从平台精选模板起步；模板由 GET /website/templates/gallery 返回，后续编辑统一进入 W3 内核。" breadcrumb={["建站中心", "W1 快速建站"]} cap="WEB_BUILD" actions={<CapabilityBadge cap="WEB_BUILD" />} />
      <div className="mx-auto max-w-2xl">
        <ResourceState status={status} error={error} requestId={requestId ?? undefined} onRetry={() => window.location.reload()} emptyLabel="平台尚未提供精选模板">
          <Card>
            <CardBody className="p-8">
              <div className="flex items-center gap-2 text-[12px] text-brand-600"><Zap className="h-4 w-4" /> 平台精选模板</div>
              <div className="mt-4 space-y-2">
                {templates.map((t) => (
                  <Link key={t.id} href={`/dashboard/website/templates?templateId=${encodeURIComponent(t.id)}`}
                    className="flex items-center justify-between rounded-xl border border-surface-line p-4 transition hover:border-brand-300">
                    <span><span className="block text-[14px] font-medium text-ink">{t.name}</span>
                      <span className="block text-[11px] text-slate-400">{t.description ?? "—"}</span></span>
                    <Badge tone="slate">{t.category ?? "模板"}</Badge>
                  </Link>
                ))}
              </div>
              <div className="mt-6 flex justify-end">
                <Link href="/dashboard/website/templates"><Button>进入模板中心 <ArrowRight className="h-4 w-4" /></Button></Link>
              </div>
            </CardBody>
          </Card>
        </ResourceState>
        <p className="mt-4 text-center text-[11px] text-slate-400">真实数据 · 由统一建站内核（templateGallery）提供，无独立渲染引擎。</p>
      </div>
    </>
  );
}
