"use client";

/** 轻量受控/非受控 Tabs，替换各页面重复的 tab 状态机。 */
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

export interface TabItem {
  id: string;
  label: ReactNode;
  content: ReactNode;
}

export function Tabs({
  items,
  value,
  onChange,
  variant = "line",
  className,
}: {
  items: TabItem[];
  value?: string;
  onChange?: (id: string) => void;
  variant?: "line" | "pill" | "card";
  className?: string;
}) {
  const [internal, setInternal] = useState(items[0]?.id ?? "");
  const active = value ?? internal;
  const select = (id: string) => {
    if (value === undefined) setInternal(id);
    onChange?.(id);
  };
  const tabClass = (id: string) =>
    cn(
      "text-[13px] font-medium transition",
      variant === "pill" && "flex-1 rounded-md py-2",
      variant === "card" && "flex items-center gap-3 rounded-xl border p-4 text-left",
      variant === "line" && "border-b-2 px-1 pb-2",
      active === id
        ? variant === "pill"
          ? "bg-brand-50 text-brand-700"
          : variant === "card"
            ? "border-brand-500 bg-brand-50"
            : "border-brand-600 text-brand-700"
        : variant === "pill"
          ? "text-slate-500 hover:bg-slate-50"
          : variant === "card"
            ? "border-surface-line bg-white hover:shadow-card"
            : "border-transparent text-slate-500 hover:text-ink",
    );

  return (
    <div className={className}>
      <div
        className={cn(
          "flex gap-2",
          variant === "line" && "gap-5 border-b border-surface-line",
          variant === "card" && "grid gap-3 sm:grid-cols-2 lg:grid-cols-4",
          variant === "pill" && "rounded-lg border border-surface-line bg-white p-1",
        )}
        role="tablist"
      >
        {items.map((item) => (
          <button key={item.id} type="button" role="tab" aria-selected={active === item.id} className={tabClass(item.id)} onClick={() => select(item.id)}>
            {item.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="pt-5">
        {items.find((i) => i.id === active)?.content}
      </div>
    </div>
  );
}
