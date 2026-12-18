"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, LayoutTemplate, Loader2, RefreshCw, Search, TriangleAlert, X } from "lucide-react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardBody, Badge } from "@/components/ui/primitives";
import { CapabilityBanner } from "@/components/ui/Capability";
import * as api from "@/lib/w3/api";
import { preflightTemplate } from "@/lib/w3/template-view";

/**
 * 模板中心：只展示后端真实返回的模板。
 * 详情/预览来自 GET /website/templates/:templateId；导入只提交 {websiteId}，
 * templateId 由 URL 决定；tenant 由后端 RLS / withTenant 推导，前端不传。
 */
export default function TemplatesPage() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [cat, setCat] = useState("全部");
  const [scope, setScope] = useState<"gallery" | "own">("gallery");
  const [templates, setTemplates] = useState<api.TemplateSummary[]>([]);
  const [ownTemplates, setOwnTemplates] = useState<api.TemplateSummary[]>([]);
  const [sites, setSites] = useState<api.SiteSummary[]>([]);
  const [siteId, setSiteId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ data: api.TemplateDetail; preflight: api.TemplatePreflight } | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [saveForm, setSaveForm] = useState({ name: "", slug: "" });
  const [duplicateTarget, setDuplicateTarget] = useState<api.TemplateSummary | null>(null);
  const [duplicateForm, setDuplicateForm] = useState({ name: "", slug: "" });

  const load = useCallback(async () => {
    setLoading(true);
    const [galleryRes, ownRes, sitesRes] = await Promise.all([
      api.templateGallery(),
      api.listTemplates(),
      api.listSites(),
    ]);
    const failures: string[] = [];
    if (galleryRes.ok) setTemplates(galleryRes.data);
    else failures.push(`读取精选模板失败：${galleryRes.error.code} · request_id=${galleryRes.error.request_id}`);
    if (ownRes.ok) setOwnTemplates(ownRes.data);
    else failures.push(`读取自有模板失败：${ownRes.error.code} · request_id=${ownRes.error.request_id}`);
    if (sitesRes.ok) {
      setSites(sitesRes.data);
      setSiteId((prev) => prev || sitesRes.data[0]?.id || "");
    } else {
      failures.push(`读取网站失败：${sitesRes.error.code} · request_id=${sitesRes.error.request_id}`);
    }
    setError(failures.length ? failures.join("；") : null);
    setLoading(false);
  }, []);

  useEffect(() => {
    let alive = true;
    void (async () => {
      await load();
      if (!alive) return;
    })();
    return () => {
      alive = false;
    };
  }, [load]);

  const categories = useMemo(
    () => ["全部", ...Array.from(new Set((scope === "gallery" ? templates : ownTemplates).map((t) => t.category || "未分类")))],
    [scope, templates, ownTemplates],
  );

  const list = useMemo(() => {
    const k = q.trim().toLowerCase();
    return (scope === "gallery" ? templates : ownTemplates).filter((t) => {
      const category = t.category || "未分类";
      return (
        (cat === "全部" || category === cat) &&
        (!k || t.name.toLowerCase().includes(k) || category.includes(k) || (t.description ?? "").includes(k))
      );
    });
  }, [q, cat, scope, templates, ownTemplates]);

  const openDetail = async (t: api.TemplateSummary) => {
    setDetailLoading(true);
    setDetail(null);
    const res = await api.getTemplate(t.id);
    setDetailLoading(false);
    if (!res.ok) {
      setError(`读取模板详情失败：${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    setDetail({ data: res.data, preflight: preflightTemplate(res.data) });
  };

  const applyTemplate = async (t: api.TemplateSummary | api.TemplateDetail, preflight?: api.TemplatePreflight) => {
    if (!siteId) {
      setError("请先创建一个网站，再套用模板。模板不会凭空创建网站。");
      return;
    }
    if (preflight && !preflight.ok) {
      setError("导入前校验未通过，已阻止套用；请查看校验明细。");
      return;
    }
    setBusy(t.id);
    setError(null);
    const res = await api.importTemplate(t.id, siteId);
    setBusy(null);
    if (!res.ok) {
      setError(`套用模板失败：${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    const target = sites.find((s) => s.id === siteId);
    router.push(`/dashboard/website/editor/${encodeURIComponent(target?.id ?? siteId)}`);
  };

  const saveAsTemplate = async () => {
    if (!siteId) {
      setError("请先选择要保存为模板的网站。");
      return;
    }
    const name = saveForm.name.trim();
    const slug = saveForm.slug.trim().toLowerCase();
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setError("模板名称不能为空；slug 只能是小写字母、数字与连字符。");
      return;
    }
    setBusy(`save:${siteId}`);
    setError(null);
    const res = await api.saveTemplate({ websiteId: siteId, name, slug });
    setBusy(null);
    if (!res.ok) {
      setError(`保存自有模板失败：${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    setSaveForm({ name: "", slug: "" });
    await load();
  };

  /** 一键复制模板：真实 POST /website/templates/:id/duplicate。新副本 name/slug 由用户输入，id/tenant/hash 服务端推导；成功后刷新列表。 */
  const duplicateTemplate = async () => {
    if (!duplicateTarget) return;
    const name = duplicateForm.name.trim();
    const slug = duplicateForm.slug.trim().toLowerCase();
    if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      setError("副本名称不能为空；slug 只能是小写字母、数字与连字符。");
      return;
    }
    setBusy(`duplicate:${duplicateTarget.id}`);
    setError(null);
    const res = await api.duplicateTemplate(duplicateTarget.id, { name, slug });
    setBusy(null);
    if (!res.ok) {
      setError(`复制模板失败：${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    setDuplicateTarget(null);
    setDuplicateForm({ name: "", slug: "" });
    await load();
  };

  /** 导出当前网站草稿为 JSON 文件；只使用真实 GET /website/:id/template/export 返回，不本地伪造模板。 */
  const exportSiteTemplate = async () => {
    if (!siteId) {
      setError("请先选择要导出的网站。");
      return;
    }
    setBusy(`export:${siteId}`);
    setError(null);
    const res = await api.exportTemplate(siteId);
    setBusy(null);
    if (!res.ok) {
      setError(`导出模板失败：${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    const site = sites.find((s) => s.id === siteId);
    const safeSlug = (site?.slug || "website").replace(/[^a-zA-Z0-9_-]/g, "-");
    const blob = new Blob([JSON.stringify(res.data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeSlug}-template.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <PageHeader
        title="模板中心"
        desc="精选模板来自 GET /website/templates/gallery，自有模板来自 GET /website/templates；详情与导入前校验均取真实接口。"
        breadcrumb={["建站中心", "模板中心"]}
        cap="WEB_BUILD"
      />
      <CapabilityBanner
        cap="WEB_BUILD"
        detail="详情：GET /website/templates/:templateId；套用：POST /website/templates/:templateId/import（body 仅 websiteId）。无数据时显示空状态，不填充示例模板。"
      />

      {error ? (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-up" />
          <div className="min-w-0 flex-1 text-[11px] leading-5 text-red-700">{error}</div>
          <button type="button" onClick={() => void load()} className="flex items-center gap-1 text-[11px] text-red-700 underline">
            <RefreshCw className="h-3 w-3" /> 重试载入
          </button>
          <button type="button" onClick={() => setError(null)} className="text-[11px] text-red-700 underline">
            关闭
          </button>
        </div>
      ) : null}

      <div className="mb-5 flex flex-wrap items-center gap-3 rounded-xl border border-surface-line bg-white p-3">
        <div className="flex gap-1.5">
          {(["gallery", "own"] as const).map((s) => (
            <button
              key={s}
              type="button"
              data-template-scope-tab={s}
              onClick={() => {
                setScope(s);
                setCat("全部");
              }}
              aria-pressed={scope === s}
              className={`rounded-md px-3 py-1.5 text-[11px] font-medium transition ${
                scope === s ? "bg-brand-50 text-brand-700 ring-1 ring-brand-200" : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              {s === "gallery" ? "平台精选" : "我的模板"}
            </button>
          ))}
        </div>
        <div className="relative max-w-sm flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜索模板名称、分类或说明…"
            aria-label="搜索模板"
            className="h-9 w-full rounded-lg border border-surface-line bg-slate-50 pl-9 pr-3 text-sm outline-none focus:border-brand-400 focus:bg-white"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {categories.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCat(c)}
              aria-pressed={cat === c}
              className={`rounded-md px-3 py-1.5 text-[11px] font-medium transition ${
                cat === c ? "bg-brand-50 text-brand-700 ring-1 ring-brand-200" : "text-slate-500 hover:bg-slate-50"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
        <label className="ml-auto flex items-center gap-2 text-[11px] text-slate-600">
          套用到 / 保存自
          <select
            value={siteId}
            onChange={(e) => setSiteId(e.target.value)}
            aria-label="选择目标网站"
            className="h-8 rounded-lg border border-surface-line bg-white px-2 text-[11px] outline-none focus:border-brand-400"
          >
            <option value="">选择网站</option>
            {sites.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}（/w/{s.slug}）
              </option>
            ))}
          </select>
        </label>
        <button type="button" onClick={() => void load()} className="text-[11px] text-slate-500 underline">
          重新载入
        </button>
        <span className="text-[11px] text-slate-400">{list.length} 个真实模板</span>
      </div>

      <div className="mb-5 flex flex-wrap items-end gap-2 rounded-xl border border-surface-line bg-white p-3">
        <div className="mr-auto text-[11px] leading-5 text-slate-500">
          把当前网站草稿保存为自有模板；仅提交 websiteId / name / slug，租户由后端会话推导。
        </div>
        <input
          data-template-form="name"
          value={saveForm.name}
          onChange={(e) => setSaveForm((f) => ({ ...f, name: e.target.value }))}
          placeholder="模板名称"
          aria-label="模板名称"
          className="h-8 w-40 rounded-lg border border-surface-line px-2 text-[11px] outline-none focus:border-brand-400"
        />
        <input
          data-template-form="slug"
          value={saveForm.slug}
          onChange={(e) => setSaveForm((f) => ({ ...f, slug: e.target.value }))}
          placeholder="slug：my-template"
          aria-label="模板 slug"
          className="h-8 w-48 rounded-lg border border-surface-line px-2 text-[11px] outline-none focus:border-brand-400"
        />
        <button
          type="button"
          data-template-action="save-own"
          onClick={() => void saveAsTemplate()}
          disabled={busy !== null || !siteId}
          className="h-8 rounded-lg bg-brand-600 px-3 text-[11px] font-medium text-white disabled:opacity-40"
        >
          {busy === `save:${siteId}` ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null}
          保存为自有模板
        </button>
        <button
          type="button"
          data-template-action="export"
          onClick={() => void exportSiteTemplate()}
          disabled={busy !== null || !siteId}
          className="h-8 rounded-lg border border-surface-line px-3 text-[11px] font-medium text-slate-700 transition hover:border-brand-300 disabled:opacity-40"
        >
          {busy === `export:${siteId}` ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null}
          导出模板 JSON
        </button>
      </div>

      {loading ? (
        <div className="flex items-center gap-2 rounded-xl border border-surface-line bg-white px-4 py-10 text-[12px] text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> 正在读取后端模板目录…
        </div>
      ) : list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-surface-line bg-white p-12 text-center">
          <LayoutTemplate className="mx-auto h-8 w-8 text-slate-200" />
          <p className="mt-3 text-[13px] text-slate-500">
            {templates.length === 0 && ownTemplates.length === 0
              ? "后端没有可用的模板"
              : `没有匹配「${q}」${cat !== "全部" && ` · ${cat}`} 的模板`}
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            这里不会用本地示例冒充平台模板；可先用空白站点开始搭建，再保存为自有模板。
          </p>
          <div className="mt-4 flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                setQ("");
                setCat("全部");
              }}
              className="text-[12px] font-medium text-brand-600 hover:underline"
            >
              清除筛选条件
            </button>
            <Link href="/dashboard/website" className="text-[12px] font-medium text-slate-500 hover:underline">
              返回建站中心
            </Link>
          </div>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {list.map((t) => (
            <div key={`${t.scope}:${t.id}`} data-template-card={t.id} data-template-scope={t.scope}>
            <Card className="group overflow-hidden transition hover:-translate-y-1 hover:shadow-pop">
              {t.coverUrl ? (
                <div className="flex h-32 items-center justify-center bg-slate-100">
                  <img src={t.coverUrl} alt="" className="h-full w-full object-cover" />
                </div>
              ) : null}
              <CardBody className="py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[14px] font-semibold text-ink">{t.name}</span>
                  <Badge tone={t.scope === "own" ? "green" : "slate"}>{t.scope === "own" ? "自有" : t.category || "未分类"}</Badge>
                </div>
                <p className="mt-1 min-h-[36px] text-[11.5px] leading-5 text-slate-500">
                  {t.description || "后端未提供模板说明。"}
                </p>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    {t.pageCount !== undefined ? `${t.pageCount} 个页面` : "页面数未返回"}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      data-template-action="duplicate"
                      onClick={() => {
                        setDuplicateTarget(t);
                        setDuplicateForm({ name: `${t.name} 副本`, slug: "" });
                        setError(null);
                      }}
                      disabled={busy !== null || loading}
                      className="text-[12px] font-medium text-slate-600 hover:underline disabled:opacity-40"
                    >
                      复制
                    </button>
                    <button
                      type="button"
                      data-template-action="detail"
                      onClick={() => void openDetail(t)}
                      className="text-[12px] font-medium text-slate-600 hover:underline"
                    >
                      详情 / 预览
                    </button>
                    <button
                      type="button"
                      data-template-action="apply"
                      onClick={() => void openDetail(t)}
                      disabled={busy !== null || loading}
                      className="inline-flex items-center gap-1 text-[12px] font-medium text-brand-600 hover:underline disabled:opacity-40"
                    >
                      {busy === t.id ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                      套用 <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-2 truncate font-mono text-[9px] text-slate-300" title={t.id}>
                  template_id={t.id}
                </div>
              </CardBody>
            </Card>
            </div>
          ))}
        </div>
      )}

      {duplicateTarget ? (
        <Modal onClose={() => setDuplicateTarget(null)} title={`复制模板：${duplicateTarget.name}`} dataDialog="template-duplicate">
          <div className="grid gap-3 text-[12px] text-slate-600">
            <p className="text-[11px] leading-5 text-slate-400">
              副本为新的不可变模板行（POST /website/templates/{duplicateTarget.id}/duplicate）；id、租户、hash 由服务端推导，不改动原模板。
            </p>
            <input
              data-template-duplicate="name"
              value={duplicateForm.name}
              onChange={(e) => setDuplicateForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="副本名称"
              aria-label="副本名称"
              className="h-9 rounded-lg border border-surface-line px-3 text-[12px] outline-none focus:border-brand-400"
            />
            <input
              data-template-duplicate="slug"
              value={duplicateForm.slug}
              onChange={(e) => setDuplicateForm((f) => ({ ...f, slug: e.target.value }))}
              placeholder="slug：my-template-copy"
              aria-label="副本 slug"
              className="h-9 rounded-lg border border-surface-line px-3 text-[12px] outline-none focus:border-brand-400"
            />
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                data-template-action="duplicate-cancel"
                onClick={() => setDuplicateTarget(null)}
                className="h-9 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600"
              >
                取消
              </button>
              <button
                type="button"
                data-template-action="duplicate-confirm"
                onClick={() => void duplicateTemplate()}
                disabled={busy !== null}
                className="inline-flex h-9 items-center gap-1 rounded-lg bg-brand-600 px-3 text-[12px] font-medium text-white disabled:opacity-40"
              >
                {busy?.startsWith("duplicate:") ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                确认复制
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {detailLoading ? (
        <Modal onClose={() => setDetailLoading(false)} title="模板详情">
          <div className="flex items-center gap-2 py-8 text-[12px] text-slate-500">
            <Loader2 className="h-4 w-4 animate-spin" /> 正在读取模板详情…
          </div>
        </Modal>
      ) : null}

      {detail ? (
        <Modal onClose={() => setDetail(null)} title={`模板详情 / 导入前校验：${detail.data.name}`} dataDialog="template-detail">
          <div
            data-template-detail={detail.data.id}
            data-preflight-ok={detail.preflight.ok ? "1" : "0"}
            className="grid gap-3 text-[11px] leading-5 text-slate-600"
          >
            <div>
              template_id=<span className="font-mono">{detail.data.id}</span>
              {detail.data.slug ? ` · slug=${detail.data.slug}` : ""}
            </div>
            <div className="rounded-lg border border-surface-line bg-slate-50 p-2">
              <div className="font-semibold text-ink">统计</div>
              <div>
                schema_version={detail.preflight.stats.schemaVersion ?? "未返回"} · version=
                {detail.preflight.stats.version ?? "未返回"} · 页面 {detail.preflight.stats.pageCount} · 区块{" "}
                {detail.preflight.stats.blockCount} · 最大深度 {detail.preflight.stats.maxDepth} · 单页最多{" "}
                {detail.preflight.stats.maxBlocksPerPage}
              </div>
              <div>
                未知区块类型：{detail.preflight.stats.unknownTypes.join("、") || "无"} · 首页标记数：
                {detail.preflight.stats.homePageCount}
              </div>
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border border-surface-line">
              {detail.preflight.checks.map((c) => (
                <div
                  key={c.key}
                  data-preflight={c.key}
                  data-status={c.status}
                  className="flex items-start gap-2 border-b border-slate-100 px-2 py-1.5 last:border-b-0"
                >
                  <span
                    className={
                      c.status === "pass" ? "text-emerald-600" : c.status === "warn" ? "text-amber-600" : "text-red-600"
                    }
                  >
                    {c.status === "pass" ? "✓" : c.status === "warn" ? "!" : "×"}
                  </span>
                  <span className="w-24 shrink-0 text-slate-500">{c.label}</span>
                  <span className="flex-1 text-slate-700">{c.detail}</span>
                </div>
              ))}
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-surface-line bg-slate-50 p-2 font-mono text-[10px] text-slate-500">
              {detail.data.pages.map((p) => (
                <div key={p.slug}>
                  {p.slug} · {p.blocks.length} blocks {p.isHome ? "· home" : ""}
                </div>
              ))}
            </div>
            <p className="text-[10px] text-slate-400">
              校验为前端预检；最终以服务端 RLS / withTenant 与 validateTemplate 为准。失败信息会保留现场。
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                data-template-action="confirm-import"
                onClick={() => void applyTemplate(detail.data, detail.preflight)}
                disabled={!detail.preflight.ok || busy !== null || !siteId}
                className="h-8 rounded-lg bg-brand-600 px-3 text-[11px] font-medium text-white disabled:opacity-40"
              >
                {busy === detail.data.id ? <Loader2 className="inline h-3 w-3 animate-spin" /> : null}
                确认套用
              </button>
              <button
                type="button"
                onClick={() => void openDetail({ id: detail.data.id, name: detail.data.name })}
                className="h-8 rounded-lg border border-surface-line px-3 text-[11px] text-slate-600"
              >
                重新载入详情
              </button>
              <button
                type="button"
                onClick={() => setDetail(null)}
                className="h-8 rounded-lg border border-surface-line px-3 text-[11px] text-slate-600"
              >
                取消
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}

function Modal({ title, onClose, children, dataDialog }: { title: string; onClose: () => void; children: ReactNode; dataDialog?: string }) {
  return (
    <div
      data-template-dialog={dataDialog}
      className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-6"
      role="dialog"
      aria-label={title}
    >
      <div className="w-full max-w-2xl rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-surface-line px-4 py-3">
          <div className="truncate text-[13px] font-semibold text-ink">{title}</div>
          <button type="button" aria-label="关闭" onClick={onClose} className="text-slate-400 hover:text-ink">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[70vh] overflow-y-auto px-4 py-3">{children}</div>
      </div>
    </div>
  );
}
