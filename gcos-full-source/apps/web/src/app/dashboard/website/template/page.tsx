"use client";

/** W2 模板建站：模板一律走统一内核 templateGallery()，禁止第二套模板/渲染引擎。 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, Button } from "@/components/ui/primitives";
import { CapabilityBadge } from "@/components/ui/Capability";
import { ResourceState, type ResourceStatus } from "@/components/ui/ResourceState";
import { templateGallery, type TemplateSummary } from "@/lib/w3/api";

export default function TemplateSitePage() {
  const [templates, setTemplates] = useState<TemplateSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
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
      <PageHeader title="W2 模板建站" desc="模板来自 GET /website/templates/gallery；导入与渲染由 W3 统一内核处理。" breadcrumb={["建站中心", "W2 模板建站"]} cap="WEB_BUILD" actions={<CapabilityBadge cap="WEB_BUILD" />} />
      <ResourceState status={status} error={error} requestId={requestId ?? undefined} onRetry={() => window.location.reload()} emptyLabel="服务端暂无可用模板">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {templates.map((t) => (
            <button key={t.id} onClick={() => setSelected(t.id)} className="text-left">
              <Card className={`h-full overflow-hidden transition ${selected === t.id ? "ring-2 ring-brand-500" : "hover:shadow-pop"}`}>
                <CardBody className="space-y-3 p-4">
                  <div className="flex h-20 items-center justify-center rounded-md bg-slate-100 text-[11px] text-slate-400">
                    {t.coverUrl ? <img src={t.coverUrl} alt="" className="h-full w-full object-cover" /> : "模板封面由服务端提供"}
                  </div>
                  <div className="text-[14px] font-semibold text-ink">{t.name}</div>
                  <div className="text-[11px] text-slate-500">{t.description ?? "—"}</div>
                  <div className="text-[10px] text-slate-400">{t.category ?? "—"}</div>
                </CardBody>
              </Card>
            </button>
          ))}
        </div>
        <div className="mt-6 flex justify-end">
          {selected ? (
            <Link href={`/dashboard/website/templates?templateId=${encodeURIComponent(selected)}`}><Button>在模板中心查看 <ArrowRight className="h-4 w-4" /></Button></Link>
          ) : (
            <Button disabled>选择模板 <Check className="h-4 w-4" /></Button>
          )}
        </div>
      </ResourceState>
    </>
  );
}
