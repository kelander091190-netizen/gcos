"use client";

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { ApiTable } from "@/components/domain/ApiTable";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS } from "@/lib/api-client";

/** GET /merchant/reports/overview —— 报表数值全部来自服务端，不再展示示例 GMV。 */
export default function AnalyticsPage() {
  // 报表端点要求必填 UTC from/to 查询参数（ReportQueryDto）。挂载后生成合法区间，
  // 初始 null 避免 SSR/CSR 水合不一致；from<to 且经 encodeURIComponent 保证 Z 结尾。
  const [overviewPath, setOverviewPath] = useState<string | null>(null);
  useEffect(() => {
    const now = new Date();
    const to = now.toISOString();
    let from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    if (from >= to) from = new Date(Date.parse(to) - 86400000).toISOString();
    setOverviewPath(
      `${API_PATHS.reporting.merchant_reports_overview_get}?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`,
    );
  }, []);
  const overview = useApiDetail<Record<string, unknown>>(overviewPath);
  const entries = Object.entries(overview.data ?? {}).filter(
    ([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v),
  );
  return (
    <>
      <PageHeader title="数据分析" desc="获客、激活、收入与留存仪表板。GMV 不得误称 GCOS 营收。" breadcrumb={["商户后台", "增长与资金", "数据分析"]} cap="ANALYTICS" actions={<Badge tone="amber">服务端口径</Badge>} />
      <CapabilityBanner cap="ANALYTICS" />
      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
        REPORTING_MOCK_WARNING · 区间按 UTC 计算，金额按币种分列，来源标识以服务端为准；本页示例口径不代表营收。
      </div>
      <Card>
        <CardHeader title="经营概览" desc="GET /merchant/reports/overview · 仅呈现服务端返回字段" />
        <ResourceState status={overview.status} error={overview.error} requestId={overview.requestId ?? undefined} onRetry={overview.reload}>
          <CardBody>
            {entries.length === 0 ? (
              <div className="text-[12px] text-slate-400">服务端未返回可展示字段</div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {entries.map(([k, v]) => (
                  <div key={k} className="rounded-lg border border-surface-line p-4">
                    <div className="font-mono text-[10px] text-slate-400">{k}</div>
                    <div className="mt-1 text-lg font-semibold tabular-nums text-ink">{String(v)}</div>
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </ResourceState>
      </Card>
      <div className="mt-5">
        <ApiTable
          title="治理报表"
          desc="GET /merchant/reports/ops/governance"
          path="/merchant/reports/ops/governance"
          labels={["字段一", "字段二", "字段三", "字段四"]}
          fields={["id", "type", "status", "created_at"]}
        />
      </div>
    </>
  );
}
