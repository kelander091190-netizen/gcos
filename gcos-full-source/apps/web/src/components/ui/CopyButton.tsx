"use client";

import { useState } from "react";
import { Copy, Check } from "lucide-react";

/** 复制到剪贴板。失败时明确提示，不假装成功。 */
export function CopyButton({
  value,
  label = "复制",
  className,
}: {
  value: string;
  label?: string;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "done" | "fail">("idle");

  async function copy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        throw new Error("clipboard unavailable");
      }
      setState("done");
      setTimeout(() => setState("idle"), 1800);
    } catch {
      setState("fail");
      setTimeout(() => setState("idle"), 2400);
    }
  }

  return (
    <button
      onClick={copy}
      className={
        className ??
        "inline-flex items-center gap-1.5 rounded-lg border border-surface-line px-3 py-1.5 text-[11.5px] text-slate-600 transition hover:bg-slate-50"
      }
      aria-live="polite"
    >
      {state === "done" ? (
        <>
          <Check className="h-3.5 w-3.5 text-down" /> 已复制
        </>
      ) : state === "fail" ? (
        <>
          <Copy className="h-3.5 w-3.5 text-up" /> 复制失败，请手动选择
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5" /> {label}
        </>
      )}
    </button>
  );
}
