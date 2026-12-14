import {
  CAPABILITY,
  STATE_STYLE,
} from "@/lib/capability";
import { cn } from "@/lib/utils";
import { AlertTriangle, Info, Lock, FlaskConical } from "lucide-react";

/** 单个能力状态徽标 —— 所有演示/阻塞能力必须带此标识。 */
export function CapabilityBadge({
  cap,
  className,
  showRef = false,
}: {
  cap: string;
  className?: string;
  showRef?: boolean;
}) {
  const meta = CAPABILITY[cap];
  if (!meta) return null;
  const s = STATE_STYLE[meta.state];
  const Icon =
    meta.state === "BLOCKED"
      ? Lock
      : meta.state === "DEMO" || meta.state === "MOCK_ONLY"
        ? FlaskConical
        : meta.state === "UNVERIFIED" || meta.state === "NOOP"
          ? AlertTriangle
          : Info;
  return (
    <span
      title={meta.release || meta.label}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-5",
        s.bg,
        s.text,
        s.border,
        className
      )}
    >
      <Icon className="h-3 w-3" strokeWidth={2.2} />
      <span>{meta.label}</span>
      {showRef && meta.ref && (
        <span className="opacity-60">· {meta.ref}</span>
      )}
    </span>
  );
}

/** 页面级状态横幅：说明该页面数据的口径与解除条件。 */
export function CapabilityBanner({
  cap,
  detail,
}: {
  cap: string;
  detail?: string;
}) {
  const meta = CAPABILITY[cap];
  if (!meta) return null;
  const s = STATE_STYLE[meta.state];
  const Icon =
    meta.state === "BLOCKED"
      ? Lock
      : meta.state === "DEMO" || meta.state === "MOCK_ONLY"
        ? FlaskConical
        : Info;
  return (
    <div
      className={cn(
        "mb-5 flex items-start gap-3 rounded-xl border px-4 py-3 animate-fade-in",
        s.bg,
        s.border
      )}
    >
      <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", s.text)} />
      <div className="min-w-0 text-[13px] leading-5">
        <div className={cn("font-semibold", s.text)}>{meta.label}</div>
        <p className="mt-0.5 text-slate-600">
          {detail ||
            (meta.release
              ? `解除条件：${meta.release}`
              : "本页数据来自源码静态提取，当前交接任务未运行验证，不代表运行态 PASS。")}
        </p>
      </div>
    </div>
  );
}

/** 空态：明确区分「无数据」与「已完成/安全/无风险」。 */
export function EmptyHint({
  kind = "generic",
  text,
}: {
  kind?: "fulfillment" | "scan" | "risk" | "generic";
  text?: string;
}) {
  const map = {
    fulfillment: "暂无履约记录（不代表履约已完成）",
    scan: "文件未扫描 / 待扫描（不代表安全）",
    risk: "无可用风险评分（不代表无风险）",
    generic: "暂无数据",
  } as const;
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-4 py-10 text-center">
      <Info className="h-6 w-6 text-slate-300" />
      <p className="text-sm text-slate-500">{text ?? map[kind]}</p>
    </div>
  );
}
