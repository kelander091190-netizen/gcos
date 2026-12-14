import { FlaskConical } from "lucide-react";
import { DEMO_MODE } from "@/lib/api-client";

/** 全局演示环境横幅：让"这不是真实业务"在整个产品中始终可见。 */
export function DemoRibbon() {
  if (!DEMO_MODE) return null;
  return (
    <div className="flex h-7 items-center justify-center gap-2 bg-ink px-4 text-[11px] font-medium tracking-wide text-white/90">
      <FlaskConical className="h-3.5 w-3.5 text-warn" />
      <span>
        演示环境 · 所有数据为模拟，支付为 Mock，未完成能力已明确标注
      </span>
      <span className="hidden rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/70 sm:inline">
        COMMERCIAL_RELEASE: NOT_READY
      </span>
    </div>
  );
}
