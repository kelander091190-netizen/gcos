"use client";

import * as React from "react";
import {
  Boxes,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  FileStack,
  Home,
  ImagePlus,
  Layers,
  LayoutTemplate,
  Loader2,
  Palette,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import { CATEGORY_META, CATEGORY_ORDER, COMMERCE_GROUPS, displayOf } from "@/lib/w3/display";
import { BLOCK_SCHEMAS, CONTAINER_TYPES, SCHEMA_BY_TYPE, THEME_TOKEN_KEYS, type BlockCategory, type ThemeTokens } from "@/lib/w3/registry";
import type { EditorSession } from "@/lib/w3/session";
import type { DragPayload } from "./Canvas";
import { flatten } from "@/lib/w3/tree";
import type { BlockNode, LeftTab } from "@/lib/w3/types";
import { DEMO_FILES } from "@/lib/w3/demo";
import * as api from "@/lib/w3/api";
import { preflightTemplate } from "@/lib/w3/template-view";
import type { ProductSource } from "@/lib/w3/useProducts";
import { BLOCK_MIME, MOVE_MIME, PRESET_MIME } from "./Canvas";
import { presetsByGroup } from "@/lib/w3/presets";
import { cn } from "@/lib/utils";

interface PanelProps {
  session: EditorSession;
  products: ProductSource;
  setDrag: (p: DragPayload) => void;
  mediaTarget: { blockId: string; key: string; multiple: boolean } | null;
  clearMediaTarget: () => void;
}

export function LeftPanel({
  tab,
  session,
  products,
  setDrag,
  mediaTarget,
  clearMediaTarget,
  onTabChange,
}: PanelProps & { tab: LeftTab; onTabChange: (tab: LeftTab) => void }) {
  return (
    <div className="flex h-full min-h-0">
      <nav className="flex w-[52px] shrink-0 flex-col items-center gap-1 border-r border-surface-line bg-white py-2">
        {(
          [
            { key: "pages", label: "页面", icon: FileStack },
            { key: "components", label: "组件", icon: Boxes },
            { key: "layers", label: "图层", icon: Layers },
            { key: "templates", label: "模板", icon: LayoutTemplate },
            { key: "media", label: "素材", icon: ImagePlus },
            { key: "design", label: "设计", icon: Palette },
          ] as Array<{ key: LeftTab; label: string; icon: typeof Boxes }>
        ).map((entry) => {
          const Icon = entry.icon;
          const active = tab === entry.key;
          return (
            <button
              key={entry.key}
              type="button"
              data-w3-left-tab={entry.key}
              onClick={() => onTabChange(entry.key)}
              aria-pressed={active}
              className={cn(
                "flex h-11 w-11 flex-col items-center justify-center gap-0.5 rounded-lg text-[9px] transition-colors",
                active ? "bg-brand-50 text-brand-700" : "text-slate-500 hover:bg-slate-50 hover:text-ink"
              )}
            >
              <Icon className="h-4 w-4" />
              {entry.label}
            </button>
          );
        })}
      </nav>

      <div className="flex min-h-0 w-[248px] flex-col bg-white">
        {tab === "pages" ? <PagesPanel session={session} /> : null}
        {tab === "components" ? <ComponentsPanel session={session} setDrag={setDrag} /> : null}
        {tab === "layers" ? <LayersPanel session={session} /> : null}
        {tab === "templates" ? <TemplatesPanel session={session} /> : null}
        {tab === "media" ? (
          <MediaPanel session={session} mediaTarget={mediaTarget} clearMediaTarget={clearMediaTarget} />
        ) : null}
        {tab === "design" ? <DesignPanel session={session} /> : null}
        {tab !== "media" && tab !== "design" ? <div className="mt-auto border-t border-surface-line px-3 py-2 text-[10px] leading-4 text-slate-400">
          {products.status === "live"
            ? "商品数据：已连接"
            : products.status === "demo"
              ? "商品数据：演示"
              : products.status === "loading"
                ? "商品数据：加载中"
                : "商品数据：不可用"}
        </div> : null}
      </div>
    </div>
  );
}

function PanelHead({ title, desc, action }: { title: string; desc?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-2 border-b border-surface-line px-3 py-3">
      <div className="min-w-0">
        <div className="text-[12px] font-semibold text-ink">{title}</div>
        {desc ? <div className="mt-0.5 text-[10px] leading-4 text-slate-400">{desc}</div> : null}
      </div>
      {action}
    </div>
  );
}

/* -------------------------------- 页面 -------------------------------- */

function PagesPanel({ session }: { session: EditorSession }) {
  const { state, actions } = session;
  const [creating, setCreating] = React.useState(false);
  const [title, setTitle] = React.useState("");
  const [slug, setSlug] = React.useState("");
  const [editing, setEditing] = React.useState<{ id: string; title: string; slug: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  const submit = async () => {
    if (!title.trim() || !slug.trim()) return;
    setBusy("create");
    await actions.addPage({ title: title.trim(), slug: slug.trim().replace(/^\/+/, "") });
    setBusy(null);
    setTitle("");
    setSlug("");
    setCreating(false);
  };

  const saveEdit = async () => {
    if (!editing) return;
    const nextSlug = editing.slug.trim().replace(/^\/+/, "");
    setBusy(editing.id);
    await actions.renamePage(editing.id, {
      title: editing.title.trim() || undefined,
      slug: nextSlug || undefined,
    });
    setBusy(null);
    setEditing(null);
  };

  const statusLabel = (status: string) =>
    status === "published" ? { text: "已发布", cls: "bg-emerald-50 text-emerald-700" } : status === "draft" ? { text: "草稿", cls: "bg-slate-100 text-slate-500" } : { text: "状态未知", cls: "bg-slate-100 text-slate-400" };

  return (
    <>
      <PanelHead
        title="页面"
        desc={`${state.pages.length} 个页面 · 点击切换`}
        action={
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            aria-label="新建页面"
            className="flex h-6 w-6 items-center justify-center rounded-md border border-surface-line text-slate-500 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {creating ? (
          <div className="mb-2 rounded-lg border border-brand-200 bg-brand-50/40 p-2">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="页面名称"
              className="mb-1 h-7 w-full rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-brand-400"
            />
            <input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              placeholder="路径，如 about"
              className="mb-1 h-7 w-full rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-brand-400"
            />
            <div className="flex gap-1">
              <button
                type="button"
                onClick={() => void submit()}
                disabled={!title.trim() || !slug.trim() || busy === "create"}
                className="h-7 flex-1 rounded-md bg-brand-600 text-[11px] font-medium text-white disabled:opacity-40"
              >
                {busy === "create" ? "创建中…" : "创建"}
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="h-7 flex-1 rounded-md border border-slate-200 text-[11px] text-slate-600"
              >
                取消
              </button>
            </div>
            <p className="mt-1 text-[9px] leading-3 text-slate-400">
              服务端规则为准：路径冲突会返回 SLUG_CONFLICT，不会自动改名。
            </p>
          </div>
        ) : null}

        <ul className="space-y-1">
          {state.pages.map((page, index) => {
            const active = page.id === state.activePageId;
            const status = statusLabel(page.status);
            return (
              <li key={page.id}>
                <div
                  className={cn(
                    "group rounded-lg border px-2 py-1.5 transition-colors",
                    active ? "border-brand-300 bg-brand-50/60" : "border-transparent hover:border-slate-200 hover:bg-slate-50"
                  )}
                >
                  <div className="flex items-center gap-1.5">
                    <button type="button" onClick={() => actions.goPage(page.id)} className="min-w-0 flex-1 text-left">
                      <div className="flex items-center gap-1">
                        {page.isHome ? <Home className="h-3 w-3 shrink-0 text-brand-600" /> : null}
                        <span className={cn("truncate text-[11px]", active ? "font-semibold text-ink" : "text-slate-700")}>
                          {page.title}
                        </span>
                        {page.isHome ? (
                          <span className="shrink-0 rounded bg-brand-100 px-1 text-[8px] text-brand-700">首页</span>
                        ) : null}
                        <span className={cn("shrink-0 rounded px-1 text-[8px]", status.cls)}>{status.text}</span>
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[9px] text-slate-400">
                        /{page.slug || ""} · {page.blocks.length} 块
                      </div>
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <button
                        type="button"
                        aria-label={`编辑「${page.title}」的名称与路径`}
                        title="编辑名称与路径"
                        onClick={() => setEditing({ id: page.id, title: page.title, slug: page.slug })}
                        className="text-slate-400 hover:text-ink"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`复制页面「${page.title}」`}
                        title="复制页面"
                        disabled={busy === page.id}
                        onClick={async () => {
                          setBusy(page.id);
                          await actions.duplicatePage(page.id);
                          setBusy(null);
                        }}
                        className="text-slate-400 hover:text-ink disabled:opacity-30"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`将「${page.title}」设为首页`}
                        title="设为首页"
                        disabled={page.isHome}
                        onClick={() => void actions.setHome(page.id)}
                        className="text-slate-400 hover:text-ink disabled:opacity-30"
                      >
                        <Home className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`上移「${page.title}」`}
                        title="上移"
                        disabled={index === 0}
                        onClick={() => void actions.movePage(page.id, -1)}
                        className="text-slate-400 hover:text-ink disabled:opacity-30"
                      >
                        <ChevronUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`下移「${page.title}」`}
                        title="下移"
                        disabled={index === state.pages.length - 1}
                        onClick={() => void actions.movePage(page.id, 1)}
                        className="text-slate-400 hover:text-ink disabled:opacity-30"
                      >
                        <ChevronDown className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label={`删除页面「${page.title}」`}
                        title="删除页面"
                        disabled={state.pages.length <= 1}
                        onClick={() => setConfirmDelete(page.id)}
                        className="text-slate-400 hover:text-up disabled:opacity-30"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  {editing?.id === page.id ? (
                    <div className="mt-1.5 space-y-1 rounded border border-brand-200 bg-white p-1.5">
                      <label className="block text-[9px] text-slate-500">
                        页面名称
                        <input
                          value={editing.title}
                          onChange={(e) => setEditing({ ...editing, title: e.target.value })}
                          className="mt-0.5 h-6 w-full rounded border border-slate-200 px-1.5 text-[10px] outline-none focus:border-brand-400"
                        />
                      </label>
                      <label className="block text-[9px] text-slate-500">
                        访问路径
                        <input
                          value={editing.slug}
                          onChange={(e) => setEditing({ ...editing, slug: e.target.value })}
                          className="mt-0.5 h-6 w-full rounded border border-slate-200 px-1.5 font-mono text-[10px] outline-none focus:border-brand-400"
                        />
                      </label>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => void saveEdit()}
                          disabled={busy === page.id}
                          className="h-6 flex-1 rounded bg-brand-600 text-[10px] text-white disabled:opacity-50"
                        >
                          {busy === page.id ? "保存中…" : "保存"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditing(null)}
                          className="h-6 flex-1 rounded border border-slate-200 text-[10px] text-slate-600"
                        >
                          取消
                        </button>
                      </div>
                      <p className="text-[9px] leading-3 text-slate-400">
                        路径变更由后端校验（冲突返回 SLUG_CONFLICT），已发布页面需重新发布才会更新公开地址。
                      </p>
                    </div>
                  ) : null}

                  {confirmDelete === page.id ? (
                    <div className="mt-1.5 rounded border border-red-200 bg-red-50 p-1.5">
                      <p className="text-[10px] leading-4 text-red-700">
                        删除「{page.title}」会同时删除该页面所有区块，且不可恢复。确定？
                      </p>
                      <div className="mt-1 flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            void actions.deletePage(page.id);
                            setConfirmDelete(null);
                          }}
                          className="h-6 flex-1 rounded bg-up text-[10px] text-white"
                        >
                          确认删除
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDelete(null)}
                          className="h-6 flex-1 rounded border border-slate-200 bg-white text-[10px] text-slate-600"
                        >
                          取消
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </div>
    </>
  );
}


/* -------------------------------- 组件库 -------------------------------- */

function ComponentsPanel({
  session,
  setDrag,
}: {
  session: EditorSession;
  setDrag: (p: DragPayload) => void;
}) {
  const [query, setQuery] = React.useState("");
  const [open, setOpen] = React.useState<Record<string, boolean>>({ 布局: false, 内容: true, 商业: true, 导航: false, 创作者: false, 营销: false });
  const [favorites, setFavorites] = React.useState<string[]>([]);
  const [recent, setRecent] = React.useState<string[]>([]);

  // 收藏与最近使用是纯本地偏好（不含任何商户数据），只用于加快找组件；
  // 不存在后端接口，因此不写入草稿，也不参与发布。
  React.useEffect(() => {
    try {
      const fav = JSON.parse(window.localStorage.getItem("w3.favorites") ?? "[]") as unknown;
      const rec = JSON.parse(window.localStorage.getItem("w3.recent") ?? "[]") as unknown;
      if (Array.isArray(fav)) setFavorites(fav.filter((v): v is string => typeof v === "string"));
      if (Array.isArray(rec)) setRecent(rec.filter((v): v is string => typeof v === "string"));
    } catch {
      /* 本地偏好损坏时忽略，不影响编辑器 */
    }
  }, []);

  const persist = (key: "w3.favorites" | "w3.recent", value: string[]) => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 隐私模式下写入失败可忽略 */
    }
  };

  const toggleFav = (type: string) => {
    setFavorites((prev) => {
      const next = prev.includes(type) ? prev.filter((t) => t !== type) : [type, ...prev].slice(0, 12);
      persist("w3.favorites", next);
      return next;
    });
  };

  const remember = (type: string) => {
    setRecent((prev) => {
      const next = [type, ...prev.filter((t) => t !== type)].slice(0, 6);
      persist("w3.recent", next);
      return next;
    });
  };

  const matches = (type: string) => {
    if (!query.trim()) return true;
    const d = displayOf(type);
    return d.name.includes(query.trim()) || type.includes(query.trim().toLowerCase()) || d.desc.includes(query.trim());
  };

  const targetOf = () => {
    const page = session.state.pages.find((p) => p.id === session.state.activePageId);
    if (!page) return null;
    const selectedId = session.state.selection[0];
    const flat = flatten(page.blocks);
    const selected = selectedId ? flat.find((f) => f.id === selectedId) : undefined;
    const containerHit =
      selected && ["container", "section", "grid", "columns"].includes(selected.node.type) ? selected : undefined;
    return containerHit
      ? { parentId: containerHit.id, index: containerHit.node.children?.length ?? 0 }
      : { parentId: null, index: page.blocks.length };
  };

  const insertPreset = (presetId: string) => {
    const target = targetOf();
    if (!target) return;
    session.actions.insertPreset(presetId, target);
  };

  const insert = (type: string) => {
    const page = session.state.pages.find((p) => p.id === session.state.activePageId);
    if (!page) return;
    // 若当前选中的是容器，则插入到该容器；否则追加到页面末尾
    const selectedId = session.state.selection[0];
    const flat = flatten(page.blocks);
    const selected = selectedId ? flat.find((f) => f.id === selectedId) : undefined;
    const containerHit = selected && ["container", "section", "grid", "columns"].includes(selected.node.type) ? selected : undefined;
    session.actions.insertBlock(
      type,
      containerHit
        ? { parentId: containerHit.id, index: containerHit.node.children?.length ?? 0 }
        : { parentId: null, index: page.blocks.length }
    );
  };

  return (
    <>
      <PanelHead title="组件" desc="拖到画布，或点击插入（选中容器时插入容器内）" />
      <div className="border-b border-surface-line px-2 py-2">
        <div className="flex items-center gap-1.5 rounded-lg border border-slate-200 px-2">
          <Search className="h-3 w-3 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索组件"
            className="h-7 w-full bg-transparent text-[11px] outline-none placeholder:text-slate-400"
          />
          {query ? (
            <button type="button" aria-label="清除搜索" onClick={() => setQuery("")} className="text-slate-400">
              <X className="h-3 w-3" />
            </button>
          ) : null}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
        {favorites.length > 0 || recent.length > 0 ? (
          <div className="mb-2 space-y-1 border-b border-surface-line pb-2">
            {favorites.length > 0 ? (
              <div>
                <div className="px-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-400">收藏</div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {favorites.map((type) => (
                    <button
                      key={type}
                      type="button"
                      data-fav-type={type}
                      onClick={() => insert(type)}
                      className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-800 hover:bg-amber-100"
                    >
                      {displayOf(type).name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {recent.length > 0 ? (
              <div>
                <div className="px-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-400">最近使用</div>
                <div className="mt-0.5 flex flex-wrap gap-1">
                  {recent.map((type) => (
                    <button
                      key={type}
                      type="button"
                      data-recent-type={type}
                      onClick={() => insert(type)}
                      className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      {displayOf(type).name}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* 产品组件：由已有区块组合，对应 PRD 5.2 的「用户视角分类」 */}
        <div className="mb-2 rounded-lg border border-brand-200 bg-brand-50/30 p-1.5">
          <div className="mb-1 flex items-center gap-1 px-0.5">
            <Sparkles className="h-3 w-3 text-brand-600" />
            <span className="text-[11px] font-semibold text-ink">推荐组合</span>
            <span className="ml-auto text-[9px] text-slate-400">由已有区块组成</span>
          </div>
          <div className="space-y-1">
            {presetsByGroup().map((group) => (
              <div key={group.group}>
                <div className="px-0.5 pb-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-400">
                  {group.group}
                </div>
                {group.items.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "copy";
                      e.dataTransfer.setData(PRESET_MIME, preset.id);
                      e.dataTransfer.setData("text/plain", preset.name);
                      setDrag({ kind: "preset", presetId: preset.id });
                    }}
                    onDragEnd={() => setDrag(null)}
                    onClick={() => insertPreset(preset.id)}
                    title={preset.desc}
                    data-preset-id={preset.id}
                    className="mb-0.5 flex w-full cursor-grab items-start gap-2 rounded-lg border border-transparent bg-white/70 px-1.5 py-1 text-left hover:border-brand-200 hover:bg-white active:cursor-grabbing"
                  >
                    <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded bg-brand-100 text-brand-700">
                      <Plus className="h-3 w-3" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[11px] font-medium text-slate-700">{preset.name}</span>
                      <span className="block truncate text-[9px] leading-3 text-slate-400">{preset.desc}</span>
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="mb-1 px-0.5 text-[9px] font-medium uppercase tracking-wide text-slate-400">单个区块（54 种已注册类型）</div>
        {CATEGORY_ORDER.map((category) => {
          const types = Array.from(new Set(
            // 直接从 display 层拿全部类型，再按 registry category 过滤
            Object.keys(displayNamesByCategory(category))
          ));
          const visible = types.filter(matches);
          if (visible.length === 0) return null;
          const isOpen = open[category] ?? false;
          const meta = CATEGORY_META[category as BlockCategory];
          return (
            <div key={category} className="mb-1.5">
              <button
                type="button"
                onClick={() => setOpen((prev) => ({ ...prev, [category]: !isOpen }))}
                aria-expanded={isOpen}
                data-category={category}
                className="flex w-full items-center gap-1 rounded-md px-1 py-1 text-left hover:bg-slate-50"
              >
                {isOpen ? <ChevronDown className="h-3 w-3 text-slate-400" /> : <ChevronRight className="h-3 w-3 text-slate-400" />}
                <span className="text-[11px] font-semibold text-ink">{category}</span>
                <span className="text-[9px] text-slate-400">{meta?.hint}</span>
                <span className="ml-auto text-[9px] text-slate-300">{visible.length}</span>
              </button>
              {isOpen ? (
                <div className="mt-1 space-y-0.5">
                  {(category === "商业" ? COMMERCE_GROUPS.flatMap((g) => g.types.filter((t) => visible.includes(t))) : visible).map((type) => {
                    const d = displayOf(type);
                    const Icon = d.icon;
                    const schema = SCHEMA_BY_TYPE.get(type);
                    const fav = favorites.includes(type);
                    return (
                      <div
                        key={type}
                        data-insert-row={type}
                        draggable
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = "copy";
                          e.dataTransfer.setData(BLOCK_MIME, type);
                          e.dataTransfer.setData("text/plain", type);
                          setDrag({ kind: "new", type });
                          remember(type);
                        }}
                        onDragEnd={() => setDrag(null)}
                        className="group flex w-full cursor-grab items-start gap-2 rounded-lg border border-transparent px-1.5 py-1.5 text-left hover:border-brand-200 hover:bg-brand-50/40 active:cursor-grabbing"
                        title={d.desc}
                      >
                        <button
                          type="button"
                          data-insert-type={type}
                          onClick={() => { insert(type); remember(type); }}
                          className="flex min-w-0 flex-1 items-start gap-2 text-left"
                        >
                          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-slate-100 text-slate-500">
                            <Icon className="h-3 w-3" />
                          </span>
                          <span className="min-w-0">
                            <span className="flex items-center gap-1">
                              <span className="truncate text-[11px] font-medium text-slate-700">{d.name}</span>
                              {schema && schema.dataBindings.length > 0 ? (
                                <span className="shrink-0 rounded bg-sky-50 px-1 text-[8px] text-sky-700" title={`支持数据绑定：${schema.dataBindings.join(" / ")}`}>
                                  绑定
                                </span>
                              ) : null}
                              {schema && schema.responsive !== false ? (
                                <span className="shrink-0 rounded bg-emerald-50 px-1 text-[8px] text-emerald-700" title="支持桌面/平板/手机断点覆盖">
                                  响应式
                                </span>
                              ) : null}
                            </span>
                            <span className="block truncate text-[9px] leading-3 text-slate-400">{d.desc}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={fav ? `取消收藏${d.name}` : `收藏${d.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleFav(type);
                          }}
                          className={cn(
                            "mt-0.5 shrink-0 rounded p-0.5 text-slate-300 transition-colors hover:text-amber-500",
                            fav ? "text-amber-500" : "opacity-0 group-hover:opacity-100"
                          )}
                        >
                          <Star className={cn("h-3 w-3", fav && "fill-amber-400")} />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </>
  );
}

/** type → category（从 registry 派生，避免面板里再写一份分类表） */
function displayNamesByCategory(category: BlockCategory): Record<string, true> {
  const out: Record<string, true> = {};
  for (const [type] of Object.entries(BLOCK_TYPE_CATEGORY_MAP)) {
    if (BLOCK_TYPE_CATEGORY_MAP[type] === category) out[type] = true;
  }
  return out;
}

const BLOCK_TYPE_CATEGORY_MAP: Record<string, BlockCategory> = Object.fromEntries(
  BLOCK_SCHEMAS.map((s) => [s.type, s.category])
);

/* -------------------------------- 图层 -------------------------------- */

function LayersPanel({ session }: { session: EditorSession }) {
  const page = session.state.pages.find((p) => p.id === session.state.activePageId);
  const flat = page ? flatten(page.blocks) : [];
  const [over, setOver] = React.useState<string | null>(null);
  const [dropping, setDropping] = React.useState<string | null>(null);

  const handleDrop = (item: (typeof flat)[number], into: boolean, payloadId?: string) => {
    // 以 dataTransfer 为准：真实拖拽与合成事件都能拿到，React 状态只是兜底
    const raw = payloadId || dropping;
    setDropping(null);
    setOver(null);
    if (!raw || raw === item.id) return;
    const target = into && CONTAINER_TYPES.has(item.node.type)
      ? { parentId: item.id, index: item.node.children?.length ?? 0 }
      : { parentId: item.parentId, index: item.index };
    session.actions.moveBlock(raw, target);
  };

  return (
    <>
      <PanelHead title="图层" desc={`${flat.length} 个区块 · Shift=连续范围，⌘/Ctrl=加减选；拖动=结构树内移动，Alt+↑/↓=同级移动`} />
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {flat.length === 0 ? (
          <p className="px-2 py-6 text-center text-[11px] leading-5 text-slate-400">当前页面还没有区块</p>
        ) : (
          <ul className="space-y-0.5">
            {flat.map((item) => {
              const d = displayOf(item.node.type);
              const Icon = d.icon;
              const selected = session.state.selection.includes(item.id);
              const locked = session.state.locked.includes(item.id);
              const hidden = item.node.props?.visible === false;
              const isContainer = CONTAINER_TYPES.has(item.node.type);
              return (
                <li key={item.id}>
                  <div
                    data-layer-id={item.id}
                    draggable={!locked}
                    onDragStart={(e) => {
                      if (locked) {
                        e.preventDefault();
                        return;
                      }
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData(MOVE_MIME, item.id);
                      e.dataTransfer.setData("text/plain", item.id);
                      setDropping(item.id);
                    }}
                    onDragEnd={() => {
                      setDropping(null);
                      setOver(null);
                    }}
                    onDragOver={(e) => {
                      if (!Array.from(e.dataTransfer.types ?? []).includes(MOVE_MIME)) return;
                      e.preventDefault();
                      e.stopPropagation();
                      e.dataTransfer.dropEffect = "move";
                      setOver(item.id);
                    }}
                    onDragLeave={() => setOver((prev) => (prev === item.id ? null : prev))}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const rect = e.currentTarget.getBoundingClientRect();
                      handleDrop(
                        item,
                        isContainer && e.clientY - rect.top > rect.height * 0.6,
                        e.dataTransfer.getData(MOVE_MIME)
                      );
                    }}
                    className={cn(
                      "group flex items-center gap-1 rounded-md px-1 py-1",
                      selected ? "bg-brand-50 text-brand-800" : "hover:bg-slate-50",
                      over === item.id && "ring-1 ring-brand-400",
                      hidden && "opacity-55"
                    )}
                    style={{ paddingLeft: 4 + (item.depth - 1) * 10 }}
                  >
                    <button
                      type="button"
                      onClick={(e) => {
                        // 与 Canvas 完全同一套选择语义：Shift=连续范围，Ctrl/Cmd=加减选
                        if (e.shiftKey) session.actions.select([item.id], { range: true });
                        else if (e.metaKey || e.ctrlKey) session.actions.select([item.id], { additive: true });
                        else session.actions.select([item.id]);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <Icon className={cn("h-3 w-3 shrink-0", selected ? "text-brand-600" : "text-slate-400")} />
                      <span
                        data-w3-layer-selected={selected ? "1" : "0"}
                        data-w3-layer-anchor={session.state.selectionAnchor === item.id ? "1" : "0"}
                        className={cn("truncate text-[11px]", hidden && "line-through")}
                      >
                        {d.name}
                      </span>
                      {item.node.children?.length ? (
                        <span className="shrink-0 rounded bg-slate-100 px-1 text-[9px] text-slate-500">
                          {item.node.children.length}
                        </span>
                      ) : null}
                      {locked ? <Lock className="h-2.5 w-2.5 shrink-0 text-slate-400" /> : null}
                      {hidden ? <EyeOff className="h-2.5 w-2.5 shrink-0 text-slate-400" /> : null}
                    </button>
                    <div
                      className={cn(
                        "flex shrink-0 items-center gap-0.5 transition-opacity",
                        locked || hidden ? "opacity-100" : "opacity-0 group-hover:opacity-100 focus-within:opacity-100"
                      )}
                    >
                      <button
                        type="button"
                        aria-label={hidden ? `显示「${d.name}」` : `隐藏「${d.name}」`}
                        title={hidden ? "恢复显示" : "隐藏（写入 props.visible）"}
                        onClick={() => session.actions.toggleVisible(item.id)}
                        className="text-slate-400 hover:text-ink"
                      >
                        {hidden ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        aria-label={locked ? `解除锁定「${d.name}」` : `锁定「${d.name}」`}
                        title={locked ? "解除锁定" : "锁定（仅本会话生效）"}
                        onClick={() => session.actions.toggleLock(item.id)}
                        className="text-slate-400 hover:text-ink"
                      >
                        {locked ? <Unlock className="h-3 w-3" /> : <Lock className="h-3 w-3" />}
                      </button>
                      <button
                        type="button"
                        aria-label="复制"
                        onClick={() => session.actions.duplicateBlock(item.id)}
                        className="text-slate-400 hover:text-ink"
                      >
                        <Copy className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        aria-label="删除"
                        onClick={() => session.actions.removeBlock(item.id)}
                        className="text-slate-400 hover:text-up"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}

/* -------------------------------- 模板 -------------------------------- */

interface TemplateCard extends api.TemplateSummary {
  scope: "gallery" | "own";
}

interface TemplatePreview {
  data: api.TemplateDetail;
  preflight: api.TemplatePreflight;
}

function TemplatesPanel({ session }: { session: EditorSession }) {
  const [items, setItems] = React.useState<TemplateCard[] | null>(null);
  const [error, setError] = React.useState<{ code: string; requestId: string } | null>(null);
  const [confirming, setConfirming] = React.useState<TemplateCard | null>(null);
  const [preview, setPreview] = React.useState<TemplatePreview | null>(null);
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [pending, setPending] = React.useState<string | null>(null);
  const isDemoSession = session.state.source === "demo";

  const loadTemplates = React.useCallback(async () => {
    const [galleryRes, ownRes] = await Promise.all([api.templateGallery(), api.listTemplates()]);
    const failures: string[] = [];
    const gallery: TemplateCard[] = galleryRes.ok
      ? galleryRes.data.map((t) => ({ ...t, scope: "gallery" as const }))
      : [];
    const own: TemplateCard[] = ownRes.ok
      ? ownRes.data.map((t) => ({ ...t, scope: "own" as const }))
      : [];
    if (!galleryRes.ok) failures.push(`${galleryRes.error.code} · request_id=${galleryRes.error.request_id}`);
    if (!ownRes.ok) failures.push(`${ownRes.error.code} · request_id=${ownRes.error.request_id}`);
    setItems([...gallery, ...own]);
    setError(failures.length ? { code: failures.join(" / "), requestId: "见模板中心页" } : null);
  }, []);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      await loadTemplates();
      if (!alive) return;
    })();
    return () => {
      alive = false;
    };
  }, [loadTemplates]);

  const openPreview = async (tpl: TemplateCard) => {
    setPreviewLoading(true);
    setPreview(null);
    const res = await api.getTemplate(tpl.id);
    setPreviewLoading(false);
    if (!res.ok) {
      setError({ code: res.error.code, requestId: res.error.request_id });
      return;
    }
    setPreview({ data: res.data, preflight: preflightTemplate(res.data) });
  };

  const apply = async (tpl: TemplateCard) => {
    if (!preview || !preview.preflight.ok) return;
    const site = session.state.site;
    if (!site) {
      setError({ code: "NO_SITE", requestId: "client" });
      return;
    }
    setPending(tpl.id);
    // templateId 由 URL 决定；body 只提交 websiteId。
    const res = await api.importTemplate(tpl.id, site.id);
    setPending(null);
    if (!res.ok) {
      setError({ code: res.error.code, requestId: res.error.request_id });
      return; // 保留确认状态与预览现场，便于重试
    }
    setConfirming(null);
    setPreview(null);
    await session.actions.reload();
  };

  return (
    <>
      <PanelHead title="模板" desc="详情/预览取真实接口；Shift 选择区块与模板无关" />
      <div data-w3-template-panel="1" className="min-h-0 flex-1 overflow-y-auto p-2">
        {isDemoSession ? (
          <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
            <b>演示会话 / 未连接后端</b>：当前编辑器不是真实站点会话；模板套用需要真实后端与网站。
          </div>
        ) : null}
        {error ? (
          <div className="mb-2 rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-[10px] leading-4 text-red-700">
            模板接口失败（{error.code} · request_id={error.requestId}）。不把本地示例冒充真实模板。
            <button type="button" onClick={() => void loadTemplates()} className="ml-1 underline">重试载入</button>
          </div>
        ) : null}
        {previewLoading ? (
          <div className="mb-2 flex items-center gap-1 text-[10px] text-slate-500">
            <Loader2 className="h-3 w-3 animate-spin" /> 正在读取模板详情…
          </div>
        ) : null}
        {preview ? (
          <div
            data-w3-template-preflight={preview.data.id}
            data-preflight-ok={preview.preflight.ok ? "1" : "0"}
            className="mb-2 rounded-lg border border-surface-line bg-slate-50 p-1.5 text-[10px] leading-4 text-slate-600"
          >
            <div className="font-semibold text-ink">导入前校验：{preview.data.name}</div>
            <div>
              schema={preview.preflight.stats.schemaVersion ?? "未返回"} · 页面 {preview.preflight.stats.pageCount} · 区块{" "}
              {preview.preflight.stats.blockCount} · 深度 {preview.preflight.stats.maxDepth} · 未知类型
              {preview.preflight.stats.unknownTypes.join("、") || "无"}
            </div>
            <div className={preview.preflight.ok ? "text-emerald-700" : "text-red-700"}>
              {preview.preflight.ok ? "校验通过，可确认套用" : `校验未通过：${preview.preflight.checks.filter((c) => c.status === "fail").map((c) => c.label).join("、")}`}
            </div>
          </div>
        ) : null}
        {items === null ? (
          <div className="flex items-center justify-center py-8 text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <p className="px-2 py-6 text-center text-[10px] leading-4 text-slate-400">
            后端未返回模板；这里不展示本地示例。
          </p>
        ) : (
          <ul className="space-y-2">
            {items.map((tpl) => (
              <li key={`${tpl.scope}:${tpl.id}`} data-w3-template-card={tpl.id} data-w3-template-scope={tpl.scope} className="rounded-xl border border-surface-line p-2">
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-ink">{tpl.name}</span>
                  <span className="rounded bg-slate-100 px-1 text-[9px] text-slate-500">
                    {tpl.scope === "own" ? "自有" : "精选"}
                  </span>
                </div>
                <p className="mt-0.5 text-[10px] leading-4 text-slate-500">{tpl.description ?? "无说明"}</p>
                <div className="mt-1 flex items-center justify-between gap-1">
                  <span className="text-[9px] text-slate-400">{tpl.pageCount ? `${tpl.pageCount} 页` : "—"}</span>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      data-w3-template-action="preview"
                      onClick={() => void openPreview(tpl)}
                      className="rounded-md border border-surface-line px-2 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      详情
                    </button>
                    <button
                      type="button"
                      data-w3-template-action="apply"
                      onClick={() => {
                        setPreview(null);
                        setConfirming(tpl);
                      }}
                      className="rounded-md border border-surface-line px-2 py-0.5 text-[10px] text-slate-600 hover:bg-slate-50"
                    >
                      套用
                    </button>
                  </div>
                </div>
                {confirming?.id === tpl.id ? (
                  <div className="mt-1.5 rounded-lg border border-red-200 bg-red-50 p-1.5">
                    <p className="text-[10px] leading-4 text-red-700">
                      将按服务端模板结构重建草稿；成功后自动重新载入。预览校验
                      {preview ? (preview.preflight.ok ? "通过" : "未通过，已阻止套用") : "尚未执行，可先点「详情」"}。
                    </p>
                    <div className="mt-1 flex gap-1">
                      <button
                        type="button"
                        data-w3-template-action="confirm-import"
                        onClick={() => void apply(tpl)}
                        disabled={pending === tpl.id || isDemoSession || !preview || !preview.preflight.ok}
                        className="h-6 flex-1 rounded bg-up text-[10px] text-white disabled:opacity-50"
                      >
                        {pending === tpl.id ? "处理中…" : "确认套用"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirming(null)}
                        className="h-6 flex-1 rounded border border-slate-200 bg-white text-[10px] text-slate-600"
                      >
                        取消
                      </button>
                    </div>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

/* -------------------------------- 素材 -------------------------------- */

function MediaPanel({
  session,
  mediaTarget,
  clearMediaTarget,
}: {
  session: EditorSession;
  mediaTarget: { blockId: string; key: string; multiple: boolean } | null;
  clearMediaTarget: () => void;
}) {
  const [files, setFiles] = React.useState<Array<{ id: string; name: string; url?: string; contentType?: string }> | null>(null);
  const [source, setSource] = React.useState<"live" | "demo" | "unavailable">("live");
  const [uploadNote, setUploadNote] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const res = await api.listFiles();
      if (!alive) return;
      if (res.ok && res.data.length > 0) {
        setFiles(res.data.map((f) => ({ id: f.id, name: f.name, url: f.url, contentType: f.contentType })));
        setSource("live");
      } else if (res.ok) {
        setFiles(DEMO_FILES);
        setSource("demo");
      } else {
        setFiles(DEMO_FILES);
        setSource("unavailable");
        setUploadNote(`${res.error.code} · request_id=${res.error.request_id}`);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const bind = (fileId: string) => {
    if (!mediaTarget) return;
    const page = session.state.pages.find((p) => p.id === session.state.activePageId);
    const node = page ? flatten(page.blocks).find((f) => f.id === mediaTarget.blockId) : undefined;
    if (!node) return;
    if (mediaTarget.multiple) {
      const current = Array.isArray(node.node.props[mediaTarget.key]) ? (node.node.props[mediaTarget.key] as string[]) : [];
      session.actions.setProp(mediaTarget.blockId, mediaTarget.key, [...current, fileId]);
    } else {
      session.actions.setProp(mediaTarget.blockId, mediaTarget.key, fileId);
      clearMediaTarget();
    }
  };

  const onUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadNote("正在申请上传凭据…");
    const res = await api.createUploadIntent({
      filename: file.name,
      contentType: file.type || "application/octet-stream",
      sizeBytes: file.size,
      purpose: "website_asset",
    });
    if (!res.ok) {
      setUploadNote(`上传失败：${res.error.code} · request_id=${res.error.request_id}`);
      return;
    }
    const keys = Object.keys(res.data);
    setUploadNote(
      `已取得上传凭据（返回字段：${keys.length ? keys.join("、") : "无"}）。` +
        `但契约未定义上传地址字段，前端无法完成二进制上传，因此该文件尚未进入素材库。`
    );
    e.target.value = "";
  };

  return (
    <>
      <PanelHead
        title="素材"
        desc={mediaTarget ? "点击图片即可绑定到选中的字段" : "先在右侧选择一个图片字段"}
        action={
          <label className="flex h-6 cursor-pointer items-center gap-1 rounded-md border border-surface-line px-1.5 text-[10px] text-slate-600 hover:bg-slate-50">
            <Upload className="h-3 w-3" /> 上传
            <input type="file" accept="image/*" className="hidden" onChange={(e) => void onUpload(e)} />
          </label>
        }
      />
      {mediaTarget ? (
        <div className="mx-2 mt-2 rounded-lg border border-brand-200 bg-brand-50/60 px-2 py-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[10px] text-brand-800">
              正在为 <code className="font-mono">{mediaTarget.key}</code> 选择{mediaTarget.multiple ? "（可多选）" : ""}
            </span>
            <button type="button" aria-label="取消选择" onClick={clearMediaTarget} className="text-brand-600">
              <X className="h-3 w-3" />
            </button>
          </div>
        </div>
      ) : null}
      {uploadNote ? (
        <div className="mx-2 mt-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[9px] leading-4 text-amber-800">
          {uploadNote}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {files === null ? (
          <div className="flex items-center justify-center py-8 text-slate-400">
            <Loader2 className="h-4 w-4 animate-spin" />
          </div>
        ) : (
          <>
            {source !== "live" ? (
              <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-2 py-1 text-[9px] leading-4 text-amber-800">
                {source === "demo" ? "素材接口返回为空，下面是演示素材。" : "素材接口不可用，下面是演示素材。"}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-1.5">
              {files.map((file) => (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => bind(file.id)}
                  disabled={!mediaTarget}
                  title={file.name}
                  className="group relative overflow-hidden rounded-lg border border-slate-200 bg-slate-50 disabled:cursor-default"
                >
                  {file.url ? (
                    <img src={file.url} alt={file.name} className="h-16 w-full object-cover" />
                  ) : (
                    <div className="flex h-16 items-center justify-center text-[9px] text-slate-400">无预览</div>
                  )}
                  <span className="block truncate px-1 py-0.5 text-[8px] text-slate-500">{file.name}</span>
                  {mediaTarget ? (
                    <span className="absolute inset-0 hidden items-center justify-center bg-brand-600/70 text-[10px] font-medium text-white group-hover:flex">
                      选用
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}

/* -------------------------------- 设计 -------------------------------- */

const LOCAL_PRESETS: Array<{ id: string; name: string; tokens: ThemeTokens }> = [
  { id: "violet", name: "紫罗兰（默认）", tokens: { brand: "#8b6cff", bg: "#ffffff", fg: "#0a0a0d", muted: "#6b7280", accent: "#f5b544", radius: "14px", font: "sans" } },
  { id: "ink", name: "墨黑极简", tokens: { brand: "#0a0a0d", bg: "#ffffff", fg: "#0a0a0d", muted: "#6b7280", accent: "#8b6cff", radius: "4px", font: "sans" } },
  { id: "ocean", name: "深海蓝", tokens: { brand: "#2f6bff", bg: "#ffffff", fg: "#0b1220", muted: "#5b6b82", accent: "#2dd4a8", radius: "10px", font: "sans" } },
  { id: "paper", name: "纸感暖调", tokens: { brand: "#b45309", bg: "#fdfaf4", fg: "#211a12", muted: "#7a6a58", accent: "#0f766e", radius: "6px", font: "serif" } },
];

function DesignPanel({ session }: { session: EditorSession }) {
  const theme = session.state.theme;
  const set = (key: keyof ThemeTokens, value: string) => session.actions.setTheme({ [key]: value } as ThemeTokens);

  return (
    <>
      <PanelHead title="网站设计" desc="随页面草稿一起提交（themeTokens）" />
      <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
        <div className="mb-3">
          <div className="mb-1.5 text-[10px] font-medium text-slate-500">配色预设</div>
          <div className="grid grid-cols-2 gap-1.5">
            {LOCAL_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => session.actions.setTheme(preset.tokens)}
                className="flex items-center gap-1.5 rounded-lg border border-surface-line px-1.5 py-1.5 text-left hover:border-brand-300"
              >
                <span className="h-4 w-4 shrink-0 rounded-full" style={{ background: preset.tokens.brand }} />
                <span className="truncate text-[10px] text-slate-600">{preset.name}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          {(
            [
              { key: "brand", label: "主色" },
              { key: "bg", label: "背景色" },
              { key: "fg", label: "正文颜色" },
              { key: "muted", label: "次要文字" },
              { key: "accent", label: "强调色" },
            ] as Array<{ key: keyof ThemeTokens; label: string }>
          ).map((entry) => (
            <div key={entry.key}>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[10px] text-slate-600">{entry.label}</span>
                <span className="font-mono text-[9px] text-slate-300">{entry.key}</span>
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  type="color"
                  aria-label={entry.label}
                  value={typeof theme[entry.key] === "string" && /^#[0-9a-fA-F]{6}$/.test(String(theme[entry.key])) ? String(theme[entry.key]) : "#8b6cff"}
                  onChange={(e) => set(entry.key, e.target.value)}
                  className="h-7 w-9 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
                />
                <input
                  value={String(theme[entry.key] ?? "")}
                  onChange={(e) => set(entry.key, e.target.value)}
                  className="h-7 min-w-0 flex-1 rounded-md border border-slate-200 px-1.5 font-mono text-[10px] outline-none focus:border-brand-400"
                />
              </div>
            </div>
          ))}

          <div>
            <div className="mb-1 text-[10px] text-slate-600">圆角</div>
            <select
              value={String(theme.radius ?? "12px")}
              onChange={(e) => set("radius", e.target.value)}
              className="h-7 w-full rounded-md border border-slate-200 px-1.5 text-[10px]"
            >
              {["0px", "4px", "8px", "12px", "16px", "24px"].map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <div className="mb-1 text-[10px] text-slate-600">字体</div>
            <select
              value={String(theme.font ?? "sans")}
              onChange={(e) => set("font", e.target.value)}
              className="h-7 w-full rounded-md border border-slate-200 px-1.5 text-[10px]"
            >
              {[
                ["sans", "无衬线"],
                ["serif", "衬线"],
                ["mono", "等宽"],
                ["rounded", "圆体"],
              ].map(([v, label]) => (
                <option key={v} value={v}>
                  {label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="mt-3 rounded-lg bg-slate-50 px-2 py-1.5 text-[9px] leading-4 text-slate-500">
          只接受 {THEME_TOKEN_KEYS.join("、")} 这 {THEME_TOKEN_KEYS.length} 个变量；
          值必须是安全 token（不允许 url()、花括号、分号）。
        </div>
      </div>
    </>
  );
}
