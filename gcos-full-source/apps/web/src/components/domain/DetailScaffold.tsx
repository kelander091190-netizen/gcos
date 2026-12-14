import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardHeader, CardBody } from "@/components/ui/primitives";

export interface DetailField {
  k: string;
  v: ReactNode;
}

/** 只读 KV 列表，用于展示服务端返回的事实字段 */
export function FieldList({ rows }: { rows: DetailField[] }) {
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.k} className="flex items-start justify-between gap-4 border-b border-surface-line/60 pb-2.5 last:border-0 last:pb-0">
          <span className="text-[12px] text-slate-500">{r.k}</span>
          <span className="text-right text-[12px] font-medium text-ink">{r.v}</span>
        </div>
      ))}
    </div>
  );
}

export function DetailSection({
  title,
  desc,
  children,
  action,
}: {
  title: string;
  desc?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <Card>
      <CardHeader title={title} desc={desc} action={action} />
      <CardBody>{children}</CardBody>
    </Card>
  );
}

/**
 * 详情页骨架：左侧主内容 + 右侧事实侧栏。
 * 页面数据一律标注来源；不在此组件内做任何业务计算。
 */
export function DetailScaffold({
  backHref,
  backLabel,
  title,
  desc,
  breadcrumb,
  cap,
  status,
  main,
  aside,
  notice,
}: {
  backHref: string;
  backLabel: string;
  title: string;
  desc?: string;
  breadcrumb: string[];
  cap?: string;
  status?: ReactNode;
  main: ReactNode;
  aside: ReactNode;
  notice?: ReactNode;
}) {
  return (
    <>
      <PageHeader title={title} desc={desc} breadcrumb={breadcrumb} cap={cap} actions={status} />
      <Link
        href={backHref}
        className="mb-4 inline-flex items-center gap-1.5 text-[12px] text-slate-500 hover:text-ink"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> {backLabel}
      </Link>
      {notice}
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">{main}</div>
        <div className="space-y-5">{aside}</div>
      </div>
    </>
  );
}

/** 状态时间线：用于履约事件、争议流转与审计轨迹 */
export function Timeline({
  items,
}: {
  items: { title: string; time: string; desc?: string; tone?: "done" | "active" | "pending" | "blocked" }[];
}) {
  const dot: Record<string, string> = {
    done: "bg-brand-600",
    active: "bg-brand-500 ring-4 ring-brand-100",
    pending: "bg-slate-200",
    blocked: "bg-up",
  };
  return (
    <ol className="relative space-y-5 border-l border-surface-line pl-6">
      {items.map((it, i) => (
        <li key={i} className="relative">
          <span
            className={`absolute -left-[27px] top-1 h-3 w-3 rounded-full ${dot[it.tone ?? "pending"]}`}
          />
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className={`text-[13px] font-medium ${it.tone === "pending" ? "text-slate-400" : "text-ink"}`}>
              {it.title}
            </span>
            <span className="font-mono text-[11px] text-slate-400">{it.time}</span>
          </div>
          {it.desc && <p className="mt-1 text-[12px] leading-6 text-slate-500">{it.desc}</p>}
        </li>
      ))}
    </ol>
  );
}
