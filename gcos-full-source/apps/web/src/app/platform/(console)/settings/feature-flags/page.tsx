"use client";

/**
 * 功能开关（Phase36 D-04 修复）：GET /platform/ops/settings + PUT /platform/ops/settings/:key
 * （OWNER only，需理由，敏感键由服务端拒绝，env 门控）。
 *
 * 问题：原实现对每个配置键都渲染「设为 true/false」按钮，可把非布尔键写成布尔串。
 * 修复：仅当服务端返回的当前值为布尔字面量（true/false）时才显示切换按钮；
 *      非布尔键只读展示，不提供写按钮；写入需填写理由（至少 3 字符，写入审计）。
 */
import { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { AsyncButton } from "@/components/ui/AsyncButton";
import { DataTable, TableRow } from "@/components/ui/DataTable";
import { apiPut, API_PATHS, endpoint } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";

type Setting = { key: string; value: string; updatedAt?: string; updatedBy?: string };

function isBooleanValue(value: string | undefined): boolean {
  return value === "true" || value === "false";
}

export default function FeatureFlagsPage() {
  const settings = useApiList<Setting>(API_PATHS.ops.platform_ops_settings_get);
  const [reason, setReason] = useState("");
  const reasonOk = reason.trim().length >= 3;

  return (
    <>
      <PageHeader title="功能开关" desc="系统配置由 GET/PUT /platform/ops/settings 管理；仅布尔键可切换，敏感键被服务端拒绝。" breadcrumb={["平台后台", "系统", "功能开关"]} cap="OPS" actions={<Badge tone="amber">OWNER only</Badge>} />
      <Card>
        <CardHeader title="系统配置" desc="真实键名与值由服务端返回；前端不发明开关、不改变非布尔键类型" />
        <CardBody className="border-b border-surface-line pb-3">
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-slate-500">写入理由（至少 3 字符，写入审计）</span>
            <input
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例如：按发布计划启用 XX 开关"
              className="h-10 max-w-lg rounded-lg border border-surface-line px-3 text-sm"
            />
          </label>
        </CardBody>
        <ResourceState status={settings.status} error={settings.error} requestId={settings.requestId ?? undefined} onRetry={settings.reload} emptyLabel="服务端未返回配置项">
          <DataTable columns={[{ key: "key", label: "键" }, { key: "value", label: "值（服务端返回）" }, { key: "meta", label: "更新信息" }, { key: "actions", label: "操作" }]}>
            {settings.rows.map((s) => {
              const booleanFlag = isBooleanValue(s.value);
              return (
                <TableRow key={s.key}>
                  <td className="px-5 py-3 font-mono text-[12px] text-brand-700">{s.key}</td>
                  <td className="px-5 py-3 font-mono text-[12px] text-ink">{s.value}</td>
                  <td className="px-5 py-3 text-[11px] text-slate-400">{s.updatedBy ?? "—"} · {s.updatedAt ?? "—"}</td>
                  <td className="px-5 py-3">
                    {booleanFlag ? (
                      <div className="flex flex-wrap gap-2">
                        {(["true", "false"] as const).map((v) => (
                          <AsyncButton key={v} size="sm" variant={v === "false" ? "danger" : "secondary"}
                            disabled={!reasonOk || s.value === v}
                            action={() => apiPut(endpoint(API_PATHS.ops.platform_ops_settings_key_put, { key: s.key }), {
                              value: v, reason: reason.trim(),
                            })}
                            onSuccess={() => settings.reload()}
                          >设为 {v}</AsyncButton>
                        ))}
                      </div>
                    ) : (
                      <Badge tone="slate">非布尔键 · 只读（不提供写按钮）</Badge>
                    )}
                  </td>
                </TableRow>
              );
            })}
          </DataTable>
        </ResourceState>
      </Card>
      <CardBody className="mt-4 text-[11px] leading-5 text-slate-400">
        写入结果以服务端响应为准；env 门控与敏感键拒绝由后端执行。非布尔键（值不是 true/false）不提供切换按钮，
        避免把字符串/数值键写成布尔串；写入理由随请求提交并进入服务端审计。
      </CardBody>
    </>
  );
}
