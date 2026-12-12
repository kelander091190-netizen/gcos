"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  Cloud,
  CloudOff,
  Download,
  Keyboard,
  Eye,
  History,
  Loader2,
  Monitor,
  MoreHorizontal,
  Redo2,
  Rocket,
  Save,
  Settings,
  Smartphone,
  Tablet,
  Undo2,
  AlertTriangle,
  X,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { qualityReport } from "@/lib/w3/quality";
import { TabOrderAudit } from "./TabOrderAudit";
import type { EditorSession } from "@/lib/w3/session";
import type { Device } from "@/lib/w3/types";
import type { ProductSource } from "@/lib/w3/useProducts";
import { DEVICE_LABEL } from "@/lib/w3/types";

const SAVE_META: Record<
  string,
  { label: string; tone: "neutral" | "ok" | "warn" | "err"; icon: typeof Check }
> = {
  clean: { label: "未修改", tone: "neutral", icon: Check },
  saved: { label: "已保存", tone: "ok", icon: Check },
  dirty: { label: "有未保存修改", tone: "warn", icon: Cloud },
  saving: { label: "保存中…", tone: "neutral", icon: Loader2 },
  failed: { label: "保存失败", tone: "err", icon: CloudOff },
  conflict: { label: "存在冲突", tone: "err", icon: AlertTriangle },
};

export function TopBar({
  session,
  products,
  imageUrl,
  onPreview,
  onOpenTab,
}: {
  session: EditorSession;
  products: ProductSource;
  imageUrl: (fileId: string) => string | null;
  onPreview: () => void;
  onOpenTab: (tab: "pages") => void;
}) {
  const { state, actions } = session;
  const page = state.pages.find((p) => p.id === state.activePageId);
  // 演示会话里没有「已保存」这回事：草稿从未写入后端
  const meta =
    state.source === "demo" && (state.saveState === "clean" || state.saveState === "saved")
      ? { label: "未保存到后端", tone: "warn" as const, icon: CloudOff }
      : SAVE_META[state.saveState] ?? SAVE_META.clean;
  const SaveIcon = meta.icon;
  const [pageMenu, setPageMenu] = React.useState(false);
  const [moreMenu, setMoreMenu] = React.useState(false);
  const [shortcuts, setShortcuts] = React.useState(false);
  React.useEffect(() => {
    if (!shortcuts) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setShortcuts(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [shortcuts]);
  const [publishOpen, setPublishOpen] = React.useState(false);
  const [publishNote, setPublishNote] = React.useState("");
  const [publishing, setPublishing] = React.useState(false);

  const downloadJson = () => {
    if (!page) return;
    const blob = new Blob([JSON.stringify({ page: { slug: page.slug, title: page.title }, blocks: page.blocks, themeTokens: state.theme }, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${page.slug || "home"}-blocks.json`;
    a.click();
    URL.revokeObjectURL(url);
    actions.select([]);
  };

  const canPublish = state.source === "live" && !state.dirty && Boolean(state.site);

  return (
    <div className="shrink-0 border-b border-surface-line bg-white">
      <div className="flex h-14 items-center gap-2 px-3">
        <Link
          href="/dashboard/website"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-ink"
          aria-label="返回建站中心"
          title="返回建站中心"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>

        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[13px] font-semibold text-ink">{state.site?.name ?? "未命名网站"}</span>
            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">
              {state.site?.slug ? `/w/${state.site.slug}` : "未发布"}
            </span>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => setPageMenu((v) => !v)}
              aria-expanded={pageMenu}
              className="flex items-center gap-1 text-[11px] text-slate-500 hover:text-ink"
            >
              {page?.title ?? "选择页面"}
              <ChevronDown className="h-3 w-3" />
            </button>
            {pageMenu ? (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setPageMenu(false)} />
                <div className="absolute left-0 top-6 z-50 w-52 rounded-xl border border-surface-line bg-white py-1 shadow-lg">
                  {state.pages.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        actions.goPage(p.id);
                        setPageMenu(false);
                      }}
                      className={cn(
                        "flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-slate-50",
                        p.id === state.activePageId ? "text-brand-700" : "text-slate-600"
                      )}
                    >
                      <span className="truncate">{p.title}</span>
                      <span className="shrink-0 font-mono text-[9px] text-slate-400">/{p.slug}</span>
                    </button>
                  ))}
                  <div className="my-1 border-t border-surface-line" />
                  <button
                    type="button"
                    onClick={() => {
                      onOpenTab("pages");
                      setPageMenu(false);
                    }}
                    className="w-full px-3 py-1.5 text-left text-[11px] text-slate-600 hover:bg-slate-50"
                  >
                    管理所有页面…
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>

        <div className="mx-2 h-6 w-px bg-surface-line" />

        <div className="flex items-center gap-0.5">
          <button
            type="button"
            onClick={actions.undo}
            disabled={state.history.past.length === 0}
            title={`撤销（${state.history.past.length}）⌘Z`}
            aria-label="撤销"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-ink disabled:opacity-30"
          >
            <Undo2 className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={actions.redo}
            disabled={state.history.future.length === 0}
            title={`重做（${state.history.future.length}）⇧⌘Z`}
            aria-label="重做"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-ink disabled:opacity-30"
          >
            <Redo2 className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="mx-1 h-6 w-px bg-surface-line" />

        <div className="flex items-center gap-0.5 rounded-lg bg-slate-100/80 p-0.5">
          {(
            [
              { key: "desktop", icon: Monitor },
              { key: "tablet", icon: Tablet },
              { key: "mobile", icon: Smartphone },
            ] as Array<{ key: Device; icon: typeof Monitor }>
          ).map((entry) => {
            const Icon = entry.icon;
            return (
              <button
                key={entry.key}
                type="button"
                onClick={() => actions.setDevice(entry.key)}
                aria-pressed={state.device === entry.key}
                title={`${DEVICE_LABEL[entry.key]}预览（只影响画布宽度）`}
                className={cn(
                  "flex h-6 items-center gap-1 rounded-md px-2 text-[10px] transition-colors",
                  state.device === entry.key ? "bg-white text-ink shadow-sm" : "text-slate-500 hover:text-ink"
                )}
              >
                <Icon className="h-3 w-3" />
                {DEVICE_LABEL[entry.key]}
              </button>
            );
          })}
        </div>

        <div className="ml-auto flex items-center gap-1.5">
          <span
            className={cn(
              "flex h-7 items-center gap-1 rounded-full px-2.5 text-[10px] font-medium",
              meta.tone === "ok" && "bg-emerald-50 text-emerald-700",
              meta.tone === "warn" && "bg-amber-50 text-amber-700",
              meta.tone === "err" && "bg-red-50 text-red-700",
              meta.tone === "neutral" && "bg-slate-100 text-slate-600"
            )}
            title={
              state.saveError
                ? `${state.saveError.code} · request_id=${state.saveError.requestId}`
                : state.lastAutoSavedAt
                  ? `最近自动保存 ${state.lastAutoSavedAt}；保存状态来自服务端返回`
                  : "保存状态来自服务端返回"
            }
          >
            <SaveIcon className={cn("h-3 w-3", state.saveState === "saving" && "animate-spin")} />
            {meta.label}
          </span>

          <button
            type="button"
            onClick={onPreview}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[11px] font-medium text-slate-600 hover:bg-slate-50"
          >
            <Eye className="h-3.5 w-3.5" />
            预览
          </button>

          <button
            type="button"
            onClick={() => void actions.save()}
            disabled={state.saveState === "saving" || !state.dirty}
            title={state.source === "demo" ? "本地演示会话不会写入后端" : "保存草稿（⌘S）"}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-surface-line px-3 text-[11px] font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            {state.saveState === "saving" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            保存
          </button>

          <button
            type="button"
            onClick={() => actions.setAutoSave(!state.autoSave)}
            disabled={state.source !== "live"}
            aria-pressed={state.autoSave}
            title={
              state.source === "live"
                ? state.autoSave
                  ? "停止自动保存（仅影响当前编辑会话）"
                  : "开启自动保存（停止编辑 1.8 秒后写入后端）"
                : "本地演示会话不会自动保存到后端"
            }
            className={cn(
              "flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium disabled:opacity-40",
              state.autoSave && state.source === "live"
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : "border-surface-line text-slate-600 hover:bg-slate-50",
            )}
          >
            <Cloud className="h-3.5 w-3.5" />
            自动{state.autoSave ? "开" : "关"}
          </button>

          <button
            type="button"
            onClick={() => setPublishOpen(true)}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-[11px] font-medium text-white hover:bg-brand-700"
          >
            <Rocket className="h-3.5 w-3.5" />
            发布
          </button>

          <div className="relative">
            <button
              type="button"
              onClick={() => setMoreMenu((v) => !v)}
              aria-label="更多操作"
              aria-expanded={moreMenu}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
            {moreMenu ? (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setMoreMenu(false)} />
                <div className="absolute right-0 top-9 z-50 w-48 rounded-xl border border-surface-line bg-white py-1 shadow-lg">
                  <MenuItem icon={Settings} onClick={() => { setMoreMenu(false); onOpenTab("pages"); }}>
                    页面管理
                  </MenuItem>
                  <MenuItem icon={Rocket} onClick={() => { setMoreMenu(false); window.location.href = `/dashboard/website/editor/${state.activePageId}/publish`; }}>
                    版本与发布
                  </MenuItem>
                  <MenuItem icon={History} onClick={() => { setMoreMenu(false); window.location.href = `/dashboard/website/editor/${state.activePageId}/versions`; }}>
                    历史版本中心
                  </MenuItem>
                  <MenuItem icon={Download} onClick={() => { downloadJson(); setMoreMenu(false); }}>
                    下载页面 JSON
                  </MenuItem>
                  <MenuItem icon={CloudOff} onClick={() => { void actions.reload(); setMoreMenu(false); }}>
                    重新载入服务端草稿
                  </MenuItem>
                  <MenuItem icon={Keyboard} onClick={() => { setShortcuts(true); setMoreMenu(false); }}>
                    快捷键说明
                  </MenuItem>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </div>

      {shortcuts ? (
        <div className="fixed inset-0 z-[90] flex items-center justify-center bg-slate-900/45 p-6" role="dialog" aria-label="快捷键说明">
          <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-surface-line px-4 py-3">
              <div className="text-[13px] font-semibold text-ink">快捷键</div>
              <button type="button" aria-label="关闭" onClick={() => setShortcuts(false)} className="text-slate-400 hover:text-ink">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="grid max-h-[60vh] grid-cols-1 gap-x-6 gap-y-1 overflow-y-auto px-4 py-3 sm:grid-cols-2">
              {[
                ["⌘/Ctrl + S", "保存草稿（真实调用后端）"],
                ["⌘/Ctrl + Z", "撤销"],
                ["⌘/Ctrl + ⇧ + Z", "重做"],
                ["⌘/Ctrl + Y", "重做（Windows 习惯）"],
                ["⌘/Ctrl + C", "复制选中组件"],
                ["⌘/Ctrl + V", "粘贴到页面末尾"],
                ["⌘/Ctrl + D", "复制一份选中组件"],
                ["⌘/Ctrl + G", "编组为容器"],
                ["⌘/Ctrl + ⇧ + G", "解组"],
                ["Delete / Backspace", "删除选中（多选一次删除）"],
                ["Alt + ↑ / ↓", "在同级内上移 / 下移选中组件"],
                ["Esc", "关闭预览 / 取消选中"],
                ["Shift + 点击", "连续范围选择（从上一个锚点到目标，含中间可见区块）"],
                ["⌘/Ctrl + 点击", "加减选（保留当前锚点）"],
                ["双击文本组件", "在画布上就地改文案"],
              ].map(([key, label]) => (
                <div key={key} className="flex items-baseline justify-between gap-2 border-b border-dashed border-slate-100 py-1">
                  <span className="font-mono text-[10px] text-slate-500">{key}</span>
                  <span className="text-[11px] text-slate-700">{label}</span>
                </div>
              ))}
            </div>
            <p className="px-4 pb-3 text-[10px] leading-4 text-slate-400">
              自由定位 = 在结构树内自由拖拽 / 键盘 Alt+↑/↓ 同级移动；当前 Block Schema 没有 absolute / left / top 字段，因此不支持 CSS 绝对定位，也不会伪造这些字段。
              拖拽时的左/右/居中参考线由真实容器内容区实测得出（data-guide-* 可核验），缩放与拖拽落点沿用同一坐标换算，不改动区块样式。
            </p>
          </div>
        </div>
      ) : null}

      {state.source === "demo" ? (
        <div className="flex items-center gap-2 border-t border-amber-200 bg-amber-50 px-3 py-1.5">
          <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[9px] font-semibold text-amber-900">演示会话</span>
          <span className="text-[10px] leading-4 text-amber-800">
            未连接建站后端（GET /website/ 失败），当前页面结构与商品均为本地演示数据。
            编辑、拖拽、撤销、预览可用；<b>保存与发布不会伪造成功</b>。启动 GCOS API 后点「重新载入」即可切到真实数据。
          </span>
        </div>
      ) : null}

      {state.saveError ? (
        <div className="flex items-center gap-2 border-t border-red-200 bg-red-50 px-3 py-1.5">
          <AlertTriangle className="h-3 w-3 shrink-0 text-red-600" />
          <span className="text-[10px] leading-4 text-red-700">
            保存失败：{state.saveError.code} · {state.saveError.message} · request_id={state.saveError.requestId}
            {state.saveError.retryable ? "（可重试）" : ""}
          </span>
          {state.saveState === "conflict" ? (
            <>
              <button
                type="button"
                onClick={() => void actions.reloadServerDraft()}
                title="尝试重新加载；若本地有未保存修改会先阻止并要求确认"
                className="rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
              >
                重新加载
              </button>
              <button
                type="button"
                onClick={() => void actions.reloadServerDraft(undefined, true)}
                title="明确放弃本地未保存修改，用服务端版本覆盖（不可撤销）"
                className="ml-auto rounded border border-red-500 bg-red-50 px-2 py-0.5 text-[10px] font-medium text-red-800"
              >
                放弃本地修改并重载
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => void actions.save()}
              className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
            >
              重试
            </button>
          )}
        </div>
      ) : null}

      {publishOpen ? (
        <PublishDialog
          session={session}
          products={products}
          imageUrl={imageUrl}
          note={publishNote}
          setNote={setPublishNote}
          busy={publishing}
          canPublish={canPublish}
          onClose={() => setPublishOpen(false)}
          onConfirm={async () => {
            setPublishing(true);
            const res = await actions.publish(publishNote.trim() || undefined);
            setPublishing(false);
            if (res.ok) setPublishOpen(false);
          }}
        />
      ) : null}
    </div>
  );
}

function MenuItem({
  icon: Icon,
  children,
  onClick,
}: {
  icon: typeof Settings;
  children: React.ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] text-slate-600 hover:bg-slate-50"
    >
      <Icon className="h-3.5 w-3.5 text-slate-400" />
      {children}
    </button>
  );
}

/** 发布前检查：把真实阻断原因列清楚，而不是点了没反应。 */
function PublishDialog({
  session,
  products,
  imageUrl,
  note,
  setNote,
  busy,
  canPublish,
  onClose,
  onConfirm,
}: {
  session: EditorSession;
  products: ProductSource;
  imageUrl: (fileId: string) => string | null;
  note: string;
  setNote: (v: string) => void;
  busy: boolean;
  canPublish: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const { state } = session;
  const page = state.pages.find((p) => p.id === state.activePageId);
  const errors = session.issues.filter((i) => i.level === "error");
  const quality = React.useMemo(() => qualityReport(page?.blocks ?? []), [page?.blocks]);

  const checks: Array<{ ok: boolean; label: string; detail: string }> = [
    {
      ok: state.source === "live",
      label: "已连接建站后端",
      detail: state.source === "live" ? "可以调用 POST /website/:id/publish" : "当前是本地演示会话，发布会调用真实接口并失败，因此不提交",
    },
    {
      ok: !state.dirty,
      label: "草稿已保存",
      detail: state.dirty ? "还有未保存修改，发布只包含已保存内容" : state.savedAt ? `最近保存 ${state.savedAt}` : "无未保存修改",
    },
    {
      ok: errors.length === 0,
      label: "内容校验通过",
      detail: errors.length === 0 ? "所有区块字段符合 registry 规则" : `${errors.length} 处错误，例如：${errors[0]?.message ?? ""}`,
    },
    {
      ok: (page?.blocks.length ?? 0) > 0,
      label: "页面有内容",
      detail: `${page?.blocks.length ?? 0} 个区块`,
    },
  ];

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white shadow-2xl">
        <div className="border-b border-surface-line px-5 py-3.5">
          <div className="text-[14px] font-semibold text-ink">发布网站</div>
          <div className="mt-0.5 text-[11px] text-slate-500">
            发布会基于当前已保存的草稿生成不可变版本；再次编辑不会修改已发布内容。
          </div>
        </div>
        <div className="space-y-2 px-5 py-4">
          {checks.map((check) => (
            <div key={check.label} className="flex items-start gap-2">
              <span
                className={cn(
                  "mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px]",
                  check.ok ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                )}
              >
                {check.ok ? "✓" : "!"}
              </span>
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-slate-700">{check.label}</div>
                <div className="text-[10px] leading-4 text-slate-500">{check.detail}</div>
              </div>
            </div>
          ))}
          {quality.length > 0 ? (
            <div className="rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-slate-700">质量建议（不阻断发布）</span>
                <span className="text-[9px] text-slate-400">本地静态检查，不含后端校验</span>
              </div>
              <ul className="mt-1 space-y-1">
                {quality.map((item) => (
                  <li key={item.message} className="flex items-start gap-1.5">
                    <span
                      className={cn(
                        "mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full",
                        item.level === "warn" ? "bg-amber-500" : "bg-slate-300"
                      )}
                    />
                    <span className="text-[10px] leading-4 text-slate-600">
                      {item.message}
                      {item.detail ? <span className="text-slate-400"> · {item.detail}</span> : null}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          <TabOrderAudit
            blocks={page?.blocks ?? []}
            device={state.device}
            theme={state.theme}
            products={products}
            imageUrl={imageUrl}
          />

          <div className="pt-1">
            <label className="mb-1 block text-[11px] text-slate-600">版本说明（可选，note）</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="例如：首页改版，新增商品网格"
              className="h-8 w-full rounded-lg border border-slate-200 px-2.5 text-[12px] outline-none focus:border-brand-400"
            />
          </div>
        </div>
        <div className="flex items-center justify-end gap-2 border-t border-surface-line px-5 py-3">
          <button type="button" onClick={onClose} className="h-8 rounded-lg border border-surface-line px-3 text-[11px] text-slate-600">
            取消
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={!canPublish || busy}
            title={canPublish ? "" : "发布前检查未全部通过"}
            className="flex h-8 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-[11px] font-medium text-white disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Rocket className="h-3.5 w-3.5" />}
            确认发布
          </button>
        </div>
      </div>
    </div>
  );
}
