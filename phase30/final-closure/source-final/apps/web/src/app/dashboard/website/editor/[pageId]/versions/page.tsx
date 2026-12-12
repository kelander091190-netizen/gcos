"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  History,
  Loader2,
  RefreshCw,
  RotateCcw,
  TriangleAlert,
  X,
} from "lucide-react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import * as api from "@/lib/w3/api";
import { SiteRenderer } from "@/lib/w3/render";
import type { Device } from "@/lib/w3/types";

interface UiError {
  code: string;
  message: string;
  requestId: string;
  scope: string;
}

const DEVICES: Array<{ id: Device; label: string }> = [
  { id: "desktop", label: "Desktop" },
  { id: "tablet", label: "Tablet" },
  { id: "mobile", label: "Mobile" },
];

function sameBlocks(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export default function VersionsPage() {
  const params = useParams<{ pageId: string }>();
  const pageId = params?.pageId ?? "";

  const [site, setSite] = React.useState<api.SiteSummary | null>(null);
  const [state, setState] = React.useState<api.PublishState | null>(null);
  const [releases, setReleases] = React.useState<api.ReleaseSummary[]>([]);
  const [preview, setPreview] = React.useState<api.ReleasePreview | null>(null);
  const [device, setDevice] = React.useState<Device>("desktop");
  const [rollbackTarget, setRollbackTarget] = React.useState<api.ReleaseSummary | null>(null);
  const [confirmRollback, setConfirmRollback] = React.useState(false);
  const [verification, setVerification] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<UiError | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const sites = await api.listSites();
    if (!sites.ok) {
      setError({ code: sites.error.code, message: sites.error.message, requestId: sites.error.request_id, scope: "读取网站" });
      setLoading(false);
      return;
    }
    const current = sites.data[0] ?? null;
    setSite(current);
    if (!current) {
      setLoading(false);
      return;
    }
    const [pub, rel] = await Promise.all([
      api.getPublishState(current.id),
      api.listReleases(current.id),
    ]);
    if (!pub.ok) {
      setError({ code: pub.error.code, message: pub.error.message, requestId: pub.error.request_id, scope: "读取发布状态" });
    } else {
      setState(pub.data);
    }
    if (!rel.ok) {
      setError({ code: rel.error.code, message: rel.error.message, requestId: rel.error.request_id, scope: "读取版本历史" });
    } else {
      const currentId = pub.ok ? pub.data.currentReleaseId ?? null : null;
      setReleases(
        rel.data.map((item) => ({
          ...item,
          isCurrent: currentId ? item.id === currentId : item.isCurrent,
        })),
      );
    }
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const openPreview = React.useCallback(async (releaseId: string) => {
    setPreviewLoading(true);
    setError(null);
    const res = await api.getReleasePreview(releaseId);
    setPreviewLoading(false);
    if (!res.ok) {
      setPreview(null);
      setError({ code: res.error.code, message: res.error.message, requestId: res.error.request_id, scope: "读取历史快照" });
      return;
    }
    setPreview(res.data);
  }, []);

  const chooseRollback = React.useCallback(
    async (release: api.ReleaseSummary) => {
      setRollbackTarget(release);
      setConfirmRollback(true);
      setVerification(null);
      await openPreview(release.id);
    },
    [openPreview],
  );

  const rollback = React.useCallback(async () => {
    if (!site || !rollbackTarget) return;
    setBusy(true);
    setError(null);
    setVerification(null);

    const snapshot = preview?.id === rollbackTarget.id ? preview : null;
    if (!snapshot) {
      setBusy(false);
      setError({ code: "RELEASE_PREVIEW_REQUIRED", message: "必须先成功读取目标版本快照才能回滚", requestId: "client", scope: "回滚" });
      return;
    }
    if (!snapshot.immutable) {
      setBusy(false);
      setError({ code: "RELEASE_NOT_IMMUTABLE", message: "目标版本不是不可变快照，拒绝回滚", requestId: "client", scope: "回滚" });
      return;
    }

    const res = await api.rollbackSite(site.id, rollbackTarget.id);
    if (!res.ok) {
      setBusy(false);
      setError({ code: res.error.code, message: res.error.message, requestId: res.error.request_id, scope: "回滚" });
      return;
    }

    const after = await api.getPublishState(site.id);
    if (!after.ok) {
      setBusy(false);
      setError({ code: after.error.code, message: after.error.message, requestId: after.error.request_id, scope: "回滚后读取指针" });
      return;
    }
    if (after.data.currentReleaseId !== rollbackTarget.id) {
      setBusy(false);
      setError({ code: "PUBLIC_POINTER_MISMATCH", message: "回滚后 current_release_id 未指向目标版本", requestId: after.request_id, scope: "回滚后验证" });
      return;
    }

    const publicRes = await api.getPublicWebsite(after.data.slug || site.slug);
    setBusy(false);
    setConfirmRollback(false);
    if (!publicRes.ok || !publicRes.data) {
      setError({ code: publicRes.ok ? "PUBLIC_SITE_EMPTY" : publicRes.error.code, message: publicRes.ok ? "公开站未返回页面" : publicRes.error.message, requestId: publicRes.ok ? "client" : publicRes.error.request_id, scope: "公开站验证" });
      return;
    }
    const expected = snapshot.pages.map((page) => page.blocks);
    const actual = publicRes.data.pages.map((page) => page.blocks);
    if (!sameBlocks(expected, actual)) {
      setError({ code: "PUBLIC_SNAPSHOT_MISMATCH", message: "公开站区块与目标不可变快照不一致", requestId: "client", scope: "公开站验证" });
      return;
    }
    setVerification(`公开站已验证指向 v${rollbackTarget.version}（${rollbackTarget.id}），区块快照一致。`);
    await load();
  }, [load, preview, rollbackTarget, site]);

  return (
    <>
      <PageHeader
        title="历史版本中心"
        desc="只读取服务端不可变 Release 快照；预览与回滚均使用真实 release_id。"
        breadcrumb={["建站中心", "W3 编辑器", "历史版本"]}
        cap="WEB_BUILD"
        actions={
          <Link
            href={`/dashboard/website/editor/${pageId}/publish`}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600 hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> 发布与版本
          </Link>
        }
      />

      {error ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-red-800">
            <TriangleAlert className="h-4 w-4" /> {error.scope}失败：{error.code}
          </div>
          <p className="mt-1 text-[11px] leading-5 text-red-700">{error.message}</p>
          <p className="mt-1 font-mono text-[10px] text-red-500">request_id={error.requestId}</p>
        </div>
      ) : null}

      {verification ? (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[12px] text-emerald-800">
          <div className="flex items-center gap-2 font-semibold"><CheckCircle2 className="h-4 w-4" /> 回滚验证通过</div>
          <p className="mt-1 text-[11px]">{verification}</p>
        </div>
      ) : null}

      {loading ? (
        <Card><CardBody><div className="flex items-center gap-2 py-10 text-[12px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 正在读取版本历史…</div></CardBody></Card>
      ) : !site ? (
        <Card><CardBody><p className="py-10 text-center text-[12px] text-slate-500">当前租户没有可管理的网站。</p></CardBody></Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <Card>
            <CardBody>
              <div className="flex items-center justify-between">
                <div className="text-[13px] font-semibold text-ink">Release 列表</div>
                <Badge tone="slate">{releases.length} 条</Badge>
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500">GET /website/{site.id}/releases</p>
              {releases.length === 0 ? (
                <p className="mt-4 rounded-lg border border-dashed border-surface-line px-3 py-8 text-center text-[11px] text-slate-500">
                  尚无发布记录。
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {releases.map((release) => (
                    <li key={release.id} className="rounded-lg border border-surface-line px-3 py-2">
                      <div className="flex items-center gap-2">
                        <History className="h-3.5 w-3.5 text-slate-400" />
                        <span className="text-[12px] font-medium text-ink">v{release.version}</span>
                        {release.isCurrent ? <Badge tone="green">当前公开</Badge> : null}
                        {state?.previousReleaseId === release.id ? <Badge tone="slate">上一版本</Badge> : null}
                      </div>
                      <div className="mt-1 break-all font-mono text-[9px] text-slate-400">{release.id}</div>
                      <div className="mt-1 text-[10px] text-slate-500">{release.createdAt ?? "时间未返回"}{release.note ? ` · ${release.note}` : ""}</div>
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          onClick={() => void openPreview(release.id)}
                          disabled={previewLoading || busy}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-200 px-2 text-[10px] text-slate-600 disabled:opacity-40"
                        >
                          <Eye className="h-3 w-3" /> 预览
                        </button>
                        <button
                          type="button"
                          onClick={() => void chooseRollback(release)}
                          disabled={release.isCurrent || busy}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 text-[10px] text-amber-800 disabled:opacity-40"
                        >
                          <RotateCcw className="h-3 w-3" /> 回滚到此版
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>

          <div className="space-y-4">
            {confirmRollback && rollbackTarget ? (
              <Card>
                <CardBody>
                  <div className="flex items-center justify-between">
                    <div className="text-[13px] font-semibold text-amber-900">回滚确认</div>
                    <button type="button" onClick={() => setConfirmRollback(false)} className="text-slate-400 hover:text-slate-600" aria-label="取消回滚">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <p className="mt-2 text-[11px] leading-5 text-amber-800">
                    将公开指针切换到 v{rollbackTarget.version}（{rollbackTarget.id}）。历史 Release 内容不会被修改；当前公开版本会成为新的 previous_release_id。
                  </p>
                  {!preview || preview.id !== rollbackTarget.id ? (
                    <p className="mt-2 text-[11px] text-red-700">目标快照尚未成功读取，回滚被禁用。</p>
                  ) : (
                    <p className="mt-2 text-[11px] text-emerald-700">目标快照已读取：{preview.pages.length} 个页面，不可变={String(preview.immutable)}。</p>
                  )}
                  <div className="mt-3 flex gap-2">
                    <button
                      type="button"
                      onClick={() => void rollback()}
                      disabled={busy || !preview || preview.id !== rollbackTarget.id || !preview.immutable}
                      className="inline-flex h-8 items-center gap-1 rounded-md bg-amber-600 px-3 text-[11px] text-white disabled:opacity-40"
                    >
                      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                      确认回滚
                    </button>
                    <button type="button" onClick={() => setConfirmRollback(false)} className="h-8 rounded-md border border-slate-200 px-3 text-[11px] text-slate-600">取消</button>
                  </div>
                </CardBody>
              </Card>
            ) : null}

            <Card>
              <CardBody>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[13px] font-semibold text-ink">历史快照预览</div>
                    <p className="mt-0.5 text-[11px] text-slate-500">读取不可变 website_version；不会修改 Draft。</p>
                  </div>
                  <div className="flex items-center gap-1 rounded-lg border border-surface-line p-0.5">
                    {DEVICES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setDevice(item.id)}
                        className={`rounded-md px-2 py-1 text-[10px] ${device === item.id ? "bg-brand-50 text-brand-700" : "text-slate-500"}`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                </div>

                {previewLoading ? (
                  <div className="flex items-center gap-2 py-10 text-[12px] text-slate-500"><Loader2 className="h-4 w-4 animate-spin" /> 读取历史快照…</div>
                ) : !preview ? (
                  <div className="mt-4 rounded-lg border border-dashed border-surface-line px-4 py-10 text-center text-[11px] text-slate-500">
                    从左侧选择一个 Release 并点击“预览”。
                  </div>
                ) : (
                  <div className="mt-4">
                    <div className="mb-2 flex flex-wrap items-center gap-2">
                      <Badge tone="slate">v{preview.version}</Badge>
                      <span className="break-all font-mono text-[10px] text-slate-400">{preview.id}</span>
                      {preview.immutable ? <Badge tone="green">不可变</Badge> : <Badge tone="red">非不可变</Badge>}
                    </div>
                    {preview.pages.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-surface-line px-3 py-8 text-center text-[11px] text-slate-500">这个 Release 没有可预览页面。</p>
                    ) : (
                      <div className="space-y-4">
                        {preview.pages.map((page) => (
                          <div key={page.versionId} className="overflow-hidden rounded-xl border border-surface-line">
                            <div className="flex items-center justify-between border-b border-surface-line bg-slate-50 px-3 py-2">
                              <span className="text-[11px] font-medium text-ink">{page.title || page.slug || "未命名页面"}</span>
                              <span className="font-mono text-[9px] text-slate-400">version={page.versionId.slice(-8)}</span>
                            </div>
                            <div className="bg-white p-4">
                              <SiteRenderer
                                blocks={page.blocks}
                                ctx={{
                                  mode: "preview",
                                  device,
                                  theme: preview.themeSnapshot,
                                  products: {},
                                  productSource: "unavailable",
                                  imageUrl: () => null,
                                  interactiveLinks: false,
                                }}
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <div className="mt-3 flex items-center gap-1.5 text-[10px] text-slate-400">
                      <RefreshCw className="h-3 w-3" /> 快照来自 GET /website/releases/:releaseId/preview
                    </div>
                  </div>
                )}
              </CardBody>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
