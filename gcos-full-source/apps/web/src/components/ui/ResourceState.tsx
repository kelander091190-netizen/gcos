"use client";

/**
 * 页面级四态统一呈现：loading / error / empty / ready。
 * 任何接真实 API 的页面必须通过本组件或 useApiList 的状态渲染，
 * 禁止用示例行冒充服务端数据。
 */
import type { ReactNode } from "react";
import { AlertCircle, Inbox, LockKeyhole } from "lucide-react";
import { Button, Card, CardBody, Skeleton } from "./primitives";

export type ResourceStatus = "loading" | "error" | "empty" | "ready";

export function LoadingState({ rows = 3, label = "正在从服务端加载…" }: { rows?: number; label?: string }) {
  return (
    <div className="space-y-3 p-5" role="status" aria-live="polite" data-testid="resource-loading">
      <div className="text-[11px] text-slate-400">{label}</div>
      {Array.from({ length: rows }, (_, i) => (
        <Skeleton key={i} className="h-10 w-full" />
      ))}
    </div>
  );
}

export function ErrorState({
  error,
  requestId,
  onRetry,
}: {
  error: string;
  requestId?: string;
  onRetry?: () => void;
}) {
  return (
    <Card className="border-red-200" data-testid="resource-error">
      <CardBody className="flex flex-wrap items-start gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-up" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-red-800">数据加载失败</div>
          <div className="mt-1 break-words text-[12px] text-red-700">{error}</div>
          {requestId && requestId !== "client" && (
            <div className="mt-2 font-mono text-[10px] text-slate-500">request_id: {requestId}</div>
          )}
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            重试
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

export function EmptyState({ label = "服务端暂无数据" }: { label?: string }) {
  return (
    <Card data-testid="resource-empty">
      <CardBody className="flex flex-col items-center gap-2 py-10 text-slate-400">
        <Inbox className="h-6 w-6" />
        <div className="text-[12px]">{label}</div>
      </CardBody>
    </Card>
  );
}

/** 权限态：会话缺失/凭据无效/无租户权限。不伪装成空数据，不提供越权入口。 */
export function PermissionDeniedState({
  error,
  requestId,
  onRetry,
  hint = "请确认已建立买家会话或携带有效的订单访问凭据后重试。",
}: {
  error?: string | null;
  requestId?: string;
  onRetry?: () => void;
  hint?: string;
}) {
  return (
    <Card className="border-amber-200" data-testid="resource-permission-denied">
      <CardBody className="flex flex-wrap items-start gap-3">
        <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-medium text-amber-800">无权查看该数据</div>
          <div className="mt-1 break-words text-[12px] text-amber-700">{hint}</div>
          {error && <div className="mt-2 break-words font-mono text-[10.5px] text-slate-500">{error}</div>}
          {requestId && requestId !== "client" && (
            <div className="mt-1 font-mono text-[10px] text-slate-500">request_id: {requestId}</div>
          )}
        </div>
        {onRetry && (
          <Button variant="secondary" size="sm" onClick={onRetry}>
            重新检查
          </Button>
        )}
      </CardBody>
    </Card>
  );
}

export function ResourceState({
  status,
  error,
  requestId,
  onRetry,
  emptyLabel,
  skeletonRows,
  children,
}: {
  status: ResourceStatus;
  error?: string | null;
  requestId?: string;
  onRetry?: () => void;
  emptyLabel?: string;
  skeletonRows?: number;
  children: ReactNode;
}) {
  if (status === "loading") return <LoadingState rows={skeletonRows} />;
  if (status === "error") return <ErrorState error={error ?? "未知错误"} requestId={requestId} onRetry={onRetry} />;
  if (status === "empty") return <EmptyState label={emptyLabel} />;
  return <>{children}</>;
}
