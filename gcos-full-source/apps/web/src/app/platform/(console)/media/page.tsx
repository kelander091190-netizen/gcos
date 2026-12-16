"use client";

import { useCallback, useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, CardHeader } from "@/components/ui/primitives";
import { PermissionDeniedState } from "@/components/ui/ResourceState";
import { StatusBadge } from "@/components/media/MediaKit";
import { errorMessage, platformGet } from "@/lib/media-api";
import {
  PLATFORM_MEDIA_ENDPOINTS,
  PLATFORM_MEDIA_PERMISSION,
  PLATFORM_MEDIA_SECTIONS,
  cellText,
  envelopeFlag,
  moneyCellText,
  parsePlatformMediaEnvelope,
  type PlatformMediaEnvelope,
  type PlatformMediaSection,
  type PlatformMediaSubdomain,
  type Row,
} from "@/lib/platform-media";
import {
  PLATFORM_PERMISSION_BITS,
  isPermissionDenied,
  missingPermissionHint,
  usePlatformPermissions,
} from "@/lib/platform-permissions";

/**
 * 平台 Media 只读监控。
 *
 * 真实契约：`apps/api/src/media/platform-media.controller.ts`（`@Controller('platform/media')`，
 * 8 条只读 GET，均为 `@RequirePlatform('platform:ops:media:read')`）。
 * - 401/403 → 统一拒绝态（商户/匿名身份绝不降级为空列表）。
 * - 空 items + not_implemented → 「该子域暂无数据（not_implemented）」，不当错误。
 * - 字段缺失 → 「服务端未返回」；金额只用 presentMoney，不补 0、不除 100。
 */

interface SectionState {
  loading: boolean;
  error: string | null;
  requestId: string | null;
  envelope: PlatformMediaEnvelope | null;
}

const INITIAL_STATE: SectionState = { loading: true, error: null, requestId: null, envelope: null };

const STATUS_KEYS = new Set(["status", "external_status"]);

export default function PlatformMediaMonitorPage() {
  const identity = usePlatformPermissions();
  const [states, setStates] = useState<Record<string, SectionState>>({});
  const [denied, setDenied] = useState(false);
  const [deniedError, setDeniedError] = useState<string | null>(null);
  const [deniedRequestId, setDeniedRequestId] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  const load = useCallback(() => {
    let cancelled = false;
    setDenied(false);
    setDeniedError(null);
    setDeniedRequestId(null);
    const next: Record<string, SectionState> = {};
    for (const section of PLATFORM_MEDIA_SECTIONS) next[section.subdomain] = { ...INITIAL_STATE };
    setStates(next);

    for (const section of PLATFORM_MEDIA_SECTIONS) {
      const path = PLATFORM_MEDIA_ENDPOINTS[section.subdomain];
      void platformGet<Row>(path).then((result) => {
        if (cancelled) return;
        if (!result.ok) {
          if (isPermissionDenied(result)) {
            setDenied(true);
            setDeniedError(`${result.error.code}: ${result.error.message}`);
            setDeniedRequestId(result.error.request_id ?? null);
            return;
          }
          setStates((prev) => ({
            ...prev,
            [section.subdomain]: {
              loading: false,
              error: errorMessage(result),
              requestId: result.error.request_id ?? null,
              envelope: null,
            },
          }));
          return;
        }
        const envelope = parsePlatformMediaEnvelope(result.data);
        if (!envelope) {
          setStates((prev) => ({
            ...prev,
            [section.subdomain]: {
              loading: false,
              error: "契约不符：服务端响应缺少 items 数组（fail-closed，不显示为无数据）",
              requestId: result.request_id ?? null,
              envelope: null,
            },
          }));
          return;
        }
        setStates((prev) => ({
          ...prev,
          [section.subdomain]: {
            loading: false,
            error: null,
            requestId: result.request_id ?? null,
            envelope,
          },
        }));
      });
    }
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => load(), [load, nonce]);

  if (identity.status === "denied" || denied) {
    return (
      <>
        <PageHeader
          title="Media 监控"
          desc="仅平台身份可访问；权限由服务端 PlatformGuard 裁决。"
          breadcrumb={["平台后台", "治理与运维", "Media 监控"]}
        />
        <PermissionDeniedState
          error={denied ? deniedError : identity.error}
          requestId={(denied ? deniedRequestId : identity.requestId) ?? undefined}
          hint={
            denied
              ? missingPermissionHint([PLATFORM_PERMISSION_BITS.MEDIA_READ])
              : "当前会话不是有效的平台身份（商户或匿名会话不能访问平台 Media 监控）。"
          }
          onRetry={denied ? () => setNonce((x) => x + 1) : identity.reload}
        />
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Media 监控"
        desc="平台只读、跨租户监控（GET /platform/media/*）；每行带 tenant_id，每次读取写入平台操作审计。"
        breadcrumb={["平台后台", "治理与运维", "Media 监控"]}
      />
      {identity.status === "ready" && !identity.can(PLATFORM_MEDIA_PERMISSION) && (
        <p role="status" className="mb-3 text-xs text-amber-700">
          {missingPermissionHint([PLATFORM_PERMISSION_BITS.MEDIA_READ])}（若服务端返回 403，将直接显示拒绝态）
        </p>
      )}
      {identity.status === "error" && (
        <p role="alert" className="mb-3 text-xs text-amber-700">
          平台身份读取失败（{identity.error}）；数据仍按服务端返回展示，403 即拒绝态。
        </p>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {PLATFORM_MEDIA_SECTIONS.map((section) => (
          <SectionCard
            key={section.subdomain}
            section={section}
            state={states[section.subdomain] ?? { ...INITIAL_STATE }}
            onRetry={() => setNonce((x) => x + 1)}
          />
        ))}
      </div>
    </>
  );
}

function SectionCard({
  section,
  state,
  onRetry,
}: {
  section: PlatformMediaSection;
  state: SectionState;
  onRetry: () => void;
}) {
  const subdomain: PlatformMediaSubdomain = section.subdomain;
  const envelope = state.envelope;
  const items = envelope?.items ?? [];

  return (
    <Card>
      <CardHeader
        title={section.title}
        desc={section.purpose}
        action={
          envelope ? (
            <span className="text-xs text-slate-500">{items.length} 条</span>
          ) : state.loading ? (
            <span className="text-xs text-slate-400" role="status">
              加载中…
            </span>
          ) : null
        }
      />
      <CardBody>
        {state.loading && (
          <p className="text-xs text-slate-400" role="status">
            正在读取 {PLATFORM_MEDIA_ENDPOINTS[subdomain]} …
          </p>
        )}
        {!state.loading && state.error && (
          <div role="alert" className="text-xs text-red-700">
            <p className="break-words">{state.error}</p>
            {state.requestId && state.requestId !== "client" && (
              <p className="mt-1 font-mono text-[10px] text-slate-500">request_id: {state.requestId}</p>
            )}
            <button
              type="button"
              className="mt-2 rounded border border-surface-line px-2 py-1 text-xs text-slate-700"
              onClick={onRetry}
            >
              重试
            </button>
          </div>
        )}
        {!state.loading && !state.error && envelope && (
          <>
            <dl className="mb-3 grid gap-2 text-[11px] text-slate-500 sm:grid-cols-3">
              <div>
                <dt className="inline">只读：</dt>
                <dd className="inline text-slate-700">{envelopeFlag(envelope.readOnly)}</dd>
              </div>
              <div>
                <dt className="inline">跨租户：</dt>
                <dd className="inline text-slate-700">{envelopeFlag(envelope.crossTenant)}</dd>
              </div>
              <div>
                <dt className="inline">租户隔离：</dt>
                <dd className="inline text-slate-700">{envelopeFlag(envelope.tenantScoped)}</dd>
              </div>
            </dl>
            {items.length === 0 ? (
              <p className="text-xs text-slate-500" role="status">
                该子域暂无数据（not_implemented: {String(envelope.notImplemented)}）。
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-slate-400">
                      {section.columns.map((column) => (
                        <th key={column.key} className="pr-3 align-top">
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((row, index) => (
                      <tr key={`${cellText(row, "id")}-${index}`} className="border-t border-surface-line">
                        {section.columns.map((column) => {
                          const text = cellText(row, column.key);
                          return (
                            <td key={column.key} className="max-w-[220px] break-words py-2 pr-3 align-top">
                              {column.kind === "money" ? (
                                moneyCellText(row, column.key)
                              ) : STATUS_KEYS.has(column.key) && text !== "服务端未返回" ? (
                                <StatusBadge status={String(row[column.key] ?? "")} />
                              ) : (
                                <span
                                  className={
                                    text === "服务端未返回"
                                      ? "text-amber-700"
                                      : column.key === "id" || column.key === "tenant_id"
                                        ? "font-mono text-xs"
                                        : undefined
                                  }
                                >
                                  {text}
                                </span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {state.requestId && state.requestId !== "client" && (
              <p className="mt-2 font-mono text-[10px] text-slate-400">
                request_id: {state.requestId} · {PLATFORM_MEDIA_ENDPOINTS[subdomain]}
              </p>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
