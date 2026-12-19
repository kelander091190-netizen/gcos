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
'use client';

import * as React from 'react';

import type { ApiFail, ApiOk, ApiResult } from '@/lib/api-client';

import { DEMO_SITE, DEMO_PAGES, DEMO_THEME, DEMO_PRODUCT_MAP } from './demo';
import * as api from './api';
import {
  CONTAINER_TYPES,
  MAX_BLOCKS,
  SCHEMA_BY_TYPE,
  type Device,
  type ThemeTokens,
} from './registry';
import {
  cloneDeep,
  collectRefs,
  countNodes,
  duplicateNode,
  ensureIds,
  findNode,
  flatten,
  groupNodes,
  insertNode,
  levelsOf,
  moveNode,
  rangeSelectionIds,
  reid,
  removeMany,
  removeNode,
  uid,
  ungroupNode,
  updatePosition,
  updateProps,
  updatePropsMany,
  updateResponsive,
} from './tree';
import type {
  BlockNode,
  EditorError,
  InsertTarget,
  LeftTab,
  PageDoc,
  SaveState,
  SiteDoc,
} from './types';
import { validateBlocks, validateTheme, errorsOnly } from './validate';
import { buildBlock } from './build';
import { buildPreset } from './presets';

/* -------------------------------- 状态 -------------------------------- */

export interface Toast {
  id: string;
  tone: 'info' | 'success' | 'warn' | 'error';
  title: string;
  detail?: string;
}

export interface SessionState {
  status: 'loading' | 'ready' | 'empty' | 'error' | 'unauthorized';
  /** 会话数据来源：真实后端 or 本地演示（必须在 UI 上显著标注） */
  source: 'live' | 'demo';
  loadError?: EditorError;
  site: SiteDoc | null;
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
  history: { past: Array<DocSnapshot>; future: Array<DocSnapshot> };
  selection: string[];
  /** Phase30 30.4: Shift 连续范围选择的锚点。普通单选会重置；范围选择保留。 */
  selectionAnchor: string | null;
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
  /**
   * P29-A4: true only after a page's authoritative server snapshot (blocks +
   * updated_at) has been loaded. Placeholder pages with empty blocks are NOT
   * considered loaded/saved, so they can never be silently treated as clean.
   */
  pageLoaded: Record<string, boolean>;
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
  status: 'loading',
  source: 'live',
  site: null,
  pages: [],
  activePageId: null,
  theme: {},
  history: { past: [], future: [] },
  selection: [],
  selectionAnchor: null,
  hover: null,
  device: 'desktop',
  zoom: 1,
  leftTab: 'components',
  saveState: 'clean',
  dirty: false,
  savedSnapshot: serializeDoc([], {}),
  pageDirty: {},
  pageSavedSnapshot: {},
  themeDirty: false,
  themeSavedSnapshot: serializeTheme({}),
  inFlight: null,
  pageUpdatedAt: {},
  pageLoaded: {},
  toasts: [],
  pending: null,
  locked: [],
  clipboard: null,
  autoSave: true,
};

/* -------------------------------- 动作 -------------------------------- */

export type Action =
  | { type: 'LOAD_START' }
  | {
      type: 'LOAD_OK';
      site: SiteDoc;
      pages: PageDoc[];
      activePageId: string;
      theme: ThemeTokens;
      source: 'live' | 'demo';
      /** P29-A1/A4: server-derived version baselines keyed by page id. */
      pageVersions?: Record<string, string>;
      /** P29-A4: which pages have an authoritative server snapshot loaded. */
      loadedPages?: Record<string, boolean>;
    }
  /** P29-A3/A4: atomically sync a page from an authoritative server read. */
  | {
      type: 'PAGE_SERVER_SYNC';
      pageId: string;
      blocks: BlockNode[];
      updatedAt?: string;
      /** When supplied, also restore theme tokens (conflict reload path). */
      theme?: ThemeTokens;
    }
  | { type: 'LOAD_EMPTY' }
  | { type: 'LOAD_FAIL'; error: EditorError }
  | { type: 'SET_PAGE'; pageId: string }
  | { type: 'INSERT'; node: BlockNode; target: InsertTarget }
  | { type: 'INSERT_MANY'; nodes: BlockNode[]; target: InsertTarget }
  | { type: 'MOVE'; id: string; target: InsertTarget }
  | { type: 'REMOVE'; id: string }
  | { type: 'REMOVE_MANY'; ids: string[] }
  | { type: 'SET_PROPS_MANY'; ids: string[]; patch: Record<string, unknown> }
  | { type: 'GROUP'; ids: string[] }
  | { type: 'UNGROUP'; id: string }
  | { type: 'SET_LOCKED'; locked: string[] }
  | { type: 'SET_CLIPBOARD'; nodes: BlockNode[] | null }
  | { type: 'DUPLICATE'; id: string }
  | { type: 'SET_PROPS'; id: string; patch: Record<string, unknown> }
  | {
      type: 'SET_RESPONSIVE';
      id: string;
      device: Device;
      patch: Record<string, unknown>;
      remove?: string[];
    }
  | {
      type: 'SET_POSITION';
      id: string;
      device: Device;
      patch: Record<string, unknown>;
      remove?: string[];
    }
  | { type: 'SET_THEME'; patch: ThemeTokens }
  | { type: 'REPLACE_BLOCKS'; blocks: BlockNode[] }
  | { type: 'SELECT'; ids: string[]; anchor?: string | null }
  | { type: 'HOVER'; id: string | null }
  | { type: 'SET_DEVICE'; device: Device }
  | { type: 'SET_ZOOM'; zoom: number }
  | { type: 'SET_TAB'; tab: LeftTab }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | {
      type: 'SAVE_START';
      inFlight: {
        pageId: string;
        pageSnapshot: string;
        themeSnapshot: string;
        baseUpdatedAt?: string;
      };
    }
  | { type: 'SAVE_OK'; at: string; reason?: 'manual' | 'auto' }
  | {
      type: 'SAVE_CONFIRMED';
      at: string;
      reason?: 'manual' | 'auto';
      pageId: string;
      committedPageSnapshot: string;
      committedThemeSnapshot: string;
      updatedAt?: string;
    }
  | { type: 'SAVE_FAIL'; error: EditorError }
  | { type: 'SET_AUTOSAVE'; enabled: boolean }
  | { type: 'CONFLICT'; error: EditorError }
  | { type: 'SAVE_STATE'; state: SaveState }
  | { type: 'PENDING'; key: string | null }
  | { type: 'PAGE_ADDED'; page: PageDoc }
  | { type: 'PAGE_UPDATED'; pageId: string; patch: Partial<PageDoc> }
  | { type: 'PAGE_REMOVED'; pageId: string }
  | { type: 'REORDER_PAGES'; pageIds: string[] }
  | { type: 'TOAST'; toast: Omit<Toast, 'id'> }
  | { type: 'DISMISS_TOAST'; id: string };

function toast(state: SessionState, t: Omit<Toast, 'id'>): Toast[] {
  return [...state.toasts.slice(-3), { ...t, id: uid('t') }];
}

/** 提交一次文档变更：写入历史、清空重做、标记未保存。 */
function commit(
  state: SessionState,
  next: Partial<DocSnapshot>,
  options?: { keepSelection?: boolean },
): SessionState {
  const prev = snapshot(state);
  const pages = next.pages ?? state.pages;
  const activePageId = next.activePageId ?? state.activePageId;
  const theme = next.theme ?? state.theme;
  const snapshotStr = serializeDoc(pages, theme);
  const nextPage = pages.find((p) => p.id === activePageId);
  const selection = options?.keepSelection
    ? state.selection.filter((id) => (nextPage ? Boolean(findNode(nextPage.blocks, id)) : false))
    : [];
  const selectionAnchor =
    options?.keepSelection && state.selectionAnchor
      ? nextPage && findNode(nextPage.blocks, state.selectionAnchor)
        ? state.selectionAnchor
        : null
      : null;
  // P28-A1: recompute page-level ledgers from the NEW state. A page is dirty
  // iff its current serialization differs from its last-confirmed snapshot.
  // Pages not touched by this commit keep their existing dirty flag implicitly
  // because their blocks are unchanged and their snapshot ledger is unchanged.
  const pageDirty = derivePageDirty(pages, state.pageSavedSnapshot, state.pageDirty);
  const themeDirty = serializeTheme(theme) !== state.themeSavedSnapshot;
  const dirty =
    snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
  return {
    ...state,
    pages,
    activePageId,
    theme,
    history: { past: [...state.history.past.slice(-59), prev], future: [] },
    dirty,
    pageDirty,
    themeDirty,
    saveState: dirty ? 'dirty' : 'saved',
    selection,
    selectionAnchor,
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
  reason?: 'manual' | 'auto',
  explicit?: { pageId: string; pageSnapshot: string; themeSnapshot: string; updatedAt?: string },
): SessionState {
  const committed = explicit ?? state.inFlight;
  if (!committed) {
    // No snapshot to confirm (e.g. legacy dispatch without save()) — keep dirty.
    return { ...state, saveState: 'dirty', saveError: undefined };
  }
  const page = state.pages.find((p) => p.id === committed.pageId);
  const pageSavedSnapshot = {
    ...state.pageSavedSnapshot,
    [committed.pageId]: committed.pageSnapshot,
  };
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
    saveState: dirty ? 'dirty' : 'saved',
    savedAt: dirty ? state.savedAt : at,
    ...(reason === 'auto' && !dirty ? { lastAutoSavedAt: at } : {}),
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
      tone: dirty ? 'warn' : 'success',
      title: dirty ? '草稿已保存，但期间又有新修改' : actionTitle(reason),
      detail: dirty ? '刚保存之后你又编辑了内容，这些修改仍未保存。' : `服务端返回时间 ${at}`,
    }),
  };
}

function actionTitle(reason?: 'manual' | 'auto'): string {
  return reason === 'auto' ? '已自动保存草稿' : '草稿已保存';
}

function activePage(state: SessionState): PageDoc | undefined {
  return state.pages.find((p) => p.id === state.activePageId);
}

/** 锚点必须仍存在于当前页；否则清理，避免下一次 Shift 点击选中过期范围。 */
function validAnchor(state: SessionState, anchor: string | null | undefined): string | null {
  if (!anchor) return null;
  const page = activePage(state);
  return page && findNode(page.blocks, anchor) ? anchor : null;
}

function withActiveBlocks(state: SessionState, blocks: BlockNode[]): PageDoc[] {
  return state.pages.map((p) => (p.id === state.activePageId ? { ...p, blocks } : p));
}

export function sessionReducer(state: SessionState, action: Action): SessionState {
  const page = activePage(state);

  switch (action.type) {
    case 'LOAD_START':
      return { ...state, status: 'loading', loadError: undefined };

    case 'LOAD_OK': {
      const pages = action.pages.map((p) => ({ ...p, blocks: ensureIds(p.blocks) }));
      const savedSnapshot = serializeDoc(pages, action.theme);
      const pageSavedSnapshot: Record<string, string> = {};
      const pageDirty: Record<string, boolean> = {};
      const pageLoaded: Record<string, boolean> = {};
      const versions = action.pageVersions ?? {};
      // P29-A4: when loadedPages is omitted (legacy callers/tests), keep the
      // P28 behaviour (all pages treated as loaded). The live editor path always
      // passes an explicit map so placeholder pages stay unloaded.
      const explicitLoaded = action.loadedPages !== undefined;
      const loaded = action.loadedPages ?? {};
      for (const p of pages) {
        // P29-A4: a placeholder page with no authoritative read is NOT saved/clean.
        const isLoaded = explicitLoaded ? loaded[p.id] === true : true;
        pageLoaded[p.id] = isLoaded;
        if (isLoaded) {
          pageSavedSnapshot[p.id] = serializePage(p);
          pageDirty[p.id] = false;
        } else {
          // No baseline yet: mark dirty so a versionless save can never happen.
          pageDirty[p.id] = true;
        }
      }
      return {
        ...state,
        status: 'ready',
        source: action.source,
        site: action.site,
        pages,
        activePageId: action.activePageId,
        theme: action.theme,
        history: { past: [], future: [] },
        selection: [],
        selectionAnchor: null,
        hover: null,
        saveState: 'clean',
        dirty: false,
        savedSnapshot,
        pageDirty,
        pageSavedSnapshot,
        themeDirty: false,
        themeSavedSnapshot: serializeTheme(action.theme),
        inFlight: null,
        pageUpdatedAt: { ...versions },
        pageLoaded,
        loadError: undefined,
        saveError: undefined,
      };
    }

    case 'LOAD_EMPTY':
      return {
        ...state,
        status: 'empty',
        pages: [],
        site: null,
        selection: [],
        selectionAnchor: null,
      };

    case 'LOAD_FAIL':
      return { ...state, status: 'error', loadError: action.error };

    case 'SET_PAGE':
      return {
        ...state,
        activePageId: action.pageId,
        selection: [],
        selectionAnchor: null,
        hover: null,
        // 切页不丢弃未保存修改（草稿仍在内存里），但状态保持 dirty
        saveState: state.dirty ? 'dirty' : state.saveState,
      };

    case 'INSERT': {
      if (!page) return state;
      if (countNodes(page.blocks) >= MAX_BLOCKS) {
        return {
          ...state,
          toasts: toast(state, {
            tone: 'warn',
            title: `单页最多 ${MAX_BLOCKS} 个区块`,
            detail: '请先删除不用的区块，或把内容拆到新页面。',
          }),
        };
      }
      const result = insertNode(page.blocks, action.node, action.target, CONTAINER_TYPES);
      if (!result.ok) {
        return {
          ...state,
          toasts: toast(state, { tone: 'warn', title: '无法放置', detail: result.reason }),
        };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return { ...next, selection: [action.node.id ?? ''], selectionAnchor: action.node.id ?? '' };
    }

    case 'INSERT_MANY': {
      if (!page) return state;
      if (action.nodes.length === 0) return state;
      const incoming = action.nodes.reduce((sum, n) => sum + countNodes([n]), 0);
      if (countNodes(page.blocks) + incoming > MAX_BLOCKS) {
        return {
          ...state,
          toasts: toast(state, {
            tone: 'warn',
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
          return {
            ...state,
            toasts: toast(state, { tone: 'warn', title: '无法放入组合', detail: placed.reason }),
          };
        }
        tree = placed.tree;
        cursor = { parentId: cursor.parentId, index: cursor.index + 1 };
      }
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: [action.nodes[0].id ?? ''],
        selectionAnchor: action.nodes[0].id ?? '',
      };
    }

    case 'MOVE': {
      if (!page) return state;
      const result = moveNode(page.blocks, action.id, action.target, CONTAINER_TYPES);
      if (!result.ok) {
        return {
          ...state,
          toasts: toast(state, { tone: 'warn', title: '无法移动', detail: result.reason }),
        };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return { ...next, selection: [action.id], selectionAnchor: action.id };
    }

    case 'REMOVE': {
      if (!page) return state;
      const { tree, removed } = removeNode(page.blocks, action.id);
      if (!removed) return state;
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: state.selection.filter((id) => id !== action.id),
        selectionAnchor:
          state.selectionAnchor === action.id ? null : validAnchor(next, next.selectionAnchor),
        toasts: toast(next, { tone: 'info', title: '已删除区块', detail: '可用 ⌘Z / Ctrl+Z 撤销' }),
      };
    }

    case 'REMOVE_MANY': {
      if (!page) return state;
      const { tree, removed } = removeMany(page.blocks, action.ids);
      if (removed === 0) return state;
      const next = commit(state, { pages: withActiveBlocks(state, tree) });
      return {
        ...next,
        selection: [],
        selectionAnchor: null,
        toasts: toast(next, {
          tone: 'info',
          title: `已删除 ${removed} 个区块`,
          detail: '可用 ⌘Z / Ctrl+Z 撤销',
        }),
      };
    }

    case 'SET_PROPS_MANY': {
      if (!page) return state;
      return commit(
        state,
        { pages: withActiveBlocks(state, updatePropsMany(page.blocks, action.ids, action.patch)) },
        { keepSelection: true },
      );
    }

    case 'GROUP': {
      if (!page) return state;
      const result = groupNodes(page.blocks, action.ids);
      if (!result.ok) {
        return {
          ...state,
          toasts: toast(state, { tone: 'warn', title: '无法编组', detail: result.reason }),
        };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return {
        ...next,
        selection: [result.groupId],
        selectionAnchor: result.groupId,
        toasts: toast(next, {
          tone: 'info',
          title: `已编组 ${action.ids.length} 个组件`,
          detail: '编组用容器区块实现，没有新增区块类型；可撤销',
        }),
      };
    }

    case 'UNGROUP': {
      if (!page) return state;
      const result = ungroupNode(page.blocks, action.id);
      if (!result.ok) {
        return {
          ...state,
          toasts: toast(state, { tone: 'warn', title: '无法解组', detail: result.reason }),
        };
      }
      if (result.released === 0) {
        return {
          ...state,
          toasts: toast(state, {
            tone: 'info',
            title: '这个容器里没有子组件',
            detail: '空容器解组会直接移除，请用删除操作',
          }),
        };
      }
      const next = commit(state, { pages: withActiveBlocks(state, result.tree) });
      return {
        ...next,
        selection: [],
        selectionAnchor: null,
        toasts: toast(next, { tone: 'info', title: `已解组，放出 ${result.released} 个子组件` }),
      };
    }

    case 'SET_LOCKED':
      return { ...state, locked: action.locked };

    case 'SET_CLIPBOARD':
      return { ...state, clipboard: action.nodes };

    case 'DUPLICATE': {
      if (!page) return state;
      const result = duplicateNode(page.blocks, action.id, CONTAINER_TYPES);
      if (!result.ok) {
        return {
          ...state,
          toasts: toast(state, { tone: 'warn', title: '无法复制', detail: result.reason }),
        };
      }
      return commit(state, { pages: withActiveBlocks(state, result.tree) });
    }

    case 'SET_PROPS': {
      if (!page) return state;
      return commit(
        state,
        { pages: withActiveBlocks(state, updateProps(page.blocks, action.id, action.patch)) },
        { keepSelection: true },
      );
    }

    case 'SET_RESPONSIVE': {
      if (!page) return state;
      const tree = updateResponsive(
        page.blocks,
        action.id,
        action.device,
        action.patch,
        action.remove ?? [],
      );
      return commit(state, { pages: withActiveBlocks(state, tree) }, { keepSelection: true });
    }

    case 'SET_POSITION': {
      if (!page) return state;
      const tree = updatePosition(
        page.blocks,
        action.id,
        action.device,
        action.patch,
        action.remove ?? [],
      );
      return commit(state, { pages: withActiveBlocks(state, tree) }, { keepSelection: true });
    }

    case 'SET_THEME':
      return commit(state, { theme: { ...state.theme, ...action.patch } });

    case 'REPLACE_BLOCKS':
      if (!page) return state;
      return commit(state, { pages: withActiveBlocks(state, ensureIds(action.blocks)) });

    case 'SELECT': {
      const ids = action.ids.filter(Boolean);
      const next =
        state.selection.length === ids.length && state.selection.every((id, i) => id === ids[i])
          ? state.selection
          : ids;
      const requested =
        action.anchor === undefined
          ? ids.length === 1
            ? ids[0]
            : ids.length === 0
              ? null
              : state.selectionAnchor
          : action.anchor;
      return { ...state, selection: next, selectionAnchor: validAnchor(state, requested) };
    }

    case 'HOVER':
      return state.hover === action.id ? state : { ...state, hover: action.id };

    case 'SET_DEVICE':
      return { ...state, device: action.device };

    case 'SET_ZOOM':
      return { ...state, zoom: Math.min(1.5, Math.max(0.5, Number(action.zoom.toFixed(2)))) };

    case 'SET_TAB':
      return { ...state, leftTab: action.tab };

    case 'UNDO': {
      const prev = state.history.past[state.history.past.length - 1];
      if (!prev) return state;
      const current = snapshot(state);
      const snapshotStr = serializeDoc(prev.pages, prev.theme);
      const pageDirty = derivePageDirty(prev.pages, state.pageSavedSnapshot, state.pageDirty);
      const themeDirty = serializeTheme(prev.theme) !== state.themeSavedSnapshot;
      const dirty =
        snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
      return {
        ...state,
        pages: prev.pages,
        activePageId: prev.activePageId,
        theme: prev.theme,
        history: {
          past: state.history.past.slice(0, -1),
          future: [current, ...state.history.future].slice(0, 60),
        },
        selection: [],
        selectionAnchor: null,
        dirty,
        pageDirty,
        themeDirty,
        saveState: dirty ? 'dirty' : 'saved',
      };
    }

    case 'REDO': {
      const next = state.history.future[0];
      if (!next) return state;
      const current = snapshot(state);
      const snapshotStr = serializeDoc(next.pages, next.theme);
      const pageDirty = derivePageDirty(next.pages, state.pageSavedSnapshot, state.pageDirty);
      const themeDirty = serializeTheme(next.theme) !== state.themeSavedSnapshot;
      const dirty =
        snapshotStr !== state.savedSnapshot || Object.values(pageDirty).some(Boolean) || themeDirty;
      return {
        ...state,
        pages: next.pages,
        activePageId: next.activePageId,
        theme: next.theme,
        history: { past: [...state.history.past, current], future: state.history.future.slice(1) },
        selection: [],
        selectionAnchor: null,
        dirty,
        pageDirty,
        themeDirty,
        saveState: dirty ? 'dirty' : 'saved',
      };
    }

    case 'SAVE_START':
      return { ...state, saveState: 'saving', saveError: undefined, inFlight: action.inFlight };

    case 'SAVE_OK':
      // P28-A1: legacy path — confirm only what was actually in flight.
      return confirmSave(state, action.at, action.reason);

    case 'SAVE_CONFIRMED':
      // P28-A1: explicit confirmation carrying the exact committed snapshot.
      return confirmSave(state, action.at, action.reason, {
        pageId: action.pageId,
        pageSnapshot: action.committedPageSnapshot,
        themeSnapshot: action.committedThemeSnapshot,
        updatedAt: action.updatedAt,
      });

    case 'SAVE_FAIL':
      // P28-A1: never clear dirty on failure; keep in-flight content dirty.
      return {
        ...state,
        saveState: 'failed',
        saveError: action.error,
        dirty: true,
        inFlight: null,
      };

    case 'CONFLICT':
      // P28-A1/A2: a version conflict must never be treated as saved, and the
      // local edits stay dirty so the user can reload the server version safely.
      return {
        ...state,
        saveState: 'conflict',
        saveError: action.error,
        dirty: true,
        inFlight: null,
      };

    case 'SAVE_STATE':
      return { ...state, saveState: action.state };

    case 'SET_AUTOSAVE':
      return { ...state, autoSave: action.enabled };

    case 'PENDING':
      return { ...state, pending: action.key };

    case 'PAGE_ADDED': {
      const pages = [...state.pages, action.page];
      // P29-A4: a newly added page has no server baseline until it is synced.
      const next = commit(state, { pages, activePageId: action.page.id });
      return {
        ...next,
        status: 'ready',
        pageLoaded: { ...state.pageLoaded, [action.page.id]: false },
        pageDirty: { ...next.pageDirty, [action.page.id]: false },
        pageUpdatedAt: (() => {
          const m = { ...state.pageUpdatedAt };
          delete m[action.page.id];
          return m;
        })(),
      };
    }

    case 'PAGE_UPDATED': {
      const pages = state.pages.map((p) =>
        p.id === action.pageId ? { ...p, ...action.patch } : p,
      );
      return { ...state, pages };
    }

    case 'PAGE_SERVER_SYNC': {
      // P29-A3/A4: atomic server-truth restore. Rebuilds blocks, version,
      // saved snapshot and every dirty ledger in ONE transition so the UI can
      // never show "clean" while internal ledgers remain dirty.
      const blocks = ensureIds(action.blocks);
      const pages = state.pages.map((p) => (p.id === action.pageId ? { ...p, blocks } : p));
      const synced = pages.find((p) => p.id === action.pageId);
      const theme = action.theme ?? state.theme;
      const pageSavedSnapshot = { ...state.pageSavedSnapshot };
      const pageUpdatedAt = { ...state.pageUpdatedAt };
      const pageDirty = { ...state.pageDirty };
      const pageLoaded = { ...state.pageLoaded };
      if (synced) {
        pageSavedSnapshot[action.pageId] = serializePage(synced);
        pageDirty[action.pageId] = false;
        pageLoaded[action.pageId] = true;
        if (action.updatedAt) pageUpdatedAt[action.pageId] = action.updatedAt;
        else delete pageUpdatedAt[action.pageId]; // no baseline -> must reload before save
      }
      const themeDirty = action.theme ? false : state.themeDirty;
      const themeSavedSnapshot = action.theme ? serializeTheme(theme) : state.themeSavedSnapshot;
      const dirty = Object.values(pageDirty).some(Boolean) || themeDirty;
      const savedSnapshot = serializeDoc(pages, theme);
      return {
        ...state,
        pages,
        theme,
        selection: [],
        selectionAnchor: null,
        pageSavedSnapshot,
        pageUpdatedAt,
        pageDirty,
        pageLoaded,
        themeDirty,
        themeSavedSnapshot,
        dirty,
        savedSnapshot,
        saveState: dirty ? 'dirty' : 'saved',
        inFlight: null,
        saveError: undefined,
      };
    }

    case 'PAGE_REMOVED': {
      const pages = state.pages.filter((p) => p.id !== action.pageId);
      const activePageId =
        state.activePageId === action.pageId ? (pages[0]?.id ?? null) : state.activePageId;
      const next = commit(state, { pages, activePageId });
      // P29-A4: drop all ledgers for the removed page — no stale snapshots.
      const strip = <T>(m: Record<string, T>): Record<string, T> => {
        const out = { ...m };
        delete out[action.pageId];
        return out;
      };
      return {
        ...next,
        status: pages.length ? 'ready' : 'empty',
        pageDirty: strip(next.pageDirty),
        pageSavedSnapshot: strip(next.pageSavedSnapshot),
        pageUpdatedAt: strip(next.pageUpdatedAt),
        pageLoaded: strip(next.pageLoaded),
      };
    }

    case 'REORDER_PAGES': {
      const map = new Map(state.pages.map((p) => [p.id, p]));
      const pages = action.pageIds.map((id) => map.get(id)).filter((p): p is PageDoc => Boolean(p));
      return commit(state, { pages });
    }

    case 'TOAST':
      return { ...state, toasts: toast(state, action.toast) };

    case 'DISMISS_TOAST':
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };

    default:
      return state;
  }
}

/* -------------------------------- 错误归一 -------------------------------- */

export function toEditorError(fail: ApiFail, scope: EditorError['scope']): EditorError {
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
    save: (reason?: 'manual' | 'auto') => Promise<boolean>;
    /** P29-A3: after a 409 conflict, reload server draft. force=true discards local edits. */
    reloadServerDraft: (pageId?: string, force?: boolean) => Promise<boolean>;
    goPage: (pageId: string) => void;
    insertBlock: (type: string, target?: InsertTarget) => void;
    insertPreset: (presetId: string, target?: InsertTarget) => void;
    moveBlock: (id: string, target: InsertTarget) => void;
    removeBlock: (id: string) => void;
    duplicateBlock: (id: string) => void;
    setProp: (id: string, key: string, value: unknown) => void;
    setResponsive: (
      id: string,
      device: Device,
      patch: Record<string, unknown>,
      remove?: string[],
    ) => void;
    /** P30-RM: one bounded position commit = one undoable history entry. */
    setPosition: (
      id: string,
      device: Device,
      patch: Record<string, unknown>,
      remove?: string[],
    ) => void;
    setTheme: (patch: ThemeTokens) => void;
    applyBlocks: (blocks: BlockNode[]) => void;
    /** additive=Ctrl/Cmd 加减选；range=Shift 连续范围选择（保留锚点，走同一 flatten 可见区间） */
    select: (ids: string[], options?: { additive?: boolean; range?: boolean }) => void;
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
    alignSelection: (align: 'left' | 'center' | 'right') => void;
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
        const active =
          preferredPageId && pages.some((p) => p.id === preferredPageId)
            ? preferredPageId
            : pages[0].id;
        dispatch({
          type: 'LOAD_OK',
          site,
          pages,
          activePageId: active,
          theme: DEMO_THEME,
          source: 'demo',
          loadedPages: Object.fromEntries(pages.map((p) => [p.id, true])),
        });
        return;
      }
      const pagesRes = await api.listPages(site.id);
      if (!pagesRes.ok) {
        dispatch({ type: 'LOAD_FAIL', error: toEditorError(pagesRes, 'load') });
        return;
      }
      if (pagesRes.data.length === 0) {
        dispatch({ type: 'LOAD_EMPTY' });
        return;
      }
      const order = [...pagesRes.data].sort((a, b) => Number(b.isHome) - Number(a.isHome));
      const targetId =
        preferredPageId && order.some((p) => p.id === preferredPageId)
          ? preferredPageId
          : order[0].id;
      const pageRes = await api.getPage(targetId);
      if (!pageRes.ok) {
        dispatch({ type: 'LOAD_FAIL', error: toEditorError(pageRes, 'load') });
        return;
      }
      if (!pageRes.data) {
        dispatch({
          type: 'LOAD_FAIL',
          error: {
            code: 'WEBSITE_PAGE_NOT_FOUND',
            message: '页面不存在或无权访问',
            requestId: pageRes.request_id,
            retryable: false,
            scope: 'load',
            at: new Date().toISOString(),
          },
        });
        return;
      }
      // 其余页面按需加载：先把列表建出来，blocks 留空（进入时再取）
      const pages: PageDoc[] = order.map((p) =>
        p.id === targetId
          ? api.toPageDoc(pageRes.data as api.RemotePage)
          : {
              id: p.id,
              slug: p.slug,
              title: p.title,
              isHome: p.isHome,
              status: p.status,
              blocks: [],
            },
      );
      // P29-A1/A4: bind the authoritative server version to the loaded page;
      // placeholder pages carry no version and are marked not-loaded.
      const targetVersion = api.serverUpdatedAt(pageRes.data);
      dispatch({
        type: 'LOAD_OK',
        site,
        pages,
        activePageId: targetId,
        theme: pageRes.data.themeTokens as ThemeTokens,
        source: 'live',
        pageVersions: targetVersion ? { [targetId]: targetVersion } : {},
        loadedPages: { [targetId]: true },
      });
    },
    [preferredPageId],
  );

  const reload = React.useCallback(async () => {
    dispatch({ type: 'LOAD_START' });
    const res = await api.listSites();
    if (!res.ok) {
      // 后端不可达 → 本地演示；但必须标注出来，且保存/发布仍走真实接口
      const demo = await demoSite();
      await applySite(demo, true);
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'warn',
          title: '未连接建站后端，已切换到本地演示会话',
          detail: `${res.error.code} · request_id=${res.error.request_id}`,
        },
      });
      return;
    }
    if (res.data.length === 0) {
      dispatch({ type: 'LOAD_EMPTY' });
      return;
    }
    const site = res.data[0];
    await applySite(
      {
        id: site.id,
        name: site.name,
        slug: site.slug,
        status: site.status,
        hasRelease: false,
        storeSlug: site.storeSlug,
      },
      false,
    );
  }, [applySite]);

  React.useEffect(() => {
    void reload();
  }, []);

  /** 切页：live 模式下 blocks 为空时要真正拉取 */
  const goPage = React.useCallback((pageId: string) => {
    const current = stateRef.current;
    const target = current.pages.find((p) => p.id === pageId);
    dispatch({ type: 'SET_PAGE', pageId });
    if (!target || target.blocks.length > 0 || current.source === 'demo') return;
    void (async () => {
      const res = await api.getPage(pageId);
      if (!res.ok || !res.data) return;
      // P29-A4: atomic sync — blocks + authoritative version + clean snapshot.
      dispatch({
        type: 'PAGE_SERVER_SYNC',
        pageId,
        blocks: res.data.blocks,
        ...(() => {
          const v = api.serverUpdatedAt(res.data);
          return v ? { updatedAt: v } : {};
        })(),
      });
    })();
  }, []);

  const save = React.useCallback(async (reason: 'manual' | 'auto' = 'manual') => {
    const current = stateRef.current;
    const page = current.pages.find((p) => p.id === current.activePageId);
    if (!page) return false;
    if (current.source === 'demo') {
      if (reason === 'manual') {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'warn',
            title: '本地演示会话不支持保存',
            detail: '后端未连接，POST 会失败；请先启动 GCOS API 后刷新。',
          },
        });
        dispatch({ type: 'SAVE_STATE', state: 'dirty' });
      }
      return false;
    }
    const issues = errorsOnly(validateBlocks(page.blocks));
    if (issues.length > 0) {
      if (reason === 'manual') {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'error',
            title: `还有 ${issues.length} 处需要修正`,
            detail: issues[0].message,
          },
        });
      }
      return false;
    }
    const themeIssues = errorsOnly(validateTheme(current.theme));
    if (themeIssues.length > 0) {
      if (reason === 'manual') {
        dispatch({
          type: 'TOAST',
          toast: { tone: 'error', title: '设计变量不合法', detail: themeIssues[0].message },
        });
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

    // P29-A1: fail-closed. A version-aware editor MUST have a server-derived
    // baseline before saving; never degrade to an unconditional overwrite.
    if (!baseUpdatedAt) {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '缺少版本基线，已阻止保存',
          detail: '该页面尚未从服务端载入版本号。请重新载入页面后再保存（不会覆盖其他会话内容）。',
        },
      });
      dispatch({ type: 'SAVE_STATE', state: 'conflict' });
      return false;
    }

    // P28-A1: do not launch a second in-flight save for the same page. This
    // prevents overlapping auto+manual saves from racing on one draft.
    if (current.inFlight && current.inFlight.pageId === page.id) return false;

    dispatch({
      type: 'SAVE_START',
      inFlight: {
        pageId: page.id,
        pageSnapshot: committedPageSnapshot,
        themeSnapshot: committedThemeSnapshot,
        baseUpdatedAt,
      },
    });
    const res = await api.saveDraft(page.id, committedBlocks, committedTheme, baseUpdatedAt);
    if (res.ok) {
      const updatedAt =
        res.data && typeof res.data.updated_at === 'string' ? res.data.updated_at : undefined;
      dispatch({
        type: 'SAVE_CONFIRMED',
        at: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        reason,
        pageId: page.id,
        committedPageSnapshot,
        committedThemeSnapshot,
        ...(updatedAt ? { updatedAt } : {}),
      });
      return true;
    }
    const error = toEditorError(res, 'save');
    if (res.error.code === 'HTTP_409' || res.error.code.includes('CONFLICT')) {
      dispatch({ type: 'CONFLICT', error });
    } else {
      dispatch({ type: 'SAVE_FAIL', error });
    }
    return false;
  }, []);

  /**
   * P28-A2: safely reload the authoritative server version after a conflict.
   * Replaces local pages/theme for the affected page with server data and clears
   * conflict — the user's unsaved edits are intentionally discarded only after
   * an explicit call, never automatically.
   */
  const reloadServerDraft = React.useCallback(async (pageId?: string, force = false) => {
    const current = stateRef.current;
    if (!current.site || current.source === 'demo') return false;
    const targetId = pageId ?? current.activePageId;
    if (!targetId) return false;

    // P29-A3: conflict preservation policy — if this page has unsaved local
    // edits, do NOT silently overwrite. The caller must pass an explicit
    // override confirmation through a toast-driven second step. Here we surface
    // a blocking warning and abort when local content is dirty, keeping the
    // user's edits intact until they explicitly choose "discard and reload".
    const localDirty =
      current.pageDirty[targetId] === true ||
      current.themeDirty ||
      Boolean(current.inFlight && current.inFlight.pageId === targetId);
    if (localDirty && !force) {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'warn',
          title: '本地有未保存修改，未自动覆盖',
          detail: '请先在冲突提示中选择「放弃本地修改并重新加载」，或手动备份你的修改后再重试。',
        },
      });
      return false;
    }

    const res = await api.getPage(targetId);
    if (!res.ok || !res.data) {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '重新加载失败',
          detail: res.ok ? '页面不存在' : res.error.code,
        },
      });
      return false;
    }
    const v = api.serverUpdatedAt(res.data);
    // P29-A3: single atomic transition restores blocks, version, theme and
    // every dirty/snapshot ledger — no "clean UI / dirty internals" state.
    dispatch({
      type: 'PAGE_SERVER_SYNC',
      pageId: targetId,
      blocks: res.data.blocks,
      theme: res.data.themeTokens as ThemeTokens,
      ...(v ? { updatedAt: v } : {}),
    });
    dispatch({
      type: 'TOAST',
      toast: {
        tone: 'info',
        title: '已重新加载服务端草稿',
        detail: '页面内容、版本、主题与脏状态已全部与服务端对齐',
      },
    });
    return true;
  }, []);

  const publish = React.useCallback(async (note?: string) => {
    const current = stateRef.current;
    const page = current.pages.find((p) => p.id === current.activePageId);
    if (!current.site) {
      dispatch({
        type: 'TOAST',
        toast: { tone: 'warn', title: '还没有网站', detail: '请先创建网站再发布。' },
      });
      return { ok: false };
    }
    if (current.source === 'demo') {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'warn',
          title: '本地演示会话无法发布',
          detail: '发布必须调用真实 POST /website/:id/publish；后端未连接时不会伪造发布成功。',
        },
      });
      return { ok: false };
    }
    if (current.dirty) {
      dispatch({
        type: 'TOAST',
        toast: { tone: 'warn', title: '请先保存草稿再发布', detail: '发布只包含已保存的内容。' },
      });
      return { ok: false };
    }
    if (page) {
      const issues = errorsOnly(validateBlocks(page.blocks));
      if (issues.length > 0) {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'error',
            title: '还有校验未通过的内容',
            detail: `${issues[0].message}（共 ${issues.length} 处）`,
          },
        });
        return { ok: false };
      }
    }
    dispatch({ type: 'PENDING', key: 'publish' });
    const res = await api.publishSite(current.site.id, note);
    dispatch({ type: 'PENDING', key: null });
    if (!res.ok) {
      const error = toEditorError(res, 'publish');
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '发布失败',
          detail: `${error.code} · request_id=${error.requestId}`,
        },
      });
      return { ok: false, error };
    }
    dispatch({
      type: 'TOAST',
      toast: { tone: 'success', title: '已提交发布', detail: `request_id=${res.request_id}` },
    });
    return { ok: true };
  }, []);

  const addPage = React.useCallback(
    async (input: { title: string; slug: string; isHome?: boolean }) => {
      const current = stateRef.current;
      if (!current.site || current.source === 'demo') {
        // 演示/未建站时：本地新建页面，并明确标注未持久化
        const page: PageDoc = {
          id: uid('page'),
          slug: input.slug,
          title: input.title,
          isHome: Boolean(input.isHome),
          status: 'draft',
          blocks: [],
        };
        dispatch({ type: 'PAGE_ADDED', page });
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'warn',
            title: '页面仅存在于当前会话',
            detail: '未连接后端，刷新后会丢失。',
          },
        });
        return;
      }
      dispatch({ type: 'PENDING', key: 'page:create' });
      const res = await api.createPage(current.site.id, input);
      dispatch({ type: 'PENDING', key: null });
      if (!res.ok || !res.data) {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'error',
            title: '创建页面失败',
            detail: res.ok
              ? '服务未返回页面'
              : `${res.error.code} · request_id=${res.error.request_id}`,
          },
        });
        return;
      }
      dispatch({
        type: 'PAGE_ADDED',
        page: {
          id: res.data.id,
          slug: res.data.slug,
          title: res.data.title,
          isHome: res.data.isHome,
          status: res.data.status,
          blocks: [],
        },
      });
    },
    [],
  );

  const duplicatePage = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    const src = current.pages.find((p) => p.id === pageId);
    if (!src) return;
    if (current.pages.length >= 50) {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'warn',
          title: '页面数量已达前端上限',
          detail: '后端也可能有更严格的站点页面上限。',
        },
      });
      return;
    }
    const taken = new Set(current.pages.map((p) => p.slug));
    const base = (src.slug || 'page').replace(/\/+$/, '');
    let slug = `${base}-copy`;
    let n = 2;
    while (taken.has(slug)) slug = `${base}-copy-${n++}`;
    const title = `${src.title} 副本`;
    const blocks = src.blocks.map(reid);

    if (current.source === 'demo' || !current.site) {
      dispatch({
        type: 'PAGE_ADDED',
        page: { id: uid('page'), slug, title, isHome: false, status: 'draft', blocks },
      });
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'warn',
          title: '副本仅存在于当前会话',
          detail: '未连接后端，刷新后会丢失。',
        },
      });
      return;
    }

    dispatch({ type: 'PENDING', key: 'page:duplicate' });
    const created = await api.createPage(current.site.id, { slug, title });
    if (!created.ok || !created.data) {
      dispatch({ type: 'PENDING', key: null });
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '复制页面失败',
          detail: created.ok
            ? '服务未返回新页面'
            : `${created.error.code} · request_id=${created.error.request_id}`,
        },
      });
      return;
    }
    // P29-FR-001: 页面创建与内容写入是两个契约动作。正式写入必须携带服务端版本基线，
    // 不得走无版本覆盖路径：先读取新页的 updated_at，再带 baseUpdatedAt 保存。
    const fresh = await api.getPage(created.data.id);
    const baseline = fresh.ok ? api.serverUpdatedAt(fresh.data) : undefined;
    if (!baseline) {
      dispatch({ type: 'PENDING', key: null });
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '副本写入失败：缺少版本基线',
          detail: '新页面创建后未能读取服务端版本号，已阻止无版本覆盖写入。',
        },
      });
      return;
    }
    const saved = await api.saveDraft(
      created.data.id,
      blocks,
      current.theme as Record<string, string>,
      baseline,
    );
    dispatch({ type: 'PENDING', key: null });
    if (!saved.ok) {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '副本内容写入失败',
          detail: `页面已创建但区块未保存：${saved.error.code} · request_id=${saved.error.request_id}`,
        },
      });
    }
    dispatch({
      type: 'PAGE_ADDED',
      page: {
        id: created.data.id,
        slug: created.data.slug || slug,
        title: created.data.title || title,
        isHome: created.data.isHome,
        status: created.data.status,
        blocks,
      },
    });
    dispatch({
      type: 'TOAST',
      toast: {
        tone: saved.ok ? 'success' : 'warn',
        title: saved.ok ? '已复制页面' : '已复制页面（内容未保存）',
      },
    });
  }, []);

  const movePage = React.useCallback(async (pageId: string, direction: -1 | 1) => {
    const current = stateRef.current;
    const index = current.pages.findIndex((p) => p.id === pageId);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= current.pages.length) return;
    const order = current.pages.map((p) => p.id);
    [order[index], order[target]] = [order[target], order[index]];
    dispatch({ type: 'REORDER_PAGES', pageIds: order });
    if (current.source === 'demo' || !current.site) return;
    const res = await api.reorderPages(current.site.id, order);
    if (!res.ok) {
      dispatch({
        type: 'TOAST',
        toast: {
          tone: 'error',
          title: '页面顺序未保存',
          detail: `${res.error.code} · request_id=${res.error.request_id}`,
        },
      });
    }
  }, []);

  const renamePage = React.useCallback(
    async (pageId: string, patch: { title?: string; slug?: string }) => {
      const current = stateRef.current;
      dispatch({ type: 'PAGE_UPDATED', pageId, patch });
      if (current.source === 'demo' || !current.site) return;
      const res = await api.renamePage(pageId, patch);
      if (!res.ok) {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'error',
            title: '页面设置未保存',
            detail: `${res.error.code} · request_id=${res.error.request_id}`,
          },
        });
      }
    },
    [],
  );

  const deletePage = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    if (current.pages.length <= 1) {
      dispatch({ type: 'TOAST', toast: { tone: 'warn', title: '至少要保留一个页面' } });
      return;
    }
    if (current.source !== 'demo' && current.site) {
      const res = await api.deletePage(pageId);
      if (!res.ok) {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'error',
            title: '删除页面失败',
            detail: `${res.error.code} · request_id=${res.error.request_id}`,
          },
        });
        return;
      }
    }
    dispatch({ type: 'PAGE_REMOVED', pageId });
  }, []);

  const setHome = React.useCallback(async (pageId: string) => {
    const current = stateRef.current;
    if (current.source !== 'demo' && current.site) {
      const res = await api.setHomePage(pageId);
      if (!res.ok) {
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'error',
            title: '设为首页失败',
            detail: `${res.error.code} · request_id=${res.error.request_id}`,
          },
        });
        return;
      }
    }
    dispatch({ type: 'SET_PAGE', pageId });
    dispatch({ type: 'PAGE_UPDATED', pageId, patch: { isHome: true } });
    dispatch({ type: 'TOAST', toast: { tone: 'success', title: '已设为首页' } });
  }, []);

  const currentPage = state.pages.find((p) => p.id === state.activePageId);
  const issues = React.useMemo(
    () => (currentPage ? validateBlocks(currentPage.blocks) : validateBlocks(EMPTY_ARRAY)),
    [currentPage],
  );

  const actions = React.useMemo<EditorSession['actions']>(
    () => ({
      reload,
      save,
      reloadServerDraft,
      goPage,
      insertBlock: (type, target) => {
        const node = buildBlock(type);
        if (!node) {
          dispatch({ type: 'TOAST', toast: { tone: 'error', title: `未注册的组件类型：${type}` } });
          return;
        }
        const blocks = currentPage?.blocks ?? [];
        dispatch({
          type: 'INSERT',
          node,
          target: target ?? { parentId: null, index: blocks.length },
        });
      },
      insertPreset: (presetId, target) => {
        const nodes = buildPreset(presetId);
        if (!nodes || nodes.length === 0) {
          dispatch({
            type: 'TOAST',
            toast: { tone: 'error', title: `未知的组件组合：${presetId}` },
          });
          return;
        }
        const blocks = currentPage?.blocks ?? [];
        dispatch({
          type: 'INSERT_MANY',
          nodes,
          target: target ?? { parentId: null, index: blocks.length },
        });
      },
      moveBlock: (id, target) => dispatch({ type: 'MOVE', id, target }),
      removeBlock: (id) => dispatch({ type: 'REMOVE', id }),
      duplicateBlock: (id) => dispatch({ type: 'DUPLICATE', id }),
      setProp: (id, key, value) => dispatch({ type: 'SET_PROPS', id, patch: { [key]: value } }),
      setResponsive: (id, device, patch, remove) =>
        dispatch({ type: 'SET_RESPONSIVE', id, device, patch, remove }),
      setPosition: (id, device, patch, remove) =>
        dispatch({ type: 'SET_POSITION', id, device, patch, remove }),
      setTheme: (patch) => dispatch({ type: 'SET_THEME', patch }),
      applyBlocks: (blocks) => dispatch({ type: 'REPLACE_BLOCKS', blocks }),
      select: (ids, options) => {
        const current = stateRef.current;
        const target = ids.find(Boolean);
        if (!target) {
          dispatch({ type: 'SELECT', ids: [], anchor: null });
          return;
        }
        if (options?.range) {
          const page = current.pages.find((p) => p.id === current.activePageId);
          const ranged = rangeSelectionIds(page?.blocks ?? [], current.selectionAnchor, target);
          const anchor =
            ranged.length > 0 && page && findNode(page.blocks, current.selectionAnchor ?? '')
              ? current.selectionAnchor
              : target;
          dispatch({ type: 'SELECT', ids: ranged.length > 0 ? ranged : [target], anchor });
          return;
        }
        if (options?.additive) {
          const merged = [...current.selection];
          for (const id of ids) {
            const at = merged.indexOf(id);
            if (at >= 0) merged.splice(at, 1);
            else merged.push(id);
          }
          const anchor =
            current.selectionAnchor && merged.includes(current.selectionAnchor)
              ? current.selectionAnchor
              : (merged[merged.length - 1] ?? null);
          dispatch({ type: 'SELECT', ids: merged, anchor });
          return;
        }
        dispatch({ type: 'SELECT', ids, anchor: target });
      },
      removeBlocks: (ids) => dispatch({ type: 'REMOVE_MANY', ids }),
      setPropsMany: (ids, patch) => dispatch({ type: 'SET_PROPS_MANY', ids, patch }),
      groupSelection: (ids) => {
        const selection = ids ?? stateRef.current.selection.filter(Boolean);
        if (selection.length < 2) {
          dispatch({
            type: 'TOAST',
            toast: {
              tone: 'warn',
              title: '至少选中 2 个组件才能编组',
              detail: 'Shift 点击=连续范围；⌘/Ctrl 点击=加减选。',
            },
          });
          return;
        }
        dispatch({ type: 'GROUP', ids: selection });
      },
      ungroup: (id) => dispatch({ type: 'UNGROUP', id }),
      toggleLock: (id) => {
        const current = stateRef.current;
        const already = current.locked.includes(id);
        dispatch({
          type: 'SET_LOCKED',
          locked: already ? current.locked.filter((x) => x !== id) : [...current.locked, id],
        });
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'info',
            title: already ? '已解除锁定' : '已锁定该组件',
            detail: already
              ? undefined
              : '锁定只在当前会话生效：区块 schema 没有 locked 字段，草稿不会保存锁定状态。',
          },
        });
      },
      copySelection: () => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const ids = current.selection.filter(Boolean);
        if (!page || ids.length === 0) {
          dispatch({ type: 'TOAST', toast: { tone: 'warn', title: '没有可复制的组件' } });
          return;
        }
        const flat = flatten(page.blocks);
        const nodes = ids
          .map((id) => flat.find((f) => f.id === id)?.node)
          .filter((n): n is BlockNode => Boolean(n));
        if (nodes.length === 0) return;
        dispatch({ type: 'SET_CLIPBOARD', nodes: nodes.map(cloneDeep) });
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'info',
            title: `已复制 ${nodes.length} 个组件`,
            detail: '粘贴会生成新的区块 ID。',
          },
        });
      },
      paste: () => {
        const current = stateRef.current;
        const clip = current.clipboard;
        const page = current.pages.find((p) => p.id === current.activePageId);
        if (!clip?.length || !page) {
          dispatch({
            type: 'TOAST',
            toast: { tone: 'warn', title: '剪贴板是空的', detail: '先选中组件按 ⌘C / Ctrl+C。' },
          });
          return;
        }
        dispatch({
          type: 'INSERT_MANY',
          nodes: clip.map(reid),
          target: { parentId: null, index: page.blocks.length },
        });
      },
      toggleVisible: (id) => {
        const current = stateRef.current;
        const page = current.pages.find((p) => p.id === current.activePageId);
        const node = page ? findNode(page.blocks, id)?.node : undefined;
        const nextHidden = !(node?.props?.visible === false);
        dispatch({ type: 'SET_PROPS', id, patch: { visible: nextHidden ? false : undefined } });
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'info',
            title: nextHidden ? '已隐藏该组件' : '已恢复显示',
            detail: nextHidden
              ? '隐藏会写入 props.visible，预览与公开站都不渲染；可撤销。'
              : undefined,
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
          return Boolean(schema?.fields.some((f) => f.key === 'align'));
        });
        const skipped = ids.length - supported.length;
        if (supported.length === 0) {
          dispatch({
            type: 'TOAST',
            toast: {
              tone: 'warn',
              title: '选中的组件都不支持对齐',
              detail: '只有 schema 声明了 align 字段的区块才能统一对齐。',
            },
          });
          return;
        }
        dispatch({ type: 'SET_PROPS_MANY', ids: supported, patch: { align } });
        const label = align === 'left' ? '左对齐' : align === 'center' ? '居中' : '右对齐';
        dispatch({
          type: 'TOAST',
          toast: {
            tone: 'info',
            title: `${supported.length} 个组件已${label}`,
            detail:
              skipped > 0
                ? `跳过 ${skipped} 个没有 align 字段的组件（不会强塞不支持的属性）。`
                : undefined,
          },
        });
      },
      hover: (id) => dispatch({ type: 'HOVER', id }),
      setDevice: (device) => dispatch({ type: 'SET_DEVICE', device }),
      setZoom: (zoom) => dispatch({ type: 'SET_ZOOM', zoom }),
      setTab: (tab) => dispatch({ type: 'SET_TAB', tab }),
      undo: () => dispatch({ type: 'UNDO' }),
      redo: () => dispatch({ type: 'REDO' }),
      publish,
      addPage,
      duplicatePage,
      movePage,
      renamePage,
      deletePage,
      setHome,
      dismissToast: (id) => dispatch({ type: 'DISMISS_TOAST', id }),
      setAutoSave: (enabled) => dispatch({ type: 'SET_AUTOSAVE', enabled }),
    }),
    [
      reload,
      save,
      reloadServerDraft,
      goPage,
      currentPage,
      addPage,
      duplicatePage,
      movePage,
      renamePage,
      deletePage,
      setHome,
      publish,
    ],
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
