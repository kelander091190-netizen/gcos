"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, FileStack, Home, Loader2, MonitorPlay, RefreshCw, TriangleAlert } from "lucide-react";

import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, Card, CardBody } from "@/components/ui/primitives";
import * as api from "@/lib/w3/api";

interface SiteWithPages {
  site: api.SiteSummary;
  pages: api.PageSummary[];
  error?: { code: string; requestId: string };
}

const CAPABILITY_ROWS: Array<{ item: string; state: string; tone: "ok" | "warn" | "blocked"; note: string }> = [
  { item: "编辑器界面（三栏 + 顶栏 + 状态栏）", state: "已实现", tone: "ok", note: "本次交付重写，54 类组件按 registry 生成表单" },
  { item: "画布渲染（与预览/公开站同一渲染器）", state: "已实现", tone: "ok", note: "SiteRenderer 单一实现，64 行覆盖 54 类型 + 未知类型 fail-closed" },
  { item: "拖拽排序与容器嵌套", state: "已实现", tone: "ok", note: "受 MAX_DEPTH=4 与容器白名单约束，越界会拒绝并说明原因" },
  { item: "属性编辑与即时校验", state: "已实现", tone: "ok", note: "镜像后端规则：ULID 引用、URL 形态、安全 token、禁用价格字段" },
  { item: "撤销 / 重做", state: "已实现", tone: "ok", note: "编辑会话级历史，不触碰后端版本模型" },
  { item: "响应式（桌面/平板/手机）", state: "部分实现", tone: "warn", note: "6 个安全 token 覆盖已在渲染器生效；服务端渲染器是否一致为 UNVERIFIED" },
  { item: "保存草稿", state: "待后端", tone: "blocked", note: "PATCH /website/pages/:pageId/draft，需 GCOS API 运行" },
  { item: "发布与版本", state: "待后端", tone: "blocked", note: "POST /website/:id/publish、GET releases、POST rollback" },
  { item: "模板中心", state: "部分实现", tone: "warn", note: "契约已定义 gallery/import，但 import 请求体字段不一致，需后端确认" },
  { item: "素材上传", state: "阻塞", tone: "blocked", note: "POST /files/upload-intent 未定义上传地址字段，无法完成二进制上传" },
  { item: "商品/服务数据绑定", state: "待后端", tone: "blocked", note: "GET /products/ 不可达时显示「数据源不可用」，不使用假商品" },
];

export default function EditorEntryPage() {
  const [data, setData] = React.useState<SiteWithPages[] | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<{ code: string; message: string; requestId: string } | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    const sites = await api.listSites();
    if (!sites.ok) {
      setError({ code: sites.error.code, message: sites.error.message, requestId: sites.error.request_id });
      setData([]);
      setLoading(false);
      return;
    }
    const rows: SiteWithPages[] = [];
    for (const site of sites.data) {
      const pages = await api.listPages(site.id);
      rows.push(
        pages.ok
          ? { site, pages: pages.data }
          : { site, pages: [], error: { code: pages.error.code, requestId: pages.error.request_id } }
      );
    }
    setData(rows);
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  return (
    <>
      <PageHeader
        title="W3 可视化编辑器"
        desc="基于 GCOS 统一 Website / Page / Block / Renderer 内核的可视化建站器。选择页面进入编辑，或使用模板快速开始。"
        breadcrumb={["建站中心", "W3 可视化编辑器"]}
        cap="W3_EDITOR"
        actions={
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/website/templates"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[12px] text-slate-600 hover:bg-slate-50"
            >
              模板中心
            </Link>
            <Link
              href="/dashboard/website/editor/local-demo"
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-[12px] font-medium text-white hover:bg-brand-700"
            >
              <MonitorPlay className="h-3.5 w-3.5" /> 打开编辑器
            </Link>
          </div>
        }
      />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card>
          <CardBody>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-[13px] font-semibold text-ink">你的网站与页面</div>
                <div className="mt-0.5 text-[11px] text-slate-500">
                  数据来自 GET /website/ 与 GET /website/:websiteId/pages，未做本地缓存
                </div>
              </div>
              <button
                type="button"
                onClick={() => void load()}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-surface-line px-2.5 text-[11px] text-slate-600 hover:bg-slate-50"
              >
                <RefreshCw className="h-3 w-3" /> 刷新
              </button>
            </div>

            {loading ? (
              <div className="flex items-center gap-2 py-10 text-[12px] text-slate-500">
                <Loader2 className="h-4 w-4 animate-spin" /> 正在读取…
              </div>
            ) : error ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-[12px] font-semibold text-amber-900">
                  <TriangleAlert className="h-4 w-4" /> 建站后端未响应
                </div>
                <p className="mt-1.5 text-[11px] leading-5 text-amber-800">
                  {error.code} · request_id={error.requestId}
                </p>
                <p className="mt-1 text-[11px] leading-5 text-amber-800">
                  这不代表你没有网站——是接口不可达，无法确认真实数据。可以先用本地演示会话查看编辑器完整交互，
                  但那里的保存与发布不会伪造成功。
                </p>
                <Link
                  href="/dashboard/website/editor/local-demo"
                  className="mt-3 inline-flex h-8 items-center gap-1 rounded-lg bg-amber-600 px-3 text-[11px] font-medium text-white"
                >
                  进入本地演示编辑器 <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            ) : (data?.length ?? 0) === 0 ? (
              <div className="rounded-xl border border-surface-line p-6 text-center">
                <p className="text-[12px] font-medium text-ink">账号下还没有网站</p>
                <p className="mt-1 text-[11px] text-slate-500">在编辑器里创建第一个网站后，页面会出现在这里。</p>
                <Link
                  href="/dashboard/website/editor/local-demo"
                  className="mt-3 inline-flex h-8 items-center gap-1 rounded-lg bg-brand-600 px-3 text-[11px] font-medium text-white"
                >
                  创建网站 <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
            ) : (
              <div className="space-y-4">
                {data?.map((row) => (
                  <div key={row.site.id} className="rounded-xl border border-surface-line">
                    <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
                      <div className="min-w-0">
                        <div className="truncate text-[12px] font-semibold text-ink">{row.site.name}</div>
                        <div className="font-mono text-[10px] text-slate-400">/w/{row.site.slug} · {row.site.status}</div>
                      </div>
                      <Badge tone="brand">{row.pages.length} 页</Badge>
                    </div>
                    {row.error ? (
                      <p className="px-4 py-3 text-[11px] text-red-600">
                        页面列表读取失败：{row.error.code} · request_id={row.error.requestId}
                      </p>
                    ) : (
                      <ul className="divide-y divide-surface-line">
                        {row.pages.map((page) => (
                          <li key={page.id} className="flex items-center gap-3 px-4 py-2.5">
                            <FileStack className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                {page.isHome ? <Home className="h-3 w-3 text-brand-600" /> : null}
                                <span className="truncate text-[12px] text-ink">{page.title}</span>
                              </div>
                              <div className="font-mono text-[10px] text-slate-400">/{page.slug}</div>
                            </div>
                            <Link
                              href={`/dashboard/website/editor/${page.id}`}
                              className="shrink-0 rounded-lg border border-surface-line px-2.5 py-1 text-[11px] text-slate-600 hover:bg-slate-50"
                            >
                              编辑
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardBody>
            <div className="text-[13px] font-semibold text-ink">能力状态</div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              逐项标注实现程度，未验证的不标已通过
            </div>
            <ul className="mt-3 space-y-2">
              {CAPABILITY_ROWS.map((row) => (
                <li key={row.item} className="rounded-lg border border-surface-line px-2.5 py-2">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[11px] font-medium leading-4 text-slate-700">{row.item}</span>
                    <span
                      className={
                        row.tone === "ok"
                          ? "shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-medium text-emerald-700"
                          : row.tone === "warn"
                            ? "shrink-0 rounded bg-amber-50 px-1.5 py-0.5 text-[9px] font-medium text-amber-700"
                            : "shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-medium text-slate-600"
                      }
                    >
                      {row.state}
                    </span>
                  </div>
                  <p className="mt-1 text-[10px] leading-4 text-slate-500">{row.note}</p>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
    </>
  );
}
