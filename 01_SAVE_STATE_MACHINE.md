# 01 · A 保存状态机与并发

本文件给出 W3 保存状态机修改前后代码、save() 完整实现、Reducer 相关实现、Dirty/savedSnapshot 处理、
并发编辑保护机制、对应单测及原始输出、后端集成测试及未执行原因。所有代码逐字取自磁盘真实文件。

## 1. 修改前源码（BEFORE 快照）

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\before_snapshot\apps\web\src\lib\w3\session.ts` — 修改前 session.ts 完整文件

```ts
/**
 * W3 编辑器会话状态机。
 *
 * 设计要点（对齐 PRD 第四、十三、十四章）：
 *  - 编辑态、已保存态、已发布态三者分离，任何一方都不冒充另一方。
 *  - 保存成功只认服务端 2xx；失败则保持「未保存」并保留用户编辑。
 *  - 撤销/重做是**编辑会话历史**，不是数据库版本回滚；版本/发布走独立 API。
 *  - 冲突：契约未定义草稿并发控制字段，因此不伪造冲突检测；
 *    仅当服务端返回 409 时进入 conflict 态，并提示「重新载入服务端草稿」。
 */
"use client";

import * as React from "react";

import type { ApiFail, ApiOk, ApiResult } from "@/lib/api-client";

import { DEMO_SITE, DEMO_PAGES, DEMO_THEME, DEMO_PRODUCT_MAP } from "./demo";
import * as api from "./api";
import { CONTAINER_TYPES, MAX_BLOCKS, SCHEMA_BY_TYPE, type Device, type ThemeTokens } from "./registry";
import { cloneDeep, collectRefs, countNodes, duplicateNode, ensureIds, findNode, flatten, groupNodes, insertNode, levelsOf, moveNode, reid, removeMany, removeNode, uid, ungroupNode, updateProps, updatePropsMany, updateResponsive } from "./tree";
import type { BlockNode, EditorError, InsertTarget, LeftTab, PageDoc, SaveState, SiteDoc } from "./types";
import { validateBlocks, validateTheme, errorsOnly } from "./validate";
import { buildBlock } from "./build";
import { buildPreset } from "./presets";

/* -------------------------------- 状态 -------------------------------- */

export interface Toast {
  id: string;
  tone: "info" | "success" | "warn" | "error";
  title: string;
  detail?: string;
}

export interface SessionState {
  status: "loading" | "ready" | "empty" | "error" | "unauthorized";
  /** 会话数据来源：真实后端 or 本地演示（必须在 UI 上显著标注） */
  source: "live" | "demo";
  loadError?: EditorError;
  site: SiteDoc | null;
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
  history: { past: Array<DocSnapshot>; future: Array<DocSnapshot> };
  selection: string[];
  hover: string | null;
  device: Device;
  zoom: number;
  leftTab: LeftTab;
  saveState: SaveState;
  savedAt?: string;
  saveError?: EditorError;
  /** 与最后一次成功保存（或载入）的内容一致则为 false */
  dirty: boolean;
  savedSnapshot: string;
  toasts: Toast[];
  /** 正在进行的页面级操作，用于禁用按钮 */
  pending: string | null;
  /**
   * 锁定状态：Block Schema 没有 locked 字段（46 个白名单键里没有），
   * 因此锁定**只在当前编辑会话内生效**，不写入草稿，也不会被服务端保存。
   * UI 上必须如实标注这一点。
   */
  locked: string[];
  /** 剪贴板：仅内存，不落库；粘贴时重新生成 id */
  clipboard: BlockNode[] | null;
  /** 自动保存开关：只影响真实后端会话，演示会话永不自动写库 */
  autoSave: boolean;
  /** 最近一次自动保存成功时间（手动保存不计入） */
  lastAutoSavedAt?: string;
}

interface DocSnapshot {
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
}

function snapshot(state: SessionState): DocSnapshot {
  return { pages: state.pages, activePageId: state.activePageId, theme: state.theme };
}

export function serializeDoc(pages: PageDoc[], theme: ThemeTokens): string {
  return JSON.stringify({ pages: pages.map((p) => ({ id: p.id, blocks: p.blocks })), theme });
}

export const initialSessionState: SessionState = {
  status: "loading",
  source: "live",
  site: null,
  pages: [],
  activePageId: null,
  theme: {},
  history: { past: [], future: [] },
  selection: [],
  hover: null,
  device: "desktop",
  zoom: 1,
  leftTab: "components",
  saveState: "clean",
  dirty: false,
  savedSnapshot: serializeDoc([], {}),
  toasts: [],
  pending: null,
  locked: [],
  clipboard: null,
  autoSave: true,
};

/* -------------------------------- 动作 -------------------------------- */

export type Action =
  | { type: "LOAD_START" }
  | { type: "LOAD_OK"; site: SiteDoc; pages: PageDoc[]; activePageId: string; theme: ThemeTokens; source: "live" | "demo" }
  | { type: "LOAD_EMPTY" }
  | { type: "LOAD_FAIL"; error: EditorError }
  | { type: "SET_PAGE"; pageId: string }
  | { type: "INSERT"; node: BlockNode; target: InsertTarget }
  | { type: "INSERT_MANY"; nodes: BlockNode[]; target: InsertTarget }
  | { type: "MOVE"; id: string; target: InsertTarget }
  | { type: "REMOVE"; id: string }
  | { type: "REMOVE_MANY"; ids: string[] }
  | { type: "SET_PROPS_MANY"; ids: string[]; patch: Record<string, unknown> }
  | { type: "GROUP"; ids: string[] }
  | { type: "UNGROUP"; id: string }
  | { type: "SET_LOCKED"; locked: string[] }
  | { type: "SET_CLIPBOARD"; nodes: BlockNode[] | null }
  | { type: "DUPLICATE"; id: string }
  | { type: "SET_PROPS"; id: string; patch: Record<string, unknown> }
  | { type: "SET_RESPONSIVE"; id: string; device: Device; patch: Record<string, unknown>; remove?: string[] }
  | { type: "SET_THEME"; patch: ThemeTokens }
  | { type: "REPLACE_BLOCKS"; blocks: BlockNode[] }
  | { type: "SELECT"; ids: string[] }
  | { type: "HOVER"; id: string | null }
  | { type: "SET_DEVICE"; device: Device }
  | { type: "SET_ZOOM"; zoom: number }
  | { type: "SET_TAB"; tab: LeftTab }
  | { type: "UNDO" }
  | { type: "REDO" }
  | { type: "SAVE_START" }
  | { type: "SAVE_OK"; at: string; reason?: "manual" | "auto" }
  | { type: "SAVE_FAIL"; error: EditorError }
  | { type: "SET_AUTOSAVE"; enabled: boolean }
  | { type: "CONFLICT"; error: EditorError }
  | { type: "SAVE_STATE"; state: SaveState }
  | { type: "PENDING"; key: string | null }
  | { type: "PAGE_ADDED"; page: PageDoc }
  | { type: "PAGE_UPDATED"; pageId: string; patch: Partial<PageDoc> }
  | { type: "PAGE_REMOVED"; pageId: string }
  | { type: "REORDER_PAGES"; pageIds: string[] }
  | { type: "TOAST"; toast: Omit<Toast, "id"> }
  | { type: "DISMISS_TOAST"; id: string };

function toast(state: SessionState, t: Omit<Toast, "id">): Toast[] {
  return [...state.toasts.slice(-3), { ...t, id: uid("t") }];
}

/** 提交一次文档变更：写入历史、清空重做、标记未保存。 */
function commit(state: SessionState, next: Partial<DocSnapshot>, options?: { keepSelection?: boolean }): SessionState {
  const prev = snapshot(state);
  const pages = next.pages ?? state.pages;
  const activePageId = next.activePageId ?? state.activePageId;
  const theme = next.theme ?? state.theme;
  const snapshotStr = serializeDoc(pages, theme);
  const selection = options?.keepSelection
    ? state.selection.filter((id) => {
        const page = pages.find((p) => p.id === activePageId);
        return page ? Boolean(findNode(page.blocks, id)) : false;
      })
    : [];
  return {
    ...state,
    pages,
    activePageId,
    theme,
    history: { past: [...state.history.past.slice(-59), prev], future: [] },
    dirty: snapshotStr !== state.savedSnapshot,
    saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
    selection,
  };
}

function activePage(state: SessionState): PageDoc | undefined {
  return state.pages.find((p) => p.id === state.activePageId);
}

function withActiveBlocks(state: SessionState, blocks: BlockNode[]): PageDoc[] {
  return state.pages.map((p) => (p.id === state.activePageId ? { ...p, blocks } : p));
}

export function sessionReducer(state: SessionState, action: Action): SessionState {
  const page = activePage(state);

  switch (action.type) {
    case "LOAD_START":
      return { ...state, status: "loading", loadError: undefined };

    case "LOAD_OK": {
      const pages = action.pages.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
      const savedSnapshot = serializeDoc(pages, action.theme);
      return {
        ...state,
        status: "ready",
        source: action.source,
        site: action.site,
        pages,
        activePageId: action.activePageId,
        theme: action.theme,
        history: { past: [], future: [] },
        selection: [],
        hover: null,
        saveState: "clean",
        dirty: false,
        savedSnapshot,
        loadError: undefined,
        saveError: undefined,
      };
    }

    case "LOAD_EMPTY":
      return { ...state, status: "empty", pages: [], site: null };

    case "LOAD_FAIL":
      return { ...state, status: "error", loadError: action.error };

    case "SET_PAGE":
      return {
        ...state,
        activePageId: action.pageId,
        selection: [],
        hover: null,
        // 切页不丢弃未保存修改（草稿仍在内存里），但状态保持 dirty
        saveState: state.dirty ? "dirty" : state.saveState,
      };

    case "INSERT": {
      if (!page) return state;
      if (countNodes(page.blocks) >= MAX_BLOCKS) {
        return {
          ...state,
          toasts: toast(state, {
            tone: "warn",
            title: `单页最多 ${MAX_BLOCKS} 个区块`,
            detail: "请先删除不用的区块，或把内容拆到新页面。",
          }),
        };
      }
      const result = insertNode(page.blocks, action.node, action.target, CONTAINER_TYPES);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法放置", detail: result.reason }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return { ...next, selection: [action.node.id ?? ""] };
    }

    case "INSERT_MANY": {
      if (!page) return state;
      if (action.nodes.length === 0) return state;
      const incoming = action.nodes.reduce((sum, n) => sum + countNodes([n]), 0);
      if (countNodes(page.blocks) + incoming > MAX_BLOCKS) {
        return {
          ...state,
          toasts: toast(state, {
            tone: "warn",
            title: `单页最多 ${MAX_BLOCKS} 个区块`,
            detail: `这个组合会新增 ${incoming} 个区块，请先删除不用的内容或拆到新页面。`,
          }),
        };
      }
      let tree = page.blocks;
      let cursor: InsertTarget = { ...action.target };
      for (const node of action.nodes) {
        const placed = insertNode(tree, node, cursor, CONTAINER_TYPES);
        if (!placed.ok) {
          return { ...state, toasts: toast(state, { tone: "warn", title: "无法放入组合", detail: placed.reason }) };
        }
        tree = placed.tree;
        cursor = { parentId: cursor.parentId, index: cursor.index + 1 };
      }
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return { ...next, selection: [action.nodes[0].id ?? ""] };
    }

    case "MOVE": {
      if (!page) return state;
      const result = moveNode(page.blocks, action.id, action.target, CONTAINER_TYPES);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法移动", detail: result.reason }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return { ...next, selection: [action.id] };
    }

    case "REMOVE": {
      if (!page) return state;
      const { tree, removed } = removeNode(page.blocks, action.id);
      if (!removed) return state;
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: state.selection.filter((id) => id !== action.id),
        toasts: toast(next, { tone: "info", title: "已删除区块", detail: "可用 ⌘Z / Ctrl+Z 撤销" }),
      };
    }

    case "REMOVE_MANY": {
      if (!page) return state;
      const { tree, removed } = removeMany(page.blocks, action.ids);
      if (removed === 0) return state;
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: [],
        toasts: toast(next, { tone: "info", title: `已删除 ${removed} 个区块`, detail: "可用 ⌘Z / Ctrl+Z 撤销" }),
      };
    }

    case "SET_PROPS_MANY": {
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, updatePropsMany(page.blocks, action.ids, action.patch)) }, { keepSelection: true });
    }

    case "GROUP": {
      if (!page) return state;
      const result = groupNodes(page.blocks, action.ids);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法编组", detail: result.reason }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return {
        ...next,
        selection: [result.groupId],
        toasts: toast(next, { tone: "info", title: `已编组 ${action.ids.length} 个组件`, detail: "编组用容器区块实现，没有新增区块类型；可撤销" }),
      };
    }

    case "UNGROUP": {
      if (!page) return state;
      const result = ungroupNode(page.blocks, action.id);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法解组", detail: result.reason }) };
      }
      if (result.released === 0) {
        return { ...state, toasts: toast(state, { tone: "info", title: "这个容器里没有子组件", detail: "空容器解组会直接移除，请用删除操作" }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return {
        ...next,
        selection: [],
        toasts: toast(next, { tone: "info", title: `已解组，放出 ${result.released} 个子组件` }),
      };
    }

    case "SET_LOCKED":
      return { ...state, locked: action.locked };

    case "SET_CLIPBOARD":
      return { ...state, clipboard: action.nodes };

    case "DUPLICATE": {
      if (!page) return state;
      const result = duplicateNode(page.blocks, action.id, CONTAINER_TYPES);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法复制", detail: result.reason }) };
      }
      return commit(state, { pages: withActiveBlocks(state, result.tree) });
    }

    case "SET_PROPS": {
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, updateProps(page.blocks, action.id, action.patch)) }, { keepSelection: true });
    }

    case "SET_RESPONSIVE": {
      if (!page) return state;
      const tree = updateResponsive(page.blocks, action.id, action.device, action.patch, action.remove ?? []);
      return commit(state, { pages: withActiveBlocks(state, tree) }, { keepSelection: true });
    }

    case "SET_THEME":
      return commit(state, { theme: { ...state.theme, ...action.patch } });

    case "REPLACE_BLOCKS":
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, ensureIds(action.blocks)) });

    case "SELECT": {
      const ids = action.ids.filter(Boolean);
      const next = state.selection.length === ids.length && state.selection.every((id, i) => id === ids[i]) ? state.selection : ids;
      return { ...state, selection: next };
    }

    case "HOVER":
      return state.hover === action.id ? state : { ...state, hover: action.id };

    case "SET_DEVICE":
      return { ...state, device: action.device };

    case "SET_ZOOM":
      return { ...state, zoom: Math.min(1.5, Math.max(0.5, Number(action.zoom.toFixed(2)))) };

    case "SET_TAB":
      return { ...state, leftTab: action.tab };

    case "UNDO": {
      const prev = state.history.past[state.history.past.length - 1];
      if (!prev) return state;
      const current = snapshot(state);
      const snapshotStr = serializeDoc(prev.pages, prev.theme);
      return {
        ...state,
        pages: prev.pages,
        activePageId: prev.activePageId,
        theme: prev.theme,
        history: { past: state.history.past.slice(0, -1), future: [current, ...state.history.future].slice(0, 60) },
        selection: [],
        dirty: snapshotStr !== state.savedSnapshot,
        saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
      };
    }

    case "REDO": {
      const next = state.history.future[0];
      if (!next) return state;
      const current = snapshot(state);
      const snapshotStr = serializeDoc(next.pages, next.theme);
      return {
        ...state,
        pages: next.pages,
        activePageId: next.activePageId,
        theme: next.theme,
        history: { past: [...state.history.past, current], future: state.history.future.slice(1) },
        selection: [],
        dirty: snapshotStr !== state.savedSnapshot,
        saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
      };
    }

    case "SAVE_START":
      return { ...state, saveState: "saving", saveError: undefined };

    case "SAVE_OK":
      return {
        ...state,
        saveState: "saved",
        savedAt: action.at,
        ...(action.reason === "auto" ? { lastAutoSavedAt: action.at } : {}),
        dirty: false,
        savedSnapshot: serializeDoc(state.pages, state.theme),
        saveError: undefined,
        toasts: toast(state, {
          tone: "success",
          title: action.reason === "auto" ? "已自动保存草稿" : "草稿已保存",
          detail: `服务端返回时间 ${action.at}`,
        }),
      };

    case "SAVE_FAIL":
      return { ...state, saveState: "failed", saveError: action.error, dirty: true };

    case "CONFLICT":
      return { ...state, saveState: "conflict", saveError: action.error };

    case "SAVE_STATE":
      return { ...state, saveState: action.state };

    case "SET_AUTOSAVE":
      return { ...state, autoSave: action.enabled };

    case "PENDING":
      return { ...state, pending: action.key };

    case "PAGE_ADDED": {
      const pages = [...state.pages, action.page];
      return { ...commit(state, { pages, activePageId: action.page.id }), status: "ready" };
    }

    case "PAGE_UPDATED": {
      const pages = state.pages.map((p) => (p.id === action.pageId ? { ...p, ...action.patch } : p));
      return { ...state, pages };
    }

    case "PAGE_REMOVED": {
      const pages = state.pages.filter((p) => p.id !== action.pageId);
      const activePageId = state.activePageId === action.pageId ? pages[0]?.id ?? null : state.activePageId;
      return { ...commit(state, { pages, activePageId }), status: pages.length ? "ready" : "empty" };
    }

    case "REORDER_PAGES": {
      const map = new Map(state.pages.map((p) => [p.id, p]));
      const pages = action.pageIds.map((id) => map.get(id)).filter((p): p is PageDoc => Boolean(p));
      return commit(state, { pages });
    }

    case "TOAST":
      return { ...state, toasts: toast(state, action.toast) };

    case "DISMISS_TOAST":
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };

    default:
      return state;
  }
}

/* -------------------------------- 错误归一 -------------------------------- */

export function toEditorError(fail: ApiFail, scope: EditorError["scope"]): EditorError {
  return {
    code: fail.error.code,
    message: fail.error.message,
    requestId: fail.error.request_id,
    retryable: fail.error.retryable,
    scope,
    at: new Date().toISOString(),
  };
}

/* -------------------------------- Hook -------------------------------- */

export interface EditorSession {
  state: SessionState;
  actions: {
    reload: () => Promise<void>;
    save: (reason?: "manual" | "auto") => Promise<boolean>;
    goPage: (pageId: string) => void;
    insertBlock: (type: string, target?: InsertTarget) => void;
    insertPreset: (presetId: string, target?: InsertTarget) => void;
    moveBlock: (id: string, target: InsertTarget) => void;
    removeBlock: (id: string) => void;
    duplicateBlock: (id: string) => void;
    setProp: (id: string, key: string, value: unknown) => void;
    setResponsive: (id: string, device: Device, patch: Record<string, unknown>, remove?: string[]) => void;
    setTheme: (patch: ThemeTokens) => void;
    applyBlocks: (blocks: BlockNode[]) => void;
    select: (ids: string[], options?: { additive?: boolean }) => void;
    /** 批量删除（一次历史记录） */
    removeBlocks: (ids: string[]) => void;
    /** 批量改同一属性（一次历史记录） */
    setPropsMany: (ids: string[], patch: Record<string, unknown>) => void;
    /** 编组：把同父级的选中区块包进容器；不新增区块类型 */
    groupSelection: (ids?: string[]) => void;
    ungroup: (id: string) => void;
    /** 锁定只在本会话生效（schema 无 locked 字段），UI 需标注 */
    toggleLock: (id: string) => void;
    copySelection: () => void;
    paste: () => void;
    toggleVisible: (id: string) => void;
    /** 统一对齐：只对 schema 声明了 align 字段的区块生效 */
    alignSelection: (align: "left" | "center" | "right") => void;
    hover: (id: string | null) => void;
    setDevice: (device: Device) => void;
    setZoom: (zoom: number) => void;
    setTab: (tab: LeftTab) => void;
    undo: () => void;
    redo: () => void;
    publish: (note?: string) => Promise<{ ok: boolean; error?: EditorError }>;
    addPage: (input: { title: string; slug: string; isHome?: boolean }) => Promise<void>;
    duplicatePage: (pageId: string) => Promise<void>;
    movePage: (pageId: string, direction: -1 | 1) => Promise<void>;
    renamePage: (pageId: string, patch: { title?: string; slug?: string }) => Promise<void>;
    deletePage: (pageId: string) => Promise<void>;
    setHome: (pageId: string) => Promise<void>;
    dismissToast: (id: string) => void;
    setAutoSave: (enabled: boolean) => void;
  };
  /** 当前页校验问题（每次渲染重算，含 error 与 warn） */
  issues: ReturnType<typeof validateBlocks>;
}

const EMPTY_ARRAY: Parameters<typeof validateBlocks>[0] = [];

/**
 * 载入策略：
 *  1. 先试真实接口 GET /website/。
 *  2. 有站点 → 取页面列表与首页 blocks。
 *  3. 无站点 → status=empty，引导创建（不自动创建，避免凭空产生数据）。
 *  4. 接口不可达 → 进入 demo 会话，并在 UI 上明确标注"本地演示，未连接后端"。
 */
export function useEditorSession(preferredPageId?: string): EditorSession {
  const [state, dispatch] = React.useReducer(sessionReducer, initialSessionState);
  const stateRef = React.useRef(state);
  stateRef.current = state;

  const applySite = React.useCallback(
    async (site: SiteDoc, demo: boolean) => {
      if (demo) {
        const pages = DEMO_PAGES.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
        const active = preferredPageId && pages.some((p) => p.id === preferredPageId) ? preferredPageId : pages[0].id;
        dispatch({ type: "LOAD_OK", site, pages, activePageId: active, theme: DEMO_THEME, source: "demo" });
        return;
      }
      const pagesRes = await api.listPages(site.id);
      if (!pagesRes.ok) {
        dispatch({ type: "LOAD_FAIL", error: toEditorError(pagesRes, "load") });
        return;
      }
      if (pagesRes.data.length === 0) {
        dispatch({ type: "LOAD_EMPTY" });
        return;
      }
      const order = [...pagesRes.data].sort((a, b) => Number(b.isHome) - Number(a.isHome));
      const targetId = preferredPageId && order.some((p) => p.id === preferredPageId) ? preferredPageId : order[0].id;
      const pageRes = await api.getPage(targetId);
      if (!pageRes.ok) {
        dispatch({ type: "LOAD_FAIL", error: toEditorError(pageRes, "load") });
        return;
      }
      if (!pageRes.data) {
        dispatch({ type: "LOAD_FAIL", error: { code: "WEBSITE_PAGE_NOT_FOUND", message: "页面不存在或无权访问", requestId: pageRes.request_id, retryable: false, scope: "load", at: new Date().toISOString() } });
        return;
      }
      // 其余页面按需加载：先把列表建出来，blocks 留空（进入时再取）
      const pages: PageDoc[] = order.map((p) =>
        p.id === targetId
          ? api.toPageDoc(pageRes.data as api.RemotePage)
          : { id: p.id, slug: p.slug, title: p.title, isHome: p.isHome, status: p.status, blocks: [] }
      );
      dispatch({
        type: "LOAD_OK",
        site,
        pages,
        activePageId: targetId,
        theme: pageRes.data.themeTokens as ThemeTokens,
        source: "live",
      });
    },
    [preferredPageId]
  );

  const reload = React.useCallback(async () => {
    dispatch({ type: "LOAD_START" });
    const res = await api.listSites();
    if (!res.ok) {
      // 后端不可达 → 本地演示；但必须标注出来，且保存/发布仍走真实接口
      const demo = await demoSite();
      await applySite(demo, true);
      dispatch({
        type: "TOAST",
        toast: {
          tone: "warn",
          title: "未连接建站后端，已切换到本地演示会话",
          detail: `${res.error.code} · request_id=${res.error.request_id}`,
        },
      });
      return;
    }
    if (res.data.length === 0) {
      dispatch({ type: "LOAD_EMPTY" });
      return;
    }
    const site = res.data[0];
    await applySite(
      { id: site.id, name: site.name, slug: site.slug, status: site.status, hasRelease: false },
      false
    );
  }, [applySite]);

  React.useEffect(() => {
    void reload();
  }, []);

  /** 切页：live 模式下 blocks 为空时要真正拉取 */
  const goPage = React.useCallback((pageId: string) => {
    const current = stateRef.current;
    const target = current.pages.find((p) => p.id === pageId);
    dispatch({ type: "SET_PAGE", pageId });
    if (!target || target.blocks.length > 0 || current.source === "demo") return;
    void (async () => {
      const res = await api.getPage(pageId);
      if (!res.ok || !res.data) return;
      dispatch({ type: "PAGE_UPDATED", pageId, patch: { blocks: ensureIds(res.data.blocks) } });
    })();
  }, []);

  const save = React.useCallback(async (reason: "manual" | "auto" = "manual") => {
    const current = stateRef.current;
    const page = current.pages.find((p) => p.id === current.activePageId);
    if (!page) return false;
    if (current.source === "demo") {
      if (reason === "manual") {
        dispatch({
          type: "TOAST",
          toast: {
            tone: "warn",
            title: "本地演示会话不支持保存",
            detail: "后端未连接，POST 会失败；请先启动 GCOS API 后刷新。",
          },
        });
        dispatch({ type: "SAVE_STATE", state: "dirty" });
      }
      return false;
    }
    const issues = errorsOnly(validateBlocks(page.blocks));
    if (issues.length > 0) {
      if (reason === "manual") {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: `还有 ${issues.length} 处需要修正`, detail: issues[0].message },
        });
      }
      return false;
    }
    const themeIssues = errorsOnly(validateTheme(current.theme));
    if (themeIssues.length > 0) {
      if (reason === "manual") {
        dispatch({ type: "TOAST", toast: { tone: "error", title: "设计变量不合法", detail: themeIssues[0].message } });
      }
      return false;
    }
    dispatch({ type: "SAVE_START" });
    const res = await api.saveDraft(page.id, page.blocks, current.theme as Record<string, string>);
    if (res.ok) {
      dispatch({
        type: "SAVE_OK",
        at: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
        reason,
      });
      return true;
    }
    const error = toEditorError(res, "save");
    if (res.error.code === "HTTP_409" || res.error.code.includes("CONFLICT")) {
      dispatch({ type: "CONFLICT", error });
    } else {
      dispatch({ type: "SAVE_FAIL", error });
    }
    return false;
  }, []);

  const publish = React.useCallback(async (note?: string) => {
    const current = stateRef.current;
    const page = current.pages.find((p) => p.id === current.activePageId);
    if (!current.site) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "还没有网站", detail: "请先创建网站再发布。" } });
      return { ok: false };
    }
    if (current.source === "demo") {
      dispatch({
        type: "TOAST",
        toast: {
          tone: "warn",
          title: "本地演示会话无法发布",
          detail: "发布必须调用真实 POST /website/:id/publish；后端未连接时不会伪造发布成功。",
        },
      });
      return { ok: false };
    }
    if (current.dirty) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "请先保存草稿再发布", detail: "发布只包含已保存的内容。" } });
      return { ok: false };
    }
    if (page) {
      const issues = errorsOnly(validateBlocks(page.blocks));
      if (issues.length > 0) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "还有校验未通过的内容", detail: `${issues[0].message}（共 ${issues.length} 处）` },
        });
        return { ok: false };
      }
    }
    dispatch({ type: "PENDING", key: "publish" });
    const res = await api.publishSite(current.site.id, note);
    dispatch({ type: "PENDING", key: null });
    if (!res.ok) {
      const error = toEditorError(res, "publish");
      dispatch({ type: "TOAST", toast: { tone: "error", title: "发布失败", detail: `${error.code} · request_id=${error.requestId}` } });
      return { ok: false, error };
    }
    dispatch({ type: "TOAST", toast: { tone: "success", title: "已提交发布", detail: `request_id=${res.request_id}` } });
    return { ok: true };
  }, []);

  const addPage = React.useCallback(
    async (input: { title: string; slug: string; isHome?: boolean }) => {
      const current = stateRef.current;
      if (!current.site || current.source === "demo") {
        // 演示/未建站时：本地新建页面，并明确标注未持久化
        const page: PageDoc = {
          id: uid("page"),
          slug: input.slug,
          title: input.title,
          isHome: Boolean(input.isHome),
          status: "draft",
          blocks: [],
        };
        dispatch({ type: "PAGE_ADDED", page });
        dispatch({
          type: "TOAST",
          toast: { tone: "warn", title: "页面仅存在于当前会话", detail: "未连接后端，刷新后会丢失。" },
        });
        return;
      }
      dispatch({ type: "PENDING", key: "page:create" });
      const res = await api.createPage(current.site.id, input);
      dispatch({ type: "PENDING", key: null });
      if (!res.ok || !res.data) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "创建页面失败", detail: res.ok ? "服务未返回页面" : `${res.error.code} · request_id=${res.error.request_id}` },
        });
        return;
      }
      dispatch({
        type: "PAGE_ADDED",
        page: { id: res.data.id, slug: res.data.slug, title: res.data.title, isHome: res.data.isHome, status: res.data.status, blocks: [] },
      });
    },
    []
  );

  const duplicatePage = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    const src = current.pages.find((p) => p.id === pageId);
    if (!src) return;
    if (current.pages.length >= 50) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "页面数量已达前端上限", detail: "后端也可能有更严格的站点页面上限。" } });
      return;
    }
    const taken = new Set(current.pages.map((p) => p.slug));
    const base = (src.slug || "page").replace(/\/+$/, "");
    let slug = `${base}-copy`;
    let n = 2;
    while (taken.has(slug)) slug = `${base}-copy-${n++}`;
    const title = `${src.title} 副本`;
    const blocks = src.blocks.map(reid);

    if (current.source === "demo" || !current.site) {
      dispatch({
        type: "PAGE_ADDED",
        page: { id: uid("page"), slug, title, isHome: false, status: "draft", blocks },
      });
      dispatch({
        type: "TOAST",
        toast: { tone: "warn", title: "副本仅存在于当前会话", detail: "未连接后端，刷新后会丢失。" },
      });
      return;
    }

    dispatch({ type: "PENDING", key: "page:duplicate" });
    const created = await api.createPage(current.site.id, { slug, title });
    if (!created.ok || !created.data) {
      dispatch({ type: "PENDING", key: null });
      dispatch({
        type: "TOAST",
        toast: {
          tone: "error",
          title: "复制页面失败",
          detail: created.ok ? "服务未返回新页面" : `${created.error.code} · request_id=${created.error.request_id}`,
        },
      });
      return;
    }
    // 页面创建与内容写入是两个契约动作：先把区块写入新页草稿，再更新本地状态。
    const saved = await api.saveDraft(created.data.id, blocks, current.theme as Record<string, string>);
    dispatch({ type: "PENDING", key: null });
    if (!saved.ok) {
      dispatch({
        type: "TOAST",
        toast: {
          tone: "error",
          title: "副本内容写入失败",
          detail: `页面已创建但区块未保存：${saved.error.code} · request_id=${saved.error.request_id}`,
        },
      });
    }
    dispatch({
      type: "PAGE_ADDED",
      page: {
        id: created.data.id,
        slug: created.data.slug || slug,
        title: created.data.title || title,
        isHome: created.data.isHome,
        status: created.data.status,
        blocks,
      },
    });
    dispatch({ type: "TOAST", toast: { tone: saved.ok ? "success" : "warn", title: saved.ok ? "已复制页面" : "已复制页面（内容未保存）" } });
  }, []);

  const movePage = React.useCallback(async (pageId: string, direction: -1 | 1) => {
    const current = stateRef.current;
    const index = current.pages.findIndex((p) => p.id === pageId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.pages.length) return;
    const order = current.pages.map((p) => p.id);
    [order[index], order[target]] = [order[target], order[index]];
    dispatch({ type: "REORDER_PAGES", pageIds: order });
    if (current.source === "demo" || !current.site) return;
    const res = await api.reorderPages(current.site.id, order);
    if (!res.ok) {
      dispatch({
        type: "TOAST",
        toast: { tone: "error", title: "页面顺序未保存", detail: `${res.error.code} · request_id=${res.error.request_id}` },
      });
    }
  }, []);

  const renamePage = React.useCallback(async (pageId: string, patch: { title?: string; slug?: string }) => {
    const current = stateRef.current;
    dispatch({ type: "PAGE_UPDATED", pageId, patch });
    if (current.source === "demo" || !current.site) return;
    const res = await api.renamePage(pageId, patch);
    if (!res.ok) {
      dispatch({
        type: "TOAST",
        toast: { tone: "error", title: "页面设置未保存", detail: `${res.error.code} · request_id=${res.error.request_id}` },
      });
    }
  }, []);

  const deletePage = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    if (current.pages.length <= 1) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "至少要保留一个页面" } });
      return;
    }
    if (current.source !== "demo" && current.site) {
      const res = await api.deletePage(pageId);
      if (!res.ok) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "删除页面失败", detail: `${res.error.code} · request_id=${res.error.request_id}` },
        });
        return;
      }
    }
    dispatch({ type: "PAGE_REMOVED", pageId });
  }, []);

  const setHome = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    if (current.source !== "demo" && current.site) {
      const res = await api.setHomePage(pageId);
      if (!res.ok) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "设为首页失败", detail: `${res.error.code} · request_id=${res.error.request_id}` },
        });
        return;
      }
    }
    dispatch({ type: "SET_PAGE", pageId });
    dispatch({ type: "PAGE_UPDATED", pageId, patch: { isHome: true } });
    dispatch({ type: "TOAST", toast: { tone: "success", title: "已设为首页" } });
  }, []);

  const currentPage = state.pages.find((p) => p.id === state.activePageId);
  const issues = React.useMemo(
    () => (currentPage ? validateBlocks(currentPage.blocks) : validateBlocks(EMPTY_ARRAY)),
    [currentPage]
  );

  const actions = React.useMemo<EditorSession["actions"]>(
    () => ({
      reload,
      save,
      goPage,
      insertBlock: (type, target) => {
        const node = buildBlock(type);
        if (!node) {
          dispatch({ type: "TOAST", toast: { tone: "error", title: `未注册的组件类型：${type}` } });
          return;
        }
        const blocks = currentPage?.blocks ?? [];
        dispatch({ type: "INSERT", node, target: target ?? { parentId: null, index: blocks.length } });
      },
      insertPreset: (presetId, target) => {
        const nodes = buildPreset(presetId);
        if (!nodes || nodes.length === 0) {
          dispatch({ type: "TOAST", toast: { tone: "error", title: `未知的组件组合：${presetId}` } });
          return;
        }
        const blocks = currentPage?.blocks ?? [];
        dispatch({ type: "INSERT_MANY", nodes, target: target ?? { parentId: null, index: blocks.length } });
      },
      moveBlock: (id, target) => dispatch({ type: "MOVE", id, target }),
      removeBlock: (id) => dispatch({ type: "REMOVE", id }),
      duplicateBlock: (id) => dispatch({ type: "DUPLICATE", id }),
      setProp: (id, key, value) => dispatch({ type: "SET_PROPS", id, patch: { [key]: value } }),
      setResponsive: (id, device, patch, remove) => dispatch({ type: "SET_RESPONSIVE", id, device, patch, remove }),
      setTheme: (patch) => dispatch({ type: "SET_THEME", patch }),
      applyBlocks: (blocks) => dispatch({ type: "REPLACE_BLOCKS", blocks }),
      select: (ids, options) => {
        if (!options?.additive) {
          dispatch({ type: "SELECT", ids });
          return;
        }
        const merged = [...stateRef.current.selection];
        for (const id of ids) {
          const at = merged.indexOf(id);
          if (at >= 0) merged.splice(at, 1);
          else merged.push(id);
        }
        dispatch({ type: "SELECT", ids: merged });
      },
      removeBlocks: (ids) => dispatch({ type: "REMOVE_MANY", ids }),
      setPropsMany: (ids, patch) => dispatch({ type: "SET_PROPS_MANY", ids, patch }),
      groupSelection: (ids) => {
        const selection = ids ?? stateRef.current.selection.filter(Boolean);
        if (selection.length < 2) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "至少选中 2 个组件才能编组", detail: "按住 Shift 或 ⌘/Ctrl 点选多个同级组件。" } });
          return;
        }
        dispatch({ type: "GROUP", ids: selection });
      },
      ungroup: (id) => dispatch({ type: "UNGROUP", id }),
      toggleLock: (id) => {
        const current = stateRef.current;
        const already = current.locked.includes(id);
        dispatch({ type: "SET_LOCKED", locked: already ? current.locked.filter((x) => x !== id) : [...current.locked, id] });
        dispatch({
          type: "TOAST",
          toast: {
            tone: "info",
            title: already ? "已解除锁定" : "已锁定该组件",
            detail: already ? undefined : "锁定只在当前会话生效：区块 schema 没有 locked 字段，草稿不会保存锁定状态。",
          },
        });
      },
      copySelection: () => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const ids = current.selection.filter(Boolean);
        if (!page || ids.length === 0) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "没有可复制的组件" } });
          return;
        }
        const flat = flatten(page.blocks);
        const nodes = ids.map((id) => flat.find((f) => f.id === id)?.node).filter((n): n is BlockNode => Boolean(n));
        if (nodes.length === 0) return;
        dispatch({ type: "SET_CLIPBOARD", nodes: nodes.map(cloneDeep) });
        dispatch({ type: "TOAST", toast: { tone: "info", title: `已复制 ${nodes.length} 个组件`, detail: "粘贴会生成新的区块 ID。" } });
      },
      paste: () => {
        const current = stateRef.current;
        const clip = current.clipboard;
        const page = current.pages.find((p) => p.id === current.activePageId);
        if (!clip?.length || !page) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "剪贴板是空的", detail: "先选中组件按 ⌘C / Ctrl+C。" } });
          return;
        }
        dispatch({ type: "INSERT_MANY", nodes: clip.map(reid), target: { parentId: null, index: page.blocks.length } });
      },
      toggleVisible: (id) => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const node = page ? findNode(page.blocks, id)?.node : undefined;
        const nextHidden = !(node?.props?.visible === false);
        dispatch({ type: "SET_PROPS", id, patch: { visible: nextHidden ? false : undefined } });
        dispatch({
          type: "TOAST",
          toast: {
            tone: "info",
            title: nextHidden ? "已隐藏该组件" : "已恢复显示",
            detail: nextHidden ? "隐藏会写入 props.visible，预览与公开站都不渲染；可撤销。" : undefined,
          },
        });
      },
      alignSelection: (align) => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const ids = current.selection.filter(Boolean);
        if (!page || ids.length === 0) return;
        const flat = flatten(page.blocks);
        const supported = ids.filter((id) => {
          const node = flat.find((f) => f.id === id)?.node;
          if (!node) return false;
          const schema = SCHEMA_BY_TYPE.get(node.type);
          return Boolean(schema?.fields.some((f) => f.key === "align"));
        });
        const skipped = ids.length - supported.length;
        if (supported.length === 0) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "选中的组件都不支持对齐", detail: "只有 schema 声明了 align 字段的区块才能统一对齐。" } });
          return;
        }
        dispatch({ type: "SET_PROPS_MANY", ids: supported, patch: { align } });
        const label = align === "left" ? "左对齐" : align === "center" ? "居中" : "右对齐";
        dispatch({
          type: "TOAST",
          toast: {
            tone: "info",
            title: `${supported.length} 个组件已${label}`,
            detail: skipped > 0 ? `跳过 ${skipped} 个没有 align 字段的组件（不会强塞不支持的属性）。` : undefined,
          },
        });
      },
      hover: (id) => dispatch({ type: "HOVER", id }),
      setDevice: (device) => dispatch({ type: "SET_DEVICE", device }),
      setZoom: (zoom) => dispatch({ type: "SET_ZOOM", zoom }),
      setTab: (tab) => dispatch({ type: "SET_TAB", tab }),
      undo: () => dispatch({ type: "UNDO" }),
      redo: () => dispatch({ type: "REDO" }),
      publish,
      addPage,
      duplicatePage,
      movePage,
      renamePage,
      deletePage,
      setHome,
      dismissToast: (id) => dispatch({ type: "DISMISS_TOAST", id }),
      setAutoSave: (enabled) => dispatch({ type: "SET_AUTOSAVE", enabled }),
    }),
    [reload, save, goPage, currentPage, addPage, duplicatePage, movePage, renamePage, deletePage, setHome, publish]
  );

  return { state, actions, issues };
}

async function demoSite(): Promise<SiteDoc> {
  return {
    ...DEMO_SITE,
    hasRelease: true,
  };
}

export { DEMO_PRODUCT_MAP };
export type { ApiOk, ApiResult };
```

## 2. 修改后源码（CURRENT）

> 文件：`apps/web/src/lib/w3/session.ts` — 当前 session.ts 完整文件

```ts
/**
 * W3 编辑器会话状态机。
 *
 * 设计要点（对齐 PRD 第四、十三、十四章）：
 *  - 编辑态、已保存态、已发布态三者分离，任何一方都不冒充另一方。
 *  - 保存成功只认服务端 2xx；失败则保持「未保存」并保留用户编辑。
 *  - 撤销/重做是**编辑会话历史**，不是数据库版本回滚；版本/发布走独立 API。
 *  - 冲突：契约未定义草稿并发控制字段，因此不伪造冲突检测；
 *    仅当服务端返回 409 时进入 conflict 态，并提示「重新载入服务端草稿」。
 */
"use client";

import * as React from "react";

import type { ApiFail, ApiOk, ApiResult } from "@/lib/api-client";

import { DEMO_SITE, DEMO_PAGES, DEMO_THEME, DEMO_PRODUCT_MAP } from "./demo";
import * as api from "./api";
import { CONTAINER_TYPES, MAX_BLOCKS, SCHEMA_BY_TYPE, type Device, type ThemeTokens } from "./registry";
import { cloneDeep, collectRefs, countNodes, duplicateNode, ensureIds, findNode, flatten, groupNodes, insertNode, levelsOf, moveNode, reid, removeMany, removeNode, uid, ungroupNode, updateProps, updatePropsMany, updateResponsive } from "./tree";
import type { BlockNode, EditorError, InsertTarget, LeftTab, PageDoc, SaveState, SiteDoc } from "./types";
import { validateBlocks, validateTheme, errorsOnly } from "./validate";
import { buildBlock } from "./build";
import { buildPreset } from "./presets";

/* -------------------------------- 状态 -------------------------------- */

export interface Toast {
  id: string;
  tone: "info" | "success" | "warn" | "error";
  title: string;
  detail?: string;
}

export interface SessionState {
  status: "loading" | "ready" | "empty" | "error" | "unauthorized";
  /** 会话数据来源：真实后端 or 本地演示（必须在 UI 上显著标注） */
  source: "live" | "demo";
  loadError?: EditorError;
  site: SiteDoc | null;
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
  history: { past: Array<DocSnapshot>; future: Array<DocSnapshot> };
  selection: string[];
  hover: string | null;
  device: Device;
  zoom: number;
  leftTab: LeftTab;
  saveState: SaveState;
  savedAt?: string;
  saveError?: EditorError;
  /** 与最后一次成功保存（或载入）的内容一致则为 false（整体派生值） */
  dirty: boolean;
  savedSnapshot: string;
  /**
   * P28-A1: page-level persistence ledgers.
   * - pageDirty[pageId]: that page has unsaved changes.
   * - pageSavedSnapshot[pageId]: the exact serialized page we last got a 2xx for.
   * - themeDirty / themeSavedSnapshot: theme tokens are tracked separately from
   *   page blocks because the draft API persists them in a different row.
   * - inFlight: immutable snapshot captured at the moment save() fired; a SAVE_OK
   *   may only clear dirty for content that exactly matches what the server took.
   */
  pageDirty: Record<string, boolean>;
  pageSavedSnapshot: Record<string, string>;
  themeDirty: boolean;
  themeSavedSnapshot: string;
  inFlight: {
    pageId: string;
    pageSnapshot: string;
    themeSnapshot: string;
    baseUpdatedAt?: string;
  } | null;
  /** updated_at returned by the last successful save, used as the next base version. */
  pageUpdatedAt: Record<string, string>;
  toasts: Toast[];
  /** 正在进行的页面级操作，用于禁用按钮 */
  pending: string | null;
  /**
   * 锁定状态：Block Schema 没有 locked 字段（46 个白名单键里没有），
   * 因此锁定**只在当前编辑会话内生效**，不写入草稿，也不会被服务端保存。
   * UI 上必须如实标注这一点。
   */
  locked: string[];
  /** 剪贴板：仅内存，不落库；粘贴时重新生成 id */
  clipboard: BlockNode[] | null;
  /** 自动保存开关：只影响真实后端会话，演示会话永不自动写库 */
  autoSave: boolean;
  /** 最近一次自动保存成功时间（手动保存不计入） */
  lastAutoSavedAt?: string;
}

interface DocSnapshot {
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
}

function snapshot(state: SessionState): DocSnapshot {
  return { pages: state.pages, activePageId: state.activePageId, theme: state.theme };
}

export function serializeDoc(pages: PageDoc[], theme: ThemeTokens): string {
  return JSON.stringify({ pages: pages.map((p) => ({ id: p.id, blocks: p.blocks })), theme });
}

/** P28-A1: serialize exactly one page's blocks (immutable content snapshot). */
export function serializePage(page: PageDoc): string {
  return JSON.stringify({ id: page.id, blocks: page.blocks });
}

/** P28-A1: serialize theme tokens on their own (separate dirty ledger). */
export function serializeTheme(theme: ThemeTokens): string {
  return JSON.stringify(theme);
}

export const initialSessionState: SessionState = {
  status: "loading",
  source: "live",
  site: null,
  pages: [],
  activePageId: null,
  theme: {},
  history: { past: [], future: [] },
  selection: [],
  hover: null,
  device: "desktop",
  zoom: 1,
  leftTab: "components",
  saveState: "clean",
  dirty: false,
  savedSnapshot: serializeDoc([], {}),
  pageDirty: {},
  pageSavedSnapshot: {},
  themeDirty: false,
  themeSavedSnapshot: serializeTheme({}),
  inFlight: null,
  pageUpdatedAt: {},
  toasts: [],
  pending: null,
  locked: [],
  clipboard: null,
  autoSave: true,
};

/* -------------------------------- 动作 -------------------------------- */

export type Action =
  | { type: "LOAD_START" }
  | { type: "LOAD_OK"; site: SiteDoc; pages: PageDoc[]; activePageId: string; theme: ThemeTokens; source: "live" | "demo" }
  | { type: "LOAD_EMPTY" }
  | { type: "LOAD_FAIL"; error: EditorError }
  | { type: "SET_PAGE"; pageId: string }
  | { type: "INSERT"; node: BlockNode; target: InsertTarget }
  | { type: "INSERT_MANY"; nodes: BlockNode[]; target: InsertTarget }
  | { type: "MOVE"; id: string; target: InsertTarget }
  | { type: "REMOVE"; id: string }
  | { type: "REMOVE_MANY"; ids: string[] }
  | { type: "SET_PROPS_MANY"; ids: string[]; patch: Record<string, unknown> }
  | { type: "GROUP"; ids: string[] }
  | { type: "UNGROUP"; id: string }
  | { type: "SET_LOCKED"; locked: string[] }
  | { type: "SET_CLIPBOARD"; nodes: BlockNode[] | null }
  | { type: "DUPLICATE"; id: string }
  | { type: "SET_PROPS"; id: string; patch: Record<string, unknown> }
  | { type: "SET_RESPONSIVE"; id: string; device: Device; patch: Record<string, unknown>; remove?: string[] }
  | { type: "SET_THEME"; patch: ThemeTokens }
  | { type: "REPLACE_BLOCKS"; blocks: BlockNode[] }
  | { type: "SELECT"; ids: string[] }
  | { type: "HOVER"; id: string | null }
  | { type: "SET_DEVICE"; device: Device }
  | { type: "SET_ZOOM"; zoom: number }
  | { type: "SET_TAB"; tab: LeftTab }
  | { type: "UNDO" }
  | { type: "REDO" }
  | {
      type: "SAVE_START";
      inFlight: { pageId: string; pageSnapshot: string; themeSnapshot: string; baseUpdatedAt?: string };
    }
  | { type: "SAVE_OK"; at: string; reason?: "manual" | "auto" }
  | {
      type: "SAVE_CONFIRMED";
      at: string;
      reason?: "manual" | "auto";
      pageId: string;
      committedPageSnapshot: string;
      committedThemeSnapshot: string;
      updatedAt?: string;
    }
  | { type: "SAVE_FAIL"; error: EditorError }
  | { type: "SET_AUTOSAVE"; enabled: boolean }
  | { type: "CONFLICT"; error: EditorError }
  | { type: "SAVE_STATE"; state: SaveState }
  | { type: "PENDING"; key: string | null }
  | { type: "PAGE_ADDED"; page: PageDoc }
  | { type: "PAGE_UPDATED"; pageId: string; patch: Partial<PageDoc> }
  | { type: "PAGE_REMOVED"; pageId: string }
  | { type: "REORDER_PAGES"; pageIds: string[] }
  | { type: "TOAST"; toast: Omit<Toast, "id"> }
  | { type: "DISMISS_TOAST"; id: string };

function toast(state: SessionState, t: Omit<Toast, "id">): Toast[] {
  return [...state.toasts.slice(-3), { ...t, id: uid("t") }];
}

/** 提交一次文档变更：写入历史、清空重做、标记未保存。 */
function commit(state: SessionState, next: Partial<DocSnapshot>, options?: { keepSelection?: boolean }): SessionState {
  const prev = snapshot(state);
  const pages = next.pages ?? state.pages;
  const activePageId = next.activePageId ?? state.activePageId;
  const theme = next.theme ?? state.theme;
  const snapshotStr = serializeDoc(pages, theme);
  const selection = options?.keepSelection
    ? state.selection.filter((id) => {
        const page = pages.find((p) => p.id === activePageId);
        return page ? Boolean(findNode(page.blocks, id)) : false;
      })
    : [];
  // P28-A1: recompute page-level ledgers from the NEW state. A page is dirty
  // iff its current serialization differs from its last-confirmed snapshot.
  // Pages not touched by this commit keep their existing dirty flag implicitly
  // because their blocks are unchanged and their snapshot ledger is unchanged.
  const pageDirty = derivePageDirty(pages, state.pageSavedSnapshot, state.pageDirty);
  const themeDirty = serializeTheme(theme) !== state.themeSavedSnapshot;
  const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
  return {
    ...state,
    pages,
    activePageId,
    theme,
    history: { past: [...state.history.past.slice(-59), prev], future: [] },
    dirty,
    pageDirty,
    themeDirty,
    saveState: dirty ? "dirty" : "saved",
    selection,
  };
}

/** P28-A1: derive per-page dirty flags without losing flags for off-screen pages. */
function derivePageDirty(
  pages: PageDoc[],
  saved: Record<string, string>,
  previous: Record<string, boolean>,
): Record<string, boolean> {
  const out: Record<string, boolean> = { ...previous };
  for (const p of pages) {
    const baseline = saved[p.id];
    out[p.id] = baseline === undefined ? Boolean(previous[p.id]) : serializePage(p) !== baseline;
  }
  return out;
}

/**
 * P28-A1: confirm a save using ONLY the immutable snapshot the server accepted.
 * If the user edited during the request, current content no longer equals the
 * committed snapshot, so that page stays dirty and saveState does NOT become
 * "saved" — the classic stale-200 bug is eliminated.
 */
function confirmSave(
  state: SessionState,
  at: string,
  reason?: "manual" | "auto",
  explicit?: { pageId: string; pageSnapshot: string; themeSnapshot: string; updatedAt?: string },
): SessionState {
  const committed = explicit ?? state.inFlight;
  if (!committed) {
    // No snapshot to confirm (e.g. legacy dispatch without save()) — keep dirty.
    return { ...state, saveState: "dirty", saveError: undefined };
  }
  const page = state.pages.find((p) => p.id === committed.pageId);
  const pageSavedSnapshot = { ...state.pageSavedSnapshot, [committed.pageId]: committed.pageSnapshot };
  const pageUpdatedAt = { ...state.pageUpdatedAt };
  const committedUpdatedAt = 'updatedAt' in committed ? committed.updatedAt : undefined;
  if (committedUpdatedAt) pageUpdatedAt[committed.pageId] = committedUpdatedAt;

  // Only clear a page's dirty flag if its CURRENT content still equals what was
  // committed. Edits made while the request was in flight keep it dirty.
  const pageDirty = { ...state.pageDirty };
  if (page) pageDirty[committed.pageId] = serializePage(page) !== committed.pageSnapshot;

  const themeSavedSnapshot = committed.themeSnapshot;
  const themeDirty = serializeTheme(state.theme) !== themeSavedSnapshot;

  const dirty = Object.values(pageDirty).some(Boolean) || themeDirty;
  const savedSnapshot = serializeDoc(state.pages, state.theme);
  return {
    ...state,
    // If new edits landed during the save, stay dirty; never claim "saved".
    saveState: dirty ? "dirty" : "saved",
    savedAt: dirty ? state.savedAt : at,
    ...(reason === "auto" && !dirty ? { lastAutoSavedAt: at } : {}),
    dirty,
    savedSnapshot,
    pageDirty,
    pageSavedSnapshot,
    themeDirty,
    themeSavedSnapshot,
    pageUpdatedAt,
    inFlight: null,
    saveError: undefined,
    toasts: toast(state, {
      tone: dirty ? "warn" : "success",
      title: dirty
        ? "草稿已保存，但期间又有新修改"
        : actionTitle(reason),
      detail: dirty
        ? "刚保存之后你又编辑了内容，这些修改仍未保存。"
        : `服务端返回时间 ${at}`,
    }),
  };
}

function actionTitle(reason?: "manual" | "auto"): string {
  return reason === "auto" ? "已自动保存草稿" : "草稿已保存";
}

function activePage(state: SessionState): PageDoc | undefined {
  return state.pages.find((p) => p.id === state.activePageId);
}

function withActiveBlocks(state: SessionState, blocks: BlockNode[]): PageDoc[] {
  return state.pages.map((p) => (p.id === state.activePageId ? { ...p, blocks } : p));
}

export function sessionReducer(state: SessionState, action: Action): SessionState {
  const page = activePage(state);

  switch (action.type) {
    case "LOAD_START":
      return { ...state, status: "loading", loadError: undefined };

    case "LOAD_OK": {
      const pages = action.pages.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
      const savedSnapshot = serializeDoc(pages, action.theme);
      const pageSavedSnapshot: Record<string, string> = {};
      const pageDirty: Record<string, boolean> = {};
      for (const p of pages) {
        pageSavedSnapshot[p.id] = serializePage(p);
        pageDirty[p.id] = false;
      }
      return {
        ...state,
        status: "ready",
        source: action.source,
        site: action.site,
        pages,
        activePageId: action.activePageId,
        theme: action.theme,
        history: { past: [], future: [] },
        selection: [],
        hover: null,
        saveState: "clean",
        dirty: false,
        savedSnapshot,
        pageDirty,
        pageSavedSnapshot,
        themeDirty: false,
        themeSavedSnapshot: serializeTheme(action.theme),
        inFlight: null,
        pageUpdatedAt: {},
        loadError: undefined,
        saveError: undefined,
      };
    }

    case "LOAD_EMPTY":
      return { ...state, status: "empty", pages: [], site: null };

    case "LOAD_FAIL":
      return { ...state, status: "error", loadError: action.error };

    case "SET_PAGE":
      return {
        ...state,
        activePageId: action.pageId,
        selection: [],
        hover: null,
        // 切页不丢弃未保存修改（草稿仍在内存里），但状态保持 dirty
        saveState: state.dirty ? "dirty" : state.saveState,
      };

    case "INSERT": {
      if (!page) return state;
      if (countNodes(page.blocks) >= MAX_BLOCKS) {
        return {
          ...state,
          toasts: toast(state, {
            tone: "warn",
            title: `单页最多 ${MAX_BLOCKS} 个区块`,
            detail: "请先删除不用的区块，或把内容拆到新页面。",
          }),
        };
      }
      const result = insertNode(page.blocks, action.node, action.target, CONTAINER_TYPES);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法放置", detail: result.reason }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return { ...next, selection: [action.node.id ?? ""] };
    }

    case "INSERT_MANY": {
      if (!page) return state;
      if (action.nodes.length === 0) return state;
      const incoming = action.nodes.reduce((sum, n) => sum + countNodes([n]), 0);
      if (countNodes(page.blocks) + incoming > MAX_BLOCKS) {
        return {
          ...state,
          toasts: toast(state, {
            tone: "warn",
            title: `单页最多 ${MAX_BLOCKS} 个区块`,
            detail: `这个组合会新增 ${incoming} 个区块，请先删除不用的内容或拆到新页面。`,
          }),
        };
      }
      let tree = page.blocks;
      let cursor: InsertTarget = { ...action.target };
      for (const node of action.nodes) {
        const placed = insertNode(tree, node, cursor, CONTAINER_TYPES);
        if (!placed.ok) {
          return { ...state, toasts: toast(state, { tone: "warn", title: "无法放入组合", detail: placed.reason }) };
        }
        tree = placed.tree;
        cursor = { parentId: cursor.parentId, index: cursor.index + 1 };
      }
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return { ...next, selection: [action.nodes[0].id ?? ""] };
    }

    case "MOVE": {
      if (!page) return state;
      const result = moveNode(page.blocks, action.id, action.target, CONTAINER_TYPES);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法移动", detail: result.reason }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return { ...next, selection: [action.id] };
    }

    case "REMOVE": {
      if (!page) return state;
      const { tree, removed } = removeNode(page.blocks, action.id);
      if (!removed) return state;
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: state.selection.filter((id) => id !== action.id),
        toasts: toast(next, { tone: "info", title: "已删除区块", detail: "可用 ⌘Z / Ctrl+Z 撤销" }),
      };
    }

    case "REMOVE_MANY": {
      if (!page) return state;
      const { tree, removed } = removeMany(page.blocks, action.ids);
      if (removed === 0) return state;
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: [],
        toasts: toast(next, { tone: "info", title: `已删除 ${removed} 个区块`, detail: "可用 ⌘Z / Ctrl+Z 撤销" }),
      };
    }

    case "SET_PROPS_MANY": {
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, updatePropsMany(page.blocks, action.ids, action.patch)) }, { keepSelection: true });
    }

    case "GROUP": {
      if (!page) return state;
      const result = groupNodes(page.blocks, action.ids);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法编组", detail: result.reason }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return {
        ...next,
        selection: [result.groupId],
        toasts: toast(next, { tone: "info", title: `已编组 ${action.ids.length} 个组件`, detail: "编组用容器区块实现，没有新增区块类型；可撤销" }),
      };
    }

    case "UNGROUP": {
      if (!page) return state;
      const result = ungroupNode(page.blocks, action.id);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法解组", detail: result.reason }) };
      }
      if (result.released === 0) {
        return { ...state, toasts: toast(state, { tone: "info", title: "这个容器里没有子组件", detail: "空容器解组会直接移除，请用删除操作" }) };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return {
        ...next,
        selection: [],
        toasts: toast(next, { tone: "info", title: `已解组，放出 ${result.released} 个子组件` }),
      };
    }

    case "SET_LOCKED":
      return { ...state, locked: action.locked };

    case "SET_CLIPBOARD":
      return { ...state, clipboard: action.nodes };

    case "DUPLICATE": {
      if (!page) return state;
      const result = duplicateNode(page.blocks, action.id, CONTAINER_TYPES);
      if (!result.ok) {
        return { ...state, toasts: toast(state, { tone: "warn", title: "无法复制", detail: result.reason }) };
      }
      return commit(state, { pages: withActiveBlocks(state, result.tree) });
    }

    case "SET_PROPS": {
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, updateProps(page.blocks, action.id, action.patch)) }, { keepSelection: true });
    }

    case "SET_RESPONSIVE": {
      if (!page) return state;
      const tree = updateResponsive(page.blocks, action.id, action.device, action.patch, action.remove ?? []);
      return commit(state, { pages: withActiveBlocks(state, tree) }, { keepSelection: true });
    }

    case "SET_THEME":
      return commit(state, { theme: { ...state.theme, ...action.patch } });

    case "REPLACE_BLOCKS":
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, ensureIds(action.blocks)) });

    case "SELECT": {
      const ids = action.ids.filter(Boolean);
      const next = state.selection.length === ids.length && state.selection.every((id, i) => id === ids[i]) ? state.selection : ids;
      return { ...state, selection: next };
    }

    case "HOVER":
      return state.hover === action.id ? state : { ...state, hover: action.id };

    case "SET_DEVICE":
      return { ...state, device: action.device };

    case "SET_ZOOM":
      return { ...state, zoom: Math.min(1.5, Math.max(0.5, Number(action.zoom.toFixed(2)))) };

    case "SET_TAB":
      return { ...state, leftTab: action.tab };

    case "UNDO": {
      const prev = state.history.past[state.history.past.length - 1];
      if (!prev) return state;
      const current = snapshot(state);
      const snapshotStr = serializeDoc(prev.pages, prev.theme);
      const pageDirty = derivePageDirty(prev.pages, state.pageSavedSnapshot, state.pageDirty);
      const themeDirty = serializeTheme(prev.theme) !== state.themeSavedSnapshot;
      const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
      return {
        ...state,
        pages: prev.pages,
        activePageId: prev.activePageId,
        theme: prev.theme,
        history: { past: state.history.past.slice(0, -1), future: [current, ...state.history.future].slice(0, 60) },
        selection: [],
        dirty,
        pageDirty,
        themeDirty,
        saveState: dirty ? "dirty" : "saved",
      };
    }

    case "REDO": {
      const next = state.history.future[0];
      if (!next) return state;
      const current = snapshot(state);
      const snapshotStr = serializeDoc(next.pages, next.theme);
      const pageDirty = derivePageDirty(next.pages, state.pageSavedSnapshot, state.pageDirty);
      const themeDirty = serializeTheme(next.theme) !== state.themeSavedSnapshot;
      const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
      return {
        ...state,
        pages: next.pages,
        activePageId: next.activePageId,
        theme: next.theme,
        history: { past: [...state.history.past, current], future: state.history.future.slice(1) },
        selection: [],
        dirty,
        pageDirty,
        themeDirty,
        saveState: dirty ? "dirty" : "saved",
      };
    }

    case "SAVE_START":
      return { ...state, saveState: "saving", saveError: undefined, inFlight: action.inFlight };

    case "SAVE_OK":
      // P28-A1: legacy path — confirm only what was actually in flight.
      return confirmSave(state, action.at, action.reason);

    case "SAVE_CONFIRMED":
      // P28-A1: explicit confirmation carrying the exact committed snapshot.
      return confirmSave(state, action.at, action.reason, {
        pageId: action.pageId,
        pageSnapshot: action.committedPageSnapshot,
        themeSnapshot: action.committedThemeSnapshot,
        updatedAt: action.updatedAt,
      });

    case "SAVE_FAIL":
      // P28-A1: never clear dirty on failure; keep in-flight content dirty.
      return {
        ...state,
        saveState: "failed",
        saveError: action.error,
        dirty: true,
        inFlight: null,
      };

    case "CONFLICT":
      // P28-A1/A2: a version conflict must never be treated as saved, and the
      // local edits stay dirty so the user can reload the server version safely.
      return { ...state, saveState: "conflict", saveError: action.error, dirty: true, inFlight: null };

    case "SAVE_STATE":
      return { ...state, saveState: action.state };

    case "SET_AUTOSAVE":
      return { ...state, autoSave: action.enabled };

    case "PENDING":
      return { ...state, pending: action.key };

    case "PAGE_ADDED": {
      const pages = [...state.pages, action.page];
      return { ...commit(state, { pages, activePageId: action.page.id }), status: "ready" };
    }

    case "PAGE_UPDATED": {
      const pages = state.pages.map((p) => (p.id === action.pageId ? { ...p, ...action.patch } : p));
      return { ...state, pages };
    }

    case "PAGE_REMOVED": {
      const pages = state.pages.filter((p) => p.id !== action.pageId);
      const activePageId = state.activePageId === action.pageId ? pages[0]?.id ?? null : state.activePageId;
      return { ...commit(state, { pages, activePageId }), status: pages.length ? "ready" : "empty" };
    }

    case "REORDER_PAGES": {
      const map = new Map(state.pages.map((p) => [p.id, p]));
      const pages = action.pageIds.map((id) => map.get(id)).filter((p): p is PageDoc => Boolean(p));
      return commit(state, { pages });
    }

    case "TOAST":
      return { ...state, toasts: toast(state, action.toast) };

    case "DISMISS_TOAST":
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };

    default:
      return state;
  }
}

/* -------------------------------- 错误归一 -------------------------------- */

export function toEditorError(fail: ApiFail, scope: EditorError["scope"]): EditorError {
  return {
    code: fail.error.code,
    message: fail.error.message,
    requestId: fail.error.request_id,
    retryable: fail.error.retryable,
    scope,
    at: new Date().toISOString(),
  };
}

/* -------------------------------- Hook -------------------------------- */

export interface EditorSession {
  state: SessionState;
  actions: {
    reload: () => Promise<void>;
    save: (reason?: "manual" | "auto") => Promise<boolean>;
    /** P28-A2: after a 409 conflict, explicitly reload the server draft version. */
    reloadServerDraft: (pageId?: string) => Promise<boolean>;
    goPage: (pageId: string) => void;
    insertBlock: (type: string, target?: InsertTarget) => void;
    insertPreset: (presetId: string, target?: InsertTarget) => void;
    moveBlock: (id: string, target: InsertTarget) => void;
    removeBlock: (id: string) => void;
    duplicateBlock: (id: string) => void;
    setProp: (id: string, key: string, value: unknown) => void;
    setResponsive: (id: string, device: Device, patch: Record<string, unknown>, remove?: string[]) => void;
    setTheme: (patch: ThemeTokens) => void;
    applyBlocks: (blocks: BlockNode[]) => void;
    select: (ids: string[], options?: { additive?: boolean }) => void;
    /** 批量删除（一次历史记录） */
    removeBlocks: (ids: string[]) => void;
    /** 批量改同一属性（一次历史记录） */
    setPropsMany: (ids: string[], patch: Record<string, unknown>) => void;
    /** 编组：把同父级的选中区块包进容器；不新增区块类型 */
    groupSelection: (ids?: string[]) => void;
    ungroup: (id: string) => void;
    /** 锁定只在本会话生效（schema 无 locked 字段），UI 需标注 */
    toggleLock: (id: string) => void;
    copySelection: () => void;
    paste: () => void;
    toggleVisible: (id: string) => void;
    /** 统一对齐：只对 schema 声明了 align 字段的区块生效 */
    alignSelection: (align: "left" | "center" | "right") => void;
    hover: (id: string | null) => void;
    setDevice: (device: Device) => void;
    setZoom: (zoom: number) => void;
    setTab: (tab: LeftTab) => void;
    undo: () => void;
    redo: () => void;
    publish: (note?: string) => Promise<{ ok: boolean; error?: EditorError }>;
    addPage: (input: { title: string; slug: string; isHome?: boolean }) => Promise<void>;
    duplicatePage: (pageId: string) => Promise<void>;
    movePage: (pageId: string, direction: -1 | 1) => Promise<void>;
    renamePage: (pageId: string, patch: { title?: string; slug?: string }) => Promise<void>;
    deletePage: (pageId: string) => Promise<void>;
    setHome: (pageId: string) => Promise<void>;
    dismissToast: (id: string) => void;
    setAutoSave: (enabled: boolean) => void;
  };
  /** 当前页校验问题（每次渲染重算，含 error 与 warn） */
  issues: ReturnType<typeof validateBlocks>;
}

const EMPTY_ARRAY: Parameters<typeof validateBlocks>[0] = [];

/**
 * 载入策略：
 *  1. 先试真实接口 GET /website/。
 *  2. 有站点 → 取页面列表与首页 blocks。
 *  3. 无站点 → status=empty，引导创建（不自动创建，避免凭空产生数据）。
 *  4. 接口不可达 → 进入 demo 会话，并在 UI 上明确标注"本地演示，未连接后端"。
 */
export function useEditorSession(preferredPageId?: string): EditorSession {
  const [state, dispatch] = React.useReducer(sessionReducer, initialSessionState);
  const stateRef = React.useRef(state);
  stateRef.current = state;

  const applySite = React.useCallback(
    async (site: SiteDoc, demo: boolean) => {
      if (demo) {
        const pages = DEMO_PAGES.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
        const active = preferredPageId && pages.some((p) => p.id === preferredPageId) ? preferredPageId : pages[0].id;
        dispatch({ type: "LOAD_OK", site, pages, activePageId: active, theme: DEMO_THEME, source: "demo" });
        return;
      }
      const pagesRes = await api.listPages(site.id);
      if (!pagesRes.ok) {
        dispatch({ type: "LOAD_FAIL", error: toEditorError(pagesRes, "load") });
        return;
      }
      if (pagesRes.data.length === 0) {
        dispatch({ type: "LOAD_EMPTY" });
        return;
      }
      const order = [...pagesRes.data].sort((a, b) => Number(b.isHome) - Number(a.isHome));
      const targetId = preferredPageId && order.some((p) => p.id === preferredPageId) ? preferredPageId : order[0].id;
      const pageRes = await api.getPage(targetId);
      if (!pageRes.ok) {
        dispatch({ type: "LOAD_FAIL", error: toEditorError(pageRes, "load") });
        return;
      }
      if (!pageRes.data) {
        dispatch({ type: "LOAD_FAIL", error: { code: "WEBSITE_PAGE_NOT_FOUND", message: "页面不存在或无权访问", requestId: pageRes.request_id, retryable: false, scope: "load", at: new Date().toISOString() } });
        return;
      }
      // 其余页面按需加载：先把列表建出来，blocks 留空（进入时再取）
      const pages: PageDoc[] = order.map((p) =>
        p.id === targetId
          ? api.toPageDoc(pageRes.data as api.RemotePage)
          : { id: p.id, slug: p.slug, title: p.title, isHome: p.isHome, status: p.status, blocks: [] }
      );
      dispatch({
        type: "LOAD_OK",
        site,
        pages,
        activePageId: targetId,
        theme: pageRes.data.themeTokens as ThemeTokens,
        source: "live",
      });
    },
    [preferredPageId]
  );

  const reload = React.useCallback(async () => {
    dispatch({ type: "LOAD_START" });
    const res = await api.listSites();
    if (!res.ok) {
      // 后端不可达 → 本地演示；但必须标注出来，且保存/发布仍走真实接口
      const demo = await demoSite();
      await applySite(demo, true);
      dispatch({
        type: "TOAST",
        toast: {
          tone: "warn",
          title: "未连接建站后端，已切换到本地演示会话",
          detail: `${res.error.code} · request_id=${res.error.request_id}`,
        },
      });
      return;
    }
    if (res.data.length === 0) {
      dispatch({ type: "LOAD_EMPTY" });
      return;
    }
    const site = res.data[0];
    await applySite(
      { id: site.id, name: site.name, slug: site.slug, status: site.status, hasRelease: false },
      false
    );
  }, [applySite]);

  React.useEffect(() => {
    void reload();
  }, []);

  /** 切页：live 模式下 blocks 为空时要真正拉取 */
  const goPage = React.useCallback((pageId: string) => {
    const current = stateRef.current;
    const target = current.pages.find((p) => p.id === pageId);
    dispatch({ type: "SET_PAGE", pageId });
    if (!target || target.blocks.length > 0 || current.source === "demo") return;
    void (async () => {
      const res = await api.getPage(pageId);
      if (!res.ok || !res.data) return;
      dispatch({ type: "PAGE_UPDATED", pageId, patch: { blocks: ensureIds(res.data.blocks) } });
    })();
  }, []);

  const save = React.useCallback(async (reason: "manual" | "auto" = "manual") => {
    const current = stateRef.current;
    const page = current.pages.find((p) => p.id === current.activePageId);
    if (!page) return false;
    if (current.source === "demo") {
      if (reason === "manual") {
        dispatch({
          type: "TOAST",
          toast: {
            tone: "warn",
            title: "本地演示会话不支持保存",
            detail: "后端未连接，POST 会失败；请先启动 GCOS API 后刷新。",
          },
        });
        dispatch({ type: "SAVE_STATE", state: "dirty" });
      }
      return false;
    }
    const issues = errorsOnly(validateBlocks(page.blocks));
    if (issues.length > 0) {
      if (reason === "manual") {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: `还有 ${issues.length} 处需要修正`, detail: issues[0].message },
        });
      }
      return false;
    }
    const themeIssues = errorsOnly(validateTheme(current.theme));
    if (themeIssues.length > 0) {
      if (reason === "manual") {
        dispatch({ type: "TOAST", toast: { tone: "error", title: "设计变量不合法", detail: themeIssues[0].message } });
      }
      return false;
    }
    // P28-A1: capture an IMMUTABLE content snapshot at the exact moment we fire
    // the request. Deep-clone blocks so later edits cannot mutate what we sent.
    const committedBlocks = JSON.parse(JSON.stringify(page.blocks)) as typeof page.blocks;
    const committedTheme = JSON.parse(JSON.stringify(current.theme)) as Record<string, string>;
    const committedPageSnapshot = JSON.stringify({ id: page.id, blocks: committedBlocks });
    const committedThemeSnapshot = JSON.stringify(committedTheme);
    const baseUpdatedAt = current.pageUpdatedAt[page.id];

    // P28-A1: do not launch a second in-flight save for the same page. This
    // prevents overlapping auto+manual saves from racing on one draft.
    if (current.inFlight && current.inFlight.pageId === page.id) return false;

    dispatch({
      type: "SAVE_START",
      inFlight: {
        pageId: page.id,
        pageSnapshot: committedPageSnapshot,
        themeSnapshot: committedThemeSnapshot,
        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
      },
    });
    const res = await api.saveDraft(page.id, committedBlocks, committedTheme, baseUpdatedAt);
    if (res.ok) {
      const updatedAt =
        res.data && typeof res.data.updated_at === "string" ? res.data.updated_at : undefined;
      dispatch({
        type: "SAVE_CONFIRMED",
        at: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
        reason,
        pageId: page.id,
        committedPageSnapshot,
        committedThemeSnapshot,
        ...(updatedAt ? { updatedAt } : {}),
      });
      return true;
    }
    const error = toEditorError(res, "save");
    if (res.error.code === "HTTP_409" || res.error.code.includes("CONFLICT")) {
      dispatch({ type: "CONFLICT", error });
    } else {
      dispatch({ type: "SAVE_FAIL", error });
    }
    return false;
  }, []);

  /**
   * P28-A2: safely reload the authoritative server version after a conflict.
   * Replaces local pages/theme for the affected page with server data and clears
   * conflict — the user's unsaved edits are intentionally discarded only after
   * an explicit call, never automatically.
   */
  const reloadServerDraft = React.useCallback(async (pageId?: string) => {
    const current = stateRef.current;
    if (!current.site || current.source === "demo") return false;
    const targetId = pageId ?? current.activePageId;
    if (!targetId) return false;
    const res = await api.getPage(targetId);
    if (!res.ok || !res.data) {
      dispatch({ type: "TOAST", toast: { tone: "error", title: "重新加载失败", detail: res.ok ? "页面不存在" : res.error.code } });
      return false;
    }
    const fresh = ensureIds(res.data.blocks);
    dispatch({ type: "PAGE_UPDATED", pageId: targetId, patch: { blocks: fresh } });
    dispatch({ type: "SAVE_STATE", state: "clean" });
    dispatch({ type: "TOAST", toast: { tone: "info", title: "已重新加载服务端草稿", detail: "本地未保存修改已被服务端版本替换" } });
    return true;
  }, []);

  const publish = React.useCallback(async (note?: string) => {
    const current = stateRef.current;
    const page = current.pages.find((p) => p.id === current.activePageId);
    if (!current.site) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "还没有网站", detail: "请先创建网站再发布。" } });
      return { ok: false };
    }
    if (current.source === "demo") {
      dispatch({
        type: "TOAST",
        toast: {
          tone: "warn",
          title: "本地演示会话无法发布",
          detail: "发布必须调用真实 POST /website/:id/publish；后端未连接时不会伪造发布成功。",
        },
      });
      return { ok: false };
    }
    if (current.dirty) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "请先保存草稿再发布", detail: "发布只包含已保存的内容。" } });
      return { ok: false };
    }
    if (page) {
      const issues = errorsOnly(validateBlocks(page.blocks));
      if (issues.length > 0) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "还有校验未通过的内容", detail: `${issues[0].message}（共 ${issues.length} 处）` },
        });
        return { ok: false };
      }
    }
    dispatch({ type: "PENDING", key: "publish" });
    const res = await api.publishSite(current.site.id, note);
    dispatch({ type: "PENDING", key: null });
    if (!res.ok) {
      const error = toEditorError(res, "publish");
      dispatch({ type: "TOAST", toast: { tone: "error", title: "发布失败", detail: `${error.code} · request_id=${error.requestId}` } });
      return { ok: false, error };
    }
    dispatch({ type: "TOAST", toast: { tone: "success", title: "已提交发布", detail: `request_id=${res.request_id}` } });
    return { ok: true };
  }, []);

  const addPage = React.useCallback(
    async (input: { title: string; slug: string; isHome?: boolean }) => {
      const current = stateRef.current;
      if (!current.site || current.source === "demo") {
        // 演示/未建站时：本地新建页面，并明确标注未持久化
        const page: PageDoc = {
          id: uid("page"),
          slug: input.slug,
          title: input.title,
          isHome: Boolean(input.isHome),
          status: "draft",
          blocks: [],
        };
        dispatch({ type: "PAGE_ADDED", page });
        dispatch({
          type: "TOAST",
          toast: { tone: "warn", title: "页面仅存在于当前会话", detail: "未连接后端，刷新后会丢失。" },
        });
        return;
      }
      dispatch({ type: "PENDING", key: "page:create" });
      const res = await api.createPage(current.site.id, input);
      dispatch({ type: "PENDING", key: null });
      if (!res.ok || !res.data) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "创建页面失败", detail: res.ok ? "服务未返回页面" : `${res.error.code} · request_id=${res.error.request_id}` },
        });
        return;
      }
      dispatch({
        type: "PAGE_ADDED",
        page: { id: res.data.id, slug: res.data.slug, title: res.data.title, isHome: res.data.isHome, status: res.data.status, blocks: [] },
      });
    },
    []
  );

  const duplicatePage = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    const src = current.pages.find((p) => p.id === pageId);
    if (!src) return;
    if (current.pages.length >= 50) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "页面数量已达前端上限", detail: "后端也可能有更严格的站点页面上限。" } });
      return;
    }
    const taken = new Set(current.pages.map((p) => p.slug));
    const base = (src.slug || "page").replace(/\/+$/, "");
    let slug = `${base}-copy`;
    let n = 2;
    while (taken.has(slug)) slug = `${base}-copy-${n++}`;
    const title = `${src.title} 副本`;
    const blocks = src.blocks.map(reid);

    if (current.source === "demo" || !current.site) {
      dispatch({
        type: "PAGE_ADDED",
        page: { id: uid("page"), slug, title, isHome: false, status: "draft", blocks },
      });
      dispatch({
        type: "TOAST",
        toast: { tone: "warn", title: "副本仅存在于当前会话", detail: "未连接后端，刷新后会丢失。" },
      });
      return;
    }

    dispatch({ type: "PENDING", key: "page:duplicate" });
    const created = await api.createPage(current.site.id, { slug, title });
    if (!created.ok || !created.data) {
      dispatch({ type: "PENDING", key: null });
      dispatch({
        type: "TOAST",
        toast: {
          tone: "error",
          title: "复制页面失败",
          detail: created.ok ? "服务未返回新页面" : `${created.error.code} · request_id=${created.error.request_id}`,
        },
      });
      return;
    }
    // 页面创建与内容写入是两个契约动作：先把区块写入新页草稿，再更新本地状态。
    const saved = await api.saveDraft(created.data.id, blocks, current.theme as Record<string, string>);
    dispatch({ type: "PENDING", key: null });
    if (!saved.ok) {
      dispatch({
        type: "TOAST",
        toast: {
          tone: "error",
          title: "副本内容写入失败",
          detail: `页面已创建但区块未保存：${saved.error.code} · request_id=${saved.error.request_id}`,
        },
      });
    }
    dispatch({
      type: "PAGE_ADDED",
      page: {
        id: created.data.id,
        slug: created.data.slug || slug,
        title: created.data.title || title,
        isHome: created.data.isHome,
        status: created.data.status,
        blocks,
      },
    });
    dispatch({ type: "TOAST", toast: { tone: saved.ok ? "success" : "warn", title: saved.ok ? "已复制页面" : "已复制页面（内容未保存）" } });
  }, []);

  const movePage = React.useCallback(async (pageId: string, direction: -1 | 1) => {
    const current = stateRef.current;
    const index = current.pages.findIndex((p) => p.id === pageId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.pages.length) return;
    const order = current.pages.map((p) => p.id);
    [order[index], order[target]] = [order[target], order[index]];
    dispatch({ type: "REORDER_PAGES", pageIds: order });
    if (current.source === "demo" || !current.site) return;
    const res = await api.reorderPages(current.site.id, order);
    if (!res.ok) {
      dispatch({
        type: "TOAST",
        toast: { tone: "error", title: "页面顺序未保存", detail: `${res.error.code} · request_id=${res.error.request_id}` },
      });
    }
  }, []);

  const renamePage = React.useCallback(async (pageId: string, patch: { title?: string; slug?: string }) => {
    const current = stateRef.current;
    dispatch({ type: "PAGE_UPDATED", pageId, patch });
    if (current.source === "demo" || !current.site) return;
    const res = await api.renamePage(pageId, patch);
    if (!res.ok) {
      dispatch({
        type: "TOAST",
        toast: { tone: "error", title: "页面设置未保存", detail: `${res.error.code} · request_id=${res.error.request_id}` },
      });
    }
  }, []);

  const deletePage = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    if (current.pages.length <= 1) {
      dispatch({ type: "TOAST", toast: { tone: "warn", title: "至少要保留一个页面" } });
      return;
    }
    if (current.source !== "demo" && current.site) {
      const res = await api.deletePage(pageId);
      if (!res.ok) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "删除页面失败", detail: `${res.error.code} · request_id=${res.error.request_id}` },
        });
        return;
      }
    }
    dispatch({ type: "PAGE_REMOVED", pageId });
  }, []);

  const setHome = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    if (current.source !== "demo" && current.site) {
      const res = await api.setHomePage(pageId);
      if (!res.ok) {
        dispatch({
          type: "TOAST",
          toast: { tone: "error", title: "设为首页失败", detail: `${res.error.code} · request_id=${res.error.request_id}` },
        });
        return;
      }
    }
    dispatch({ type: "SET_PAGE", pageId });
    dispatch({ type: "PAGE_UPDATED", pageId, patch: { isHome: true } });
    dispatch({ type: "TOAST", toast: { tone: "success", title: "已设为首页" } });
  }, []);

  const currentPage = state.pages.find((p) => p.id === state.activePageId);
  const issues = React.useMemo(
    () => (currentPage ? validateBlocks(currentPage.blocks) : validateBlocks(EMPTY_ARRAY)),
    [currentPage]
  );

  const actions = React.useMemo<EditorSession["actions"]>(
    () => ({
      reload,
      save,
      reloadServerDraft,
      goPage,
      insertBlock: (type, target) => {
        const node = buildBlock(type);
        if (!node) {
          dispatch({ type: "TOAST", toast: { tone: "error", title: `未注册的组件类型：${type}` } });
          return;
        }
        const blocks = currentPage?.blocks ?? [];
        dispatch({ type: "INSERT", node, target: target ?? { parentId: null, index: blocks.length } });
      },
      insertPreset: (presetId, target) => {
        const nodes = buildPreset(presetId);
        if (!nodes || nodes.length === 0) {
          dispatch({ type: "TOAST", toast: { tone: "error", title: `未知的组件组合：${presetId}` } });
          return;
        }
        const blocks = currentPage?.blocks ?? [];
        dispatch({ type: "INSERT_MANY", nodes, target: target ?? { parentId: null, index: blocks.length } });
      },
      moveBlock: (id, target) => dispatch({ type: "MOVE", id, target }),
      removeBlock: (id) => dispatch({ type: "REMOVE", id }),
      duplicateBlock: (id) => dispatch({ type: "DUPLICATE", id }),
      setProp: (id, key, value) => dispatch({ type: "SET_PROPS", id, patch: { [key]: value } }),
      setResponsive: (id, device, patch, remove) => dispatch({ type: "SET_RESPONSIVE", id, device, patch, remove }),
      setTheme: (patch) => dispatch({ type: "SET_THEME", patch }),
      applyBlocks: (blocks) => dispatch({ type: "REPLACE_BLOCKS", blocks }),
      select: (ids, options) => {
        if (!options?.additive) {
          dispatch({ type: "SELECT", ids });
          return;
        }
        const merged = [...stateRef.current.selection];
        for (const id of ids) {
          const at = merged.indexOf(id);
          if (at >= 0) merged.splice(at, 1);
          else merged.push(id);
        }
        dispatch({ type: "SELECT", ids: merged });
      },
      removeBlocks: (ids) => dispatch({ type: "REMOVE_MANY", ids }),
      setPropsMany: (ids, patch) => dispatch({ type: "SET_PROPS_MANY", ids, patch }),
      groupSelection: (ids) => {
        const selection = ids ?? stateRef.current.selection.filter(Boolean);
        if (selection.length < 2) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "至少选中 2 个组件才能编组", detail: "按住 Shift 或 ⌘/Ctrl 点选多个同级组件。" } });
          return;
        }
        dispatch({ type: "GROUP", ids: selection });
      },
      ungroup: (id) => dispatch({ type: "UNGROUP", id }),
      toggleLock: (id) => {
        const current = stateRef.current;
        const already = current.locked.includes(id);
        dispatch({ type: "SET_LOCKED", locked: already ? current.locked.filter((x) => x !== id) : [...current.locked, id] });
        dispatch({
          type: "TOAST",
          toast: {
            tone: "info",
            title: already ? "已解除锁定" : "已锁定该组件",
            detail: already ? undefined : "锁定只在当前会话生效：区块 schema 没有 locked 字段，草稿不会保存锁定状态。",
          },
        });
      },
      copySelection: () => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const ids = current.selection.filter(Boolean);
        if (!page || ids.length === 0) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "没有可复制的组件" } });
          return;
        }
        const flat = flatten(page.blocks);
        const nodes = ids.map((id) => flat.find((f) => f.id === id)?.node).filter((n): n is BlockNode => Boolean(n));
        if (nodes.length === 0) return;
        dispatch({ type: "SET_CLIPBOARD", nodes: nodes.map(cloneDeep) });
        dispatch({ type: "TOAST", toast: { tone: "info", title: `已复制 ${nodes.length} 个组件`, detail: "粘贴会生成新的区块 ID。" } });
      },
      paste: () => {
        const current = stateRef.current;
        const clip = current.clipboard;
        const page = current.pages.find((p) => p.id === current.activePageId);
        if (!clip?.length || !page) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "剪贴板是空的", detail: "先选中组件按 ⌘C / Ctrl+C。" } });
          return;
        }
        dispatch({ type: "INSERT_MANY", nodes: clip.map(reid), target: { parentId: null, index: page.blocks.length } });
      },
      toggleVisible: (id) => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const node = page ? findNode(page.blocks, id)?.node : undefined;
        const nextHidden = !(node?.props?.visible === false);
        dispatch({ type: "SET_PROPS", id, patch: { visible: nextHidden ? false : undefined } });
        dispatch({
          type: "TOAST",
          toast: {
            tone: "info",
            title: nextHidden ? "已隐藏该组件" : "已恢复显示",
            detail: nextHidden ? "隐藏会写入 props.visible，预览与公开站都不渲染；可撤销。" : undefined,
          },
        });
      },
      alignSelection: (align) => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const ids = current.selection.filter(Boolean);
        if (!page || ids.length === 0) return;
        const flat = flatten(page.blocks);
        const supported = ids.filter((id) => {
          const node = flat.find((f) => f.id === id)?.node;
          if (!node) return false;
          const schema = SCHEMA_BY_TYPE.get(node.type);
          return Boolean(schema?.fields.some((f) => f.key === "align"));
        });
        const skipped = ids.length - supported.length;
        if (supported.length === 0) {
          dispatch({ type: "TOAST", toast: { tone: "warn", title: "选中的组件都不支持对齐", detail: "只有 schema 声明了 align 字段的区块才能统一对齐。" } });
          return;
        }
        dispatch({ type: "SET_PROPS_MANY", ids: supported, patch: { align } });
        const label = align === "left" ? "左对齐" : align === "center" ? "居中" : "右对齐";
        dispatch({
          type: "TOAST",
          toast: {
            tone: "info",
            title: `${supported.length} 个组件已${label}`,
            detail: skipped > 0 ? `跳过 ${skipped} 个没有 align 字段的组件（不会强塞不支持的属性）。` : undefined,
          },
        });
      },
      hover: (id) => dispatch({ type: "HOVER", id }),
      setDevice: (device) => dispatch({ type: "SET_DEVICE", device }),
      setZoom: (zoom) => dispatch({ type: "SET_ZOOM", zoom }),
      setTab: (tab) => dispatch({ type: "SET_TAB", tab }),
      undo: () => dispatch({ type: "UNDO" }),
      redo: () => dispatch({ type: "REDO" }),
      publish,
      addPage,
      duplicatePage,
      movePage,
      renamePage,
      deletePage,
      setHome,
      dismissToast: (id) => dispatch({ type: "DISMISS_TOAST", id }),
      setAutoSave: (enabled) => dispatch({ type: "SET_AUTOSAVE", enabled }),
    }),
    [reload, save, reloadServerDraft, goPage, currentPage, addPage, duplicatePage, movePage, renamePage, deletePage, setHome, publish]
  );

  return { state, actions, issues };
}

async function demoSite(): Promise<SiteDoc> {
  return {
    ...DEMO_SITE,
    hasRelease: true,
  };
}

export { DEMO_PRODUCT_MAP };
export type { ApiOk, ApiResult };
```

## 3. 核心 diff（session.ts）

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_web_src_lib_w3_session.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/session.ts	2026-12-11 20:55:05.733306700 +0800
+++ apps/web/src/lib/w3/session.ts	2026-12-11 20:59:56.271811000 +0800
@@ -50,9 +50,30 @@
   saveState: SaveState;
   savedAt?: string;
   saveError?: EditorError;
-  /** 与最后一次成功保存（或载入）的内容一致则为 false */
+  /** 与最后一次成功保存（或载入）的内容一致则为 false（整体派生值） */
   dirty: boolean;
   savedSnapshot: string;
+  /**
+   * P28-A1: page-level persistence ledgers.
+   * - pageDirty[pageId]: that page has unsaved changes.
+   * - pageSavedSnapshot[pageId]: the exact serialized page we last got a 2xx for.
+   * - themeDirty / themeSavedSnapshot: theme tokens are tracked separately from
+   *   page blocks because the draft API persists them in a different row.
+   * - inFlight: immutable snapshot captured at the moment save() fired; a SAVE_OK
+   *   may only clear dirty for content that exactly matches what the server took.
+   */
+  pageDirty: Record<string, boolean>;
+  pageSavedSnapshot: Record<string, string>;
+  themeDirty: boolean;
+  themeSavedSnapshot: string;
+  inFlight: {
+    pageId: string;
+    pageSnapshot: string;
+    themeSnapshot: string;
+    baseUpdatedAt?: string;
+  } | null;
+  /** updated_at returned by the last successful save, used as the next base version. */
+  pageUpdatedAt: Record<string, string>;
   toasts: Toast[];
   /** 正在进行的页面级操作，用于禁用按钮 */
   pending: string | null;
@@ -84,6 +105,16 @@
   return JSON.stringify({ pages: pages.map((p) => ({ id: p.id, blocks: p.blocks })), theme });
 }
 
+/** P28-A1: serialize exactly one page's blocks (immutable content snapshot). */
+export function serializePage(page: PageDoc): string {
+  return JSON.stringify({ id: page.id, blocks: page.blocks });
+}
+
+/** P28-A1: serialize theme tokens on their own (separate dirty ledger). */
+export function serializeTheme(theme: ThemeTokens): string {
+  return JSON.stringify(theme);
+}
+
 export const initialSessionState: SessionState = {
   status: "loading",
   source: "live",
@@ -100,6 +131,12 @@
   saveState: "clean",
   dirty: false,
   savedSnapshot: serializeDoc([], {}),
+  pageDirty: {},
+  pageSavedSnapshot: {},
+  themeDirty: false,
+  themeSavedSnapshot: serializeTheme({}),
+  inFlight: null,
+  pageUpdatedAt: {},
   toasts: [],
   pending: null,
   locked: [],
@@ -137,8 +174,20 @@
   | { type: "SET_TAB"; tab: LeftTab }
   | { type: "UNDO" }
   | { type: "REDO" }
-  | { type: "SAVE_START" }
+  | {
+      type: "SAVE_START";
+      inFlight: { pageId: string; pageSnapshot: string; themeSnapshot: string; baseUpdatedAt?: string };
+    }
   | { type: "SAVE_OK"; at: string; reason?: "manual" | "auto" }
+  | {
+      type: "SAVE_CONFIRMED";
+      at: string;
+      reason?: "manual" | "auto";
+      pageId: string;
+      committedPageSnapshot: string;
+      committedThemeSnapshot: string;
+      updatedAt?: string;
+    }
   | { type: "SAVE_FAIL"; error: EditorError }
   | { type: "SET_AUTOSAVE"; enabled: boolean }
   | { type: "CONFLICT"; error: EditorError }
@@ -168,18 +217,105 @@
         return page ? Boolean(findNode(page.blocks, id)) : false;
       })
     : [];
+  // P28-A1: recompute page-level ledgers from the NEW state. A page is dirty
+  // iff its current serialization differs from its last-confirmed snapshot.
+  // Pages not touched by this commit keep their existing dirty flag implicitly
+  // because their blocks are unchanged and their snapshot ledger is unchanged.
+  const pageDirty = derivePageDirty(pages, state.pageSavedSnapshot, state.pageDirty);
+  const themeDirty = serializeTheme(theme) !== state.themeSavedSnapshot;
+  const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
   return {
     ...state,
     pages,
     activePageId,
     theme,
     history: { past: [...state.history.past.slice(-59), prev], future: [] },
-    dirty: snapshotStr !== state.savedSnapshot,
-    saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
+    dirty,
+    pageDirty,
+    themeDirty,
+    saveState: dirty ? "dirty" : "saved",
     selection,
   };
 }
 
+/** P28-A1: derive per-page dirty flags without losing flags for off-screen pages. */
+function derivePageDirty(
+  pages: PageDoc[],
+  saved: Record<string, string>,
+  previous: Record<string, boolean>,
+): Record<string, boolean> {
+  const out: Record<string, boolean> = { ...previous };
+  for (const p of pages) {
+    const baseline = saved[p.id];
+    out[p.id] = baseline === undefined ? Boolean(previous[p.id]) : serializePage(p) !== baseline;
+  }
+  return out;
+}
+
+/**
+ * P28-A1: confirm a save using ONLY the immutable snapshot the server accepted.
+ * If the user edited during the request, current content no longer equals the
+ * committed snapshot, so that page stays dirty and saveState does NOT become
+ * "saved" — the classic stale-200 bug is eliminated.
+ */
+function confirmSave(
+  state: SessionState,
+  at: string,
+  reason?: "manual" | "auto",
+  explicit?: { pageId: string; pageSnapshot: string; themeSnapshot: string; updatedAt?: string },
+): SessionState {
+  const committed = explicit ?? state.inFlight;
+  if (!committed) {
+    // No snapshot to confirm (e.g. legacy dispatch without save()) — keep dirty.
+    return { ...state, saveState: "dirty", saveError: undefined };
+  }
+  const page = state.pages.find((p) => p.id === committed.pageId);
+  const pageSavedSnapshot = { ...state.pageSavedSnapshot, [committed.pageId]: committed.pageSnapshot };
+  const pageUpdatedAt = { ...state.pageUpdatedAt };
+  const committedUpdatedAt = 'updatedAt' in committed ? committed.updatedAt : undefined;
+  if (committedUpdatedAt) pageUpdatedAt[committed.pageId] = committedUpdatedAt;
+
+  // Only clear a page's dirty flag if its CURRENT content still equals what was
+  // committed. Edits made while the request was in flight keep it dirty.
+  const pageDirty = { ...state.pageDirty };
+  if (page) pageDirty[committed.pageId] = serializePage(page) !== committed.pageSnapshot;
+
+  const themeSavedSnapshot = committed.themeSnapshot;
+  const themeDirty = serializeTheme(state.theme) !== themeSavedSnapshot;
+
+  const dirty = Object.values(pageDirty).some(Boolean) || themeDirty;
+  const savedSnapshot = serializeDoc(state.pages, state.theme);
+  return {
+    ...state,
+    // If new edits landed during the save, stay dirty; never claim "saved".
+    saveState: dirty ? "dirty" : "saved",
+    savedAt: dirty ? state.savedAt : at,
+    ...(reason === "auto" && !dirty ? { lastAutoSavedAt: at } : {}),
+    dirty,
+    savedSnapshot,
+    pageDirty,
+    pageSavedSnapshot,
+    themeDirty,
+    themeSavedSnapshot,
+    pageUpdatedAt,
+    inFlight: null,
+    saveError: undefined,
+    toasts: toast(state, {
+      tone: dirty ? "warn" : "success",
+      title: dirty
+        ? "草稿已保存，但期间又有新修改"
+        : actionTitle(reason),
+      detail: dirty
+        ? "刚保存之后你又编辑了内容，这些修改仍未保存。"
+        : `服务端返回时间 ${at}`,
+    }),
+  };
+}
+
+function actionTitle(reason?: "manual" | "auto"): string {
+  return reason === "auto" ? "已自动保存草稿" : "草稿已保存";
+}
+
 function activePage(state: SessionState): PageDoc | undefined {
   return state.pages.find((p) => p.id === state.activePageId);
 }
@@ -198,6 +334,12 @@
     case "LOAD_OK": {
       const pages = action.pages.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
       const savedSnapshot = serializeDoc(pages, action.theme);
+      const pageSavedSnapshot: Record<string, string> = {};
+      const pageDirty: Record<string, boolean> = {};
+      for (const p of pages) {
+        pageSavedSnapshot[p.id] = serializePage(p);
+        pageDirty[p.id] = false;
+      }
       return {
         ...state,
         status: "ready",
@@ -212,6 +354,12 @@
         saveState: "clean",
         dirty: false,
         savedSnapshot,
+        pageDirty,
+        pageSavedSnapshot,
+        themeDirty: false,
+        themeSavedSnapshot: serializeTheme(action.theme),
+        inFlight: null,
+        pageUpdatedAt: {},
         loadError: undefined,
         saveError: undefined,
       };
@@ -407,6 +555,9 @@
       if (!prev) return state;
       const current = snapshot(state);
       const snapshotStr = serializeDoc(prev.pages, prev.theme);
+      const pageDirty = derivePageDirty(prev.pages, state.pageSavedSnapshot, state.pageDirty);
+      const themeDirty = serializeTheme(prev.theme) !== state.themeSavedSnapshot;
+      const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
       return {
         ...state,
         pages: prev.pages,
@@ -414,8 +565,10 @@
         theme: prev.theme,
         history: { past: state.history.past.slice(0, -1), future: [current, ...state.history.future].slice(0, 60) },
         selection: [],
-        dirty: snapshotStr !== state.savedSnapshot,
-        saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
+        dirty,
+        pageDirty,
+        themeDirty,
+        saveState: dirty ? "dirty" : "saved",
       };
     }
 
@@ -424,6 +577,9 @@
       if (!next) return state;
       const current = snapshot(state);
       const snapshotStr = serializeDoc(next.pages, next.theme);
+      const pageDirty = derivePageDirty(next.pages, state.pageSavedSnapshot, state.pageDirty);
+      const themeDirty = serializeTheme(next.theme) !== state.themeSavedSnapshot;
+      const dirty = snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
       return {
         ...state,
         pages: next.pages,
@@ -431,35 +587,43 @@
         theme: next.theme,
         history: { past: [...state.history.past, current], future: state.history.future.slice(1) },
         selection: [],
-        dirty: snapshotStr !== state.savedSnapshot,
-        saveState: snapshotStr === state.savedSnapshot ? "saved" : "dirty",
+        dirty,
+        pageDirty,
+        themeDirty,
+        saveState: dirty ? "dirty" : "saved",
       };
     }
 
     case "SAVE_START":
-      return { ...state, saveState: "saving", saveError: undefined };
+      return { ...state, saveState: "saving", saveError: undefined, inFlight: action.inFlight };
 
     case "SAVE_OK":
+      // P28-A1: legacy path — confirm only what was actually in flight.
+      return confirmSave(state, action.at, action.reason);
+
+    case "SAVE_CONFIRMED":
+      // P28-A1: explicit confirmation carrying the exact committed snapshot.
+      return confirmSave(state, action.at, action.reason, {
+        pageId: action.pageId,
+        pageSnapshot: action.committedPageSnapshot,
+        themeSnapshot: action.committedThemeSnapshot,
+        updatedAt: action.updatedAt,
+      });
+
+    case "SAVE_FAIL":
+      // P28-A1: never clear dirty on failure; keep in-flight content dirty.
       return {
         ...state,
-        saveState: "saved",
-        savedAt: action.at,
-        ...(action.reason === "auto" ? { lastAutoSavedAt: action.at } : {}),
-        dirty: false,
-        savedSnapshot: serializeDoc(state.pages, state.theme),
-        saveError: undefined,
-        toasts: toast(state, {
-          tone: "success",
-          title: action.reason === "auto" ? "已自动保存草稿" : "草稿已保存",
-          detail: `服务端返回时间 ${action.at}`,
-        }),
+        saveState: "failed",
+        saveError: action.error,
+        dirty: true,
+        inFlight: null,
       };
 
-    case "SAVE_FAIL":
-      return { ...state, saveState: "failed", saveError: action.error, dirty: true };
-
     case "CONFLICT":
-      return { ...state, saveState: "conflict", saveError: action.error };
+      // P28-A1/A2: a version conflict must never be treated as saved, and the
+      // local edits stay dirty so the user can reload the server version safely.
+      return { ...state, saveState: "conflict", saveError: action.error, dirty: true, inFlight: null };
 
     case "SAVE_STATE":
       return { ...state, saveState: action.state };
@@ -523,6 +687,8 @@
   actions: {
     reload: () => Promise<void>;
     save: (reason?: "manual" | "auto") => Promise<boolean>;
+    /** P28-A2: after a 409 conflict, explicitly reload the server draft version. */
+    reloadServerDraft: (pageId?: string) => Promise<boolean>;
     goPage: (pageId: string) => void;
     insertBlock: (type: string, target?: InsertTarget) => void;
     insertPreset: (presetId: string, target?: InsertTarget) => void;
@@ -708,13 +874,39 @@
       }
       return false;
     }
-    dispatch({ type: "SAVE_START" });
-    const res = await api.saveDraft(page.id, page.blocks, current.theme as Record<string, string>);
+    // P28-A1: capture an IMMUTABLE content snapshot at the exact moment we fire
+    // the request. Deep-clone blocks so later edits cannot mutate what we sent.
+    const committedBlocks = JSON.parse(JSON.stringify(page.blocks)) as typeof page.blocks;
+    const committedTheme = JSON.parse(JSON.stringify(current.theme)) as Record<string, string>;
+    const committedPageSnapshot = JSON.stringify({ id: page.id, blocks: committedBlocks });
+    const committedThemeSnapshot = JSON.stringify(committedTheme);
+    const baseUpdatedAt = current.pageUpdatedAt[page.id];
+
+    // P28-A1: do not launch a second in-flight save for the same page. This
+    // prevents overlapping auto+manual saves from racing on one draft.
+    if (current.inFlight && current.inFlight.pageId === page.id) return false;
+
+    dispatch({
+      type: "SAVE_START",
+      inFlight: {
+        pageId: page.id,
+        pageSnapshot: committedPageSnapshot,
+        themeSnapshot: committedThemeSnapshot,
+        ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
+      },
+    });
+    const res = await api.saveDraft(page.id, committedBlocks, committedTheme, baseUpdatedAt);
     if (res.ok) {
+      const updatedAt =
+        res.data && typeof res.data.updated_at === "string" ? res.data.updated_at : undefined;
       dispatch({
-        type: "SAVE_OK",
+        type: "SAVE_CONFIRMED",
         at: new Date().toLocaleTimeString("zh-CN", { hour12: false }),
         reason,
+        pageId: page.id,
+        committedPageSnapshot,
+        committedThemeSnapshot,
+        ...(updatedAt ? { updatedAt } : {}),
       });
       return true;
     }
@@ -727,6 +919,29 @@
     return false;
   }, []);
 
+  /**
+   * P28-A2: safely reload the authoritative server version after a conflict.
+   * Replaces local pages/theme for the affected page with server data and clears
+   * conflict — the user's unsaved edits are intentionally discarded only after
+   * an explicit call, never automatically.
+   */
+  const reloadServerDraft = React.useCallback(async (pageId?: string) => {
+    const current = stateRef.current;
+    if (!current.site || current.source === "demo") return false;
+    const targetId = pageId ?? current.activePageId;
+    if (!targetId) return false;
+    const res = await api.getPage(targetId);
+    if (!res.ok || !res.data) {
+      dispatch({ type: "TOAST", toast: { tone: "error", title: "重新加载失败", detail: res.ok ? "页面不存在" : res.error.code } });
+      return false;
+    }
+    const fresh = ensureIds(res.data.blocks);
+    dispatch({ type: "PAGE_UPDATED", pageId: targetId, patch: { blocks: fresh } });
+    dispatch({ type: "SAVE_STATE", state: "clean" });
+    dispatch({ type: "TOAST", toast: { tone: "info", title: "已重新加载服务端草稿", detail: "本地未保存修改已被服务端版本替换" } });
+    return true;
+  }, []);
+
   const publish = React.useCallback(async (note?: string) => {
     const current = stateRef.current;
     const page = current.pages.find((p) => p.id === current.activePageId);
@@ -955,6 +1170,7 @@
     () => ({
       reload,
       save,
+      reloadServerDraft,
       goPage,
       insertBlock: (type, target) => {
         const node = buildBlock(type);
@@ -1101,7 +1317,7 @@
       dismissToast: (id) => dispatch({ type: "DISMISS_TOAST", id }),
       setAutoSave: (enabled) => dispatch({ type: "SET_AUTOSAVE", enabled }),
     }),
-    [reload, save, goPage, currentPage, addPage, duplicatePage, movePage, renamePage, deletePage, setHome, publish]
+    [reload, save, reloadServerDraft, goPage, currentPage, addPage, duplicatePage, movePage, renamePage, deletePage, setHome, publish]
   );
 
   return { state, actions, issues };
```

## 4. API 修改前后与 diff
### 4.1 修改前 api.ts（BEFORE 快照）
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\before_snapshot\apps\web\src\lib\w3\api.ts`

```ts
/**
 * W3 建站内核 API 适配层。
 *
 * 所有路径来自 src/lib/api-endpoints.ts（由 OpenAPI 契约生成），不手写字符串。
 *
 * ⚠️ 契约缺口（见 docs/w3/00_SOURCE_ALIGNMENT.md）：
 *   03_API_CONTRACT 中这些接口统一返回 OkResponse，`data` 的具体字段**未定义**。
 *   因此本层对响应做「宽容解析」：识别常见包装（数组 / {items} / {pages} / {website}），
 *   字段缺失时保留空值并在 UI 上呈现为「未知」，绝不编造状态或数值。
 *   一旦真实后端返回字段与猜测不同，只需要改这里的 normalize 函数。
 */
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { apiDelete, apiGet, apiPatch, apiPost, type ApiResult } from '@/lib/api-client';

import {
  parsePublishState,
  parseReleaseSummaries,
  type PublishState,
  type ReleaseSummary,
} from './release-view';
import { SCHEMA_BY_TYPE } from './registry';
import type { BlockNode, PageDoc, PageStatus, SiteDoc } from './types';

export type { PublishState, ReleaseSummary } from './release-view';

/* ------------------------------ 通用解析 ------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 从 data 里找出第一个数组型字段（数组本身 / items / pages / websites / list / data） */
function pickArray(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  const record = asRecord(data);
  if (!record) return [];
  for (const key of ['items', 'pages', 'websites', 'list', 'results', 'rows', 'data']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function pickString(record: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
}

function pickBool(record: Record<string, unknown>, keys: string[], fallback = false): boolean {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return fallback;
}

/** blocks 可能是数组、也可能是 JSON 字符串（不同实现都见过），两种都接受。 */
export function parseBlocks(input: unknown): BlockNode[] {
  let value = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.map((node, index) => normalizeBlock(node, `b${index}`));
}

function normalizeBlock(node: unknown, fallbackId: string): BlockNode {
  const record = asRecord(node) ?? {};
  const type = typeof record.type === 'string' ? record.type : '';
  const propsSource = asRecord(record.props) ?? asRecord(record.data) ?? {};
  const children = Array.isArray(record.children)
    ? record.children.map((child, i) => normalizeBlock(child, `${fallbackId}_${i}`))
    : undefined;
  const id = typeof record.id === 'string' && record.id ? record.id : fallbackId;
  return {
    id,
    type,
    ...(typeof record.v === 'number' ? { v: record.v } : {}),
    props: propsSource,
    ...(children && children.length > 0 ? { children } : {}),
  };
}

/** 未知类型统计：用于在编辑器里提示「服务端有前端尚未支持的类型」。 */
export function unknownTypes(blocks: BlockNode[]): string[] {
  const out = new Set<string>();
  const walk = (list: BlockNode[]) => {
    for (const node of list) {
      if (!SCHEMA_BY_TYPE.has(node.type)) out.add(node.type || '(空类型)');
      if (node.children?.length) walk(node.children);
    }
  };
  walk(blocks);
  return [...out];
}

/* ------------------------------ 站点与页面 ------------------------------ */

export interface SiteSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
}

function normalizeSite(raw: unknown): SiteSummary | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = pickString(record, ['id', 'websiteId', 'website_id']);
  if (!id) return null;
  return {
    id,
    name: pickString(record, ['name', 'title'], '未命名网站'),
    slug: pickString(record, ['slug']),
    status: pickString(record, ['status', 'state'], 'unknown'),
  };
}

export async function listSites(): Promise<ApiResult<SiteSummary[]>> {
  const res = await apiGet<unknown>(API_PATHS.website.website_get);
  if (!res.ok) return res;
  // P27-FIX-01: GET /website resolves to getMine(). A tenant has at most one
  // website, so the backend returns a SINGLE website object (or null), not an
  // array. pickArray() alone turned that object into [] and the editor falsely
  // reported "还没有网站" for every real merchant. Accept both shapes here
  // (local fix only; the shared pickArray stays strict for templates/pages/files).
  let raw = pickArray(res.data);
  if (raw.length === 0) {
    const single = asRecord(res.data);
    if (single && typeof single.id === 'string' && single.id.length > 0) {
      raw = [single];
    }
  }
  const sites = raw.map(normalizeSite).filter((s): s is SiteSummary => s !== null);
  return { ...res, data: sites };
}

export async function createSite(input: {
  name: string;
  slug: string;
  pageTitle?: string;
  pageSlug?: string;
}): Promise<ApiResult<SiteSummary | null>> {
  const res = await apiPost<unknown>(API_PATHS.website.website_post, input);
  if (!res.ok) return res;
  const record = asRecord(res.data);
  const site = record ? normalizeSite(record.website ?? record) : null;
  return { ...res, data: site };
}

export interface PageSummary {
  id: string;
  slug: string;
  title: string;
  isHome: boolean;
  status: PageStatus;
}

function normalizeStatus(raw: string): PageStatus {
  if (raw === 'published' || raw === 'draft') return raw;
  return 'unknown';
}

function normalizePageSummary(raw: unknown, index: number): PageSummary | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = pickString(record, ['id', 'pageId', 'page_id']);
  if (!id) return null;
  return {
    id,
    slug: pickString(record, ['slug', 'path'], `page-${index + 1}`),
    title: pickString(record, ['title', 'name'], `页面 ${index + 1}`),
    isHome: pickBool(record, ['isHome', 'is_home']),
    status: normalizeStatus(pickString(record, ['status', 'state'])),
  };
}

export async function listPages(websiteId: string): Promise<ApiResult<PageSummary[]>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const pages = pickArray(res.data)
    .map((raw, i) => normalizePageSummary(raw, i))
    .filter((p): p is PageSummary => p !== null);
  return { ...res, data: pages };
}

export interface RemotePage extends PageSummary {
  blocks: BlockNode[];
  themeTokens: Record<string, string>;
}

export async function getPage(pageId: string): Promise<ApiResult<RemotePage | null>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_get, { pageId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const page = asRecord(record.page) ?? record;
  const summary = normalizePageSummary(page, 0);
  if (!summary) return { ...res, data: null };
  const rawBlocks = page.blocks ?? page.draftBlocks ?? page.draft_blocks ?? page.draft;
  const themeSource = asRecord(page.themeTokens ?? page.theme_tokens ?? page.theme) ?? {};
  const themeTokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeSource)) {
    if (typeof value === 'string') themeTokens[key] = value;
  }
  return {
    ...res,
    data: { ...summary, blocks: parseBlocks(rawBlocks), themeTokens },
  };
}

/** 页面 → 编辑文档（统一 id/顺序，避免编辑器出现无 id 节点）。 */
export function toPageDoc(page: RemotePage): PageDoc {
  return {
    id: page.id,
    slug: page.slug,
    title: page.title,
    isHome: page.isHome,
    status: page.status,
    blocks: page.blocks,
  };
}

export async function saveDraft(
  pageId: string,
  blocks: BlockNode[],
  themeTokens: Record<string, string>,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_draft_patch, { pageId });
  return apiPatch<unknown>(path, { blocks, themeTokens });
}

export async function createPage(
  websiteId: string,
  input: { slug: string; title?: string; isHome?: boolean },
): Promise<ApiResult<PageSummary | null>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_post, { websiteId });
  const res = await apiPost<unknown>(path, input);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const page = normalizePageSummary(record.page ?? record, 0);
  return { ...res, data: page };
}

export async function renamePage(
  pageId: string,
  input: { title?: string; slug?: string },
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_patch, { pageId });
  return apiPatch<unknown>(path, input);
}

export async function deletePage(pageId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_delete, { pageId });
  return apiDelete<unknown>(path);
}

export async function setHomePage(pageId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_home_post, { pageId });
  return apiPost<unknown>(path, {});
}

export async function reorderPages(
  websiteId: string,
  pageIds: string[],
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_reorder_post, { websiteId });
  return apiPost<unknown>(path, { pageIds });
}

/* ------------------------------ 发布与版本 ------------------------------ */

export async function getPublishState(websiteId: string): Promise<ApiResult<PublishState>> {
  const path = fillPath(API_PATHS.website.website_websiteId_publish_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  return { ...res, data: parsePublishState(res.data) };
}

export async function publishSite(websiteId: string, note?: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_publish_post, { websiteId });
  return apiPost<unknown>(path, note ? { note } : {});
}

export async function unpublishSite(websiteId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_unpublish_post, { websiteId });
  return apiPost<unknown>(path, {});
}

export async function listReleases(
  websiteId: string,
  currentReleaseId?: string | null,
): Promise<ApiResult<ReleaseSummary[]>> {
  const path = fillPath(API_PATHS.website.website_websiteId_releases_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  return { ...res, data: parseReleaseSummaries(res.data, currentReleaseId) };
}

/** 回滚语义在契约中未说明（无请求体、无版本参数），调用前必须由用户确认。 */
export async function rollbackSite(websiteId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_rollback_post, { websiteId });
  return apiPost<unknown>(path, {});
}

/* ------------------------------ 设置与模板 ------------------------------ */

export interface SiteSettings {
  seoTitle: string;
  seoDescription: string;
  ogImage: string;
  favicon: string;
  themePreset: string;
  raw: unknown;
}

export async function getSettings(websiteId: string): Promise<ApiResult<SiteSettings>> {
  const path = fillPath(API_PATHS.website.website_websiteId_settings_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const settings = asRecord(record.settings) ?? record;
  return {
    ...res,
    data: {
      seoTitle: pickString(settings, ['seoTitle', 'seo_title']),
      seoDescription: pickString(settings, ['seoDescription', 'seo_description']),
      ogImage: pickString(settings, ['ogImage', 'og_image']),
      favicon: pickString(settings, ['favicon']),
      themePreset: pickString(settings, ['themePreset', 'theme_preset']),
      raw: res.data,
    },
  };
}

export async function updateSettings(
  websiteId: string,
  patch: Partial<Omit<SiteSettings, 'raw'>>,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_settings_patch, { websiteId });
  return apiPatch<unknown>(path, patch);
}

export interface TemplateSummary {
  id: string;
  name: string;
  description?: string;
  category?: string;
  pageCount?: number;
  coverUrl?: string;
  isDemo?: boolean;
}

export async function templateGallery(): Promise<ApiResult<TemplateSummary[]>> {
  const res = await apiGet<unknown>(API_PATHS.website.website_templates_gallery_get);
  if (!res.ok) return res;
  const templates = pickArray(res.data)
    .map((raw, index) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'templateId', 'template_id', 'slug']);
      if (!id) return null;
      const pageCount =
        typeof record.pageCount === 'number'
          ? record.pageCount
          : typeof record.pages === 'number'
            ? record.pages
            : Array.isArray(record.pages)
              ? record.pages.length
              : undefined;
      return {
        id,
        name: pickString(record, ['name', 'title'], `模板 ${index + 1}`),
        ...(pickString(record, ['description', 'summary'])
          ? { description: pickString(record, ['description', 'summary']) }
          : {}),
        ...(pickString(record, ['category', 'type'])
          ? { category: pickString(record, ['category', 'type']) }
          : {}),
        ...(pageCount !== undefined ? { pageCount } : {}),
        ...(pickString(record, ['coverUrl', 'cover', 'thumbnail'])
          ? { coverUrl: pickString(record, ['coverUrl', 'cover', 'thumbnail']) }
          : {}),
      };
    })
    .filter((t): t is TemplateSummary => t !== null);
  return { ...res, data: templates };
}

/**
 * 把模板应用到网站。
 * 契约里两个入口的请求体都不清晰（{template: object} / {templateId, websiteId}），
 * 这里采用带 templateId 的那个，并按契约字段名提交；失败原样上报。
 */
export async function importTemplate(
  templateId: string,
  websiteId: string,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_templates_templateId_import_post, { templateId });
  return apiPost<unknown>(path, { templateId, websiteId });
}

export async function themePresets(): Promise<
  ApiResult<Array<{ id: string; name: string; tokens: Record<string, string> }>>
> {
  const res = await apiGet<unknown>(API_PATHS.website.website_theme_presets_get);
  if (!res.ok) return res;
  const presets = pickArray(res.data).map((raw, index) => {
    const record = asRecord(raw) ?? {};
    const tokensSource = asRecord(record.tokens) ?? {};
    const tokens: Record<string, string> = {};
    for (const [key, value] of Object.entries(tokensSource)) {
      if (typeof value === 'string') tokens[key] = value;
    }
    return {
      id: pickString(record, ['id', 'preset', 'key'], `preset-${index}`),
      name: pickString(record, ['name', 'label'], `预设 ${index + 1}`),
      tokens,
    };
  });
  return { ...res, data: presets };
}

/* ------------------------------ 商品与素材 ------------------------------ */

export interface MerchantProduct {
  id: string;
  title: string;
  status?: string;
  priceLabel?: string;
  imageUrl?: string;
  summary?: string;
}

export async function listProducts(): Promise<ApiResult<MerchantProduct[]>> {
  const res = await apiGet<unknown>(API_PATHS.product.products_get);
  if (!res.ok) return res;
  const products = pickArray(res.data)
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'productId', 'product_id']);
      if (!id) return null;
      return {
        id,
        title: pickString(record, ['title', 'name'], '未命名商品'),
        ...(pickString(record, ['status', 'state'])
          ? { status: pickString(record, ['status', 'state']) }
          : {}),
        ...(pickString(record, ['priceLabel', 'price_display'])
          ? { priceLabel: pickString(record, ['priceLabel', 'price_display']) }
          : {}),
        ...(pickString(record, ['imageUrl', 'coverUrl', 'image'])
          ? { imageUrl: pickString(record, ['imageUrl', 'coverUrl', 'image']) }
          : {}),
        ...(pickString(record, ['summary', 'description'])
          ? { summary: pickString(record, ['summary', 'description']) }
          : {}),
      };
    })
    .filter((p): p is MerchantProduct => p !== null);
  return { ...res, data: products };
}

export interface MediaFile {
  id: string;
  name: string;
  url?: string;
  contentType?: string;
  sizeBytes?: number;
  status?: string;
}

export async function listFiles(): Promise<ApiResult<MediaFile[]>> {
  const res = await apiGet<unknown>(API_PATHS.files.files_get);
  if (!res.ok) return res;
  const files = pickArray(res.data)
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'fileId', 'file_id']);
      if (!id) return null;
      return {
        id,
        name: pickString(record, ['name', 'filename'], '未命名文件'),
        ...(pickString(record, ['url', 'publicUrl'])
          ? { url: pickString(record, ['url', 'publicUrl']) }
          : {}),
        ...(pickString(record, ['contentType', 'content_type', 'mime'])
          ? { contentType: pickString(record, ['contentType', 'content_type', 'mime']) }
          : {}),
        ...(typeof record.sizeBytes === 'number' ? { sizeBytes: record.sizeBytes } : {}),
        ...(pickString(record, ['status', 'scanStatus'])
          ? { status: pickString(record, ['status', 'scanStatus']) }
          : {}),
      };
    })
    .filter((f): f is MediaFile => f !== null);
  return { ...res, data: files };
}

/**
 * 上传意图：只申请一次上传凭据。
 * 契约只定义了 {filename, contentType, sizeBytes, purpose}，返回的上传地址字段未定义，
 * 因此本函数返回原始 data 供 UI 判断；拿不到地址时必须显示「未完成上传」，不能假装成功。
 */
export async function createUploadIntent(input: {
  filename: string;
  contentType: string;
  sizeBytes: number;
  purpose: string;
}): Promise<ApiResult<Record<string, unknown>>> {
  const res = await apiPost<unknown>(API_PATHS.files.files_upload_intent_post, input);
  if (!res.ok) return res;
  return { ...res, data: asRecord(res.data) ?? {} };
}

/* ------------------------------ 公开站 ------------------------------ */

export interface PublicWebsite {
  slug: string;
  title: string;
  pages: Array<{ slug: string; title: string; isHome: boolean; blocks: BlockNode[] }>;
  themeTokens: Record<string, string>;
  storeSlug?: string;
}

export async function getPublicWebsite(slug: string): Promise<ApiResult<PublicWebsite | null>> {
  const path = fillPath(API_PATHS.website.public_websites_slug_get, { slug });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const site = asRecord(record.website) ?? record;
  const rawPages = Array.isArray(site.pages) ? site.pages : [];
  const pages = rawPages.map((raw, index) => {
    const page = asRecord(raw) ?? {};
    return {
      slug: pickString(page, ['slug'], index === 0 ? '' : `page-${index + 1}`),
      title: pickString(page, ['title'], `页面 ${index + 1}`),
      isHome: pickBool(page, ['isHome', 'is_home'], index === 0),
      blocks: parseBlocks(page.blocks ?? page.draftBlocks ?? page.content),
    };
  });
  const themeSource = asRecord(site.themeTokens ?? site.theme_tokens ?? site.theme) ?? {};
  const themeTokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeSource)) {
    if (typeof value === 'string') themeTokens[key] = value;
  }
  return {
    ...res,
    data: {
      slug,
      title: pickString(site, ['name', 'title'], slug),
      pages,
      themeTokens,
      ...(pickString(site, ['storeSlug', 'store_slug'])
        ? { storeSlug: pickString(site, ['storeSlug', 'store_slug']) }
        : {}),
    },
  };
}
```
### 4.2 当前 api.ts
> 文件：`apps/web/src/lib/w3/api.ts`

```ts
/**
 * W3 建站内核 API 适配层。
 *
 * 所有路径来自 src/lib/api-endpoints.ts（由 OpenAPI 契约生成），不手写字符串。
 *
 * ⚠️ 契约缺口（见 docs/w3/00_SOURCE_ALIGNMENT.md）：
 *   03_API_CONTRACT 中这些接口统一返回 OkResponse，`data` 的具体字段**未定义**。
 *   因此本层对响应做「宽容解析」：识别常见包装（数组 / {items} / {pages} / {website}），
 *   字段缺失时保留空值并在 UI 上呈现为「未知」，绝不编造状态或数值。
 *   一旦真实后端返回字段与猜测不同，只需要改这里的 normalize 函数。
 */
import { API_PATHS, fillPath } from '@/lib/api-endpoints';
import { apiDelete, apiGet, apiPatch, apiPost, type ApiResult } from '@/lib/api-client';

import {
  parsePublishState,
  parseReleaseSummaries,
  type PublishState,
  type ReleaseSummary,
} from './release-view';
import { SCHEMA_BY_TYPE } from './registry';
import type { BlockNode, PageDoc, PageStatus, SiteDoc } from './types';

export type { PublishState, ReleaseSummary } from './release-view';

/* ------------------------------ 通用解析 ------------------------------ */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 从 data 里找出第一个数组型字段（数组本身 / items / pages / websites / list / data） */
function pickArray(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  const record = asRecord(data);
  if (!record) return [];
  for (const key of ['items', 'pages', 'websites', 'list', 'results', 'rows', 'data']) {
    if (Array.isArray(record[key])) return record[key] as unknown[];
  }
  return [];
}

function pickString(record: Record<string, unknown>, keys: string[], fallback = ''): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value) return value;
  }
  return fallback;
}

function pickBool(record: Record<string, unknown>, keys: string[], fallback = false): boolean {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'boolean') return value;
  }
  return fallback;
}

/** blocks 可能是数组、也可能是 JSON 字符串（不同实现都见过），两种都接受。 */
export function parseBlocks(input: unknown): BlockNode[] {
  let value = input;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(value)) return [];
  return value.map((node, index) => normalizeBlock(node, `b${index}`));
}

function normalizeBlock(node: unknown, fallbackId: string): BlockNode {
  const record = asRecord(node) ?? {};
  const type = typeof record.type === 'string' ? record.type : '';
  const propsSource = asRecord(record.props) ?? asRecord(record.data) ?? {};
  const children = Array.isArray(record.children)
    ? record.children.map((child, i) => normalizeBlock(child, `${fallbackId}_${i}`))
    : undefined;
  const id = typeof record.id === 'string' && record.id ? record.id : fallbackId;
  return {
    id,
    type,
    ...(typeof record.v === 'number' ? { v: record.v } : {}),
    props: propsSource,
    ...(children && children.length > 0 ? { children } : {}),
  };
}

/** 未知类型统计：用于在编辑器里提示「服务端有前端尚未支持的类型」。 */
export function unknownTypes(blocks: BlockNode[]): string[] {
  const out = new Set<string>();
  const walk = (list: BlockNode[]) => {
    for (const node of list) {
      if (!SCHEMA_BY_TYPE.has(node.type)) out.add(node.type || '(空类型)');
      if (node.children?.length) walk(node.children);
    }
  };
  walk(blocks);
  return [...out];
}

/* ------------------------------ 站点与页面 ------------------------------ */

export interface SiteSummary {
  id: string;
  name: string;
  slug: string;
  status: string;
}

function normalizeSite(raw: unknown): SiteSummary | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = pickString(record, ['id', 'websiteId', 'website_id']);
  if (!id) return null;
  return {
    id,
    name: pickString(record, ['name', 'title'], '未命名网站'),
    slug: pickString(record, ['slug']),
    status: pickString(record, ['status', 'state'], 'unknown'),
  };
}

export async function listSites(): Promise<ApiResult<SiteSummary[]>> {
  const res = await apiGet<unknown>(API_PATHS.website.website_get);
  if (!res.ok) return res;
  // P27-FIX-01: GET /website resolves to getMine(). A tenant has at most one
  // website, so the backend returns a SINGLE website object (or null), not an
  // array. pickArray() alone turned that object into [] and the editor falsely
  // reported "还没有网站" for every real merchant. Accept both shapes here
  // (local fix only; the shared pickArray stays strict for templates/pages/files).
  let raw = pickArray(res.data);
  if (raw.length === 0) {
    const single = asRecord(res.data);
    if (single && typeof single.id === 'string' && single.id.length > 0) {
      raw = [single];
    }
  }
  const sites = raw.map(normalizeSite).filter((s): s is SiteSummary => s !== null);
  return { ...res, data: sites };
}

export async function createSite(input: {
  name: string;
  slug: string;
  pageTitle?: string;
  pageSlug?: string;
}): Promise<ApiResult<SiteSummary | null>> {
  const res = await apiPost<unknown>(API_PATHS.website.website_post, input);
  if (!res.ok) return res;
  const record = asRecord(res.data);
  const site = record ? normalizeSite(record.website ?? record) : null;
  return { ...res, data: site };
}

export interface PageSummary {
  id: string;
  slug: string;
  title: string;
  isHome: boolean;
  status: PageStatus;
}

function normalizeStatus(raw: string): PageStatus {
  if (raw === 'published' || raw === 'draft') return raw;
  return 'unknown';
}

function normalizePageSummary(raw: unknown, index: number): PageSummary | null {
  const record = asRecord(raw);
  if (!record) return null;
  const id = pickString(record, ['id', 'pageId', 'page_id']);
  if (!id) return null;
  return {
    id,
    slug: pickString(record, ['slug', 'path'], `page-${index + 1}`),
    title: pickString(record, ['title', 'name'], `页面 ${index + 1}`),
    isHome: pickBool(record, ['isHome', 'is_home']),
    status: normalizeStatus(pickString(record, ['status', 'state'])),
  };
}

export async function listPages(websiteId: string): Promise<ApiResult<PageSummary[]>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const pages = pickArray(res.data)
    .map((raw, i) => normalizePageSummary(raw, i))
    .filter((p): p is PageSummary => p !== null);
  return { ...res, data: pages };
}

export interface RemotePage extends PageSummary {
  blocks: BlockNode[];
  themeTokens: Record<string, string>;
}

export async function getPage(pageId: string): Promise<ApiResult<RemotePage | null>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_get, { pageId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const page = asRecord(record.page) ?? record;
  const summary = normalizePageSummary(page, 0);
  if (!summary) return { ...res, data: null };
  const rawBlocks = page.blocks ?? page.draftBlocks ?? page.draft_blocks ?? page.draft;
  const themeSource = asRecord(page.themeTokens ?? page.theme_tokens ?? page.theme) ?? {};
  const themeTokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeSource)) {
    if (typeof value === 'string') themeTokens[key] = value;
  }
  return {
    ...res,
    data: { ...summary, blocks: parseBlocks(rawBlocks), themeTokens },
  };
}

/** 页面 → 编辑文档（统一 id/顺序，避免编辑器出现无 id 节点）。 */
export function toPageDoc(page: RemotePage): PageDoc {
  return {
    id: page.id,
    slug: page.slug,
    title: page.title,
    isHome: page.isHome,
    status: page.status,
    blocks: page.blocks,
  };
}

export interface SavedDraftResult {
  updated_at?: string;
  [key: string]: unknown;
}

export async function saveDraft(
  pageId: string,
  blocks: BlockNode[],
  themeTokens: Record<string, string>,
  baseUpdatedAt?: string,
): Promise<ApiResult<SavedDraftResult>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_draft_patch, { pageId });
  // P28-A2: carry the optimistic-concurrency base version when known.
  return apiPatch<SavedDraftResult>(path, {
    blocks,
    themeTokens,
    ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
  });
}

export async function createPage(
  websiteId: string,
  input: { slug: string; title?: string; isHome?: boolean },
): Promise<ApiResult<PageSummary | null>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_post, { websiteId });
  const res = await apiPost<unknown>(path, input);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const page = normalizePageSummary(record.page ?? record, 0);
  return { ...res, data: page };
}

export async function renamePage(
  pageId: string,
  input: { title?: string; slug?: string },
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_patch, { pageId });
  return apiPatch<unknown>(path, input);
}

export async function deletePage(pageId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_delete, { pageId });
  return apiDelete<unknown>(path);
}

export async function setHomePage(pageId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_pages_pageId_home_post, { pageId });
  return apiPost<unknown>(path, {});
}

export async function reorderPages(
  websiteId: string,
  pageIds: string[],
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_pages_reorder_post, { websiteId });
  return apiPost<unknown>(path, { pageIds });
}

/* ------------------------------ 发布与版本 ------------------------------ */

export async function getPublishState(websiteId: string): Promise<ApiResult<PublishState>> {
  const path = fillPath(API_PATHS.website.website_websiteId_publish_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  return { ...res, data: parsePublishState(res.data) };
}

export async function publishSite(websiteId: string, note?: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_publish_post, { websiteId });
  return apiPost<unknown>(path, note ? { note } : {});
}

export async function unpublishSite(websiteId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_unpublish_post, { websiteId });
  return apiPost<unknown>(path, {});
}

export async function listReleases(
  websiteId: string,
  currentReleaseId?: string | null,
): Promise<ApiResult<ReleaseSummary[]>> {
  const path = fillPath(API_PATHS.website.website_websiteId_releases_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  return { ...res, data: parseReleaseSummaries(res.data, currentReleaseId) };
}

/** 回滚语义在契约中未说明（无请求体、无版本参数），调用前必须由用户确认。 */
export async function rollbackSite(websiteId: string): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_rollback_post, { websiteId });
  return apiPost<unknown>(path, {});
}

/* ------------------------------ 设置与模板 ------------------------------ */

export interface SiteSettings {
  seoTitle: string;
  seoDescription: string;
  ogImage: string;
  favicon: string;
  themePreset: string;
  raw: unknown;
}

export async function getSettings(websiteId: string): Promise<ApiResult<SiteSettings>> {
  const path = fillPath(API_PATHS.website.website_websiteId_settings_get, { websiteId });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const settings = asRecord(record.settings) ?? record;
  return {
    ...res,
    data: {
      seoTitle: pickString(settings, ['seoTitle', 'seo_title']),
      seoDescription: pickString(settings, ['seoDescription', 'seo_description']),
      ogImage: pickString(settings, ['ogImage', 'og_image']),
      favicon: pickString(settings, ['favicon']),
      themePreset: pickString(settings, ['themePreset', 'theme_preset']),
      raw: res.data,
    },
  };
}

export async function updateSettings(
  websiteId: string,
  patch: Partial<Omit<SiteSettings, 'raw'>>,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_websiteId_settings_patch, { websiteId });
  return apiPatch<unknown>(path, patch);
}

export interface TemplateSummary {
  id: string;
  name: string;
  description?: string;
  category?: string;
  pageCount?: number;
  coverUrl?: string;
  isDemo?: boolean;
}

export async function templateGallery(): Promise<ApiResult<TemplateSummary[]>> {
  const res = await apiGet<unknown>(API_PATHS.website.website_templates_gallery_get);
  if (!res.ok) return res;
  const templates = pickArray(res.data)
    .map((raw, index) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'templateId', 'template_id', 'slug']);
      if (!id) return null;
      const pageCount =
        typeof record.pageCount === 'number'
          ? record.pageCount
          : typeof record.pages === 'number'
            ? record.pages
            : Array.isArray(record.pages)
              ? record.pages.length
              : undefined;
      return {
        id,
        name: pickString(record, ['name', 'title'], `模板 ${index + 1}`),
        ...(pickString(record, ['description', 'summary'])
          ? { description: pickString(record, ['description', 'summary']) }
          : {}),
        ...(pickString(record, ['category', 'type'])
          ? { category: pickString(record, ['category', 'type']) }
          : {}),
        ...(pageCount !== undefined ? { pageCount } : {}),
        ...(pickString(record, ['coverUrl', 'cover', 'thumbnail'])
          ? { coverUrl: pickString(record, ['coverUrl', 'cover', 'thumbnail']) }
          : {}),
      };
    })
    .filter((t): t is TemplateSummary => t !== null);
  return { ...res, data: templates };
}

/**
 * 把模板应用到网站。
 * 契约里两个入口的请求体都不清晰（{template: object} / {templateId, websiteId}），
 * 这里采用带 templateId 的那个，并按契约字段名提交；失败原样上报。
 */
export async function importTemplate(
  templateId: string,
  websiteId: string,
): Promise<ApiResult<unknown>> {
  const path = fillPath(API_PATHS.website.website_templates_templateId_import_post, { templateId });
  return apiPost<unknown>(path, { templateId, websiteId });
}

export async function themePresets(): Promise<
  ApiResult<Array<{ id: string; name: string; tokens: Record<string, string> }>>
> {
  const res = await apiGet<unknown>(API_PATHS.website.website_theme_presets_get);
  if (!res.ok) return res;
  const presets = pickArray(res.data).map((raw, index) => {
    const record = asRecord(raw) ?? {};
    const tokensSource = asRecord(record.tokens) ?? {};
    const tokens: Record<string, string> = {};
    for (const [key, value] of Object.entries(tokensSource)) {
      if (typeof value === 'string') tokens[key] = value;
    }
    return {
      id: pickString(record, ['id', 'preset', 'key'], `preset-${index}`),
      name: pickString(record, ['name', 'label'], `预设 ${index + 1}`),
      tokens,
    };
  });
  return { ...res, data: presets };
}

/* ------------------------------ 商品与素材 ------------------------------ */

export interface MerchantProduct {
  id: string;
  title: string;
  status?: string;
  priceLabel?: string;
  imageUrl?: string;
  summary?: string;
}

export async function listProducts(): Promise<ApiResult<MerchantProduct[]>> {
  const res = await apiGet<unknown>(API_PATHS.product.products_get);
  if (!res.ok) return res;
  const products = pickArray(res.data)
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'productId', 'product_id']);
      if (!id) return null;
      return {
        id,
        title: pickString(record, ['title', 'name'], '未命名商品'),
        ...(pickString(record, ['status', 'state'])
          ? { status: pickString(record, ['status', 'state']) }
          : {}),
        ...(pickString(record, ['priceLabel', 'price_display'])
          ? { priceLabel: pickString(record, ['priceLabel', 'price_display']) }
          : {}),
        ...(pickString(record, ['imageUrl', 'coverUrl', 'image'])
          ? { imageUrl: pickString(record, ['imageUrl', 'coverUrl', 'image']) }
          : {}),
        ...(pickString(record, ['summary', 'description'])
          ? { summary: pickString(record, ['summary', 'description']) }
          : {}),
      };
    })
    .filter((p): p is MerchantProduct => p !== null);
  return { ...res, data: products };
}

export interface MediaFile {
  id: string;
  name: string;
  url?: string;
  contentType?: string;
  sizeBytes?: number;
  status?: string;
}

export async function listFiles(): Promise<ApiResult<MediaFile[]>> {
  const res = await apiGet<unknown>(API_PATHS.files.files_get);
  if (!res.ok) return res;
  const files = pickArray(res.data)
    .map((raw) => {
      const record = asRecord(raw);
      if (!record) return null;
      const id = pickString(record, ['id', 'fileId', 'file_id']);
      if (!id) return null;
      return {
        id,
        name: pickString(record, ['name', 'filename'], '未命名文件'),
        ...(pickString(record, ['url', 'publicUrl'])
          ? { url: pickString(record, ['url', 'publicUrl']) }
          : {}),
        ...(pickString(record, ['contentType', 'content_type', 'mime'])
          ? { contentType: pickString(record, ['contentType', 'content_type', 'mime']) }
          : {}),
        ...(typeof record.sizeBytes === 'number' ? { sizeBytes: record.sizeBytes } : {}),
        ...(pickString(record, ['status', 'scanStatus'])
          ? { status: pickString(record, ['status', 'scanStatus']) }
          : {}),
      };
    })
    .filter((f): f is MediaFile => f !== null);
  return { ...res, data: files };
}

/**
 * 上传意图：只申请一次上传凭据。
 * 契约只定义了 {filename, contentType, sizeBytes, purpose}，返回的上传地址字段未定义，
 * 因此本函数返回原始 data 供 UI 判断；拿不到地址时必须显示「未完成上传」，不能假装成功。
 */
export async function createUploadIntent(input: {
  filename: string;
  contentType: string;
  sizeBytes: number;
  purpose: string;
}): Promise<ApiResult<Record<string, unknown>>> {
  const res = await apiPost<unknown>(API_PATHS.files.files_upload_intent_post, input);
  if (!res.ok) return res;
  return { ...res, data: asRecord(res.data) ?? {} };
}

/* ------------------------------ 公开站 ------------------------------ */

export interface PublicWebsite {
  slug: string;
  title: string;
  pages: Array<{ slug: string; title: string; isHome: boolean; blocks: BlockNode[] }>;
  themeTokens: Record<string, string>;
  storeSlug?: string;
}

export async function getPublicWebsite(slug: string): Promise<ApiResult<PublicWebsite | null>> {
  const path = fillPath(API_PATHS.website.public_websites_slug_get, { slug });
  const res = await apiGet<unknown>(path);
  if (!res.ok) return res;
  const record = asRecord(res.data) ?? {};
  const site = asRecord(record.website) ?? record;
  const rawPages = Array.isArray(site.pages) ? site.pages : [];
  const pages = rawPages.map((raw, index) => {
    const page = asRecord(raw) ?? {};
    return {
      slug: pickString(page, ['slug'], index === 0 ? '' : `page-${index + 1}`),
      title: pickString(page, ['title'], `页面 ${index + 1}`),
      isHome: pickBool(page, ['isHome', 'is_home'], index === 0),
      blocks: parseBlocks(page.blocks ?? page.draftBlocks ?? page.content),
    };
  });
  const themeSource = asRecord(site.themeTokens ?? site.theme_tokens ?? site.theme) ?? {};
  const themeTokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(themeSource)) {
    if (typeof value === 'string') themeTokens[key] = value;
  }
  return {
    ...res,
    data: {
      slug,
      title: pickString(site, ['name', 'title'], slug),
      pages,
      themeTokens,
      ...(pickString(site, ['storeSlug', 'store_slug'])
        ? { storeSlug: pickString(site, ['storeSlug', 'store_slug']) }
        : {}),
    },
  };
}
```
### 4.3 api.ts diff
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_web_src_lib_w3_api.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/web/src/lib/w3/api.ts	2026-12-11 20:55:05.855814400 +0800
+++ apps/web/src/lib/w3/api.ts	2026-12-11 20:57:29.918029300 +0800
@@ -230,13 +230,24 @@
   };
 }
 
+export interface SavedDraftResult {
+  updated_at?: string;
+  [key: string]: unknown;
+}
+
 export async function saveDraft(
   pageId: string,
   blocks: BlockNode[],
   themeTokens: Record<string, string>,
-): Promise<ApiResult<unknown>> {
+  baseUpdatedAt?: string,
+): Promise<ApiResult<SavedDraftResult>> {
   const path = fillPath(API_PATHS.website.website_pages_pageId_draft_patch, { pageId });
-  return apiPatch<unknown>(path, { blocks, themeTokens });
+  // P28-A2: carry the optimistic-concurrency base version when known.
+  return apiPatch<SavedDraftResult>(path, {
+    blocks,
+    themeTokens,
+    ...(baseUpdatedAt ? { baseUpdatedAt } : {}),
+  });
 }
 
 export async function createPage(
```

## 5. DTO / 后端保存服务 / 错误码：修改前后与 diff
### 5.x website.dto.ts 修改前
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\before_snapshot\apps\api\src\website\website.dto.ts`

```ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * Website Builder W1-A DTOs. tenant_id, release pointers, version numbers and
 * immutable flags are NEVER accepted from the client — they are server-derived
 * from SessionGuard membership and the publish pipeline. The global
 * ValidationPipe uses whitelist + forbidNonWhitelisted, so any smuggled field
 * (e.g. tenant_id) is rejected with 400 instead of being trusted.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateWebsiteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'pageSlug must be lowercase ASCII with single hyphens' })
  pageSlug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pageTitle?: string;
}

export class UpdateWebsiteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug?: string;
}

export class CreatePageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isHome?: boolean;
}

export class UpdateDraftDto {
  @IsArray()
  @ArrayMaxSize(100)
  blocks!: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  themeTokens?: Record<string, unknown>;
}

export class PublishDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/* ------------------------- W2 multi-page DTOs --------------------------- */

export class RenamePageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug?: string;
}

export class ReorderPagesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  pageIds!: string[];
}

export class SocialLinkDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Matches(/^[a-z0-9_-]+$/, { message: 'platform must be lowercase ASCII' })
  platform!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  url!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;
}

export class UpdateSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  seoTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  seoDescription?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ogImage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  favicon?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  socialLinks?: SocialLinkDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  themePreset?: string;
}

export class ImportTemplateDto {
  @IsObject()
  template!: Record<string, unknown>;
}

/* ------------------------- W3 template registry DTOs --------------------- */

/**
 * W3: client supplies ONLY a website it owns plus template metadata.
 * tenant_id, id, hash and created_at are always server-derived.
 */
export class SaveTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  websiteId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ImportRegisteredTemplateDto {
  /**
   * Server-side import input. `templateId` is populated ONLY from the URL
   * param by the controller; a client-supplied value in the request body is
   * ignored and never used for tenant/resource resolution. It must therefore
   * be optional at the DTO boundary so a correct request carrying only
   * `websiteId` is not rejected by whitelist validation before the controller
   * can inject the authoritative URL value.
   */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  templateId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  websiteId!: string;
}

/* ------------------------------ View types ------------------------------- */

export interface WebsiteView {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface WebsitePageView {
  id: string;
  tenant_id: string;
  website_id: string;
  slug: string;
  title: string | null;
  is_home: boolean;
  draft_blocks: unknown[];
  /** Website-level theme tokens, attached for the editor (W2). */
  theme_tokens?: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface WebsitePublishView {
  website_id: string;
  tenant_id: string;
  current_release_id: string | null;
  previous_release_id: string | null;
  status: string;
  last_error: string | null;
  published_at: string | null;
  updated_at: string;
}

export interface WebsiteReleaseView {
  id: string;
  tenant_id: string;
  website_id: string;
  release_no: string;
  pages: Array<{ page_id: string; version_id: string }>;
  theme_snapshot: Record<string, string>;
  note: string | null;
  created_at: string;
}

export interface PublishResultView {
  publish: WebsitePublishView;
  release: WebsiteReleaseView;
  warnings: string[];
}

/* ------------------------------- W2 views ------------------------------- */

export interface SiteSettingsView {
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  favicon: string | null;
  socialLinks: Array<{ platform: string; url: string; label?: string }>;
  themePreset: string | null;
  /** Explicit page order (site-local ids), managed by reorderPages. */
  pageOrder?: string[] | null;
  /** Current website theme tokens (draft state), for the palette editor. */
  themeTokens?: Record<string, string>;
}

export interface SiteTemplateView {
  version: number;
  name: string;
  theme: Record<string, string>;
  settings: SiteSettingsView;
  pages: Array<{
    slug: string;
    title: string | null;
    isHome: boolean;
    blocks: unknown[];
  }>;
}

export interface ThemePresetView {
  id: string;
  label: string;
  tokens: Record<string, string>;
}
```
### 5.y website.dto.ts 当前
> 文件：`apps/api/src/website/website.dto.ts`

```ts
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsObject,
  IsOptional,
  IsInt,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

/**
 * Website Builder W1-A DTOs. tenant_id, release pointers, version numbers and
 * immutable flags are NEVER accepted from the client — they are server-derived
 * from SessionGuard membership and the publish pipeline. The global
 * ValidationPipe uses whitelist + forbidNonWhitelisted, so any smuggled field
 * (e.g. tenant_id) is rejected with 400 instead of being trusted.
 */

const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CreateWebsiteDto {
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'pageSlug must be lowercase ASCII with single hyphens' })
  pageSlug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  pageTitle?: string;
}

export class UpdateWebsiteDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug?: string;
}

export class CreatePageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isHome?: boolean;
}

export class UpdateDraftDto {
  @IsArray()
  @ArrayMaxSize(100)
  blocks!: unknown[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsObject()
  themeTokens?: Record<string, unknown>;

  /**
   * P28-A2: optimistic-concurrency guard. When supplied, the server only writes
   * if the page's current updated_at still matches this value; otherwise it
   * returns HTTP 409 so a stale session never silently overwrites another one.
   * Optional for backward compatibility with existing clients.
   */
  @ApiPropertyOptional({ description: 'Base updated_at for optimistic concurrency (ISO string)' })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  baseUpdatedAt?: string;
}

export class PublishDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/* ------------------------- W2 multi-page DTOs --------------------------- */

export class RenamePageDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  title?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug?: string;
}

export class ReorderPagesDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  pageIds!: string[];
}

export class SocialLinkDto {
  @IsString()
  @MinLength(1)
  @MaxLength(30)
  @Matches(/^[a-z0-9_-]+$/, { message: 'platform must be lowercase ASCII' })
  platform!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  url!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  label?: string;
}

export class UpdateSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(200)
  seoTitle?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  seoDescription?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  ogImage?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  favicon?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  socialLinks?: SocialLinkDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(40)
  themePreset?: string;
}

export class ImportTemplateDto {
  @IsObject()
  template!: Record<string, unknown>;
}

/* ------------------------- W3 template registry DTOs --------------------- */

/**
 * W3: client supplies ONLY a website it owns plus template metadata.
 * tenant_id, id, hash and created_at are always server-derived.
 */
export class SaveTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  websiteId!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsString()
  @MinLength(3)
  @MaxLength(40)
  @Matches(SLUG_RE, { message: 'slug must be lowercase ASCII with single hyphens' })
  slug!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}

export class ImportRegisteredTemplateDto {
  /**
   * Server-side import input. `templateId` is populated ONLY from the URL
   * param by the controller; a client-supplied value in the request body is
   * ignored and never used for tenant/resource resolution. It must therefore
   * be optional at the DTO boundary so a correct request carrying only
   * `websiteId` is not rejected by whitelist validation before the controller
   * can inject the authoritative URL value.
   */
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(40)
  templateId?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(40)
  websiteId!: string;
}

/* ------------------------------ View types ------------------------------- */

export interface WebsiteView {
  id: string;
  tenant_id: string;
  store_id: string;
  name: string;
  slug: string;
  status: string;
  created_at: string;
  updated_at: string;
}

export interface WebsitePageView {
  id: string;
  tenant_id: string;
  website_id: string;
  slug: string;
  title: string | null;
  is_home: boolean;
  draft_blocks: unknown[];
  /** Website-level theme tokens, attached for the editor (W2). */
  theme_tokens?: Record<string, string>;
  created_at: string;
  updated_at: string;
}

export interface WebsitePublishView {
  website_id: string;
  tenant_id: string;
  current_release_id: string | null;
  previous_release_id: string | null;
  status: string;
  last_error: string | null;
  published_at: string | null;
  updated_at: string;
}

export interface WebsiteReleaseView {
  id: string;
  tenant_id: string;
  website_id: string;
  release_no: string;
  pages: Array<{ page_id: string; version_id: string }>;
  theme_snapshot: Record<string, string>;
  note: string | null;
  created_at: string;
}

export interface PublishResultView {
  publish: WebsitePublishView;
  release: WebsiteReleaseView;
  warnings: string[];
}

/* ------------------------------- W2 views ------------------------------- */

export interface SiteSettingsView {
  seoTitle: string | null;
  seoDescription: string | null;
  ogImage: string | null;
  favicon: string | null;
  socialLinks: Array<{ platform: string; url: string; label?: string }>;
  themePreset: string | null;
  /** Explicit page order (site-local ids), managed by reorderPages. */
  pageOrder?: string[] | null;
  /** Current website theme tokens (draft state), for the palette editor. */
  themeTokens?: Record<string, string>;
}

export interface SiteTemplateView {
  version: number;
  name: string;
  theme: Record<string, string>;
  settings: SiteSettingsView;
  pages: Array<{
    slug: string;
    title: string | null;
    isHome: boolean;
    blocks: unknown[];
  }>;
}

export interface ThemePresetView {
  id: string;
  label: string;
  tokens: Record<string, string>;
}
```
### 5.z website.dto.ts diff
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_website_website.dto.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.dto.ts	2026-12-11 20:55:06.562957200 +0800
+++ apps/api/src/website/website.dto.ts	2026-12-11 20:55:23.964379400 +0800
@@ -94,6 +94,18 @@
   @IsOptional()
   @IsObject()
   themeTokens?: Record<string, unknown>;
+
+  /**
+   * P28-A2: optimistic-concurrency guard. When supplied, the server only writes
+   * if the page's current updated_at still matches this value; otherwise it
+   * returns HTTP 409 so a stale session never silently overwrites another one.
+   * Optional for backward compatibility with existing clients.
+   */
+  @ApiPropertyOptional({ description: 'Base updated_at for optimistic concurrency (ISO string)' })
+  @IsOptional()
+  @IsString()
+  @MaxLength(64)
+  baseUpdatedAt?: string;
 }
 
 export class PublishDto {
```
### 5.x website.service.ts 修改前
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\before_snapshot\apps\api\src\website\website.service.ts`

```ts
import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import {
  CreatePageDto,
  CreateWebsiteDto,
  PublishDto,
  PublishResultView,
  RenamePageDto,
  ReorderPagesDto,
  SiteSettingsView,
  SiteTemplateView,
  UpdateDraftDto,
  UpdateSettingsDto,
  UpdateWebsiteDto,
  WebsitePageView,
  WebsitePublishView,
  WebsiteReleaseView,
  WebsiteView,
} from './website.dto';
import {
  validateBlocks,
  validateThemeTokens,
  BlockValidationResult,
  ProductReference,
} from './block-registry';
import {
  EMPTY_SITE_SETTINGS,
  SITE_SETTINGS_THEME_NAME,
  SITE_THEME_NAME,
  SiteSettings,
  SiteTemplate,
  buildReleaseSnapshot,
  hasSiteSettings,
  orderPages,
  validateSiteSettings,
  validateTemplate,
} from './site-settings';

/**
 * GCOS Website Builder W1-A — WebsiteService.
 *
 * All access runs through withTenant(pool, {tenantId, userId}) so RLS FORCE is
 * bound via SET LOCAL; tenantId is ALWAYS the server-derived session value
 * passed by the controller (never a client field). Publish/unpublish/rollback
 * are single transactions: version snapshot -> release snapshot -> pointer
 * switch -> public index sync (the last via SECURITY DEFINER trigger). A failure
 * rolls the whole transaction back so the last valid release stays public.
 */

const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'dashboard',
  'login',
  'register',
  'logout',
  'settings',
  'help',
  'support',
  'docs',
  'static',
  'assets',
  'checkout',
  'cart',
  'order',
  'orders',
  'product',
  'products',
  'store',
  'stores',
  'merchant',
  'platform',
  'gcos',
  'mail',
  'ftp',
  'cdn',
  'status',
  'w',
  'privacy',
  'terms',
  'legal',
  'about',
  'blog',
  'news',
]);

function assertSlugAllowed(slug: string): void {
  if (slug.length < 3 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(apiError('VALIDATION_ERROR', 'Slug must be lowercase ASCII 3-40', 'slug')),
    );
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw new BadRequestException(
      JSON.stringify(apiError('VALIDATION_ERROR', 'Slug is reserved', 'slug')),
    );
  }
}

/** Page slugs are site-relative path segments (1-40 chars, no reserved list). */
function assertPageSlug(slug: string): void {
  if (slug.length < 1 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(
        apiError('VALIDATION_ERROR', 'Page slug must be lowercase ASCII 1-40', 'slug'),
      ),
    );
  }
}

function toWebsiteView(row: Record<string, unknown>): WebsiteView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    store_id: row.store_id as string,
    name: row.name as string,
    slug: row.slug as string,
    status: row.status as string,
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toPageView(row: Record<string, unknown>): WebsitePageView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    website_id: row.website_id as string,
    slug: row.slug as string,
    title: (row.title as string | null) ?? null,
    is_home: Boolean(row.is_home),
    draft_blocks: (row.draft_blocks as unknown[]) ?? [],
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toPublishView(row: Record<string, unknown>): WebsitePublishView {
  return {
    website_id: row.website_id as string,
    tenant_id: row.tenant_id as string,
    current_release_id: (row.current_release_id as string | null) ?? null,
    previous_release_id: (row.previous_release_id as string | null) ?? null,
    status: row.status as string,
    last_error: (row.last_error as string | null) ?? null,
    published_at: row.published_at ? new Date(row.published_at as Date).toISOString() : null,
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toReleaseView(row: Record<string, unknown>): WebsiteReleaseView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    website_id: row.website_id as string,
    release_no: String(row.release_no),
    pages: (row.pages as Array<{ page_id: string; version_id: string }>) ?? [],
    theme_snapshot: (row.theme_snapshot as Record<string, string>) ?? {},
    note: (row.note as string | null) ?? null,
    created_at: new Date(row.created_at as Date).toISOString(),
  };
}

@Injectable()
export class WebsiteService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /* --------------------------- Website --------------------------- */

  /** Get the current tenant's primary website (null if not created). */
  async getMine(userId: string, tenantId: string): Promise<WebsiteView | null> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      return (r.rowCount ?? 0) === 0 ? null : toWebsiteView(r.rows[0]);
    });
  }

  /** Create one primary website bound to the tenant's active store (D-01). */
  async createWebsite(
    userId: string,
    tenantId: string,
    dto: CreateWebsiteDto,
  ): Promise<WebsiteView> {
    assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const store = await client.query(
        `SELECT id FROM store WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      if ((store.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_STORE_NOT_FOUND', 'An active store is required', 'store')),
        );
      }
      const storeId = store.rows[0].id as string;
      const siteId = newUlid();
      try {
        await client.query(
          `INSERT INTO website (id, tenant_id, store_id, name, slug, status)
           VALUES ($1,$2,$3,$4,$5,'draft')`,
          [siteId, tenantId, storeId, dto.name, dto.slug],
        );
        // Create the publish row immediately (unpublished) and the first home page.
        await client.query(
          `INSERT INTO website_publish (website_id, tenant_id, status)
           VALUES ($1,$2,'unpublished')`,
          [siteId, tenantId],
        );
        await client.query(
          `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home)
           VALUES ($1,$2,$3,$4,$5,TRUE)`,
          [newUlid(), tenantId, siteId, dto.pageSlug ?? 'home', dto.pageTitle ?? dto.name],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(
              apiError('WEBSITE_SLUG_CONFLICT', 'Slug or primary website already exists', 'create'),
            ),
          );
        }
        throw error;
      }
      const r = await client.query(`SELECT * FROM website WHERE id=$1 AND tenant_id=$2`, [
        siteId,
        tenantId,
      ]);
      return toWebsiteView(r.rows[0]);
    });
  }

  /** Update name / slug of a website owned by the session tenant (RLS enforced). */
  async updateWebsite(
    userId: string,
    tenantId: string,
    id: string,
    dto: UpdateWebsiteDto,
  ): Promise<WebsiteView> {
    if (dto.slug !== undefined) assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [id, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('update');
      try {
        const r = await client.query(
          `UPDATE website SET name=$3, slug=$4, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            id,
            tenantId,
            dto.name ?? (cur.rows[0].name as string),
            dto.slug ?? (cur.rows[0].slug as string),
          ],
        );
        return toWebsiteView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('WEBSITE_SLUG_CONFLICT', 'Slug is already in use', 'update')),
          );
        }
        throw error;
      }
    });
  }

  /** Get publish state for a website (RLS enforced). */
  async getPublish(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2`,
        [websiteId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) throw this.notFound('getPublish');
      return toPublishView(r.rows[0]);
    });
  }

  /* --------------------------- Pages / Draft --------------------------- */

  async createPage(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: CreatePageDto,
  ): Promise<WebsitePageView> {
    assertPageSlug(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const site = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((site.rowCount ?? 0) === 0) throw this.notFound('createPage');
      const id = newUlid();
      try {
        const r = await client.query(
          `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [id, tenantId, websiteId, dto.slug, dto.title ?? null, dto.isHome ?? false],
        );
        return toPageView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('VALIDATION_ERROR', 'Page slug already exists', 'createPage')),
          );
        }
        throw error;
      }
    });
  }

  async getPage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) throw this.notFound('getPage');
      const tokens = await this.readThemeTokens(client, tenantId, r.rows[0].website_id as string);
      return { ...toPageView(r.rows[0]), theme_tokens: tokens };
    });
  }

  /** List pages of a website (RLS enforced), home first, stable sort order. */
  async listPages(userId: string, tenantId: string, websiteId: string): Promise<WebsitePageView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Explicit ownership check -> 404 (fail-closed) instead of an empty list.
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('listPages');
      const r = await client.query(
        `SELECT * FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const settings = await this.readSettings(client, tenantId, websiteId);
      const tokens = await this.readThemeTokens(client, tenantId, websiteId);
      const ordered = orderPages(r.rows, settings.pageOrder);
      return ordered.map((row) => ({ ...toPageView(row), theme_tokens: tokens }));
    });
  }

  /** Read the website's pure theme tokens (settings row is name-separated). */
  private async readThemeTokens(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<Record<string, string>> {
    const r = await client.query(
      `SELECT tokens FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_THEME_NAME],
    );
    if ((r.rowCount ?? 0) === 0) return {};
    try {
      return validateThemeTokens(r.rows[0].tokens);
    } catch {
      return {};
    }
  }

  /** Read site settings from the dedicated website_theme row (fail-safe). */
  private async readSettings(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteSettings> {
    const r = await client.query(
      `SELECT tokens FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_SETTINGS_THEME_NAME],
    );
    if ((r.rowCount ?? 0) === 0) return EMPTY_SITE_SETTINGS;
    try {
      return validateSiteSettings(r.rows[0].tokens);
    } catch {
      return EMPTY_SITE_SETTINGS;
    }
  }

  /** Persist (or clear) the dedicated settings row within an existing txn. */
  private async writeSettings(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
    settings: SiteSettings,
  ): Promise<void> {
    const row = await client.query(
      `SELECT id FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_SETTINGS_THEME_NAME],
    );
    if (!hasSiteSettings(settings)) {
      if ((row.rowCount ?? 0) > 0) {
        await client.query(`DELETE FROM website_theme WHERE id=$1 AND tenant_id=$2`, [
          row.rows[0].id,
          tenantId,
        ]);
      }
      return;
    }
    if ((row.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE website_theme SET tokens=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [row.rows[0].id, tenantId, JSON.stringify(settings)],
      );
    } else {
      await client.query(
        `INSERT INTO website_theme (id, tenant_id, website_id, name, tokens)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [newUlid(), tenantId, websiteId, SITE_SETTINGS_THEME_NAME, JSON.stringify(settings)],
      );
    }
  }

  /* --------------------------- W2 multi-page --------------------------- */

  /** Rename a page (title and/or slug). All ownership checks are RLS-scoped. */
  async renamePage(
    userId: string,
    tenantId: string,
    pageId: string,
    dto: RenamePageDto,
  ): Promise<WebsitePageView> {
    if (dto.slug !== undefined) assertPageSlug(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('renamePage');
      try {
        const r = await client.query(
          `UPDATE website_page SET title=$3, slug=$4, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            pageId,
            tenantId,
            dto.title !== undefined ? dto.title : cur.rows[0].title,
            dto.slug !== undefined ? dto.slug : cur.rows[0].slug,
          ],
        );
        return toPageView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('VALIDATION_ERROR', 'Page slug already exists', 'renamePage')),
          );
        }
        throw error;
      }
    });
  }

  /**
   * Soft-delete a page. Home page and the last remaining page are protected.
   * Soft delete keeps the row so immutable releases still resolve.
   */
  async deletePage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('deletePage');
      if (cur.rows[0].is_home) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'The home page cannot be deleted', 'deletePage'),
          ),
        );
      }
      const others = await client.query(
        `SELECT COUNT(*)::int AS n FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [cur.rows[0].website_id, tenantId],
      );
      if (Number(others.rows[0].n) <= 1) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'The last page cannot be deleted', 'deletePage'),
          ),
        );
      }
      const r = await client.query(
        `UPDATE website_page SET deleted_at=now(), updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
        [pageId, tenantId],
      );
      return toPageView(r.rows[0]);
    });
  }

  /**
   * Reorder ALL active pages with an explicit id list. Ordering is stored in
   * the site settings JSON (`pageOrder`) — created_at remains an audit field
   * and is never rewritten. Backward compatible: sites without pageOrder keep
   * the W1 natural created_at ordering.
   */
  async reorderPages(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: ReorderPagesDto,
  ): Promise<WebsitePageView[]> {
    const ids = dto.pageIds;
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'pageIds contains duplicates', 'pageIds')),
      );
    }
    // Validate via the same whitelist used for settings (ULID shape).
    validateSiteSettings({ pageOrder: ids });
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('reorderPages');
      const all = await client.query(
        `SELECT id FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const dbIds = new Set(all.rows.map((r) => r.id as string));
      if (all.rowCount !== ids.length || ids.some((id) => !dbIds.has(id))) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'VALIDATION_ERROR',
              'pageIds must list every active page exactly once',
              'pageIds',
            ),
          ),
        );
      }
      const settings = await this.readSettings(client, tenantId, websiteId);
      await this.writeSettings(client, tenantId, websiteId, { ...settings, pageOrder: ids });

      const rows = await client.query(
        `SELECT * FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const tokens = await this.readThemeTokens(client, tenantId, websiteId);
      return orderPages(rows.rows, ids).map((row) => ({
        ...toPageView(row),
        theme_tokens: tokens,
      }));
    });
  }

  /** Make one page the home page; the unique partial index is safe in-txn. */
  async setHomePage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('setHomePage');
      if (!cur.rows[0].is_home) {
        // Unset first, then set: avoids the (website_id) WHERE is_home unique index.
        await client.query(
          `UPDATE website_page SET is_home=FALSE, updated_at=now()
            WHERE website_id=$1 AND tenant_id=$2 AND is_home=TRUE AND deleted_at IS NULL`,
          [cur.rows[0].website_id, tenantId],
        );
        await client.query(
          `UPDATE website_page SET is_home=TRUE, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
          [pageId, tenantId],
        );
      }
      const r = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      return toPageView(r.rows[0]);
    });
  }

  /* --------------------------- W2 settings ----------------------------- */

  async getSettings(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteSettingsView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('getSettings');
      const settings = await this.readSettings(client, tenantId, websiteId);
      return { ...settings, themeTokens: await this.readThemeTokens(client, tenantId, websiteId) };
    });
  }

  /** Merge PATCH into current settings; server validates every field. */
  async updateSettings(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: UpdateSettingsDto,
  ): Promise<SiteSettingsView> {
    const patch: Record<string, unknown> = {};
    if (dto.seoTitle !== undefined) patch.seoTitle = dto.seoTitle;
    if (dto.seoDescription !== undefined) patch.seoDescription = dto.seoDescription;
    if (dto.ogImage !== undefined) patch.ogImage = dto.ogImage;
    if (dto.favicon !== undefined) patch.favicon = dto.favicon;
    if (dto.socialLinks !== undefined) {
      patch.socialLinks = dto.socialLinks.map((l) => ({
        platform: l.platform,
        url: l.url,
        ...(l.label !== undefined ? { label: l.label } : {}),
      }));
    }
    if (dto.themePreset !== undefined) patch.themePreset = dto.themePreset;
    // Reject unknown/smuggled patch keys before any DB work.
    validateSiteSettings(patch);

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('updateSettings');
      // Merge with the stored settings so a partial PATCH never wipes fields.
      const stored = await this.readSettings(client, tenantId, websiteId);
      const merged = validateSiteSettings({ ...stored, ...patch });
      await this.writeSettings(client, tenantId, websiteId, merged);
      return { ...merged, themeTokens: await this.readThemeTokens(client, tenantId, websiteId) };
    });
  }

  /* --------------------------- W2 templates ---------------------------- */

  /** Assemble a template view from an EXISTING tenant-scoped client (no nested txn). */
  private async buildTemplateView(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteTemplateView> {
    const pages = await client.query(
      `SELECT slug, title, is_home, draft_blocks FROM website_page
        WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
      [websiteId, tenantId],
    );
    const settings = await this.readSettings(client, tenantId, websiteId);
    return {
      version: 1,
      name: 'GCOS 网站模板',
      theme: await this.readThemeTokens(client, tenantId, websiteId),
      // Templates omit themeTokens (they live in `theme`) and pageOrder
      // (site-local ids must never travel to another website).
      settings: { ...settings, pageOrder: null },
      pages: orderPages(pages.rows, settings.pageOrder).map((p) => ({
        slug: p.slug as string,
        title: (p.title as string | null) ?? null,
        isHome: Boolean(p.is_home),
        blocks: validateBlocks(p.draft_blocks).blocks,
      })),
    };
  }

  /** Export draft pages + theme + settings (editor feature, never public). */
  async exportTemplate(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteTemplateView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('exportTemplate');
      return this.buildTemplateView(client, tenantId, websiteId);
    });
  }

  /**
   * Import a template into an owned website. Reuses draft_blocks / theme /
   * settings only — no new table and no new migration. All block references are
   * verified under tenant RLS before any write; a cross-tenant id is rejected.
   */
  async importTemplate(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: { template: Record<string, unknown> },
  ): Promise<SiteTemplateView> {
    const template: SiteTemplate = validateTemplate(dto.template);
    const validatedPages = template.pages.map((p) => ({
      meta: p,
      validated: validateBlocks(p.blocks),
    }));

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('importTemplate');
      for (const vp of validatedPages) await this.verifyReferences(client, tenantId, vp.validated);

      await this.upsertTheme(client, tenantId, websiteId, template.theme);
      // pageOrder contains site-local page ids: never import it across sites.
      await this.writeSettings(client, tenantId, websiteId, {
        ...template.settings,
        pageOrder: null,
      });

      const existing = await client.query(
        `SELECT id, slug, is_home FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const bySlug = new Map(existing.rows.map((r) => [r.slug as string, r]));
      const currentHome = existing.rows.find((r) => Boolean(r.is_home));
      for (const vp of validatedPages) {
        const found = bySlug.get(vp.meta.slug);
        const blocks = JSON.stringify(vp.validated.blocks);
        if (found) {
          await client.query(
            `UPDATE website_page SET title=$3, draft_blocks=$4::jsonb, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
            [found.id, tenantId, vp.meta.title, blocks],
          );
        } else if (vp.meta.isHome && currentHome) {
          // Never create a second home page (DB unique partial index).
          await client.query(
            `UPDATE website_page SET slug=$3, title=$4, draft_blocks=$5::jsonb, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
            [currentHome.id, tenantId, vp.meta.slug, vp.meta.title, blocks],
          );
        } else {
          await client.query(
            `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home, draft_blocks)
             VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
            [
              newUlid(),
              tenantId,
              websiteId,
              vp.meta.slug,
              vp.meta.title,
              vp.meta.isHome && !currentHome,
              blocks,
            ],
          );
        }
      }
      return this.buildTemplateView(client, tenantId, websiteId);
    });
  }

  /**
   * Save a page draft. Validates blocks + theme and verifies that every
   * referenced product/file belongs to the session tenant's store (RLS). No
   * version/release is touched here — drafts are never public.
   */
  async saveDraft(
    userId: string,
    tenantId: string,
    pageId: string,
    dto: UpdateDraftDto,
  ): Promise<WebsitePageView> {
    const validated = validateBlocks(dto.blocks);
    const theme = validateThemeTokens(dto.themeTokens ?? {});
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const page = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((page.rowCount ?? 0) === 0) throw this.notFound('saveDraft');
      await this.verifyReferences(client, tenantId, validated);
      const r = await client.query(
        `UPDATE website_page SET draft_blocks=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
        [pageId, tenantId, JSON.stringify(validated.blocks)],
      );
      // Persist theme tokens into a tenant theme row keyed to the page's website,
      // reusing one theme per website (upsert by (tenant,website) via a lookup).
      await this.upsertTheme(client, tenantId, page.rows[0].website_id as string, theme);
      return toPageView(r.rows[0]);
    });
  }

  /** Persist theme tokens into the website's single theme row (or insert one). */
  private async upsertTheme(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
    tokens: Record<string, string>,
  ): Promise<void> {
    const existing = await client.query(
      `SELECT id FROM website_theme WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_THEME_NAME],
    );
    if ((existing.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE website_theme SET tokens=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [existing.rows[0].id, tenantId, JSON.stringify(tokens)],
      );
    } else {
      await client.query(
        `INSERT INTO website_theme (id, tenant_id, website_id, name, tokens)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [newUlid(), tenantId, websiteId, SITE_THEME_NAME, JSON.stringify(tokens)],
      );
    }
  }

  /**
   * Verify product/file references against the session tenant under RLS.
   * A cross-tenant or non-existent reference is a hard error for DRAFT saves;
   * during PUBLISH the caller uses collectInvalidProducts to warn+skip instead.
   */
  private async verifyReferences(
    client: PoolClient,
    tenantId: string,
    validated: BlockValidationResult,
  ): Promise<void> {
    for (const ref of validated.productRefs) {
      const r = await client.query(
        `SELECT id FROM product WHERE id=$1 AND tenant_id=$2 AND status='active'`,
        [ref.productId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'WEBSITE_PRODUCT_INVALID',
              'Product reference is invalid for this tenant',
              ref.productId,
            ),
          ),
        );
      }
    }
    for (const ref of validated.fileRefs) {
      const r = await client.query(
        `SELECT id FROM file_object
          WHERE id=$1 AND tenant_id=$2 AND status='available' AND scan_status='clean'`,
        [ref.fileId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'WEBSITE_BLOCK_INVALID',
              'Image file reference is invalid for this tenant',
              ref.fileId,
            ),
          ),
        );
      }
    }
  }

  /* --------------------------- Publish pipeline --------------------------- */

  /**
   * Collect invalid product references (cross-tenant, missing, or not active).
   * During publish these produce WARNINGS and are skipped at render time (D-05),
   * never blocking the whole release. The block data only ever stores IDs — no
   * fabricated price/title is persisted.
   */
  private collectInvalidProducts(productRefs: ProductReference[], validSet: Set<string>): string[] {
    const warnings: string[] = [];
    const seen = new Set<string>();
    for (const ref of productRefs) {
      if (!validSet.has(ref.productId) && !seen.has(ref.productId)) {
        seen.add(ref.productId);
        warnings.push(`Invalid product reference skipped: ${ref.productId}`);
      }
    }
    return warnings;
  }

  /**
   * Publish: lock the publish row FOR UPDATE (serializes concurrent publishes),
   * snapshot every page's draft into immutable versions, assemble an immutable
   * release, switch current/previous release pointers, and let the SECURITY
   * DEFINER trigger sync the public index — ALL in one transaction. Any failure
   * rolls back, leaving the last valid release public.
   */
  async publish(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: PublishDto,
  ): Promise<PublishResultView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Ownership + serialization. FOR UPDATE is skipped if RLS hides the row.
      const pubRow = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2 FOR UPDATE`,
        [websiteId, tenantId],
      );
      if ((pubRow.rowCount ?? 0) === 0) throw this.notFound('publish');
      const siteRow = await client.query(
        `SELECT * FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((siteRow.rowCount ?? 0) === 0) throw this.notFound('publish');

      const pages = await client.query(
        `SELECT * FROM website_page WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((pages.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(apiError('WEBSITE_PUBLISH_FAILED', 'No page to publish', 'publish')),
        );
      }

      // Release manifest order MUST match the editor's explicit page order.
      const settings = await this.readSettings(client, tenantId, websiteId);
      const orderedPages = orderPages(pages.rows, settings.pageOrder);

      // Validate every page's draft BEFORE generating any snapshot.
      type Validated = { pageId: string; blocks: unknown[]; validated: BlockValidationResult };
      const validatedPages: Validated[] = [];
      const allProductRefs: ProductReference[] = [];
      const allFileRefs: Array<{ blockType: string; fileId: string }> = [];
      for (const page of orderedPages) {
        const validated = validateBlocks(page.draft_blocks as unknown);
        validatedPages.push({ pageId: page.id as string, blocks: validated.blocks, validated });
        allProductRefs.push(...validated.productRefs);
        allFileRefs.push(...validated.fileRefs);
      }

      // Theme snapshot = pure theme tokens + the OPTIONAL settings snapshot.
      // Settings are read from the dedicated website_theme row and frozen into
      // the immutable release, so public pages never read mutable draft state.
      const themeSnapshot = buildReleaseSnapshot(
        await this.readThemeTokens(client, tenantId, websiteId),
        settings,
      );

      // Real-product check: collect valid product IDs for this tenant/store in
      // one query; invalid references become warnings, not hard failures (D-05).
      const validProductIds = new Set<string>();
      if (allProductRefs.length > 0) {
        const ids = [...new Set(allProductRefs.map((r) => r.productId))];
        const prod = await client.query(
          `SELECT id FROM product
            WHERE tenant_id=$1 AND store_id=$2 AND status='active' AND id = ANY($3::char(26)[])`,
          [tenantId, siteRow.rows[0].store_id, ids],
        );
        for (const row of prod.rows) validProductIds.add(row.id as string);
      }
      const warnings = this.collectInvalidProducts(allProductRefs, validProductIds);

      // P3-4: re-validate EVERY file_object reference at publish time against
      // tenant ownership, file status and scan result. Draft save already
      // checked these, but a file may have been removed/quarantined since.
      // Invalid files become WARNINGS (D-05 skip semantics), never a private
      // object URL and never a hard block of the whole release. The render
      // layer (W1-C) skips invalid file references; only the real file id is
      // stored/validated — no MinIO path is ever resolved here.
      const validFileIds = new Set<string>();
      if (allFileRefs.length > 0) {
        const fileIds = [...new Set(allFileRefs.map((r) => r.fileId))];
        const files = await client.query(
          `SELECT id FROM file_object
            WHERE tenant_id=$1 AND status='available' AND scan_status='clean'
              AND id = ANY($2::char(26)[])`,
          [tenantId, fileIds],
        );
        for (const row of files.rows) validFileIds.add(row.id as string);
      }
      const seenBadFiles = new Set<string>();
      for (const ref of allFileRefs) {
        if (!validFileIds.has(ref.fileId) && !seenBadFiles.has(ref.fileId)) {
          seenBadFiles.add(ref.fileId);
          warnings.push(`Invalid file reference skipped: ${ref.fileId} (${ref.blockType})`);
        }
      }

      // Create immutable per-page versions (append-only; DB trigger forbids edits).
      const releasePages: Array<{ page_id: string; version_id: string }> = [];
      for (const vp of validatedPages) {
        const versionNo = await this.nextVersionNo(client, vp.pageId);
        const versionId = newUlid();
        await client.query(
          `INSERT INTO website_version
             (id, tenant_id, website_id, page_id, version_no, blocks, theme_tokens, immutable)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,TRUE)`,
          [
            versionId,
            tenantId,
            websiteId,
            vp.pageId,
            versionNo,
            JSON.stringify(vp.blocks),
            JSON.stringify(themeSnapshot),
          ],
        );
        releasePages.push({ page_id: vp.pageId, version_id: versionId });
      }

      // Create the immutable website-level release snapshot.
      const releaseNo = await this.nextReleaseNo(client, websiteId);
      const releaseId = newUlid();
      const rel = await client.query(
        `INSERT INTO website_release
           (id, tenant_id, website_id, release_no, pages, theme_snapshot, note, immutable)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,TRUE) RETURNING *`,
        [
          releaseId,
          tenantId,
          websiteId,
          releaseNo,
          JSON.stringify(releasePages),
          JSON.stringify(themeSnapshot),
          dto.note ?? null,
        ],
      );

      // Atomic pointer switch. previous = old current (may be NULL on first publish).
      const oldCurrent = (pubRow.rows[0].current_release_id as string | null) ?? null;
      const pub = await client.query(
        `UPDATE website_publish
            SET previous_release_id=$3, current_release_id=$4, status='published',
                published_at=now(), last_error=NULL, updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId, oldCurrent, releaseId],
      );
      await client.query(
        `UPDATE website SET status='published', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      // public_website_index is synced by trg_website_publish_public_index in
      // THIS transaction. If any step above throws, withTenant rolls back all.

      return {
        publish: toPublishView(pub.rows[0]),
        release: toReleaseView(rel.rows[0]),
        warnings,
      };
    });
  }

  /** Unpublish: disable public index via publish status; keep all history. */
  async unpublish(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const pub = await client.query(
        `UPDATE website_publish
            SET status='unpublished', updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId],
      );
      if ((pub.rowCount ?? 0) === 0) throw this.notFound('unpublish');
      await client.query(
        `UPDATE website SET status='unpublished', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      // Trigger deletes/disables the public index row (status != published).
      return toPublishView(pub.rows[0]);
    });
  }

  /**
   * Rollback: switch current_release_id back to previous_release_id (and move
   * the old current into previous). No release/version is modified. The public
   * index trigger re-syncs within the same transaction.
   */
  async rollback(userId: string, tenantId: string, websiteId: string): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const pubRow = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2 FOR UPDATE`,
        [websiteId, tenantId],
      );
      if ((pubRow.rowCount ?? 0) === 0) throw this.notFound('rollback');
      const current = (pubRow.rows[0].current_release_id as string | null) ?? null;
      const previous = (pubRow.rows[0].previous_release_id as string | null) ?? null;
      if (!previous) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('WEBSITE_NO_PUBLISH', 'No previous release to roll back to', 'rollback'),
          ),
        );
      }
      // Verify the previous release exists and belongs to this website (RLS).
      const rel = await client.query(
        `SELECT id FROM website_release WHERE id=$1 AND tenant_id=$2 AND website_id=$3`,
        [previous, tenantId, websiteId],
      );
      if ((rel.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('WEBSITE_RELEASE_NOT_FOUND', 'Previous release not found', 'rollback'),
          ),
        );
      }
      const pub = await client.query(
        `UPDATE website_publish
            SET current_release_id=$3, previous_release_id=$4, status='published',
                published_at=now(), last_error=NULL, updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId, previous, current],
      );
      await client.query(
        `UPDATE website SET status='published', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      return toPublishView(pub.rows[0]);
    });
  }

  /** List immutable release history (newest first), RLS enforced. */
  async listReleases(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsiteReleaseView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Explicit ownership check -> 404 (fail-closed) instead of an empty list.
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('listReleases');
      const r = await client.query(
        `SELECT * FROM website_release
          WHERE website_id=$1 AND tenant_id=$2 ORDER BY release_no DESC`,
        [websiteId, tenantId],
      );
      return r.rows.map(toReleaseView);
    });
  }

  private async nextVersionNo(client: PoolClient, pageId: string): Promise<number> {
    const r = await client.query(
      `SELECT COALESCE(MAX(version_no),0)+1 AS next FROM website_version WHERE page_id=$1`,
      [pageId],
    );
    return Number(r.rows[0].next);
  }

  private async nextReleaseNo(client: PoolClient, websiteId: string): Promise<number> {
    const r = await client.query(
      `SELECT COALESCE(MAX(release_no),0)+1 AS next FROM website_release WHERE website_id=$1`,
      [websiteId],
    );
    return Number(r.rows[0].next);
  }

  private notFound(field: string): NotFoundException {
    return new NotFoundException(
      JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Website resource not found', field)),
    );
  }
}
```
### 5.y website.service.ts 当前
> 文件：`apps/api/src/website/website.service.ts`

```ts
import {
  Inject,
  Injectable,
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Pool, PoolClient } from 'pg';
import { DATABASE_POOL, withTenant } from '../db/database.module';
import { newUlid } from '@gcos/shared';
import { apiError } from '../common/api-error';
import {
  CreatePageDto,
  CreateWebsiteDto,
  PublishDto,
  PublishResultView,
  RenamePageDto,
  ReorderPagesDto,
  SiteSettingsView,
  SiteTemplateView,
  UpdateDraftDto,
  UpdateSettingsDto,
  UpdateWebsiteDto,
  WebsitePageView,
  WebsitePublishView,
  WebsiteReleaseView,
  WebsiteView,
} from './website.dto';
import {
  validateBlocks,
  validateThemeTokens,
  BlockValidationResult,
  ProductReference,
} from './block-registry';
import {
  EMPTY_SITE_SETTINGS,
  SITE_SETTINGS_THEME_NAME,
  SITE_THEME_NAME,
  SiteSettings,
  SiteTemplate,
  buildReleaseSnapshot,
  hasSiteSettings,
  orderPages,
  validateSiteSettings,
  validateTemplate,
} from './site-settings';

/**
 * GCOS Website Builder W1-A — WebsiteService.
 *
 * All access runs through withTenant(pool, {tenantId, userId}) so RLS FORCE is
 * bound via SET LOCAL; tenantId is ALWAYS the server-derived session value
 * passed by the controller (never a client field). Publish/unpublish/rollback
 * are single transactions: version snapshot -> release snapshot -> pointer
 * switch -> public index sync (the last via SECURITY DEFINER trigger). A failure
 * rolls the whole transaction back so the last valid release stays public.
 */

const RESERVED_SLUGS = new Set([
  'www',
  'api',
  'app',
  'admin',
  'dashboard',
  'login',
  'register',
  'logout',
  'settings',
  'help',
  'support',
  'docs',
  'static',
  'assets',
  'checkout',
  'cart',
  'order',
  'orders',
  'product',
  'products',
  'store',
  'stores',
  'merchant',
  'platform',
  'gcos',
  'mail',
  'ftp',
  'cdn',
  'status',
  'w',
  'privacy',
  'terms',
  'legal',
  'about',
  'blog',
  'news',
]);

function assertSlugAllowed(slug: string): void {
  if (slug.length < 3 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(apiError('VALIDATION_ERROR', 'Slug must be lowercase ASCII 3-40', 'slug')),
    );
  }
  if (RESERVED_SLUGS.has(slug)) {
    throw new BadRequestException(
      JSON.stringify(apiError('VALIDATION_ERROR', 'Slug is reserved', 'slug')),
    );
  }
}

/** Page slugs are site-relative path segments (1-40 chars, no reserved list). */
function assertPageSlug(slug: string): void {
  if (slug.length < 1 || slug.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BadRequestException(
      JSON.stringify(
        apiError('VALIDATION_ERROR', 'Page slug must be lowercase ASCII 1-40', 'slug'),
      ),
    );
  }
}

function toWebsiteView(row: Record<string, unknown>): WebsiteView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    store_id: row.store_id as string,
    name: row.name as string,
    slug: row.slug as string,
    status: row.status as string,
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toPageView(row: Record<string, unknown>): WebsitePageView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    website_id: row.website_id as string,
    slug: row.slug as string,
    title: (row.title as string | null) ?? null,
    is_home: Boolean(row.is_home),
    draft_blocks: (row.draft_blocks as unknown[]) ?? [],
    created_at: new Date(row.created_at as Date).toISOString(),
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toPublishView(row: Record<string, unknown>): WebsitePublishView {
  return {
    website_id: row.website_id as string,
    tenant_id: row.tenant_id as string,
    current_release_id: (row.current_release_id as string | null) ?? null,
    previous_release_id: (row.previous_release_id as string | null) ?? null,
    status: row.status as string,
    last_error: (row.last_error as string | null) ?? null,
    published_at: row.published_at ? new Date(row.published_at as Date).toISOString() : null,
    updated_at: new Date(row.updated_at as Date).toISOString(),
  };
}

function toReleaseView(row: Record<string, unknown>): WebsiteReleaseView {
  return {
    id: row.id as string,
    tenant_id: row.tenant_id as string,
    website_id: row.website_id as string,
    release_no: String(row.release_no),
    pages: (row.pages as Array<{ page_id: string; version_id: string }>) ?? [],
    theme_snapshot: (row.theme_snapshot as Record<string, string>) ?? {},
    note: (row.note as string | null) ?? null,
    created_at: new Date(row.created_at as Date).toISOString(),
  };
}

@Injectable()
export class WebsiteService {
  constructor(@Inject(DATABASE_POOL) private readonly pool: Pool) {}

  /* --------------------------- Website --------------------------- */

  /** Get the current tenant's primary website (null if not created). */
  async getMine(userId: string, tenantId: string): Promise<WebsiteView | null> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      return (r.rowCount ?? 0) === 0 ? null : toWebsiteView(r.rows[0]);
    });
  }

  /** Create one primary website bound to the tenant's active store (D-01). */
  async createWebsite(
    userId: string,
    tenantId: string,
    dto: CreateWebsiteDto,
  ): Promise<WebsiteView> {
    assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const store = await client.query(
        `SELECT id FROM store WHERE tenant_id = $1 AND deleted_at IS NULL LIMIT 1`,
        [tenantId],
      );
      if ((store.rowCount ?? 0) === 0) {
        throw new NotFoundException(
          JSON.stringify(apiError('ORDER_STORE_NOT_FOUND', 'An active store is required', 'store')),
        );
      }
      const storeId = store.rows[0].id as string;
      const siteId = newUlid();
      try {
        await client.query(
          `INSERT INTO website (id, tenant_id, store_id, name, slug, status)
           VALUES ($1,$2,$3,$4,$5,'draft')`,
          [siteId, tenantId, storeId, dto.name, dto.slug],
        );
        // Create the publish row immediately (unpublished) and the first home page.
        await client.query(
          `INSERT INTO website_publish (website_id, tenant_id, status)
           VALUES ($1,$2,'unpublished')`,
          [siteId, tenantId],
        );
        await client.query(
          `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home)
           VALUES ($1,$2,$3,$4,$5,TRUE)`,
          [newUlid(), tenantId, siteId, dto.pageSlug ?? 'home', dto.pageTitle ?? dto.name],
        );
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(
              apiError('WEBSITE_SLUG_CONFLICT', 'Slug or primary website already exists', 'create'),
            ),
          );
        }
        throw error;
      }
      const r = await client.query(`SELECT * FROM website WHERE id=$1 AND tenant_id=$2`, [
        siteId,
        tenantId,
      ]);
      return toWebsiteView(r.rows[0]);
    });
  }

  /** Update name / slug of a website owned by the session tenant (RLS enforced). */
  async updateWebsite(
    userId: string,
    tenantId: string,
    id: string,
    dto: UpdateWebsiteDto,
  ): Promise<WebsiteView> {
    if (dto.slug !== undefined) assertSlugAllowed(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [id, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('update');
      try {
        const r = await client.query(
          `UPDATE website SET name=$3, slug=$4, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            id,
            tenantId,
            dto.name ?? (cur.rows[0].name as string),
            dto.slug ?? (cur.rows[0].slug as string),
          ],
        );
        return toWebsiteView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('WEBSITE_SLUG_CONFLICT', 'Slug is already in use', 'update')),
          );
        }
        throw error;
      }
    });
  }

  /** Get publish state for a website (RLS enforced). */
  async getPublish(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2`,
        [websiteId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) throw this.notFound('getPublish');
      return toPublishView(r.rows[0]);
    });
  }

  /* --------------------------- Pages / Draft --------------------------- */

  async createPage(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: CreatePageDto,
  ): Promise<WebsitePageView> {
    assertPageSlug(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const site = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((site.rowCount ?? 0) === 0) throw this.notFound('createPage');
      const id = newUlid();
      try {
        const r = await client.query(
          `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home)
           VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
          [id, tenantId, websiteId, dto.slug, dto.title ?? null, dto.isHome ?? false],
        );
        return toPageView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('VALIDATION_ERROR', 'Page slug already exists', 'createPage')),
          );
        }
        throw error;
      }
    });
  }

  async getPage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const r = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) throw this.notFound('getPage');
      const tokens = await this.readThemeTokens(client, tenantId, r.rows[0].website_id as string);
      return { ...toPageView(r.rows[0]), theme_tokens: tokens };
    });
  }

  /** List pages of a website (RLS enforced), home first, stable sort order. */
  async listPages(userId: string, tenantId: string, websiteId: string): Promise<WebsitePageView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Explicit ownership check -> 404 (fail-closed) instead of an empty list.
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('listPages');
      const r = await client.query(
        `SELECT * FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const settings = await this.readSettings(client, tenantId, websiteId);
      const tokens = await this.readThemeTokens(client, tenantId, websiteId);
      const ordered = orderPages(r.rows, settings.pageOrder);
      return ordered.map((row) => ({ ...toPageView(row), theme_tokens: tokens }));
    });
  }

  /** Read the website's pure theme tokens (settings row is name-separated). */
  private async readThemeTokens(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<Record<string, string>> {
    const r = await client.query(
      `SELECT tokens FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_THEME_NAME],
    );
    if ((r.rowCount ?? 0) === 0) return {};
    try {
      return validateThemeTokens(r.rows[0].tokens);
    } catch {
      return {};
    }
  }

  /** Read site settings from the dedicated website_theme row (fail-safe). */
  private async readSettings(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteSettings> {
    const r = await client.query(
      `SELECT tokens FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_SETTINGS_THEME_NAME],
    );
    if ((r.rowCount ?? 0) === 0) return EMPTY_SITE_SETTINGS;
    try {
      return validateSiteSettings(r.rows[0].tokens);
    } catch {
      return EMPTY_SITE_SETTINGS;
    }
  }

  /** Persist (or clear) the dedicated settings row within an existing txn. */
  private async writeSettings(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
    settings: SiteSettings,
  ): Promise<void> {
    const row = await client.query(
      `SELECT id FROM website_theme
        WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_SETTINGS_THEME_NAME],
    );
    if (!hasSiteSettings(settings)) {
      if ((row.rowCount ?? 0) > 0) {
        await client.query(`DELETE FROM website_theme WHERE id=$1 AND tenant_id=$2`, [
          row.rows[0].id,
          tenantId,
        ]);
      }
      return;
    }
    if ((row.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE website_theme SET tokens=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [row.rows[0].id, tenantId, JSON.stringify(settings)],
      );
    } else {
      await client.query(
        `INSERT INTO website_theme (id, tenant_id, website_id, name, tokens)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [newUlid(), tenantId, websiteId, SITE_SETTINGS_THEME_NAME, JSON.stringify(settings)],
      );
    }
  }

  /* --------------------------- W2 multi-page --------------------------- */

  /** Rename a page (title and/or slug). All ownership checks are RLS-scoped. */
  async renamePage(
    userId: string,
    tenantId: string,
    pageId: string,
    dto: RenamePageDto,
  ): Promise<WebsitePageView> {
    if (dto.slug !== undefined) assertPageSlug(dto.slug);
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('renamePage');
      try {
        const r = await client.query(
          `UPDATE website_page SET title=$3, slug=$4, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
          [
            pageId,
            tenantId,
            dto.title !== undefined ? dto.title : cur.rows[0].title,
            dto.slug !== undefined ? dto.slug : cur.rows[0].slug,
          ],
        );
        return toPageView(r.rows[0]);
      } catch (error) {
        if ((error as { code?: string }).code === '23505') {
          throw new ConflictException(
            JSON.stringify(apiError('VALIDATION_ERROR', 'Page slug already exists', 'renamePage')),
          );
        }
        throw error;
      }
    });
  }

  /**
   * Soft-delete a page. Home page and the last remaining page are protected.
   * Soft delete keeps the row so immutable releases still resolve.
   */
  async deletePage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('deletePage');
      if (cur.rows[0].is_home) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'The home page cannot be deleted', 'deletePage'),
          ),
        );
      }
      const others = await client.query(
        `SELECT COUNT(*)::int AS n FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [cur.rows[0].website_id, tenantId],
      );
      if (Number(others.rows[0].n) <= 1) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('VALIDATION_ERROR', 'The last page cannot be deleted', 'deletePage'),
          ),
        );
      }
      const r = await client.query(
        `UPDATE website_page SET deleted_at=now(), updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
        [pageId, tenantId],
      );
      return toPageView(r.rows[0]);
    });
  }

  /**
   * Reorder ALL active pages with an explicit id list. Ordering is stored in
   * the site settings JSON (`pageOrder`) — created_at remains an audit field
   * and is never rewritten. Backward compatible: sites without pageOrder keep
   * the W1 natural created_at ordering.
   */
  async reorderPages(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: ReorderPagesDto,
  ): Promise<WebsitePageView[]> {
    const ids = dto.pageIds;
    if (new Set(ids).size !== ids.length) {
      throw new BadRequestException(
        JSON.stringify(apiError('VALIDATION_ERROR', 'pageIds contains duplicates', 'pageIds')),
      );
    }
    // Validate via the same whitelist used for settings (ULID shape).
    validateSiteSettings({ pageOrder: ids });
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('reorderPages');
      const all = await client.query(
        `SELECT id FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const dbIds = new Set(all.rows.map((r) => r.id as string));
      if (all.rowCount !== ids.length || ids.some((id) => !dbIds.has(id))) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'VALIDATION_ERROR',
              'pageIds must list every active page exactly once',
              'pageIds',
            ),
          ),
        );
      }
      const settings = await this.readSettings(client, tenantId, websiteId);
      await this.writeSettings(client, tenantId, websiteId, { ...settings, pageOrder: ids });

      const rows = await client.query(
        `SELECT * FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const tokens = await this.readThemeTokens(client, tenantId, websiteId);
      return orderPages(rows.rows, ids).map((row) => ({
        ...toPageView(row),
        theme_tokens: tokens,
      }));
    });
  }

  /** Make one page the home page; the unique partial index is safe in-txn. */
  async setHomePage(userId: string, tenantId: string, pageId: string): Promise<WebsitePageView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const cur = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((cur.rowCount ?? 0) === 0) throw this.notFound('setHomePage');
      if (!cur.rows[0].is_home) {
        // Unset first, then set: avoids the (website_id) WHERE is_home unique index.
        await client.query(
          `UPDATE website_page SET is_home=FALSE, updated_at=now()
            WHERE website_id=$1 AND tenant_id=$2 AND is_home=TRUE AND deleted_at IS NULL`,
          [cur.rows[0].website_id, tenantId],
        );
        await client.query(
          `UPDATE website_page SET is_home=TRUE, updated_at=now()
            WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
          [pageId, tenantId],
        );
      }
      const r = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      return toPageView(r.rows[0]);
    });
  }

  /* --------------------------- W2 settings ----------------------------- */

  async getSettings(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteSettingsView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('getSettings');
      const settings = await this.readSettings(client, tenantId, websiteId);
      return { ...settings, themeTokens: await this.readThemeTokens(client, tenantId, websiteId) };
    });
  }

  /** Merge PATCH into current settings; server validates every field. */
  async updateSettings(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: UpdateSettingsDto,
  ): Promise<SiteSettingsView> {
    const patch: Record<string, unknown> = {};
    if (dto.seoTitle !== undefined) patch.seoTitle = dto.seoTitle;
    if (dto.seoDescription !== undefined) patch.seoDescription = dto.seoDescription;
    if (dto.ogImage !== undefined) patch.ogImage = dto.ogImage;
    if (dto.favicon !== undefined) patch.favicon = dto.favicon;
    if (dto.socialLinks !== undefined) {
      patch.socialLinks = dto.socialLinks.map((l) => ({
        platform: l.platform,
        url: l.url,
        ...(l.label !== undefined ? { label: l.label } : {}),
      }));
    }
    if (dto.themePreset !== undefined) patch.themePreset = dto.themePreset;
    // Reject unknown/smuggled patch keys before any DB work.
    validateSiteSettings(patch);

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('updateSettings');
      // Merge with the stored settings so a partial PATCH never wipes fields.
      const stored = await this.readSettings(client, tenantId, websiteId);
      const merged = validateSiteSettings({ ...stored, ...patch });
      await this.writeSettings(client, tenantId, websiteId, merged);
      return { ...merged, themeTokens: await this.readThemeTokens(client, tenantId, websiteId) };
    });
  }

  /* --------------------------- W2 templates ---------------------------- */

  /** Assemble a template view from an EXISTING tenant-scoped client (no nested txn). */
  private async buildTemplateView(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteTemplateView> {
    const pages = await client.query(
      `SELECT slug, title, is_home, draft_blocks FROM website_page
        WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
      [websiteId, tenantId],
    );
    const settings = await this.readSettings(client, tenantId, websiteId);
    return {
      version: 1,
      name: 'GCOS 网站模板',
      theme: await this.readThemeTokens(client, tenantId, websiteId),
      // Templates omit themeTokens (they live in `theme`) and pageOrder
      // (site-local ids must never travel to another website).
      settings: { ...settings, pageOrder: null },
      pages: orderPages(pages.rows, settings.pageOrder).map((p) => ({
        slug: p.slug as string,
        title: (p.title as string | null) ?? null,
        isHome: Boolean(p.is_home),
        blocks: validateBlocks(p.draft_blocks).blocks,
      })),
    };
  }

  /** Export draft pages + theme + settings (editor feature, never public). */
  async exportTemplate(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<SiteTemplateView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('exportTemplate');
      return this.buildTemplateView(client, tenantId, websiteId);
    });
  }

  /**
   * Import a template into an owned website. Reuses draft_blocks / theme /
   * settings only — no new table and no new migration. All block references are
   * verified under tenant RLS before any write; a cross-tenant id is rejected.
   */
  async importTemplate(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: { template: Record<string, unknown> },
  ): Promise<SiteTemplateView> {
    const template: SiteTemplate = validateTemplate(dto.template);
    const validatedPages = template.pages.map((p) => ({
      meta: p,
      validated: validateBlocks(p.blocks),
    }));

    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('importTemplate');
      for (const vp of validatedPages) await this.verifyReferences(client, tenantId, vp.validated);

      await this.upsertTheme(client, tenantId, websiteId, template.theme);
      // pageOrder contains site-local page ids: never import it across sites.
      await this.writeSettings(client, tenantId, websiteId, {
        ...template.settings,
        pageOrder: null,
      });

      const existing = await client.query(
        `SELECT id, slug, is_home FROM website_page
          WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      const bySlug = new Map(existing.rows.map((r) => [r.slug as string, r]));
      const currentHome = existing.rows.find((r) => Boolean(r.is_home));
      for (const vp of validatedPages) {
        const found = bySlug.get(vp.meta.slug);
        const blocks = JSON.stringify(vp.validated.blocks);
        if (found) {
          await client.query(
            `UPDATE website_page SET title=$3, draft_blocks=$4::jsonb, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
            [found.id, tenantId, vp.meta.title, blocks],
          );
        } else if (vp.meta.isHome && currentHome) {
          // Never create a second home page (DB unique partial index).
          await client.query(
            `UPDATE website_page SET slug=$3, title=$4, draft_blocks=$5::jsonb, updated_at=now()
              WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
            [currentHome.id, tenantId, vp.meta.slug, vp.meta.title, blocks],
          );
        } else {
          await client.query(
            `INSERT INTO website_page (id, tenant_id, website_id, slug, title, is_home, draft_blocks)
             VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb)`,
            [
              newUlid(),
              tenantId,
              websiteId,
              vp.meta.slug,
              vp.meta.title,
              vp.meta.isHome && !currentHome,
              blocks,
            ],
          );
        }
      }
      return this.buildTemplateView(client, tenantId, websiteId);
    });
  }

  /**
   * Save a page draft. Validates blocks + theme and verifies that every
   * referenced product/file belongs to the session tenant's store (RLS). No
   * version/release is touched here — drafts are never public.
   */
  async saveDraft(
    userId: string,
    tenantId: string,
    pageId: string,
    dto: UpdateDraftDto,
  ): Promise<WebsitePageView> {
    const validated = validateBlocks(dto.blocks);
    const theme = validateThemeTokens(dto.themeTokens ?? {});
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const page = await client.query(
        `SELECT * FROM website_page WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [pageId, tenantId],
      );
      if ((page.rowCount ?? 0) === 0) throw this.notFound('saveDraft');
      await this.verifyReferences(client, tenantId, validated);

      // P28-A2: optimistic concurrency. If the caller supplies a base version,
      // refuse to overwrite a page that another session changed in the meantime.
      const currentUpdatedAt = new Date(page.rows[0].updated_at as Date).toISOString();
      if (dto.baseUpdatedAt && dto.baseUpdatedAt !== currentUpdatedAt) {
        throw new ConflictException(
          JSON.stringify(
            apiError(
              'DRAFT_VERSION_CONFLICT',
              '草稿已被其他会话修改，请重新加载后再保存',
              'baseUpdatedAt',
            ),
          ),
        );
      }
      // Guard the UPDATE itself so a racing write between the SELECT and UPDATE
      // cannot slip through (compare-and-swap on updated_at).
      const r = await client.query(
        `UPDATE website_page SET draft_blocks=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL
            AND ($4::text IS NULL OR updated_at = $4::timestamptz)
          RETURNING *`,
        [pageId, tenantId, JSON.stringify(validated.blocks), dto.baseUpdatedAt ?? null],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new ConflictException(
          JSON.stringify(
            apiError('DRAFT_VERSION_CONFLICT', '草稿版本冲突，请重新加载后再保存', 'baseUpdatedAt'),
          ),
        );
      }
      // Persist theme tokens into a tenant theme row keyed to the page's website,
      // reusing one theme per website (upsert by (tenant,website) via a lookup).
      await this.upsertTheme(client, tenantId, page.rows[0].website_id as string, theme);
      return toPageView(r.rows[0]);
    });
  }

  /** Persist theme tokens into the website's single theme row (or insert one). */
  private async upsertTheme(
    client: PoolClient,
    tenantId: string,
    websiteId: string,
    tokens: Record<string, string>,
  ): Promise<void> {
    const existing = await client.query(
      `SELECT id FROM website_theme WHERE tenant_id=$1 AND website_id=$2 AND name=$3 LIMIT 1`,
      [tenantId, websiteId, SITE_THEME_NAME],
    );
    if ((existing.rowCount ?? 0) > 0) {
      await client.query(
        `UPDATE website_theme SET tokens=$3::jsonb, updated_at=now()
          WHERE id=$1 AND tenant_id=$2`,
        [existing.rows[0].id, tenantId, JSON.stringify(tokens)],
      );
    } else {
      await client.query(
        `INSERT INTO website_theme (id, tenant_id, website_id, name, tokens)
         VALUES ($1,$2,$3,$4,$5::jsonb)`,
        [newUlid(), tenantId, websiteId, SITE_THEME_NAME, JSON.stringify(tokens)],
      );
    }
  }

  /**
   * Verify product/file references against the session tenant under RLS.
   * A cross-tenant or non-existent reference is a hard error for DRAFT saves;
   * during PUBLISH the caller uses collectInvalidProducts to warn+skip instead.
   */
  private async verifyReferences(
    client: PoolClient,
    tenantId: string,
    validated: BlockValidationResult,
  ): Promise<void> {
    for (const ref of validated.productRefs) {
      const r = await client.query(
        `SELECT id FROM product WHERE id=$1 AND tenant_id=$2 AND status='active'`,
        [ref.productId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'WEBSITE_PRODUCT_INVALID',
              'Product reference is invalid for this tenant',
              ref.productId,
            ),
          ),
        );
      }
    }
    for (const ref of validated.fileRefs) {
      const r = await client.query(
        `SELECT id FROM file_object
          WHERE id=$1 AND tenant_id=$2 AND status='available' AND scan_status='clean'`,
        [ref.fileId, tenantId],
      );
      if ((r.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError(
              'WEBSITE_BLOCK_INVALID',
              'Image file reference is invalid for this tenant',
              ref.fileId,
            ),
          ),
        );
      }
    }
  }

  /* --------------------------- Publish pipeline --------------------------- */

  /**
   * Collect invalid product references (cross-tenant, missing, or not active).
   * During publish these produce WARNINGS and are skipped at render time (D-05),
   * never blocking the whole release. The block data only ever stores IDs — no
   * fabricated price/title is persisted.
   */
  private collectInvalidProducts(productRefs: ProductReference[], validSet: Set<string>): string[] {
    const warnings: string[] = [];
    const seen = new Set<string>();
    for (const ref of productRefs) {
      if (!validSet.has(ref.productId) && !seen.has(ref.productId)) {
        seen.add(ref.productId);
        warnings.push(`Invalid product reference skipped: ${ref.productId}`);
      }
    }
    return warnings;
  }

  /**
   * Publish: lock the publish row FOR UPDATE (serializes concurrent publishes),
   * snapshot every page's draft into immutable versions, assemble an immutable
   * release, switch current/previous release pointers, and let the SECURITY
   * DEFINER trigger sync the public index — ALL in one transaction. Any failure
   * rolls back, leaving the last valid release public.
   */
  async publish(
    userId: string,
    tenantId: string,
    websiteId: string,
    dto: PublishDto,
  ): Promise<PublishResultView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Ownership + serialization. FOR UPDATE is skipped if RLS hides the row.
      const pubRow = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2 FOR UPDATE`,
        [websiteId, tenantId],
      );
      if ((pubRow.rowCount ?? 0) === 0) throw this.notFound('publish');
      const siteRow = await client.query(
        `SELECT * FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((siteRow.rowCount ?? 0) === 0) throw this.notFound('publish');

      const pages = await client.query(
        `SELECT * FROM website_page WHERE website_id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((pages.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(apiError('WEBSITE_PUBLISH_FAILED', 'No page to publish', 'publish')),
        );
      }

      // Release manifest order MUST match the editor's explicit page order.
      const settings = await this.readSettings(client, tenantId, websiteId);
      const orderedPages = orderPages(pages.rows, settings.pageOrder);

      // Validate every page's draft BEFORE generating any snapshot.
      type Validated = { pageId: string; blocks: unknown[]; validated: BlockValidationResult };
      const validatedPages: Validated[] = [];
      const allProductRefs: ProductReference[] = [];
      const allFileRefs: Array<{ blockType: string; fileId: string }> = [];
      for (const page of orderedPages) {
        const validated = validateBlocks(page.draft_blocks as unknown);
        validatedPages.push({ pageId: page.id as string, blocks: validated.blocks, validated });
        allProductRefs.push(...validated.productRefs);
        allFileRefs.push(...validated.fileRefs);
      }

      // Theme snapshot = pure theme tokens + the OPTIONAL settings snapshot.
      // Settings are read from the dedicated website_theme row and frozen into
      // the immutable release, so public pages never read mutable draft state.
      const themeSnapshot = buildReleaseSnapshot(
        await this.readThemeTokens(client, tenantId, websiteId),
        settings,
      );

      // Real-product check: collect valid product IDs for this tenant/store in
      // one query; invalid references become warnings, not hard failures (D-05).
      const validProductIds = new Set<string>();
      if (allProductRefs.length > 0) {
        const ids = [...new Set(allProductRefs.map((r) => r.productId))];
        const prod = await client.query(
          `SELECT id FROM product
            WHERE tenant_id=$1 AND store_id=$2 AND status='active' AND id = ANY($3::char(26)[])`,
          [tenantId, siteRow.rows[0].store_id, ids],
        );
        for (const row of prod.rows) validProductIds.add(row.id as string);
      }
      const warnings = this.collectInvalidProducts(allProductRefs, validProductIds);

      // P3-4: re-validate EVERY file_object reference at publish time against
      // tenant ownership, file status and scan result. Draft save already
      // checked these, but a file may have been removed/quarantined since.
      // Invalid files become WARNINGS (D-05 skip semantics), never a private
      // object URL and never a hard block of the whole release. The render
      // layer (W1-C) skips invalid file references; only the real file id is
      // stored/validated — no MinIO path is ever resolved here.
      const validFileIds = new Set<string>();
      if (allFileRefs.length > 0) {
        const fileIds = [...new Set(allFileRefs.map((r) => r.fileId))];
        const files = await client.query(
          `SELECT id FROM file_object
            WHERE tenant_id=$1 AND status='available' AND scan_status='clean'
              AND id = ANY($2::char(26)[])`,
          [tenantId, fileIds],
        );
        for (const row of files.rows) validFileIds.add(row.id as string);
      }
      const seenBadFiles = new Set<string>();
      for (const ref of allFileRefs) {
        if (!validFileIds.has(ref.fileId) && !seenBadFiles.has(ref.fileId)) {
          seenBadFiles.add(ref.fileId);
          warnings.push(`Invalid file reference skipped: ${ref.fileId} (${ref.blockType})`);
        }
      }

      // Create immutable per-page versions (append-only; DB trigger forbids edits).
      const releasePages: Array<{ page_id: string; version_id: string }> = [];
      for (const vp of validatedPages) {
        const versionNo = await this.nextVersionNo(client, vp.pageId);
        const versionId = newUlid();
        await client.query(
          `INSERT INTO website_version
             (id, tenant_id, website_id, page_id, version_no, blocks, theme_tokens, immutable)
           VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,TRUE)`,
          [
            versionId,
            tenantId,
            websiteId,
            vp.pageId,
            versionNo,
            JSON.stringify(vp.blocks),
            JSON.stringify(themeSnapshot),
          ],
        );
        releasePages.push({ page_id: vp.pageId, version_id: versionId });
      }

      // Create the immutable website-level release snapshot.
      const releaseNo = await this.nextReleaseNo(client, websiteId);
      const releaseId = newUlid();
      const rel = await client.query(
        `INSERT INTO website_release
           (id, tenant_id, website_id, release_no, pages, theme_snapshot, note, immutable)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7,TRUE) RETURNING *`,
        [
          releaseId,
          tenantId,
          websiteId,
          releaseNo,
          JSON.stringify(releasePages),
          JSON.stringify(themeSnapshot),
          dto.note ?? null,
        ],
      );

      // Atomic pointer switch. previous = old current (may be NULL on first publish).
      const oldCurrent = (pubRow.rows[0].current_release_id as string | null) ?? null;
      const pub = await client.query(
        `UPDATE website_publish
            SET previous_release_id=$3, current_release_id=$4, status='published',
                published_at=now(), last_error=NULL, updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId, oldCurrent, releaseId],
      );
      await client.query(
        `UPDATE website SET status='published', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      // public_website_index is synced by trg_website_publish_public_index in
      // THIS transaction. If any step above throws, withTenant rolls back all.

      return {
        publish: toPublishView(pub.rows[0]),
        release: toReleaseView(rel.rows[0]),
        warnings,
      };
    });
  }

  /** Unpublish: disable public index via publish status; keep all history. */
  async unpublish(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const pub = await client.query(
        `UPDATE website_publish
            SET status='unpublished', updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId],
      );
      if ((pub.rowCount ?? 0) === 0) throw this.notFound('unpublish');
      await client.query(
        `UPDATE website SET status='unpublished', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      // Trigger deletes/disables the public index row (status != published).
      return toPublishView(pub.rows[0]);
    });
  }

  /**
   * Rollback: switch current_release_id back to previous_release_id (and move
   * the old current into previous). No release/version is modified. The public
   * index trigger re-syncs within the same transaction.
   */
  async rollback(userId: string, tenantId: string, websiteId: string): Promise<WebsitePublishView> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      const pubRow = await client.query(
        `SELECT * FROM website_publish WHERE website_id=$1 AND tenant_id=$2 FOR UPDATE`,
        [websiteId, tenantId],
      );
      if ((pubRow.rowCount ?? 0) === 0) throw this.notFound('rollback');
      const current = (pubRow.rows[0].current_release_id as string | null) ?? null;
      const previous = (pubRow.rows[0].previous_release_id as string | null) ?? null;
      if (!previous) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('WEBSITE_NO_PUBLISH', 'No previous release to roll back to', 'rollback'),
          ),
        );
      }
      // Verify the previous release exists and belongs to this website (RLS).
      const rel = await client.query(
        `SELECT id FROM website_release WHERE id=$1 AND tenant_id=$2 AND website_id=$3`,
        [previous, tenantId, websiteId],
      );
      if ((rel.rowCount ?? 0) === 0) {
        throw new BadRequestException(
          JSON.stringify(
            apiError('WEBSITE_RELEASE_NOT_FOUND', 'Previous release not found', 'rollback'),
          ),
        );
      }
      const pub = await client.query(
        `UPDATE website_publish
            SET current_release_id=$3, previous_release_id=$4, status='published',
                published_at=now(), last_error=NULL, updated_at=now()
          WHERE website_id=$1 AND tenant_id=$2 RETURNING *`,
        [websiteId, tenantId, previous, current],
      );
      await client.query(
        `UPDATE website SET status='published', updated_at=now()
          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      return toPublishView(pub.rows[0]);
    });
  }

  /** List immutable release history (newest first), RLS enforced. */
  async listReleases(
    userId: string,
    tenantId: string,
    websiteId: string,
  ): Promise<WebsiteReleaseView[]> {
    return withTenant(this.pool, { tenantId, userId }, async (client) => {
      // Explicit ownership check -> 404 (fail-closed) instead of an empty list.
      const owned = await client.query(
        `SELECT id FROM website WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL`,
        [websiteId, tenantId],
      );
      if ((owned.rowCount ?? 0) === 0) throw this.notFound('listReleases');
      const r = await client.query(
        `SELECT * FROM website_release
          WHERE website_id=$1 AND tenant_id=$2 ORDER BY release_no DESC`,
        [websiteId, tenantId],
      );
      return r.rows.map(toReleaseView);
    });
  }

  private async nextVersionNo(client: PoolClient, pageId: string): Promise<number> {
    const r = await client.query(
      `SELECT COALESCE(MAX(version_no),0)+1 AS next FROM website_version WHERE page_id=$1`,
      [pageId],
    );
    return Number(r.rows[0].next);
  }

  private async nextReleaseNo(client: PoolClient, websiteId: string): Promise<number> {
    const r = await client.query(
      `SELECT COALESCE(MAX(release_no),0)+1 AS next FROM website_release WHERE website_id=$1`,
      [websiteId],
    );
    return Number(r.rows[0].next);
  }

  private notFound(field: string): NotFoundException {
    return new NotFoundException(
      JSON.stringify(apiError('WEBSITE_NOT_FOUND', 'Website resource not found', field)),
    );
  }
}
```
### 5.z website.service.ts diff
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_website_website.service.ts.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/api/src/website/website.service.ts	2026-12-11 20:55:06.328574100 +0800
+++ apps/api/src/website/website.service.ts	2026-12-11 20:55:37.987380600 +0800
@@ -799,11 +799,37 @@
       );
       if ((page.rowCount ?? 0) === 0) throw this.notFound('saveDraft');
       await this.verifyReferences(client, tenantId, validated);
+
+      // P28-A2: optimistic concurrency. If the caller supplies a base version,
+      // refuse to overwrite a page that another session changed in the meantime.
+      const currentUpdatedAt = new Date(page.rows[0].updated_at as Date).toISOString();
+      if (dto.baseUpdatedAt && dto.baseUpdatedAt !== currentUpdatedAt) {
+        throw new ConflictException(
+          JSON.stringify(
+            apiError(
+              'DRAFT_VERSION_CONFLICT',
+              '草稿已被其他会话修改，请重新加载后再保存',
+              'baseUpdatedAt',
+            ),
+          ),
+        );
+      }
+      // Guard the UPDATE itself so a racing write between the SELECT and UPDATE
+      // cannot slip through (compare-and-swap on updated_at).
       const r = await client.query(
         `UPDATE website_page SET draft_blocks=$3::jsonb, updated_at=now()
-          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL RETURNING *`,
-        [pageId, tenantId, JSON.stringify(validated.blocks)],
+          WHERE id=$1 AND tenant_id=$2 AND deleted_at IS NULL
+            AND ($4::text IS NULL OR updated_at = $4::timestamptz)
+          RETURNING *`,
+        [pageId, tenantId, JSON.stringify(validated.blocks), dto.baseUpdatedAt ?? null],
       );
+      if ((r.rowCount ?? 0) === 0) {
+        throw new ConflictException(
+          JSON.stringify(
+            apiError('DRAFT_VERSION_CONFLICT', '草稿版本冲突，请重新加载后再保存', 'baseUpdatedAt'),
+          ),
+        );
+      }
       // Persist theme tokens into a tenant theme row keyed to the page's website,
       // reusing one theme per website (upsert by (tenant,website) via a lookup).
       await this.upsertTheme(client, tenantId, page.rows[0].website_id as string, theme);
```
### 5.x api-error.ts 修改前
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\before_snapshot\apps\api\src\common\api-error.ts`

```ts
import { ErrorCode, ErrorEnvelope } from '@gcos/shared';

/**
 * API-local error codes. Extends the frozen shared ErrorCode vocabulary WITHOUT
 * modifying the M1-A.1 approved @gcos/shared contract (additive, API-side only).
 * The three AUTH_* additions are cast to the shared ErrorCode type only at the
 * envelope boundary; the frozen contract source files are untouched.
 */
export type ApiErrorCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_UNAUTHENTICATED'
  | 'AUTH_SESSION_EXPIRED'
  | 'AUTH_EMAIL_CONFLICT'
  | 'AUTH_ACCOUNT_LOCKED'
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_TOKEN_EXPIRED'
  | 'AUTH_TOKEN_EMAIL_MISMATCH'
  | 'MFA_CODE_INVALID'
  | 'MFA_ENROLLMENT_REQUIRED'
  | 'MFA_STEP_UP_REQUIRED'
  | 'MFA_STEP_UP_FAILED'
  | 'MFA_STEP_UP_UNAUTHENTICATED'
  | 'MFA_STEP_UP_UNAVAILABLE'
  | 'MFA_STEP_UP_INVALID'
  | 'MFA_STEP_UP_EXPIRED'
  | 'MFA_STEP_UP_REPLAY'
  | 'MFA_STEP_UP_CONTEXT_MISMATCH'
  | 'MFA_NOT_ENABLED'
  | 'MFA_RECOVERY_DECISION_INVALID'
  | 'MFA_RECOVERY_REASON_REQUIRED'
  | 'MFA_RECOVERY_REQUEST_NOT_REVIEWABLE'
  | 'MFA_RECOVERY_REQUEST_INVALID'
  | 'MFA_RECOVERY_NOT_APPROVED'
  | 'MFA_RECOVERY_EMAIL_TOKEN_MISMATCH'
  | 'MFA_RECOVERY_SELF_APPROVAL'
  | 'MFA_RECOVERY_REQUEST_EXPIRED'
  | 'LIFECYCLE_FORBIDDEN'
  | 'LIFECYCLE_STATE_CONFLICT'
  | 'LIFECYCLE_LEGAL_HOLD'
  | 'LIFECYCLE_RETENTION_BASIS_REQUIRED'
  | 'CSRF_INVALID'
  | 'AUTH_RATE_LIMITED'
  | 'TENANT_ACCESS_DENIED'
  | 'STORE_SLUG_CONFLICT'
  | 'STORE_LIMIT_REACHED'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_INVALID_MONEY'
  | 'PRODUCT_INVALID_STATE'
  | 'FILE_NOT_FOUND'
  | 'FILE_INVALID_TYPE'
  | 'FILE_TOO_LARGE'
  | 'FILE_NOT_READY'
  | 'FILE_NO_VERSION'
  | 'FILE_NOT_DOWNLOADABLE'
  | 'FILE_ACCESS_DENIED'
  | 'ORDER_STORE_NOT_FOUND'
  | 'ORDER_STORE_NOT_PUBLIC'
  | 'ORDER_PRODUCT_NOT_FOUND'
  | 'ORDER_PRODUCT_NOT_PUBLISHED'
  | 'ORDER_PRODUCT_MISMATCH'
  | 'ORDER_NO_DELIVERABLE_FILE'
  | 'ORDER_FILE_UNSAFE'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_INVALID_ACCESS'
  | 'ORDER_NOT_PAID'
  | 'ORDER_ENTITLEMENT_MISSING'
  | 'ORDER_STATE_CONFLICT'
  | 'ORDER_PAYMENT_DISABLED'
  | 'PLATFORM_UNAUTHENTICATED'
  | 'PLATFORM_FORBIDDEN'
  | 'PLATFORM_INVALID_STATUS'
  | 'PLATFORM_REASON_REQUIRED'
  | 'PLATFORM_TENANT_NOT_FOUND'
  | 'MERCHANT_SUSPENDED'
  | 'WEBSITE_LIMIT_REACHED'
  | 'WEBSITE_NOT_FOUND'
  | 'WEBSITE_SLUG_CONFLICT'
  | 'WEBSITE_PAGE_NOT_FOUND'
  | 'WEBSITE_BLOCK_INVALID'
  | 'WEBSITE_THEME_INVALID'
  | 'WEBSITE_PRODUCT_INVALID'
  | 'WEBSITE_PUBLISH_FAILED'
  | 'WEBSITE_RELEASE_NOT_FOUND'
  | 'WEBSITE_NO_PUBLISH'
  | 'VALIDATION_ERROR'
  | 'NOT_SUPPORTED'
  | 'INTERNAL_ERROR'
  // OPEN-3 (2026-11-24): uniform anti-enumeration + same-key/different-content.
  | 'NOT_FOUND'
  | 'QUOTE_IDEMPOTENCY_CONFLICT'
  // S1-B D3 (2026-11-25): order principal != Quote product principal (HTTP 422),
  // deliberately distinct from QUOTE_IDEMPOTENCY_CONFLICT (409).
  | 'QUOTE_AMOUNT_MISMATCH'
  // Restored 2026-11-28 (GCOS-MVP05-S2-CODE-QUALITY-AND-TEST-REPAIR-001):
  // these five codes already exist in the frozen @gcos/shared ERROR_CODES
  // vocabulary and keep their original semantics. They were omitted when
  // CartService switched from ErrorCode to ApiErrorCode; adding them restores
  // type correctness without any new code, cast or semantic change.
  | 'CART_MERCHANT_MISMATCH'
  | 'CART_VERSION_CONFLICT'
  | 'PRICE_CHANGED'
  | 'QUOTE_EXPIRED'
  | 'QUOTE_ALREADY_CONSUMED'
  // S2 idempotency correction (founder-approved 2026-11-28,
  // GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001):
  // an active cart anchored to a different Quote must fail with HTTP 409.
  // API-local additive extension; @gcos/shared and @gcos/contracts stay frozen.
  | 'CART_QUOTE_CONFLICT'
  // S1 Buyer / Guest identity (API-local additive extension).
  | 'BUYER_SESSION_INVALID'
  | 'BUYER_SESSION_EXPIRED'
  | 'BUYER_SESSION_REVOKED'
  | 'BUYER_RISK_BLOCKED'
  | 'BUYER_CSRF_INVALID'
  | 'BUYER_CLAIM_INVALID'
  | 'BUYER_CLAIM_EXPIRED'
  | 'BUYER_CLAIM_CONFLICT'
  | 'BUYER_CLAIM_RATE_LIMITED'
  | 'BUYER_CLAIM_DELIVERY_UNAVAILABLE'
  // Phase 20 buyer commerce closure (API-local additive extensions). The
  // internal order id is never returned to the browser; these codes only
  // describe server-side resolution failures for display order numbers.
  | 'BUYER_ORDER_NOT_FOUND'
  | 'BUYER_CART_NOT_FOUND'
  // D-7 buyer checkout (API-local additive extension).
  | 'CHECKOUT_QUOTE_INVALID'
  | 'CHECKOUT_CART_INVALID'
  | 'CHECKOUT_IDEMPOTENCY_CONFLICT'
  | 'CHECKOUT_PENDING_RECOVERY_REQUIRED'
  | 'CHECKOUT_ATTEMPT_INVALID'
  // R1 refund business channel (API-local additive extension). REFUND_NOT_ALLOWED
  // is an existing frozen shared/contracts member, reused here without changing
  // its semantics. The other codes are additive API-side extensions only.
  | 'REFUND_NOT_ALLOWED'
  | 'REFUND_AMOUNT_INVALID'
  | 'REFUND_DUPLICATE'
  | 'REFUND_STATE_CONFLICT'
  | 'REFUND_LEDGER_STATE_MISMATCH'
  | 'REFUND_FORBIDDEN'
  | 'REFUND_NOT_FOUND'
  | 'REFUND_EVIDENCE_INVALID'
  | 'REFUND_PROVIDER_UNAVAILABLE'
  // Commercial V1 Phase 2 / policy B: no authoritative quote/journal evidence.
  | 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING'
  // Commercial V1 operations (API-local additive extensions).
  | 'PLATFORM_STEP_UP_FAILED'
  | 'PRODUCT_NOT_PUBLISHABLE'
  | 'MERCHANT_PROFILE_INCOMPLETE'
  | 'STORE_NO_PUBLISHABLE_PRODUCT'
  // Phase 3.1 A-D source implementation (API-local additive extensions).
  // No @gcos/shared / @gcos/contracts vocabulary is changed.
  | 'IDENTITY_FORBIDDEN'
  | 'IDENTITY_NOT_FOUND'
  | 'IDENTITY_STATE_CONFLICT'
  | 'IDENTITY_EVIDENCE_INVALID'
  | 'IDENTITY_ACCESS_DENIED'
  | 'IDENTITY_STORAGE_UNAVAILABLE'
  // Internal-ops bounded context (INTERNAL_SIMULATION / LOCAL_ONLY), additive only.
  | 'OPS_NOT_FOUND'
  | 'OPS_FORBIDDEN'
  | 'OPS_STATE_CONFLICT'
  | 'OPS_TERMINAL_STATE'
  | 'OPS_DUPLICATE'
  | 'OPS_MUTATIONS_DISABLED'
  | 'OPS_OWNER_REQUIRED'
  | 'OPS_SETTING_KEY_FORBIDDEN'
  | 'OPS_INVALID_INPUT'
  | 'OPS_IDEMPOTENCY_CONFLICT'
  // Phase 14 atomic Ops mutations (API-local additive extensions). No shared
  // ErrorCode vocabulary or frozen contract is modified.
  | 'OPS_DISPUTE_NOT_FOUND'
  | 'OPS_DISPUTE_STATE_CONFLICT'
  | 'OPS_TICKET_NOT_FOUND'
  | 'OPS_TICKET_STATE_CONFLICT'
  | 'OPS_TICKET_FORBIDDEN'
  | 'OPS_NOTIFICATION_NOT_FOUND'
  | 'OPS_NOTIFICATION_FORBIDDEN'
  | 'OPS_STATUS_REQUIRED'
  // Phase 11 provider foundation (API-local additive extensions). No shared
  // ErrorCode vocabulary or frozen payment/refund contract is modified.
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROVIDER_CAPABILITY_PENDING'
  | 'PROVIDER_WEBHOOK_INVALID'
  | 'PROVIDER_EVENT_DUPLICATE'
  | 'PROVIDER_BINDING_REQUIRED'
  | 'PROVIDER_TENANT_UNRESOLVED'
  // Phase 21B+22 Workstream B merchant team management (API-local additive).
  | 'TEAM_MEMBER_NOT_FOUND'
  | 'TEAM_INVITATION_NOT_FOUND'
  | 'TEAM_INVITATION_INVALID'
  | 'TEAM_INVITATION_EXPIRED'
  | 'TEAM_INVITATION_CONFLICT'
  | 'TEAM_OWNER_PROTECTED'
  | 'TEAM_EMAIL_MISMATCH'
  | 'TEAM_MEMBER_EXISTS'
  | 'TEAM_ROLE_INVALID'
  // Second unified remaining implementation (API-local additive extensions).
  // Subscription / usage / incident public HTTP contracts only; no frozen
  // @gcos/shared ErrorCode vocabulary or @gcos/contracts source is modified.
  | 'SUBSCRIPTION_NOT_FOUND'
  | 'SUBSCRIPTION_STATE_CONFLICT'
  | 'SUBSCRIPTION_INVALID'
  | 'SUBSCRIPTION_FORBIDDEN'
  | 'USAGE_INVALID'
  | 'USAGE_FORBIDDEN'
  | 'INCIDENT_NOT_FOUND'
  | 'INCIDENT_STATE_CONFLICT'
  | 'INCIDENT_FORBIDDEN'
  | 'INCIDENT_INVALID';

/** Construct a shared-compatible error envelope (same shape as `err()`). */
export function apiError(code: ApiErrorCode, message: string, requestId: string): ErrorEnvelope {
  return {
    error: {
      code: code as ErrorCode,
      message,
      request_id: requestId,
      retryable: false,
    },
  };
}
```
### 5.y api-error.ts 当前
> 文件：`apps/api/src/common/api-error.ts`

```ts
import { ErrorCode, ErrorEnvelope } from '@gcos/shared';

/**
 * API-local error codes. Extends the frozen shared ErrorCode vocabulary WITHOUT
 * modifying the M1-A.1 approved @gcos/shared contract (additive, API-side only).
 * The three AUTH_* additions are cast to the shared ErrorCode type only at the
 * envelope boundary; the frozen contract source files are untouched.
 */
export type ApiErrorCode =
  | 'AUTH_INVALID_CREDENTIALS'
  | 'AUTH_UNAUTHENTICATED'
  | 'AUTH_SESSION_EXPIRED'
  | 'AUTH_EMAIL_CONFLICT'
  | 'AUTH_ACCOUNT_LOCKED'
  | 'AUTH_TOKEN_INVALID'
  | 'AUTH_TOKEN_EXPIRED'
  | 'AUTH_TOKEN_EMAIL_MISMATCH'
  | 'MFA_CODE_INVALID'
  | 'MFA_ENROLLMENT_REQUIRED'
  | 'MFA_STEP_UP_REQUIRED'
  | 'MFA_STEP_UP_FAILED'
  | 'MFA_STEP_UP_UNAUTHENTICATED'
  | 'MFA_STEP_UP_UNAVAILABLE'
  | 'MFA_STEP_UP_INVALID'
  | 'MFA_STEP_UP_EXPIRED'
  | 'MFA_STEP_UP_REPLAY'
  | 'MFA_STEP_UP_CONTEXT_MISMATCH'
  | 'MFA_NOT_ENABLED'
  | 'MFA_RECOVERY_DECISION_INVALID'
  | 'MFA_RECOVERY_REASON_REQUIRED'
  | 'MFA_RECOVERY_REQUEST_NOT_REVIEWABLE'
  | 'MFA_RECOVERY_REQUEST_INVALID'
  | 'MFA_RECOVERY_NOT_APPROVED'
  | 'MFA_RECOVERY_EMAIL_TOKEN_MISMATCH'
  | 'MFA_RECOVERY_SELF_APPROVAL'
  | 'MFA_RECOVERY_REQUEST_EXPIRED'
  | 'LIFECYCLE_FORBIDDEN'
  | 'LIFECYCLE_STATE_CONFLICT'
  | 'LIFECYCLE_LEGAL_HOLD'
  | 'LIFECYCLE_RETENTION_BASIS_REQUIRED'
  | 'CSRF_INVALID'
  | 'AUTH_RATE_LIMITED'
  | 'TENANT_ACCESS_DENIED'
  | 'STORE_SLUG_CONFLICT'
  | 'STORE_LIMIT_REACHED'
  | 'PRODUCT_NOT_FOUND'
  | 'PRODUCT_INVALID_MONEY'
  | 'PRODUCT_INVALID_STATE'
  | 'FILE_NOT_FOUND'
  | 'FILE_INVALID_TYPE'
  | 'FILE_TOO_LARGE'
  | 'FILE_NOT_READY'
  | 'FILE_NO_VERSION'
  | 'FILE_NOT_DOWNLOADABLE'
  | 'FILE_ACCESS_DENIED'
  | 'ORDER_STORE_NOT_FOUND'
  | 'ORDER_STORE_NOT_PUBLIC'
  | 'ORDER_PRODUCT_NOT_FOUND'
  | 'ORDER_PRODUCT_NOT_PUBLISHED'
  | 'ORDER_PRODUCT_MISMATCH'
  | 'ORDER_NO_DELIVERABLE_FILE'
  | 'ORDER_FILE_UNSAFE'
  | 'ORDER_NOT_FOUND'
  | 'ORDER_INVALID_ACCESS'
  | 'ORDER_NOT_PAID'
  | 'ORDER_ENTITLEMENT_MISSING'
  | 'ORDER_STATE_CONFLICT'
  | 'ORDER_PAYMENT_DISABLED'
  | 'PLATFORM_UNAUTHENTICATED'
  | 'PLATFORM_FORBIDDEN'
  | 'PLATFORM_INVALID_STATUS'
  | 'PLATFORM_REASON_REQUIRED'
  | 'PLATFORM_TENANT_NOT_FOUND'
  | 'MERCHANT_SUSPENDED'
  | 'WEBSITE_LIMIT_REACHED'
  | 'WEBSITE_NOT_FOUND'
  | 'WEBSITE_SLUG_CONFLICT'
  | 'DRAFT_VERSION_CONFLICT'
  | 'WEBSITE_PAGE_NOT_FOUND'
  | 'WEBSITE_BLOCK_INVALID'
  | 'WEBSITE_THEME_INVALID'
  | 'WEBSITE_PRODUCT_INVALID'
  | 'WEBSITE_PUBLISH_FAILED'
  | 'WEBSITE_RELEASE_NOT_FOUND'
  | 'WEBSITE_NO_PUBLISH'
  | 'VALIDATION_ERROR'
  | 'NOT_SUPPORTED'
  | 'INTERNAL_ERROR'
  // OPEN-3 (2026-11-24): uniform anti-enumeration + same-key/different-content.
  | 'NOT_FOUND'
  | 'QUOTE_IDEMPOTENCY_CONFLICT'
  // S1-B D3 (2026-11-25): order principal != Quote product principal (HTTP 422),
  // deliberately distinct from QUOTE_IDEMPOTENCY_CONFLICT (409).
  | 'QUOTE_AMOUNT_MISMATCH'
  // Restored 2026-11-28 (GCOS-MVP05-S2-CODE-QUALITY-AND-TEST-REPAIR-001):
  // these five codes already exist in the frozen @gcos/shared ERROR_CODES
  // vocabulary and keep their original semantics. They were omitted when
  // CartService switched from ErrorCode to ApiErrorCode; adding them restores
  // type correctness without any new code, cast or semantic change.
  | 'CART_MERCHANT_MISMATCH'
  | 'CART_VERSION_CONFLICT'
  | 'PRICE_CHANGED'
  | 'QUOTE_EXPIRED'
  | 'QUOTE_ALREADY_CONSUMED'
  // S2 idempotency correction (founder-approved 2026-11-28,
  // GCOS-MVP05-S2-CART-IDEMPOTENCY-AND-QUOTE-BOUNDARY-CORRECTION-001):
  // an active cart anchored to a different Quote must fail with HTTP 409.
  // API-local additive extension; @gcos/shared and @gcos/contracts stay frozen.
  | 'CART_QUOTE_CONFLICT'
  // S1 Buyer / Guest identity (API-local additive extension).
  | 'BUYER_SESSION_INVALID'
  | 'BUYER_SESSION_EXPIRED'
  | 'BUYER_SESSION_REVOKED'
  | 'BUYER_RISK_BLOCKED'
  | 'BUYER_CSRF_INVALID'
  | 'BUYER_CLAIM_INVALID'
  | 'BUYER_CLAIM_EXPIRED'
  | 'BUYER_CLAIM_CONFLICT'
  | 'BUYER_CLAIM_RATE_LIMITED'
  | 'BUYER_CLAIM_DELIVERY_UNAVAILABLE'
  // Phase 20 buyer commerce closure (API-local additive extensions). The
  // internal order id is never returned to the browser; these codes only
  // describe server-side resolution failures for display order numbers.
  | 'BUYER_ORDER_NOT_FOUND'
  | 'BUYER_CART_NOT_FOUND'
  // D-7 buyer checkout (API-local additive extension).
  | 'CHECKOUT_QUOTE_INVALID'
  | 'CHECKOUT_CART_INVALID'
  | 'CHECKOUT_IDEMPOTENCY_CONFLICT'
  | 'CHECKOUT_PENDING_RECOVERY_REQUIRED'
  | 'CHECKOUT_ATTEMPT_INVALID'
  // R1 refund business channel (API-local additive extension). REFUND_NOT_ALLOWED
  // is an existing frozen shared/contracts member, reused here without changing
  // its semantics. The other codes are additive API-side extensions only.
  | 'REFUND_NOT_ALLOWED'
  | 'REFUND_AMOUNT_INVALID'
  | 'REFUND_DUPLICATE'
  | 'REFUND_STATE_CONFLICT'
  | 'REFUND_LEDGER_STATE_MISMATCH'
  | 'REFUND_FORBIDDEN'
  | 'REFUND_NOT_FOUND'
  | 'REFUND_EVIDENCE_INVALID'
  | 'REFUND_PROVIDER_UNAVAILABLE'
  // Commercial V1 Phase 2 / policy B: no authoritative quote/journal evidence.
  | 'REFUND_AUTHORITATIVE_EVIDENCE_MISSING'
  // Commercial V1 operations (API-local additive extensions).
  | 'PLATFORM_STEP_UP_FAILED'
  | 'PRODUCT_NOT_PUBLISHABLE'
  | 'MERCHANT_PROFILE_INCOMPLETE'
  | 'STORE_NO_PUBLISHABLE_PRODUCT'
  // Phase 3.1 A-D source implementation (API-local additive extensions).
  // No @gcos/shared / @gcos/contracts vocabulary is changed.
  | 'IDENTITY_FORBIDDEN'
  | 'IDENTITY_NOT_FOUND'
  | 'IDENTITY_STATE_CONFLICT'
  | 'IDENTITY_EVIDENCE_INVALID'
  | 'IDENTITY_ACCESS_DENIED'
  | 'IDENTITY_STORAGE_UNAVAILABLE'
  // Internal-ops bounded context (INTERNAL_SIMULATION / LOCAL_ONLY), additive only.
  | 'OPS_NOT_FOUND'
  | 'OPS_FORBIDDEN'
  | 'OPS_STATE_CONFLICT'
  | 'OPS_TERMINAL_STATE'
  | 'OPS_DUPLICATE'
  | 'OPS_MUTATIONS_DISABLED'
  | 'OPS_OWNER_REQUIRED'
  | 'OPS_SETTING_KEY_FORBIDDEN'
  | 'OPS_INVALID_INPUT'
  | 'OPS_IDEMPOTENCY_CONFLICT'
  // Phase 14 atomic Ops mutations (API-local additive extensions). No shared
  // ErrorCode vocabulary or frozen contract is modified.
  | 'OPS_DISPUTE_NOT_FOUND'
  | 'OPS_DISPUTE_STATE_CONFLICT'
  | 'OPS_TICKET_NOT_FOUND'
  | 'OPS_TICKET_STATE_CONFLICT'
  | 'OPS_TICKET_FORBIDDEN'
  | 'OPS_NOTIFICATION_NOT_FOUND'
  | 'OPS_NOTIFICATION_FORBIDDEN'
  | 'OPS_STATUS_REQUIRED'
  // Phase 11 provider foundation (API-local additive extensions). No shared
  // ErrorCode vocabulary or frozen payment/refund contract is modified.
  | 'PROVIDER_NOT_CONFIGURED'
  | 'PROVIDER_CAPABILITY_PENDING'
  | 'PROVIDER_WEBHOOK_INVALID'
  | 'PROVIDER_EVENT_DUPLICATE'
  | 'PROVIDER_BINDING_REQUIRED'
  | 'PROVIDER_TENANT_UNRESOLVED'
  // Phase 21B+22 Workstream B merchant team management (API-local additive).
  | 'TEAM_MEMBER_NOT_FOUND'
  | 'TEAM_INVITATION_NOT_FOUND'
  | 'TEAM_INVITATION_INVALID'
  | 'TEAM_INVITATION_EXPIRED'
  | 'TEAM_INVITATION_CONFLICT'
  | 'TEAM_OWNER_PROTECTED'
  | 'TEAM_EMAIL_MISMATCH'
  | 'TEAM_MEMBER_EXISTS'
  | 'TEAM_ROLE_INVALID'
  // Second unified remaining implementation (API-local additive extensions).
  // Subscription / usage / incident public HTTP contracts only; no frozen
  // @gcos/shared ErrorCode vocabulary or @gcos/contracts source is modified.
  | 'SUBSCRIPTION_NOT_FOUND'
  | 'SUBSCRIPTION_STATE_CONFLICT'
  | 'SUBSCRIPTION_INVALID'
  | 'SUBSCRIPTION_FORBIDDEN'
  | 'USAGE_INVALID'
  | 'USAGE_FORBIDDEN'
  | 'INCIDENT_NOT_FOUND'
  | 'INCIDENT_STATE_CONFLICT'
  | 'INCIDENT_FORBIDDEN'
  | 'INCIDENT_INVALID';

/** Construct a shared-compatible error envelope (same shape as `err()`). */
export function apiError(code: ApiErrorCode, message: string, requestId: string): ErrorEnvelope {
  return {
    error: {
      code: code as ErrorCode,
      message,
      request_id: requestId,
      retryable: false,
    },
  };
}
```
### 5.z api-error.ts diff
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_api_src_common_api-error.ts.diff`

```diff
--- I:/GCOS/GCOS_BACKUP_20261211_141434/source_code/apps/api/src/common/api-error.ts	2026-12-10 00:52:52.488561400 +0800
+++ apps/api/src/common/api-error.ts	2026-12-11 21:04:16.744806500 +0800
@@ -75,6 +75,7 @@
   | 'WEBSITE_LIMIT_REACHED'
   | 'WEBSITE_NOT_FOUND'
   | 'WEBSITE_SLUG_CONFLICT'
+  | 'DRAFT_VERSION_CONFLICT'
   | 'WEBSITE_PAGE_NOT_FOUND'
   | 'WEBSITE_BLOCK_INVALID'
   | 'WEBSITE_THEME_INVALID'
```

## 6. TopBar 冲突 UI 修改前后与 diff
### 6.1 修改前 TopBar.tsx
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\before_snapshot\apps\web\src\components\w3\TopBar.tsx`

```tsx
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
                  <MenuItem icon={History} onClick={() => { setMoreMenu(false); window.location.href = "/dashboard/website/editor"; }}>
                    版本与发布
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
                ["Shift 或 ⌘/Ctrl + 点击", "多选"],
                ["双击文本组件", "在画布上就地改文案"],
              ].map(([key, label]) => (
                <div key={key} className="flex items-baseline justify-between gap-2 border-b border-dashed border-slate-100 py-1">
                  <span className="font-mono text-[10px] text-slate-500">{key}</span>
                  <span className="text-[11px] text-slate-700">{label}</span>
                </div>
              ))}
            </div>
            <p className="px-4 pb-3 text-[10px] leading-4 text-slate-400">
              方向键微调位置未提供：当前 Block Schema 没有自由定位（absolute）字段，硬做只能用伪样式冒充，因此不做。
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
          <button
            type="button"
            onClick={() => void actions.save()}
            className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
          >
            重试
          </button>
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
```
### 6.2 当前 TopBar.tsx
> 文件：`apps/web/src/components/w3/TopBar.tsx`

```tsx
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
                  <MenuItem icon={History} onClick={() => { setMoreMenu(false); window.location.href = "/dashboard/website/editor"; }}>
                    版本与发布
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
                ["Shift 或 ⌘/Ctrl + 点击", "多选"],
                ["双击文本组件", "在画布上就地改文案"],
              ].map(([key, label]) => (
                <div key={key} className="flex items-baseline justify-between gap-2 border-b border-dashed border-slate-100 py-1">
                  <span className="font-mono text-[10px] text-slate-500">{key}</span>
                  <span className="text-[11px] text-slate-700">{label}</span>
                </div>
              ))}
            </div>
            <p className="px-4 pb-3 text-[10px] leading-4 text-slate-400">
              方向键微调位置未提供：当前 Block Schema 没有自由定位（absolute）字段，硬做只能用伪样式冒充，因此不做。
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
            <button
              type="button"
              onClick={() => void actions.reloadServerDraft()}
              title="用服务端最新版本替换本地草稿（会丢弃本地未保存修改）"
              className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
            >
              重新加载服务端版本
            </button>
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
```
### 6.3 TopBar.tsx diff
> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\diff\apps_web_src_components_w3_TopBar.tsx.diff`

```diff
--- docs/internal-readiness/phase28/before_snapshot/apps/web/src/components/w3/TopBar.tsx	2026-12-11 20:55:05.978337400 +0800
+++ apps/web/src/components/w3/TopBar.tsx	2026-12-11 20:59:09.625045100 +0800
@@ -388,13 +388,24 @@
             保存失败：{state.saveError.code} · {state.saveError.message} · request_id={state.saveError.requestId}
             {state.saveError.retryable ? "（可重试）" : ""}
           </span>
-          <button
-            type="button"
-            onClick={() => void actions.save()}
-            className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
-          >
-            重试
-          </button>
+          {state.saveState === "conflict" ? (
+            <button
+              type="button"
+              onClick={() => void actions.reloadServerDraft()}
+              title="用服务端最新版本替换本地草稿（会丢弃本地未保存修改）"
+              className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
+            >
+              重新加载服务端版本
+            </button>
+          ) : (
+            <button
+              type="button"
+              onClick={() => void actions.save()}
+              className="ml-auto rounded border border-red-300 bg-white px-2 py-0.5 text-[10px] text-red-700"
+            >
+              重试
+            </button>
+          )}
         </div>
       ) : null}
 
```

## 7. 关键机制说明（对应需求点）
- **save() 完整实现**：见 §2 `const save = React.useCallback(...)` 段。深拷贝 `committedBlocks`/`committedTheme` 生成不可变快照，携带 `baseUpdatedAt`，`SAVE_START` 写入 inFlight；成功用 `SAVE_CONFIRMED` 带 committed 快照确认；失败/冲突清 inFlight 且保持 dirty。
- **Reducer 相关实现**：见 §2 `sessionReducer` 的 `SAVE_START`/`SAVE_OK`/`SAVE_CONFIRMED`/`SAVE_FAIL`/`CONFLICT`/`UNDO`/`REDO`/`LOAD_OK` 各 case。
- **Dirty 状态与 savedSnapshot 处理**：`pageDirty`/`pageSavedSnapshot`/`themeDirty`/`themeSavedSnapshot` 四账本 + 整体 `dirty` 派生值；`derivePageDirty()` 派生页面级脏标记；`confirmSave()` 只在当前内容等于 committed 快照时清 dirty。
- **并发编辑保护**：前端 `inFlight` 防同一页并发双写；后端 `UpdateDraftDto.baseUpdatedAt` + `website.service.saveDraft` 的 CAS（`AND updated_at=$4`）→ 409 `DRAFT_VERSION_CONFLICT`；冲突后 `reloadServerDraft()` 显式重载。
- **跨页保存**：保存只提交当前活动页；切页不清其他页 dirty；SAVE_CONFIRMED 只确认对应页。

## 8. 对应单元测试（完整源码）

> 文件：`apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts`

```ts
import { describe, expect, it } from "vitest";

import {
  initialSessionState,
  serializePage,
  serializeTheme,
  sessionReducer,
  type SessionState,
} from "../session";
import type { PageDoc } from "../types";

const page = (id: string, blocks: unknown[] = []): PageDoc => ({
  id,
  slug: id,
  title: id,
  isHome: false,
  status: "draft",
  blocks: blocks as PageDoc["blocks"],
});

function loadedState(pages: PageDoc[], theme: Record<string, string> = {}): SessionState {
  return sessionReducer(initialSessionState, {
    type: "LOAD_OK",
    site: { id: "s1", name: "s", slug: "s", status: "draft", hasRelease: false },
    pages,
    activePageId: pages[0]?.id ?? "",
    theme,
    source: "live",
  });
}

describe("Phase28-A1/A2 save reliability", () => {
  it("tracks page-level dirty independently: editing A does not mark B dirty", () => {
    let s = loadedState([page("A"), page("B")]);
    expect(s.pageDirty["A"]).toBe(false);
    expect(s.pageDirty["B"]).toBe(false);
    // insert a text block into active page A via REPLACE_BLOCKS
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "x" } }] as PageDoc["blocks"],
    });
    expect(s.pageDirty["A"]).toBe(true);
    expect(s.pageDirty["B"]).toBe(false);
  });

  it("switching pages does not lose another page's dirty flag", () => {
    let s = loadedState([page("A"), page("B")]);
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: {} }] as PageDoc["blocks"],
    });
    expect(s.pageDirty["A"]).toBe(true);
    s = sessionReducer(s, { type: "SET_PAGE", pageId: "B" });
    expect(s.pageDirty["A"]).toBe(true); // A stays dirty after switching away
    expect(s.activePageId).toBe("B");
  });

  it("SAVE_OK confirms only the immutable in-flight snapshot; edits during save stay dirty", () => {
    let s = loadedState([page("A")]);
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "v1" } }] as PageDoc["blocks"],
    });
    const committed = serializePage(s.pages[0]);
    const theme = serializeTheme(s.theme);
    s = sessionReducer(s, {
      type: "SAVE_START",
      inFlight: { pageId: "A", pageSnapshot: committed, themeSnapshot: theme },
    });
    // user edits MORE while the request is in flight
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "v2-new-edit" } }] as PageDoc["blocks"],
    });
    // server confirms the OLD snapshot (v1)
    s = sessionReducer(s, {
      type: "SAVE_CONFIRMED",
      at: "12:00:00",
      pageId: "A",
      committedPageSnapshot: committed,
      committedThemeSnapshot: theme,
    });
    expect(s.dirty).toBe(true); // NOT falsely marked saved
    expect(s.pageDirty["A"]).toBe(true);
    expect(s.saveState).toBe("dirty");
    expect(s.pageSavedSnapshot["A"]).toBe(committed);
  });

  it("SAVE_CONFIRMED clears dirty when current content equals committed snapshot", () => {
    let s = loadedState([page("A")]);
    s = sessionReducer(s, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: { text: "v1" } }] as PageDoc["blocks"],
    });
    const committed = serializePage(s.pages[0]);
    const theme = serializeTheme(s.theme);
    s = sessionReducer(s, {
      type: "SAVE_CONFIRMED",
      at: "12:01:00",
      pageId: "A",
      committedPageSnapshot: committed,
      committedThemeSnapshot: theme,
      updatedAt: "2026-12-11T12:01:00.000Z",
    });
    expect(s.dirty).toBe(false);
    expect(s.pageDirty["A"]).toBe(false);
    expect(s.saveState).toBe("saved");
    expect(s.pageUpdatedAt["A"]).toBe("2026-12-11T12:01:00.000Z");
  });

  it("SAVE_FAIL and CONFLICT never clear dirty", () => {
    let base = loadedState([page("A")]);
    base = sessionReducer(base, {
      type: "REPLACE_BLOCKS",
      blocks: [{ id: "b1", type: "text", props: {} }] as PageDoc["blocks"],
    });
    const failed = sessionReducer(base, {
      type: "SAVE_FAIL",
      error: { code: "NETWORK_ERROR", message: "offline", requestId: "r", retryable: true, scope: "save", at: "t" },
    });
    expect(failed.dirty).toBe(true);
    expect(failed.saveState).toBe("failed");
    const conflict = sessionReducer(base, {
      type: "CONFLICT",
      error: { code: "DRAFT_VERSION_CONFLICT", message: "conflict", requestId: "r", retryable: false, scope: "save", at: "t" },
    });
    expect(conflict.dirty).toBe(true);
    expect(conflict.saveState).toBe("conflict");
  });

  it("theme dirty is tracked separately from page blocks", () => {
    let s = loadedState([page("A")]);
    expect(s.themeDirty).toBe(false);
    s = sessionReducer(s, { type: "SET_THEME", patch: { brand: "#123456" } });
    expect(s.themeDirty).toBe(true);
    expect(s.pageDirty["A"]).toBe(false);
  });
});
```

## 9. 单测原始输出（RE-EXECUTED 2026-12-11T13:18Z）

> 文件：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\docs\internal-readiness\phase28\audit_logs\P28_AUDIT_web-unit-tests.log`

```text
=== [RE-EXECUTED 2026-12-11T13:19:05Z] 6 unit tests (phase28-save-reliability.test.ts + full web suite) ===
NOTE: This is a READ-ONLY re-execution during audit-package preparation. Original Phase28 implementation-time run was shown in session but not saved to disk.
COMMAND: pnpm --filter @gcos/web test

> @gcos/web@0.1.0 test E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127\apps\web
> vitest run

[33mThe CJS build of Vite's Node API is deprecated. See https://vite.dev/guide/troubleshooting.html#vite-cjs-node-api-deprecated for more details.[39m

[1m[7m[36m RUN [39m[27m[22m [36mv2.1.9 [39m[90mE:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/apps/web[39m

 [32m✓[39m src/__tests__/new-ui-integration.test.ts [2m([22m[2m3 tests[22m[2m)[22m[90m 4[2mms[22m[39m
 [32m✓[39m src/lib/w3/__tests__/phase27-productization.test.ts [2m([22m[2m7 tests[22m[2m)[22m[90m 7[2mms[22m[39m
 [32m✓[39m src/lib/w3/__tests__/phase28-save-reliability.test.ts [2m([22m[2m6 tests[22m[2m)[22m[90m 6[2mms[22m[39m

[2m Test Files [22m [1m[32m3 passed[39m[22m[90m (3)[39m
[2m      Tests [22m [1m[32m16 passed[39m[22m[90m (16)[39m
[2m   Start at [22m 21:19:07
[2m   Duration [22m 1.10s[2m (transform 293ms, setup 0ms, collect 508ms, tests 17ms, environment 0ms, prepare 406ms)[22m

EXIT:0
```

## 10. 后端集成测试与未执行原因
集成测试源码（完整文件，含 `P28-A2: saveDraft with a stale baseUpdatedAt returns 409 CONFLICT...`）：

> 文件：`apps/api/src/website/website.service.test.ts`

```ts
import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { Pool } from 'pg';
import { newUlid } from '@gcos/shared';
import { WebsiteService } from './website.service';
import { loadTestDbConfig } from '../db/test-db.config';
import { CreateWebsiteDto, UpdateDraftDto } from './website.dto';

/**
 * GCOS Website Builder W1-A integration tests against REAL PostgreSQL with RLH
 * FORCE. Gated by RUN_DB_TESTS=1. The service runs as gcos_app (same grants as
 * production); a separate admin pool seeds data and performs raw checks.
 */
const describeDb = process.env.RUN_DB_TESTS === '1' ? describe : describe.skip;

describeDb('WebsiteService W1-A integration (real PG, RLS FORCE)', () => {
  let app: Pool;
  let admin: Pool;
  let svc: WebsiteService;

  beforeAll(() => {
    const testDb = loadTestDbConfig();
    app = new Pool({ connectionString: testDb.appConnectionString, max: 6 });
    admin = new Pool({ connectionString: testDb.adminConnectionString, max: 3 });
    svc = new WebsiteService(app);
  });

  afterAll(async () => {
    await app.end();
    await admin.end();
  });

  beforeEach(async () => {
    // Full reset of W1-A tables + identity. Immutable triggers block DELETE, so
    // TRUNCATE (execute as superuser admin, not gcos_app) is required here.
    await admin.query(`
      TRUNCATE
        public_website_index, website_publish, website_release, website_version,
        website_theme, website_page, website,
        product, store, membership, tenant, app_session, app_user
      RESTART IDENTITY CASCADE
    `);
  });

  /** Seed an active tenant + user + membership + active store; return ids. */
  async function seedTenant(suffix: string) {
    const tenantId = newUlid();
    const userId = newUlid();
    const storeId = newUlid();
    await admin.query(
      `INSERT INTO app_user (id, email, password_hash, created_at)
       VALUES ($1,$2,'x',now())`,
      [userId, `${suffix}-${tenantId}@t.local`],
    );
    await admin.query(
      `INSERT INTO tenant (id, owner_user_id, name, status) VALUES ($1,$2,$3,'active')`,
      [tenantId, userId, `${suffix} Tenant`],
    );
    await admin.query(
      `INSERT INTO membership (tenant_id, user_id, role) VALUES ($1,$2,'MERCHANT_OWNER')`,
      [tenantId, userId],
    );
    await admin.query(
      `INSERT INTO store (id, tenant_id, name, slug, is_public)
       VALUES ($1,$2,$3,$4,TRUE)`,
      [storeId, tenantId, `${suffix} Store`, `store-${suffix}-${tenantId.slice(-6).toLowerCase()}`],
    );
    return { tenantId, userId, storeId };
  }

  async function seedProduct(tenantId: string, storeId: string, status = 'active') {
    const id = newUlid();
    await admin.query(
      `INSERT INTO product (id, tenant_id, store_id, name, amount_minor, pricing_currency, type, status)
       VALUES ($1,$2,$3,'真实商品',1000,'USD','digital',$4)`,
      [id, tenantId, storeId, status],
    );
    return id;
  }

  async function seedFile(
    tenantId: string,
    userId: string,
    status = 'available',
    scanStatus = 'clean',
  ) {
    const id = newUlid();
    await admin.query(
      `INSERT INTO file_object
         (id, tenant_id, owner_user_id, object_key, purpose, filename, content_type, size_bytes, status, scan_status)
       VALUES ($1,$2,$3,$4,'product_cover','img.png','image/png',1024,$5,$6)`,
      [id, tenantId, userId, `objects/test/${id}`, status, scanStatus],
    );
    return id;
  }

  function createDto(suffix: string): CreateWebsiteDto {
    return { name: `${suffix} Site`, slug: `site-${suffix}-${newUlid().slice(-8).toLowerCase()}` };
  }

  /* ------------------------- 8.1 Tenant isolation ------------------------ */

  it('Tenant A cannot see Tenant B website (RLS) — cross-tenant lookup returns not found', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bSite = await svc.createWebsite(b.userId, b.tenantId, createDto('b'));

    await expect(svc.getPublish(a.userId, a.tenantId, bSite.id)).rejects.toBeDefined();
    await expect(
      svc.getPage(
        a.userId,
        a.tenantId,
        (await svc.listPages(b.userId, b.tenantId, bSite.id))[0].id,
      ),
    ).rejects.toBeDefined();
  });

  it('one tenant cannot create a second primary website (D-01 DB unique)', async () => {
    const a = await seedTenant('a');
    await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    await expect(svc.createWebsite(a.userId, a.tenantId, createDto('a2'))).rejects.toBeDefined();
  });

  it('client-forged tenant_id cannot change the server tenant context', async () => {
    const a = await seedTenant('a');
    const dto = { ...createDto('a'), tenant_id: '01FORGED0000000000000000000' } as CreateWebsiteDto;
    // DTO pipe would reject this field in the HTTP layer; here we assert that
    // even if it reached the service, the server-derived tenantId is used.
    const site = await svc.createWebsite(a.userId, a.tenantId, dto);
    const row = await admin.query(`SELECT tenant_id FROM website WHERE id=$1`, [site.id]);
    expect(row.rows[0].tenant_id).toBe(a.tenantId);
    expect(row.rows[0].tenant_id).not.toBe('01FORGED0000000000000000000');
  });

  it('cross-tenant product ID is rejected as invalid reference on draft save', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bProd = await seedProduct(b.tenantId, b.storeId);
    const aSite = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const aPage = (await svc.listPages(a.userId, a.tenantId, aSite.id))[0];
    const dto: UpdateDraftDto = {
      blocks: [{ type: 'product_card', v: 1, props: { productId: bProd } }],
    };
    await expect(svc.saveDraft(a.userId, a.tenantId, aPage.id, dto)).rejects.toBeDefined();
  });

  /* ------------------------- 8.2/8.3 Version/Release -------------------- */

  it('draft save persists blocks; publish creates immutable version + release with mapping and theme', async () => {
    const a = await seedTenant('a');
    const prod = await seedProduct(a.tenantId, a.storeId);
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await svc.saveDraft(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'product_card', v: 1, props: { productId: prod } }],
      themeTokens: { brand: '#112233' },
    });

    const result = await svc.publish(a.userId, a.tenantId, site.id, { note: 'first' });
    expect(result.publish.status).toBe('published');
    expect(result.publish.current_release_id).toBe(result.release.id);
    expect(result.release.pages).toHaveLength(1);
    expect(result.release.pages[0]).toEqual({ page_id: page.id, version_id: expect.any(String) });
    expect(result.release.theme_snapshot).toEqual({ brand: '#112233' });

    // Raw DB: version row exists and is immutable.
    const vRow = await admin.query(`SELECT immutable, blocks FROM website_version WHERE id=$1`, [
      result.release.pages[0].version_id,
    ]);
    expect(vRow.rows[0].immutable).toBe(true);
    expect(JSON.stringify(vRow.rows[0].blocks)).toContain(prod);
  });

  it('P28-A2: saveDraft with a stale baseUpdatedAt returns 409 CONFLICT and does not overwrite', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];

    // first save with no base -> succeeds and returns the authoritative updated_at
    const first = await svc.saveDraft(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'divider' }],
      themeTokens: {},
    });
    expect(first.updated_at).toBeDefined();

    // a second session saves using the CURRENT version -> succeeds, bumps updated_at
    const second = await svc.saveDraft(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'text', v: 1, props: { text: 'session-two' } }],
      themeTokens: {},
      baseUpdatedAt: first.updated_at,
    });
    expect(second.updated_at).toBeDefined();

    // the stale session tries to overwrite using the ORIGINAL version -> 409
    await expect(
      svc.saveDraft(a.userId, a.tenantId, page.id, {
        blocks: [{ type: 'text', v: 1, props: { text: 'stale-overwrite' } }],
        themeTokens: {},
        baseUpdatedAt: first.updated_at,
      }),
    ).rejects.toMatchObject({ status: 409 });

    // raw DB must still hold session-two's content (no silent overwrite)
    const row = await admin.query(`SELECT draft_blocks FROM website_page WHERE id=$1`, [page.id]);
    expect(JSON.stringify(row.rows[0].draft_blocks)).toContain('session-two');
    expect(JSON.stringify(row.rows[0].draft_blocks)).not.toContain('stale-overwrite');
  });

  it('published version cannot be modified via DB normal update (immutability trigger)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await svc.saveDraft(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    const versionId = result.release.pages[0].version_id;
    await expect(
      admin.query(`UPDATE website_version SET theme_tokens='{}' WHERE id=$1`, [versionId]),
    ).rejects.toThrow(/IMMUTABLE_ROW/);
    await expect(
      admin.query(`UPDATE website_release SET note='hack' WHERE id=$1`, [result.release.id]),
    ).rejects.toThrow(/IMMUTABLE_ROW/);
  });

  it('invalid product reference produces warning and does NOT block publish', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    const deadProd = newUlid(); // non-existent product
    // saveDraft hard-rejects invalid refs, so to test publish-warning we insert
    // the draft directly (simulating a product that went invalid after save).
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'product_card', v: 1, props: { productId: deadProd } }]),
    ]);
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(result.publish.status).toBe('published');
    expect(result.warnings.some((w) => w.includes(deadProd))).toBe(true);
  });

  it('P3-4: valid file passes publish; file that went invalid after draft save produces warning (no block, no private URL)', async () => {
    const a = await seedTenant('a');
    const goodFile = await seedFile(a.tenantId, a.userId, 'available', 'clean');
    const badFile = await seedFile(a.tenantId, a.userId, 'blocked', 'infected');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    // saveDraft hard-rejects invalid refs, so write draft directly to simulate a
    // file that became invalid (quarantined) after the draft was saved.
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([
        { type: 'image', v: 1, props: { fileId: goodFile } },
        { type: 'image', v: 1, props: { fileId: badFile } },
      ]),
    ]);
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(result.publish.status).toBe('published');
    expect(result.warnings.some((w) => w.includes(badFile))).toBe(true);
    expect(result.warnings.some((w) => w.includes(goodFile))).toBe(false);
    // no private MinIO object address is ever stored in the immutable version
    const ver = await admin.query(
      `SELECT blocks FROM website_version WHERE website_id=$1 ORDER BY version_no DESC LIMIT 1`,
      [site.id],
    );
    const blocksText = JSON.stringify(ver.rows[0].blocks);
    expect(blocksText).not.toContain('objects/test/');
    expect(blocksText).not.toContain('minio');
  });

  it('P3-4: cross-tenant file reference is NOT validated as usable (warning)', async () => {
    const a = await seedTenant('a');
    const b = await seedTenant('b');
    const bFile = await seedFile(b.tenantId, b.userId, 'available', 'clean');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'image', v: 1, props: { fileId: bFile } }]),
    ]);
    const result = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(result.publish.status).toBe('published');
    expect(result.warnings.some((w) => w.includes(bFile))).toBe(true);
  });

  /* ------------------------- 8.4 Publish/Index/Rollback ----------------- */

  it('second publish moves current->previous; rollback swaps pointers; public index syncs', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await svc.saveDraft(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });

    const first = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(first.publish.previous_release_id).toBeNull();
    // index points to first release
    let idx = await admin.query(
      `SELECT current_release_id, is_public FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].is_public).toBe(true);
    expect(idx.rows[0].current_release_id).toBe(first.release.id);

    await svc.saveDraft(a.userId, a.tenantId, page.id, {
      blocks: [{ type: 'text', props: { text: 'v2' } }],
    });
    const second = await svc.publish(a.userId, a.tenantId, site.id, {});
    expect(second.publish.current_release_id).toBe(second.release.id);
    expect(second.publish.previous_release_id).toBe(first.release.id);

    const rolled = await svc.rollback(a.userId, a.tenantId, site.id);
    expect(rolled.current_release_id).toBe(first.release.id);
    expect(rolled.previous_release_id).toBe(second.release.id);
    idx = await admin.query(
      `SELECT current_release_id FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].current_release_id).toBe(first.release.id);
  });

  it('unpublish disables public index but keeps history', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await svc.saveDraft(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });
    await svc.publish(a.userId, a.tenantId, site.id, {});

    await svc.unpublish(a.userId, a.tenantId, site.id);
    const idx = await admin.query(
      `SELECT is_public FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rowCount).toBe(0); // trigger deletes the row when not published
    const releases = await svc.listReleases(a.userId, a.tenantId, site.id);
    expect(releases.length).toBe(1); // history preserved
  });

  it('failed publish leaves previous release public (atomic rollback)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await svc.saveDraft(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });
    const first = await svc.publish(a.userId, a.tenantId, site.id, {});

    // Corrupt the draft with an unregistered block via raw DB so publish throws
    // AFTER validation, before any pointer switch.
    await admin.query(`UPDATE website_page SET draft_blocks=$2::jsonb WHERE id=$1`, [
      page.id,
      JSON.stringify([{ type: 'not_registered' }]),
    ]);
    await expect(svc.publish(a.userId, a.tenantId, site.id, {})).rejects.toBeDefined();

    const pub = await svc.getPublish(a.userId, a.tenantId, site.id);
    expect(pub.current_release_id).toBe(first.release.id);
    const idx = await admin.query(
      `SELECT current_release_id, is_public FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].is_public).toBe(true);
    expect(idx.rows[0].current_release_id).toBe(first.release.id);
    const releases = await svc.listReleases(a.userId, a.tenantId, site.id);
    expect(releases.length).toBe(1); // no partial release left behind
  });

  it('concurrent publishes do not corrupt pointers (serialized by FOR UPDATE)', async () => {
    const a = await seedTenant('a');
    const site = await svc.createWebsite(a.userId, a.tenantId, createDto('a'));
    const page = (await svc.listPages(a.userId, a.tenantId, site.id))[0];
    await svc.saveDraft(a.userId, a.tenantId, page.id, { blocks: [{ type: 'divider' }] });

    const results = await Promise.allSettled([
      svc.publish(a.userId, a.tenantId, site.id, {}),
      svc.publish(a.userId, a.tenantId, site.id, {}),
    ]);
    const okResults = results.filter((r) => r.status === 'fulfilled') as PromiseFulfilledResult<
      Awaited<ReturnType<typeof svc.publish>>
    >[];
    expect(okResults.length).toBe(2);
    const releases = await svc.listReleases(a.userId, a.tenantId, site.id);
    expect(releases.length).toBe(2);
    const pub = await svc.getPublish(a.userId, a.tenantId, site.id);
    expect(releases.some((r) => r.id === pub.current_release_id)).toBe(true);
    const idx = await admin.query(
      `SELECT current_release_id FROM public_website_index WHERE website_id=$1`,
      [site.id],
    );
    expect(idx.rows[0].current_release_id).toBe(pub.current_release_id);
  });
});
```

**未执行原因**：该测试使用 `describeDb` + `loadTestDbConfig()` + `Pool` 连接真实 PG16（5432）。
本环境 `docker ps` 无容器、`/dev/tcp/127.0.0.1/5432` Connection refused（原始诊断见 `03_TEST_EVIDENCE.md` / `evidence/audit_logs/P28_AUDIT_blocking_diagnosis.log`）。
故状态为 **BLOCKED_EXTERNAL — NOT_RUN**，未伪造 PASS。命令 `pnpm --filter @gcos/api test -- website.service.test.ts` **未执行**。
