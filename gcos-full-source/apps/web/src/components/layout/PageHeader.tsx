import type { ReactNode } from "react";
import { CapabilityBadge } from "@/components/ui/Capability";

export function PageHeader({
  title,
  desc,
  actions,
  cap,
  breadcrumb,
}: {
  title: string;
  desc?: string;
  actions?: ReactNode;
  cap?: string;
  breadcrumb?: string[];
}) {
  return (
    <div className="mb-6 animate-fade-in">
      {breadcrumb && (
        <div className="mb-2 flex items-center gap-1.5 text-[11px] text-slate-400">
          {breadcrumb.map((b, i) => (
            <span key={b} className="flex items-center gap-1.5">
              {i > 0 && <span>/</span>}
              {b}
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-[22px] font-semibold tracking-tight text-ink">{title}</h1>
            {cap && <CapabilityBadge cap={cap} />}
          </div>
          {desc && <p className="mt-1.5 text-[13px] text-slate-500">{desc}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </div>
  );
}
