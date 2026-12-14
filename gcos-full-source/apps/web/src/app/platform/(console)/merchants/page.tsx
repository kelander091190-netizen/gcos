"use client";

import Link from "next/link";
import { useState } from "react";
import { Search, ExternalLink } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, Badge } from "@/components/ui/primitives";
import { DataTable, TableRow } from "@/components/ui/DataTable";
import { CapabilityBadge } from "@/components/ui/Capability";
import { ResourceState } from "@/components/ui/ResourceState";
import { DEMO_MODE } from "@/lib/api-client";
import { useApiList } from "@/lib/use-api-list";
import { platformMerchants } from "@/lib/mock-data";

type Merchant = { id: string; name: string; slug: string; status?: string; created_at?: string };

export default function MerchantsPage() {
  const [q, setQ] = useState("");
  const { rows: realMerchants, status, error, requestId, reload } = useApiList<Merchant>(
    DEMO_MODE ? null : "/platform/merchants",
    { map: (raw) => {
      const r = raw as Record<string, unknown>;
      return {
        id: String(r.id ?? r.tenant_id ?? "—"),
        name: String(r.name ?? r.display_name ?? "—"),
        slug: String(r.slug ?? "—"),
        status: r.status === undefined ? undefined : String(r.status),
        created_at: r.created_at === undefined ? undefined : String(r.created_at),
      };
    } },
  );
  const list: Merchant[] = DEMO_MODE
    ? platformMerchants.map((m) => ({ id: m.id, name: m.name, slug: m.slug }))
    : realMerchants;
  const filtered = list.filter((m) => m.name.includes(q) || m.slug.includes(q));

  return (
    <>
      <PageHeader title="商户管理" desc="GET /platform/merchants · 商户准入与经营状态以服务端字段为准。" breadcrumb={["平台后台", "主体与合规", "商户管理"]} cap="SOURCE_EXTRACTED" actions={<CapabilityBadge cap="SOURCE_EXTRACTED" />} />
      <Card>
        <div className="flex items-center gap-3 border-b border-surface-line p-4">
          <div className="relative max-w-sm flex-1">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="搜索商户、slug…" className="h-9 w-full rounded-lg border border-surface-line bg-slate-50 pl-9 pr-3 text-sm focus:border-brand-400 focus:bg-white focus:outline-none" />
          </div>
          <span className="text-[11px] text-slate-400">{DEMO_MODE ? "示例数据" : "真实后端数据"} · {filtered.length} 条</span>
        </div>
        <ResourceState status={DEMO_MODE ? "ready" : status === "ready" && list.length === 0 ? "empty" : status} error={error} requestId={requestId ?? undefined} onRetry={reload} emptyLabel="服务端暂无商户">
          <DataTable columns={[{ key: "name", label: "商户" }, { key: "status", label: "状态" }, { key: "created", label: "创建时间" }, { key: "action", label: "", className: "text-right" }]}>
            {filtered.map((m) => (
              <TableRow key={m.id}>
                <td className="px-5 py-3"><div className="font-medium text-ink">{m.name}</div><div className="font-mono text-[10px] text-slate-400">{m.id} · {m.slug}</div></td>
                <td className="px-5 py-3"><Badge tone="slate">{m.status ?? "—"}</Badge></td>
                <td className="px-5 py-3 text-[11px] text-slate-500">{m.created_at ?? "—"}</td>
                <td className="px-5 py-3 text-right"><Link href={`/platform/merchants/${m.id}`} className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline">详情 <ExternalLink className="h-3 w-3" /></Link></td>
              </TableRow>
            ))}
          </DataTable>
        </ResourceState>
      </Card>
    </>
  );
}
