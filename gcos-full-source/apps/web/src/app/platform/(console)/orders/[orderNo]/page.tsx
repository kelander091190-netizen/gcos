"use client";

/** 平台订单观察：GET /platform/orders/:orderNo/detail，只读，无代改单入口。 */
import { use } from "react";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { ResourceState } from "@/components/ui/ResourceState";
import { DetailScaffold, DetailSection, FieldList } from "@/components/domain/DetailScaffold";
import { useApiDetail } from "@/lib/use-api-list";
import { API_PATHS, endpoint } from "@/lib/api-client";

export default function PlatformOrderDetail({ params }: { params: Promise<{ orderNo: string }> }) {
  const { orderNo } = use(params);
  const detail = useApiDetail<Record<string, unknown>>(endpoint(API_PATHS.platform.platform_orders_orderNo_detail_get, { orderNo }));

  return (
    <DetailScaffold
      backHref="/platform/orders" backLabel="返回订单观察"
      title={`订单 ${orderNo}`} desc="平台侧只读观察视图；订单状态由服务端状态机驱动。"
      breadcrumb={["平台后台", "订单观察", orderNo]}
      status={<Badge tone="slate">{String(detail.data?.status ?? "—")}</Badge>}
      main={
        <ResourceState status={detail.status} error={detail.error} requestId={detail.requestId ?? undefined} onRetry={detail.reload} emptyLabel={`未找到订单 ${orderNo}`}>
          <DetailSection title="订单事实" desc="GET /platform/orders/:orderNo/detail">
            <Card><CardBody>
              <FieldList rows={[
                { k: "订单号", v: orderNo },
                ...Object.entries(detail.data ?? {}).filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v)).map(([k, v]) => ({ k, v: String(v) })),
              ]} />
            </CardBody></Card>
          </DetailSection>
        </ResourceState>
      }
      aside={<Card><CardHeader title="权限边界" /><CardBody className="text-[12px] text-slate-500">平台不代商户改单；所有写操作由服务端守卫拒绝或按契约执行。</CardBody></Card>}
    />
  );
}
