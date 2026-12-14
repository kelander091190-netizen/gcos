import { SimpleTablePageView } from "@/components/domain/SimpleTablePageView";
import { platformReportsPage } from "@/lib/console-pages";

export default function Page() {
  return (
    <>
      <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
        REPORTING_MOCK_WARNING · 区间按 UTC 计算，金额按币种分列，来源标识以服务端为准；治理入口见 /platform/ops/governance。本页示例口径不代表营收。
      </div>
      <SimpleTablePageView cfg={platformReportsPage} />
    </>
  );
}
