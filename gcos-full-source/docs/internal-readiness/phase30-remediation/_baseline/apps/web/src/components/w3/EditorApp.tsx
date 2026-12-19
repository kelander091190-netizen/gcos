"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, Loader2, PanelRightClose, PanelRightOpen, RefreshCw, X } from "lucide-react";

import * as api from "@/lib/w3/api";
import { DEMO_FILE_MAP } from "@/lib/w3/demo";
import { serializeDoc, useEditorSession, type EditorSession } from "@/lib/w3/session";
import type { ProductSource } from "@/lib/w3/useProducts";
import { useProductSource } from "@/lib/w3/useProducts";
import { flatten } from "@/lib/w3/tree";
import { Canvas, type DragPayload } from "./Canvas";
import { PreviewOverlay, StatusBar, Toasts } from "./Chrome";
import { Inspector } from "./Inspector";
import { LeftPanel } from "./LeftPanels";
import { TopBar } from "./TopBar";

export function EditorApp({ pageIdFromRoute }: { pageIdFromRoute?: string }) {
  const session = useEditorSession(pageIdFromRoute);
  const { state, actions } = session;
  const products = useProductSource(state.source === "demo");

  const [drag, setDrag] = React.useState<DragPayload>(null);
  const [preview, setPreview] = React.useState(false);
  const [mediaTarget, setMediaTarget] = React.useState<{ blockId: string; key: string; multiple: boolean } | null>(null);
  const [inspectorOpen, setInspectorOpen] = React.useState(true);
  // 只有窄屏才挂载属性抽屉：否则同一个 Inspector 会渲染两份（DOM 与监听都翻倍）
  const [wide, setWide] = React.useState(true);
  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1280px)");
    const sync = () => setWide(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  const [mediaIndex, setMediaIndex] = React.useState<Record<string, string>>({});

  /* 素材索引：优先真实 /files/，失败时用演示素材映射（只在演示会话） */
  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const res = await api.listFiles();
      if (!alive) return;
      if (res.ok && res.data.length > 0) {
        const map: Record<string, string> = {};
        for (const file of res.data) if (file.url) map[file.id] = file.url;
        setMediaIndex(map);
      } else {
        setMediaIndex(state.source === "demo" ? DEMO_FILE_MAP : {});
      }
    })();
    return () => {
      alive = false;
    };
  }, [state.source]);

  // 真实会话绝不回退到演示素材映射；素材索引里没有就是不可用。
  const imageUrl = React.useCallback(
    (fileId: string) =>
      fileId
        ? mediaIndex[fileId] ?? (state.source === "demo" ? DEMO_FILE_MAP[fileId] ?? null : null)
        : null,
    [mediaIndex, state.source]
  );

  const page = state.pages.find((p) => p.id === state.activePageId);
  const blockCount = page ? flatten(page.blocks).length : 0;

  /* 键盘快捷键 */
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const mod = e.metaKey || e.ctrlKey;

      if (mod && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void actions.save();
        return;
      }
      if (typing) return;

      // 自由定位只发生在结构树内：Alt+↑/↓ 同级移动与属性面板上移/下移走同一 moveBlock 契约。
      // Block Schema 没有 absolute/left/top 字段，因此这里不伪造 CSS 绝对定位；拖拽参考线见 Canvas 的 data-guide-*。
      if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown") && state.selection.length === 1) {
        const id = state.selection[0];
        const all = flatten(page?.blocks ?? []);
        const hit = all.find((f) => f.id === id);
        const siblings = hit ? all.filter((f) => f.parentId === hit.parentId) : [];
        if (hit) {
          const targetIndex = hit.index + (e.key === "ArrowUp" ? -1 : 1);
          if (targetIndex >= 0 && targetIndex < siblings.length) {
            e.preventDefault();
            actions.moveBlock(id, {
              parentId: hit.parentId,
              index: targetIndex + (e.key === "ArrowUp" ? 0 : 1),
            });
          }
        }
        return;
      }

      if (mod && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) actions.redo();
        else actions.undo();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && state.selection.length > 0) {
        e.preventDefault();
        // 多选一次删除 = 一条历史记录，撤销能整批恢复
        actions.removeBlocks(state.selection);
        return;
      }
      if (mod && e.key.toLowerCase() === "c") {
        e.preventDefault();
        actions.copySelection();
        return;
      }
      if (mod && e.key.toLowerCase() === "v") {
        e.preventDefault();
        actions.paste();
        return;
      }
      if (mod && e.key.toLowerCase() === "d") {
        e.preventDefault();
        if (state.selection[0]) actions.duplicateBlock(state.selection[0]);
        return;
      }
      if (mod && e.key.toLowerCase() === "y") {
        e.preventDefault();
        actions.redo();
        return;
      }
      if (mod && e.key.toLowerCase() === "g") {
        e.preventDefault();
        if (e.shiftKey) {
          if (state.selection[0]) actions.ungroup(state.selection[0]);
        } else {
          actions.groupSelection();
        }
        return;
      }
      if (e.key === "Escape") {
        if (preview) setPreview(false);
        else actions.select([]);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [actions, state.selection, preview, page]);

  /* 离开前提醒：未保存的编辑不应静默丢失 */
  React.useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!state.dirty || state.source === "demo") return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, [state.dirty, state.source]);

  /* 自动保存：只对真实后端会话生效；同一内容失败后不无限重试，下一次编辑才重新尝试 */
  const autoSaveAttempted = React.useRef("");
  React.useEffect(() => {
    if (!state.autoSave || state.source !== "live" || !state.dirty) return;
    if (state.saveState === "saving" || state.pending !== null) return;
    const key = serializeDoc(state.pages, state.theme);
    if (autoSaveAttempted.current === key) return;
    const timer = window.setTimeout(() => {
      autoSaveAttempted.current = key;
      void actions.save("auto");
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [
    actions,
    state.autoSave,
    state.source,
    state.dirty,
    state.saveState,
    state.pending,
    state.pages,
    state.theme,
  ]);

  if (state.status === "loading") return <EditorLoading />;
  if (state.status === "error") return <EditorErrorState session={session} />;
  if (state.status === "empty" || !state.site) return <EditorEmpty session={session} />;

  return (
    <div className="relative flex h-full min-h-0 flex-col bg-white">
      <TopBar
        session={session}
        products={products}
        imageUrl={imageUrl}
        onPreview={() => setPreview(true)}
        onOpenTab={(tab) => actions.setTab(tab)}
      />

      <div className="flex min-h-0 flex-1">
        <LeftPanel
          tab={state.leftTab}
          onTabChange={actions.setTab}
          session={session}
          products={products}
          setDrag={setDrag}
          mediaTarget={mediaTarget}
          clearMediaTarget={() => setMediaTarget(null)}
        />

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
            <Canvas session={session} products={products} drag={drag} setDrag={setDrag} imageUrl={imageUrl} />
            <button
              type="button"
              onClick={() => setInspectorOpen((v) => !v)}
              className="absolute right-3 top-3 z-30 flex h-8 items-center gap-1.5 rounded-lg border border-surface-line bg-white px-2.5 text-[10px] text-slate-600 shadow-sm xl:hidden"
            >
              {inspectorOpen ? <PanelRightClose className="h-3.5 w-3.5" /> : <PanelRightOpen className="h-3.5 w-3.5" />}
              属性
            </button>
          </div>
          <StatusBar session={session} blockCount={blockCount} productStatus={products.status} />
        </div>

        <aside className="hidden w-[300px] shrink-0 overflow-hidden border-l border-surface-line bg-white xl:flex">
          <Inspector
            session={session}
            products={products}
            onRequestMedia={(blockId, key, multiple) => {
              setMediaTarget({ blockId, key, multiple });
              actions.setTab("media");
            }}
          />
        </aside>
      </div>

      {/* 平板/小屏：属性抽屉 */}
      {!wide && inspectorOpen ? (
        <div className="fixed inset-y-0 right-0 z-[55] flex w-[300px] flex-col border-l border-surface-line bg-white shadow-2xl">
          <button
            type="button"
            onClick={() => setInspectorOpen(false)}
            aria-label="收起属性面板"
            className="absolute -left-9 top-3 flex h-8 w-8 items-center justify-center rounded-l-lg border border-r-0 border-surface-line bg-white text-slate-500"
          >
            <X className="h-3.5 w-3.5" />
          </button>
          <Inspector
            session={session}
            products={products}
            onRequestMedia={(blockId, key, multiple) => {
              setMediaTarget({ blockId, key, multiple });
              actions.setTab("media");
            }}
          />
        </div>
      ) : null}

      <Toasts session={session} />
      {preview ? (
        <PreviewOverlay session={session} products={products} imageUrl={imageUrl} onClose={() => setPreview(false)} />
      ) : null}
    </div>
  );
}

/* -------------------------------- 状态页 -------------------------------- */

function EditorLoading() {
  return (
    <div className="flex h-full items-center justify-center bg-[#f6f7fb]">
      <div className="flex flex-col items-center gap-3">
        <Loader2 className="h-5 w-5 animate-spin text-brand-600" />
        <div className="text-[12px] text-slate-500">正在读取网站与页面草稿…</div>
        <div className="text-[10px] text-slate-400">GET /website/ → GET /website/:id/pages → GET /website/pages/:pageId</div>
      </div>
    </div>
  );
}

function EditorErrorState({ session }: { session: EditorSession }) {
  const error = session.state.loadError;
  return (
    <div className="flex h-full items-center justify-center bg-[#f6f7fb] p-6">
      <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-50 text-up">
            <AlertTriangle className="h-4 w-4" />
          </span>
          <div className="text-[14px] font-semibold text-ink">无法加载建站数据</div>
        </div>
        <p className="mt-3 text-[12px] leading-6 text-slate-600">
          服务端返回 <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">{error?.code ?? "UNKNOWN"}</code>
          ，request_id 为{" "}
          <code className="rounded bg-slate-100 px-1 font-mono text-[11px]">{error?.requestId ?? "client"}</code>。
        </p>
        <p className="mt-1.5 text-[11px] leading-5 text-slate-500">{error?.message}</p>
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-[11px] leading-5 text-amber-800">
          这里不会用本地假数据顶替：无法确认页面真实内容时，宁可报错也不显示一份"看起来正常"的草稿。
        </p>
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => void session.actions.reload()}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-brand-600 px-3 text-[12px] font-medium text-white"
          >
            <RefreshCw className="h-3.5 w-3.5" /> 重新加载
          </button>
          <Link
            href="/dashboard/website"
            className="flex h-9 items-center rounded-lg border border-surface-line px-3 text-[12px] text-slate-600"
          >
            返回建站中心
          </Link>
        </div>
      </div>
    </div>
  );
}

function EditorEmpty({ session }: { session: EditorSession }) {
  const [name, setName] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async () => {
    if (!name.trim() || !slug.trim()) return;
    setBusy(true);
    setError(null);
    const res = await api.createSite({ name: name.trim(), slug: slug.trim(), pageTitle: "首页", pageSlug: "" });
    setBusy(false);
    if (!res.ok) {
      setError(`${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    await session.actions.reload();
  };

  return (
    <div className="flex h-full items-center justify-center bg-[#f6f7fb] p-6">
      <div className="w-full max-w-md rounded-2xl border border-surface-line bg-white p-6">
        <div className="text-[15px] font-semibold text-ink">你还没有网站</div>
        <p className="mt-1.5 text-[12px] leading-6 text-slate-500">
          GET /website/ 返回了空列表。创建一个网站后，就可以选择模板或从空白开始搭建。
          不会自动为你创建，避免在账号里凭空生成数据。
        </p>
        <div className="mt-4 space-y-2.5">
          <div>
            <label className="mb-1 block text-[11px] text-slate-600">网站名称</label>
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如 Studio Koto"
              className="h-9 w-full rounded-lg border border-slate-200 px-2.5 text-[12px] outline-none focus:border-brand-400"
            />
          </div>
          <div>
            <label className="mb-1 block text-[11px] text-slate-600">路径（slug）</label>
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-slate-400">/w/</span>
              <input
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
                placeholder="studio-koto"
                className="h-9 min-w-0 flex-1 rounded-lg border border-slate-200 px-2.5 font-mono text-[12px] outline-none focus:border-brand-400"
              />
            </div>
          </div>
        </div>
        {error ? (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-[11px] leading-5 text-red-700">创建失败：{error}</p>
        ) : null}
        <button
          type="button"
          onClick={() => void submit()}
          disabled={busy || !name.trim() || !slug.trim()}
          className="mt-4 flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-brand-600 text-[12px] font-medium text-white disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
          创建网站并开始搭建
        </button>
      </div>
    </div>
  );
}

export type { ProductSource };
