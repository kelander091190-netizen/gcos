"use client";

/** 店铺设置：GET /store/ + PATCH /store/:id 真实保存；域名/政策页无后端写端点则明确 BLOCKED。 */
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { Tabs } from "@/components/ui/Tabs";
import { apiPatch, API_PATHS, endpoint } from "@/lib/api-client";
import { useApiDetail } from "@/lib/use-api-list";

type Store = { id: string; name: string; slug: string; description?: string; status?: string };

export default function StorePage() {
  const store = useApiDetail<Store>(API_PATHS.store.store_get);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [description, setDescription] = useState("");

  useEffect(() => {
    if (!store.data) return;
    setName(store.data.name ?? "");
    setSlug(store.data.slug ?? "");
    setDescription(store.data.description ?? "");
  }, [store.data]);

  return (
    <>
      <PageHeader title="店铺设置" desc="店铺资料、slug 与发布状态由服务端掌控；软删除后 slug 进入冷却期。" breadcrumb={["商户后台", "店铺与建站", "店铺设置"]}
        actions={<Badge tone={store.data?.status === "published" ? "green" : "slate"}>{store.data?.status ?? "以服务端为准"}</Badge>} />
      <Tabs items={[
        {
          id: "basic", label: "基本资料", content: (
            <Card className="max-w-2xl">
              <CardHeader title="基本资料" desc="GET /store/ · PATCH /store/:id" />
              <ResourceState status={store.status} error={store.error} requestId={store.requestId ?? undefined} onRetry={store.reload} emptyLabel="当前租户尚未创建店铺，请先在 API 侧创建">
                <CardBody className="space-y-4">
                  <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">店铺名称</span>
                    <input value={name} onChange={(e) => setName(e.target.value)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
                  </label>
                  <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">slug</span>
                    <input value={slug} onChange={(e) => setSlug(e.target.value)} className="h-10 w-full rounded-lg border border-surface-line px-3 font-mono text-sm" />
                  </label>
                  <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">简介</span>
                    <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="w-full rounded-lg border border-surface-line p-3 text-sm" />
                  </label>
                  <div className="flex justify-end">
                    <AsyncButton action={() => apiPatch(endpoint(API_PATHS.store.store_id_patch, { id: store.data!.id }), { name, slug, description })}
                      onSuccess={() => store.reload()}>保存更改</AsyncButton>
                  </div>
                </CardBody>
              </ResourceState>
            </Card>
          ),
        },
        {
          id: "domain", label: "域名", content: (
            <>
              <CapabilityBanner cap="WEB_BUILD" detail="自定义域名 DNS/TLS 校验接口尚未在契约中提供；本页不展示伪造的已验证域名。" />
              <Card className="max-w-2xl"><CardHeader title="BLOCKED" desc="域名绑定需要 DNS 校验与证书签发端点" />
                <CardBody className="text-[12px] text-slate-500">后端补齐 /store/:id/domains 类端点并完成验证后才可开放保存。</CardBody></Card>
            </>
          ),
        },
        {
          id: "policy", label: "政策页", content: (
            <Card className="max-w-2xl"><CardHeader title="BLOCKED" desc="政策页写端点未提供" />
              <CardBody className="text-[12px] text-slate-500">不提供假保存按钮；政策文本必须由真实 API 落库后再开放编辑。</CardBody></Card>
          ),
        },
      ]} />
    </>
  );
}
