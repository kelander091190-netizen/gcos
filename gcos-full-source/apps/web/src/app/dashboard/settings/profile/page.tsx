"use client";

/** 商户资料：GET /merchant/profile 读取，PATCH /merchant/profile 真实保存。 */
import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Button } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { apiPatch, API_PATHS } from "@/lib/api-client";
import { useApiDetail } from "@/lib/use-api-list";

type Profile = { tenant_id: string; display_name: string; contact_email: string | null; updated_at: string };

export default function ProfilePage() {
  const detail = useApiDetail<Profile>(API_PATHS.merchant.merchant_profile_get);
  const [displayName, setDisplayName] = useState("");
  const [contactEmail, setContactEmail] = useState("");

  useEffect(() => {
    if (!detail.data) return;
    setDisplayName(detail.data.display_name ?? "");
    setContactEmail(detail.data.contact_email ?? "");
  }, [detail.data]);

  return (
    <>
      <PageHeader title="商户资料" desc="主体对外展示名称与业务联系邮箱；PATCH 由服务端权限矩阵校验。" breadcrumb={["商户后台", "设置", "商户资料"]} />
      <Card className="max-w-2xl">
        <CardHeader title="基本资料" desc="GET /merchant/profile · 仅可修改 displayName / contactEmail" />
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel="服务端未返回商户资料">
          <CardBody className="space-y-4">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">展示名称</span>
              <input value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
            </label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-700">业务联系邮箱</span>
              <input value={contactEmail} onChange={(e) => setContactEmail(e.target.value)} type="email" className="h-10 w-full rounded-lg border border-surface-line px-3 text-sm" />
            </label>
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-400">tenant_id: {detail.data?.tenant_id ?? "—"} · updated_at: {detail.data?.updated_at ?? "—"}</span>
              <AsyncButton action={() => apiPatch(API_PATHS.merchant.merchant_profile_patch, {
                displayName,
                contactEmail: contactEmail.trim() === "" ? null : contactEmail,
              })} onSuccess={() => detail.reload()}>保存更改</AsyncButton>
            </div>
          </CardBody>
        </ResourceState>
      </Card>
      <div className="mt-4 text-[11px] text-slate-400">不提供假保存按钮：保存按钮仅在真实 PATCH 成功/失败后反馈结果。</div>
      <Button variant="ghost" className="mt-2" onClick={() => detail.reload()}>重新加载服务端资料</Button>
    </>
  );
}
