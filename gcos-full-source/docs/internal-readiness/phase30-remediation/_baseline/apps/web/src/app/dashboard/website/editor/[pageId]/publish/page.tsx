"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Globe, History, Loader2, Rocket, RotateCcw, TriangleAlert, Undo2 } from "lucide-react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import * as api from "@/lib/w3/api";

export default function PublishConsolePage() {
  const params = useParams<{ pageId: string }>();
  const pageId = params?.pageId ?? "";

  const [site, setSite] = React.useState<api.SiteSummary | null>(null);
  const [state, setState] = React.useState<api.PublishState | null>(null);
  const [releases, setReleases] = React.useState<api.ReleaseSummary[]>([]);
  const [error, setError] = React.useState<{ code: string; message: string; requestId: string; scope: string } | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [confirmRollback, setConfirmRollback] = React.useState(false);
  const [expandedRelease, setExpandedRelease] = React.useState<string | null>(null);
  const rollbackTarget = releases.find((r) => r.id === state?.previousReleaseId) ?? null;

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const sites = await api.listSites();
    if (!sites.ok) {
      setError({ code: sites.error.code, message: sites.error.message, requestId: sites.error.request_id, scope: "读取网站" });
      setLoading(false);
      return;
    }
    const first = sites.data[0] ?? null;
    setSite(first);
    if (!first) {
      setLoading(false);
      return;
    }
    const [pub, rel] = await Promise.all([api.getPublishState(first.id), api.listReleases(first.id)]);
    if (pub.ok) setState(pub.data);
    else setError({ code: pub.error.code, message: pub.error.message, requestId: pub.error.request_id, scope: "读取发布状态" });
    if (rel.ok) {
      const currentId = pub.ok ? pub.data.currentReleaseId ?? null : null;
      setReleases(
        rel.data.map((r) => ({
          ...r,
          isCurrent: currentId ? r.id === currentId : r.isCurrent,
        })),
      );
    }
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const publish = async () => {
    if (!site) return;
    setBusy("publish");
    const res = await api.publishSite(site.id, note.trim() || undefined);
    setBusy(null);
    if (!res.ok) {
      setError({ code: res.error.code, message: res.error.message, requestId: res.error.request_id, scope: "发布" });
      return;
    }
    await load();
  };

  const unpublish = async () => {
    if (!site) return;
    setBusy("unpublish");
    const res = await api.unpublishSite(site.id);
    setBusy(null);
    if (!res.ok) {
      setError({ code: res.error.code, message: res.error.message, requestId: res.error.request_id, scope: "下线" });
      return;
    }
    await load();
  };

  const rollback = async () => {
    if (!site) return;
    setBusy("rollback");
    const targetId = rollbackTarget?.id ?? state?.previousReleaseId ?? undefined;
    const res = await api.rollbackSite(site.id, targetId);
    setBusy(null);
    setConfirmRollback(false);
    if (!res.ok) {
      setError({ code: res.error.code, message: res.error.message, requestId: res.error.request_id, scope: "回滚" });
      return;
    }
    await load();
  };

  return (
    <>
      <PageHeader
        title="发布与版本"
        desc="发布会基于已保存草稿生成不可变版本；这里展示服务端真实返回的状态与历史。"
        breadcrumb={["建站中心", "W3 编辑器", "发布与版本"]}
        cap="WEB_BUILD"
        actions={
          <>
            <Link
              href={`/dashboard/website/editor/${pageId}/versions`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600 hover:bg-slate-50"
            >
              <History className="h-3.5 w-3.5" /> 历史版本中心
            </Link>
            <Link
              href={`/dashboard/website/editor/${pageId}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600 hover:bg-slate-50"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> 回到编辑器
            </Link>
          </>
        }
      />

      {error ? (
        <div className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <div className="flex items-center gap-2 text-[12px] font-semibold text-red-800">
            <TriangleAlert className="h-4 w-4" /> {error.scope}失败：{error.code}
          </div>
          <p className="mt-1 text-[11px] leading-5 text-red-700">
            {error.message} · request_id={error.requestId}
          </p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-2 rounded-lg border border-red-300 bg-white px-2.5 py-1 text-[11px] text-red-700"
          >
            重试
          </button>
        </div>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
        <Card>
          <CardBody>
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-semibold text-ink">当前发布状态</div>
              {state?.published ? <Badge tone="green">已发布</Badge> : <Badge tone="slate">未发布</Badge>}
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-8 text-[12px] text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> 读取 GET /website/:id/publish…
              </div>
            ) : !site ? (
              <p className="mt-3 text-[12px] text-slate-500">
                还没有网站（GET /website/ 返回空）。发布必须先有网站与页面。
              </p>
            ) : (
              <>
                <dl className="mt-3 grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[10px] text-slate-400">网站</dt>
                    <dd className="text-[12px] text-ink">{site.name}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">公开路径</dt>
                    <dd className="font-mono text-[12px] text-ink">/w/{state?.slug || site.slug}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">当前发布记录</dt>
                    <dd className="break-all font-mono text-[11px] text-ink" title={state?.currentReleaseId ?? ""}>
                      {state?.currentReleaseId ?? "—"}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">发布时间</dt>
                    <dd className="text-[12px] text-ink">{state?.publishedAt ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">发布状态</dt>
                    <dd className="text-[12px] text-ink">{state?.status ?? "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[10px] text-slate-400">上次发布记录</dt>
                    <dd className="break-all font-mono text-[11px] text-ink" title={state?.previousReleaseId ?? ""}>
                      {state?.previousReleaseId ?? "—"}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4">
                  <label className="mb-1 block text-[11px] text-slate-600">版本说明（note，可选）</label>
                  <input
                    value={note}
                    onChange={(e) => setNote(e.target.value)}
                    placeholder="例如：首页改版"
                    className="h-9 w-full rounded-lg border border-slate-200 px-2.5 text-[12px] outline-none focus:border-brand-400"
                  />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void publish()}
                    disabled={busy !== null}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-[12px] font-medium text-white disabled:opacity-50"
                  >
                    {busy === "publish" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
                    发布当前草稿
                  </button>
                  <button
                    type="button"
                    onClick={() => void unpublish()}
                    disabled={busy !== null || !state?.published}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600 disabled:opacity-40"
                  >
                    {busy === "unpublish" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
                    下线网站
                  </button>
                  <Link
                    href={`/w/${state?.slug || site.slug}`}
                    target="_blank"
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600"
                  >
                    <Globe className="h-3.5 w-3.5" /> 打开公开站
                  </Link>
                </div>

                <p className="mt-3 rounded-lg bg-slate-50 px-3 py-2 text-[11px] leading-5 text-slate-500">
                  发布只包含<b>已保存</b>的草稿。若编辑器里还有未保存修改，需要先回到编辑器按 ⌘S 保存。
                </p>
              </>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div className="flex items-center justify-between">
              <div className="text-[13px] font-semibold text-ink">版本历史</div>
              <Badge tone="slate">{releases.length} 条</Badge>
            </div>
            <p className="mt-0.5 text-[11px] text-slate-500">GET /website/:websiteId/releases</p>

            {loading ? (
              <div className="flex items-center gap-2 py-8 text-[12px] text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> 读取中…
              </div>
            ) : releases.length === 0 ? (
              <p className="mt-3 rounded-lg border border-dashed border-surface-line px-3 py-6 text-center text-[11px] leading-5 text-slate-500">
                还没有发布记录。发布一次后，这里会出现不可变版本。
              </p>
            ) : (
              <ul className="mt-3 space-y-2">
                {releases.map((release) => {
                  const expanded = expandedRelease === release.id;
                  return (
                    <li key={release.id} className="rounded-lg border border-surface-line px-3 py-2">
                      <div className="flex items-center gap-2">
                        <History className="h-3.5 w-3.5 text-slate-400" />
                        <span className="text-[12px] font-medium text-ink">v{release.version}</span>
                        {release.isCurrent ? <Badge tone="green">当前</Badge> : null}
                        {state?.previousReleaseId === release.id ? <Badge tone="slate">回滚目标</Badge> : null}
                        <button
                          type="button"
                          onClick={() => setExpandedRelease(expanded ? null : release.id)}
                          aria-expanded={expanded}
                          className="ml-auto text-[10px] text-brand-600 hover:underline"
                        >
                          {expanded ? "收起" : "详情"}
                        </button>
                      </div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{release.createdAt ?? "时间未返回"}</div>
                      {release.note ? <div className="mt-1 text-[10px] text-slate-500">{release.note}</div> : null}
                      {expanded ? (
                        <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">
                          <div className="break-all font-mono text-[9px] text-slate-400">release_id={release.id}</div>
                          <div className="text-[10px] text-slate-500">
                            不可变页面版本：{release.pages.length} 个
                            {release.pages.length > 0
                              ? ` · ${release.pages.map((p) => p.versionId.slice(-6)).join(" / ")}`
                              : ""}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            主题快照字段：{Object.keys(release.themeSnapshot).length} 个
                          </div>
                          <p className="text-[9px] leading-4 text-slate-400">
                            指定版本预览请前往「历史版本中心」，该页会调用 Release Preview 读取不可变区块快照。
                          </p>
                        </div>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}

            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-900">
                <CheckCircle2 className="h-3.5 w-3.5" /> 快速回滚到上一版本
              </div>
              <p className="mt-1 text-[10px] leading-4 text-amber-800">
                此处只交换 current/previous 指针；目标：
                {rollbackTarget
                  ? `v${rollbackTarget.version}（${rollbackTarget.id}）`
                  : state?.previousReleaseId
                    ? state.previousReleaseId
                    : "服务端未返回上一发布记录，不能回滚"}
                。如需回滚到任意指定 Release，请使用「历史版本中心」。
              </p>
              {confirmRollback ? (
                <div className="mt-2 flex gap-2">
                  <button
                    type="button"
                    onClick={() => void rollback()}
                    disabled={busy !== null}
                    className="inline-flex h-7 items-center gap-1 rounded-md bg-amber-600 px-2 text-[11px] text-white disabled:opacity-50"
                  >
                    {busy === "rollback" ? <Loader2 className="h-3 w-3 animate-spin" /> : <RotateCcw className="h-3 w-3" />}
                    确认回滚
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRollback(false)}
                    className="h-7 rounded-md border border-amber-300 bg-white px-2 text-[11px] text-amber-800"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRollback(true)}
                  disabled={!state?.previousReleaseId || busy !== null}
                  className="mt-2 inline-flex h-7 items-center gap-1 rounded-md border border-amber-300 bg-white px-2 text-[11px] text-amber-800 disabled:opacity-40"
                >
                  <RotateCcw className="h-3 w-3" /> 回滚
                </button>
              )}
            </div>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
