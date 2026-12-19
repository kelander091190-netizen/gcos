'use client';

/**
 * Editor state + autosave engine (W1-B engine, W3 recursive tree operations).
 *
 * Guarantees:
 *  - ONE save path: commit() -> AutosaveQueue -> PATCH .../draft.
 *  - W3 add/move/duplicate/delete/update work recursively by block id inside
 *    container/section/grid/columns; no second schema, no second renderer.
 *  - layer-tree expand/hide/lock are EPHEMERAL UI state (never persisted).
 *  - undo/redo, failed-save local retention and unload flush are preserved.
 *  - rapid sequential edits use refs so no edit is lost to React batching.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Block, BlockType } from '../../lib/website-blocks';
import { createBlock, cloneBlock, hydrateBlocks, nextClientId } from '../../lib/website-blocks';
import type { ThemeTokens, WebsitePageView } from '../../lib/website-api';
import { saveDraft } from '../../lib/website-api';
import { isOk } from '../../lib/auth-api';
import { AutosaveQueue } from '../../lib/autosave-queue';
import { DEFAULT_THEME } from '../../lib/website-theme';

export type SaveState = 'saved' | 'saving' | 'dirty' | 'error';
export const MAX_W3_DEPTH = 4;

interface Snapshot {
  blocks: Block[];
  theme: ThemeTokens;
}
interface HistoryEntry {
  blocks: Block[];
  theme: ThemeTokens;
}
const DEBOUNCE_MS = 600;

/** Top-level reorder of `draft_blocks`; no-op drags return the original array. */
export function reorderTopLevel<T>(items: T[], from: number, to: number): T[] {
  if (
    !Number.isInteger(from) ||
    !Number.isInteger(to) ||
    from < 0 ||
    to < 0 ||
    from >= items.length ||
    to >= items.length ||
    from === to
  )
    return items;
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/* ------------------------ pure recursive tree helpers -------------------- */

export function findBlock(blocks: Block[], id: string): Block | null {
  for (const b of blocks) {
    if (b.id === id) return b;
    if (b.children) {
      const found = findBlock(b.children, id);
      if (found) return found;
    }
  }
  return null;
}

/** Return the index path to a block id, or null. Never mutates the tree. */
export function findBlockPath(blocks: Block[], id: string): number[] | null {
  for (let i = 0; i < blocks.length; i += 1) {
    const b = blocks[i];
    if (b.id === id) return [i];
    if (b.children) {
      const sub = findBlockPath(b.children, id);
      if (sub) return [i, ...sub];
    }
  }
  return null;
}

export function blockAtPath(blocks: Block[], path: number[]): Block | null {
  let node: Block | undefined;
  let list = blocks;
  for (const idx of path) {
    if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) return null;
    node = list[idx];
    list = node.children ?? [];
  }
  return node ?? null;
}

function mapAtPath(blocks: Block[], path: number[], fn: (b: Block) => Block): Block[] {
  if (path.length === 0) return blocks;
  const [head, ...rest] = path;
  if (head < 0 || head >= blocks.length) return blocks;
  const next = [...blocks];
  next[head] =
    rest.length === 0
      ? fn(blocks[head])
      : { ...blocks[head], children: mapAtPath(blocks[head].children ?? [], rest, fn) };
  return next;
}

function detachAtPath(blocks: Block[], path: number[]): { blocks: Block[]; node: Block | null } {
  if (path.length === 0) return { blocks, node: null };
  const [head, ...rest] = path;
  if (head < 0 || head >= blocks.length) return { blocks, node: null };
  const next = [...blocks];
  if (rest.length === 0) {
    const [node] = next.splice(head, 1);
    return { blocks: next, node: node ?? null };
  }
  const child = blocks[head];
  const detached = detachAtPath(child.children ?? [], rest);
  if (!detached.node) return { blocks, node: null };
  next[head] = { ...child, children: detached.blocks };
  return { blocks: next, node: detached.node };
}

export function treeDepth(blocks: Block[]): number {
  let deepest = 0;
  for (const b of blocks) deepest = Math.max(deepest, 1 + treeDepth(b.children ?? []));
  return deepest;
}

function insertAtPath(blocks: Block[], path: number[], node: Block): Block[] {
  if (path.length === 0) return [...blocks, node];
  const [head, ...rest] = path;
  if (head < 0 || head > blocks.length) return blocks;
  const next = [...blocks];
  if (rest.length === 0) {
    next.splice(head, 0, node);
    return next;
  }
  const child = blocks[head] ?? next[head - 1];
  if (!child) return blocks;
  next[head] = { ...child, children: insertAtPath(child.children ?? [], rest, node) };
  return next;
}

/** Insert a NEW block under parentId (null = top level). Depth is bounded. */
export function insertBlockInTree(
  blocks: Block[],
  type: BlockType,
  parentId: string | null,
  index?: number,
): { blocks: Block[]; inserted: Block | null } {
  const parentPath = parentId ? findBlockPath(blocks, parentId) : [];
  if (parentId && !parentPath) return { blocks, inserted: null };
  const parent = parentPath && parentPath.length ? blockAtPath(blocks, parentPath) : null;
  if (parent && !parent.children) return { blocks, inserted: null };
  const inserted = createBlock(type);
  const children = parent ? (parent.children ?? []) : blocks;
  const at =
    typeof index === 'number' && Number.isInteger(index) && index >= 0 && index <= children.length
      ? index
      : children.length;
  const path = parentPath ? [...parentPath, at] : [at];
  const next = insertAtPath(blocks, path, inserted);
  if (treeDepth(next) > MAX_W3_DEPTH) return { blocks, inserted: null };
  return { blocks: next, inserted };
}

/** Move an existing block by id into parentId at index (null = top level). */
export function moveBlockInTree(
  blocks: Block[],
  id: string,
  parentId: string | null,
  index: number,
): Block[] {
  const source = findBlockPath(blocks, id);
  if (!source) return blocks;
  const parentPath = parentId ? findBlockPath(blocks, parentId) : [];
  if (!parentPath) return blocks;
  // Never move a block into itself or one of its descendants.
  if (parentId && parentPath.slice(0, source.length).every((v, i) => v === source[i]))
    return blocks;
  const detached = detachAtPath(blocks, source);
  if (!detached.node) return blocks;
  const targetPath = parentId ? findBlockPath(detached.blocks, parentId) : [];
  if (parentId && !targetPath) return blocks;
  const parent = targetPath && targetPath.length ? blockAtPath(detached.blocks, targetPath) : null;
  const size = parent ? (parent.children?.length ?? 0) : detached.blocks.length;
  const at =
    Number.isInteger(index) && index >= 0 && Math.min(index, size) === index ? index : size;
  const next = insertAtPath(
    detached.blocks,
    targetPath ? [...targetPath, at] : [at],
    detached.node,
  );
  if (treeDepth(next) > MAX_W3_DEPTH) return blocks;
  return next;
}

/** Duplicate a block (with descendants) directly after its source. */
export function duplicateBlockInTree(
  blocks: Block[],
  id: string,
): { blocks: Block[]; copy: Block | null } {
  const path = findBlockPath(blocks, id);
  const source = path ? blockAtPath(blocks, path) : null;
  if (!path || !source) return { blocks, copy: null };
  const copy = cloneBlock(source);
  const parentPath = path.slice(0, -1);
  const parent = parentPath.length ? blockAtPath(blocks, parentPath) : null;
  const size = parent ? (parent.children?.length ?? 0) : blocks.length;
  const next = insertAtPath(
    blocks,
    [...parentPath, Math.min(path[path.length - 1] + 1, size)],
    copy,
  );
  if (treeDepth(next) > MAX_W3_DEPTH) return { blocks, copy: null };
  return { blocks: next, copy };
}

export function deleteBlockInTree(blocks: Block[], id: string): Block[] {
  const path = findBlockPath(blocks, id);
  if (!path) return blocks;
  return detachAtPath(blocks, path).blocks;
}

/* ---------------------- Phase 18 P18-B advanced editing -------------------- */

export type PositionBreakpoint = 'desktop' | 'tablet' | 'mobile';

export function flattenBlockIds(blocks: Block[]): string[] {
  const out: string[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (b.id) out.push(b.id);
      if (b.children) walk(b.children);
    }
  };
  walk(blocks);
  return out;
}

/** Inclusive tree-order range selection; both endpoints must exist. */
export function selectRangeIds(blocks: Block[], anchorId: string, focusId: string): string[] {
  const ids = flattenBlockIds(blocks);
  const from = ids.indexOf(anchorId);
  const to = ids.indexOf(focusId);
  if (from < 0 || to < 0) return [];
  return ids.slice(Math.min(from, to), Math.max(from, to) + 1);
}

/**
 * Group selected sibling blocks into ONE existing `container` block.
 * Returns the original tree when ids are empty, non-sibling, nested or when
 * the depth bound would be exceeded. No second schema or renderer is involved.
 */
export function groupBlocks(
  blocks: Block[],
  ids: string[],
): { blocks: Block[]; groupId: string | null } {
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length < 2) return { blocks, groupId: null };
  const paths = unique.map((id) => findBlockPath(blocks, id));
  if (paths.some((p) => !p)) return { blocks, groupId: null };
  const typed = paths as number[][];
  const prefix = typed[0].slice(0, -1);
  const indices = typed.map((p) => p[p.length - 1]);
  if (
    new Set(indices).size !== indices.length ||
    typed.some(
      (p) => p.length !== prefix.length + 1 || p.slice(0, -1).some((v, i) => v !== prefix[i]),
    )
  )
    return { blocks, groupId: null };

  const parent = prefix.length ? blockAtPath(blocks, prefix) : null;
  const siblings = parent ? (parent.children ?? []) : blocks;
  const ordered = [...indices].sort((a, b) => a - b);
  const nodes = ordered.map((i) => siblings[i]).filter((b): b is Block => Boolean(b));
  if (nodes.length !== unique.length) return { blocks, groupId: null };

  let next = blocks;
  for (const i of [...ordered].reverse()) {
    const detached = detachAtPath(next, [...prefix, i]);
    next = detached.blocks;
  }
  const group: Block = {
    type: 'container',
    v: 1,
    id: nextClientId(),
    props: {},
    children: nodes,
  };
  next = insertAtPath(next, [...prefix, ordered[0]], group);
  if (treeDepth(next) > MAX_W3_DEPTH) return { blocks, groupId: null };
  return { blocks: next, groupId: group.id ?? null };
}

/** Ungroup a container back into its original parent at the same position. */
export function ungroupBlock(blocks: Block[], id: string): Block[] {
  const path = findBlockPath(blocks, id);
  if (!path) return blocks;
  const node = blockAtPath(blocks, path);
  if (!node?.children?.length) return blocks;
  const detached = detachAtPath(blocks, path);
  const children = detached.node?.children ?? [];
  if (!children.length) return blocks;
  let next = detached.blocks;
  children.forEach((child, offset) => {
    next = insertAtPath(next, [...path.slice(0, -1), path[path.length - 1] + offset], child);
  });
  return treeDepth(next) > MAX_W3_DEPTH ? blocks : next;
}

const clampPosition = (v: number): number =>
  Math.max(-100, Math.min(100, Math.round(Number.isFinite(v) ? v : 0)));

/** Bounded, whitelisted position token persisted in the SAME block props. */
export function setBlockPosition(
  blocks: Block[],
  id: string,
  bp: PositionBreakpoint,
  enabled: boolean,
  x: number,
  y: number,
): Block[] {
  const path = findBlockPath(blocks, id);
  if (!path) return blocks;
  return mapAtPath(blocks, path, (b) => {
    const raw = b.props?.position;
    const position =
      raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
    return {
      ...b,
      props: {
        ...(b.props ?? {}),
        position: {
          ...position,
          [bp]: { enabled, x: clampPosition(x), y: clampPosition(y) },
        },
      },
    };
  });
}

/** Same mutation path for drag and keyboard nudging; never writes raw CSS. */
export function moveSelectedPosition(
  blocks: Block[],
  ids: string[],
  bp: PositionBreakpoint,
  dx: number,
  dy: number,
): Block[] {
  let next = blocks;
  for (const id of new Set(ids.filter(Boolean))) {
    const node = findBlock(blocks, id);
    const raw = node?.props?.position;
    const bucket =
      raw && typeof raw === 'object' && !Array.isArray(raw)
        ? (raw as Record<string, unknown>)[bp]
        : undefined;
    const cfg =
      bucket && typeof bucket === 'object' && !Array.isArray(bucket)
        ? (bucket as Record<string, number | boolean>)
        : {};
    const x = typeof cfg.x === 'number' ? cfg.x : 0;
    const y = typeof cfg.y === 'number' ? cfg.y : 0;
    const enabled = cfg.enabled === true || dx !== 0 || dy !== 0;
    next = setBlockPosition(next, id, bp, enabled, x + dx, y + dy);
  }
  return next;
}

/** Update props recursively by id; returns the SAME array when id is absent. */
export function updateBlockProps(
  blocks: Block[],
  id: string,
  props: Record<string, unknown>,
): Block[] {
  const path = findBlockPath(blocks, id);
  if (!path) return blocks;
  return mapAtPath(blocks, path, (b) => ({ ...b, props }));
}

/** Ancestor ids of a selected block; used to auto-expand the layer tree. */
export function ancestorIds(blocks: Block[], id: string): string[] {
  const path = findBlockPath(blocks, id);
  if (!path) return [];
  const out: string[] = [];
  for (let i = 1; i < path.length; i += 1) {
    const p = blockAtPath(blocks, path.slice(0, i));
    if (p?.id) out.push(p.id);
  }
  return out;
}

/** Pure unload policy: warn+flush only when data could be lost. */
export function shouldWarnOnUnload(state: SaveState, hasPending: boolean): boolean {
  return hasPending || state === 'dirty' || state === 'error' || state === 'saving';
}

export function useEditor(page: WebsitePageView | null) {
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [theme, setTheme] = useState<ThemeTokens>(DEFAULT_THEME);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds[0] ?? null;
  const [saveState, setSaveState] = useState<SaveState>('saved');
  const [past, setPast] = useState<HistoryEntry[]>([]);
  const [future, setFuture] = useState<HistoryEntry[]>([]);
  // W3 ephemeral UI state: NEVER part of Snapshot / draft_blocks.
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(new Set());
  const [lockedIds, setLockedIds] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());

  const pageId = page?.id ?? '';
  const snapRef = useRef<Snapshot>({ blocks: [], theme: DEFAULT_THEME });
  const queueRef = useRef(new AutosaveQueue<Snapshot>());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const readyRef = useRef(false);
  const selectionAnchorRef = useRef<string | null>(null);

  useEffect(() => {
    if (!page) return;
    readyRef.current = false;
    const loaded = Array.isArray(page.draft_blocks) ? hydrateBlocks(page.draft_blocks) : [];
    const loadedTheme = { ...DEFAULT_THEME, ...(page.theme_tokens ?? {}) };
    snapRef.current = { blocks: loaded, theme: loadedTheme };
    setBlocks(loaded);
    setTheme(loadedTheme);
    setPast([]);
    setFuture([]);
    setSelectedIds([]);
    selectionAnchorRef.current = null;
    setHiddenIds(new Set());
    setLockedIds(new Set());
    setExpandedIds(new Set());
    queueRef.current.reset();
    setSaveState('saved');
    const t = setTimeout(() => {
      readyRef.current = true;
    }, 0);
    return () => clearTimeout(t);
  }, [page?.id]);

  const flush = useCallback(() => {
    if (!pageId) return;
    setSaveState('saving');
    void queueRef.current
      .flush(async (snapshot) => {
        const res = await saveDraft(pageId, {
          blocks: snapshot.blocks,
          themeTokens: snapshot.theme,
        });
        return isOk(res) ? { ok: true } : { ok: false, error: res.error.message };
      })
      .then((r) => {
        if (!r.sendOk) setSaveState('error');
        else if (r.current) setSaveState('saved');
        else setSaveState('dirty');
      });
  }, [pageId]);

  /** The ONE commit path for every editor mutation. */
  const commit = useCallback(
    (next: Snapshot) => {
      if (!readyRef.current) return;
      const cur = snapRef.current;
      setPast((p) => [...p.slice(-49), { blocks: cur.blocks, theme: cur.theme }]);
      setFuture([]);
      snapRef.current = next;
      setBlocks(next.blocks);
      setTheme(next.theme);
      queueRef.current.queue(next);
      setSaveState('dirty');
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(flush, DEBOUNCE_MS);
    },
    [flush],
  );

  const undo = useCallback(() => {
    if (!readyRef.current || past.length === 0) return;
    const prev = past[past.length - 1];
    const cur = snapRef.current;
    setPast((p) => p.slice(0, -1));
    setFuture((f) => [{ blocks: cur.blocks, theme: cur.theme }, ...f]);
    commit(prev);
  }, [past, commit]);

  const redo = useCallback(() => {
    if (!readyRef.current || future.length === 0) return;
    const next = future[0];
    const cur = snapRef.current;
    setFuture((f) => f.slice(1));
    setPast((p) => [...p, { blocks: cur.blocks, theme: cur.theme }]);
    commit(next);
  }, [future, commit]);

  const addBlock = useCallback(
    (type: BlockType, index?: number) => {
      const cur = snapRef.current;
      const { blocks: next, inserted } = insertBlockInTree(cur.blocks, type, null, index);
      if (!inserted) return;
      commit({ blocks: next, theme: cur.theme });
      setSelectedIds(inserted.id ? [inserted.id] : []);
    },
    [commit],
  );

  /** W3: add into a container/section/grid/columns by id. */
  const addBlockToContainer = useCallback(
    (type: BlockType, parentId: string, index?: number) => {
      if (lockedIds.has(parentId)) return;
      const cur = snapRef.current;
      const { blocks: next, inserted } = insertBlockInTree(cur.blocks, type, parentId, index);
      if (!inserted) return;
      commit({ blocks: next, theme: cur.theme });
      setSelectedIds(inserted.id ? [inserted.id] : []);
      setExpandedIds((s) => new Set(s).add(parentId));
    },
    [commit, lockedIds],
  );

  const updateProps = useCallback(
    (id: string, props: Record<string, unknown>) => {
      if (lockedIds.has(id)) return;
      const cur = snapRef.current;
      const next = updateBlockProps(cur.blocks, id, props);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
    },
    [commit, lockedIds],
  );

  const updateTheme = useCallback(
    (t: ThemeTokens) => {
      commit({ blocks: snapRef.current.blocks, theme: t });
    },
    [commit],
  );

  /** Legacy up/down buttons operate on the block's own sibling list. */
  const moveBlock = useCallback(
    (id: string, dir: -1 | 1) => {
      const cur = snapRef.current;
      const path = findBlockPath(cur.blocks, id);
      if (!path) return;
      const parentPath = path.slice(0, -1);
      const parent = parentPath.length ? blockAtPath(cur.blocks, parentPath) : null;
      const siblings = parent ? (parent.children ?? []) : cur.blocks;
      const target = path[path.length - 1] + dir;
      if (target < 0 || target >= siblings.length) return;
      const next = moveBlockInTree(cur.blocks, id, parent?.id ?? null, target);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
    },
    [commit],
  );

  const moveBlockToIndex = useCallback(
    (from: number, to: number) => {
      const cur = snapRef.current;
      const next = reorderTopLevel(cur.blocks, from, to);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
    },
    [commit],
  );

  /** W3: move a block (including nested) to any allowed parent/index. */
  const moveBlockTo = useCallback(
    (id: string, parentId: string | null, index: number) => {
      if (parentId && lockedIds.has(parentId)) return;
      if (lockedIds.has(id)) return;
      const cur = snapRef.current;
      const next = moveBlockInTree(cur.blocks, id, parentId, index);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
      if (parentId) setExpandedIds((s) => new Set(s).add(parentId));
    },
    [commit, lockedIds],
  );

  const duplicateBlock = useCallback(
    (id: string) => {
      const cur = snapRef.current;
      const { blocks: next, copy } = duplicateBlockInTree(cur.blocks, id);
      if (!copy) return;
      commit({ blocks: next, theme: cur.theme });
      setSelectedIds(copy.id ? [copy.id] : []);
    },
    [commit],
  );

  const deleteBlock = useCallback(
    (id: string) => {
      if (lockedIds.has(id)) return;
      const cur = snapRef.current;
      const next = deleteBlockInTree(cur.blocks, id);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
      setSelectedIds((prev) => prev.filter((v) => v !== id));
    },
    [commit, selectedId, lockedIds],
  );

  const retrySave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    flush();
  }, [flush]);

  /* Ephemeral layer-tree state (expand/hide/lock) — no persistence fields. */
  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleHidden = useCallback((id: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const toggleLocked = useCallback((id: string) => {
    setLockedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  /** Selecting from either the layer tree or the canvas uses the same id. */
  const expandTo = useCallback((id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      for (const ancestor of ancestorIds(snapRef.current.blocks, id)) next.add(ancestor);
      return next;
    });
  }, []);

  const selectBlock = useCallback(
    (id: string, additive = false) => {
      if (!id) {
        selectionAnchorRef.current = null;
        setSelectedIds([]);
        return;
      }
      if (additive) {
        setSelectedIds((prev) => {
          const next = prev.includes(id) ? prev.filter((v) => v !== id) : [...prev, id];
          selectionAnchorRef.current = id;
          return next;
        });
      } else {
        selectionAnchorRef.current = id;
        setSelectedIds([id]);
      }
      expandTo(id);
    },
    [expandTo],
  );

  /** Shift+Arrow / Shift+Enter tree-order range selection. */
  const selectRange = useCallback(
    (anchorId: string, focusId: string) => {
      const ids = selectRangeIds(snapRef.current.blocks, anchorId, focusId);
      if (!ids.length) return;
      selectionAnchorRef.current = anchorId;
      setSelectedIds(ids);
      for (const id of ids) expandTo(id);
    },
    [expandTo],
  );

  const selectAllTopLevel = useCallback(() => {
    const ids = snapRef.current.blocks.map((b) => b.id).filter((id): id is string => Boolean(id));
    setSelectedIds(ids);
  }, []);

  const clearSelection = useCallback(() => {
    selectionAnchorRef.current = null;
    setSelectedIds([]);
  }, []);

  const groupSelection = useCallback(() => {
    const cur = snapRef.current;
    const result = groupBlocks(cur.blocks, selectedIds);
    if (!result.groupId) return;
    commit({ blocks: result.blocks, theme: cur.theme });
    setSelectedIds([result.groupId]);
  }, [commit, selectedIds]);

  const ungroupSelection = useCallback(() => {
    const cur = snapRef.current;
    if (selectedIds.length !== 1) return;
    const id = selectedIds[0];
    const next = ungroupBlock(cur.blocks, id);
    if (next === cur.blocks) return;
    commit({ blocks: next, theme: cur.theme });
    setSelectedIds([]);
  }, [commit, selectedIds]);

  const deleteSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const cur = snapRef.current;
    let next = cur.blocks;
    for (const id of selectedIds) next = deleteBlockInTree(next, id);
    if (next === cur.blocks) return;
    commit({ blocks: next, theme: cur.theme });
    setSelectedIds([]);
  }, [commit, selectedIds]);

  const duplicateSelected = useCallback(() => {
    if (!selectedIds.length) return;
    const cur = snapRef.current;
    let next = cur.blocks;
    const copies: string[] = [];
    for (const id of selectedIds) {
      const result = duplicateBlockInTree(next, id);
      if (!result.copy) continue;
      next = result.blocks;
      if (result.copy.id) copies.push(result.copy.id);
    }
    if (!copies.length || next === cur.blocks) return;
    commit({ blocks: next, theme: cur.theme });
    setSelectedIds(copies);
  }, [commit, selectedIds]);

  const setPosition = useCallback(
    (id: string, bp: PositionBreakpoint, enabled: boolean, x: number, y: number) => {
      const cur = snapRef.current;
      const next = setBlockPosition(cur.blocks, id, bp, enabled, x, y);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
    },
    [commit],
  );

  const nudgeSelected = useCallback(
    (bp: PositionBreakpoint, dx: number, dy: number) => {
      if (!selectedIds.length) return;
      const cur = snapRef.current;
      const next = moveSelectedPosition(cur.blocks, selectedIds, bp, dx, dy);
      if (next === cur.blocks) return;
      commit({ blocks: next, theme: cur.theme });
    },
    [commit, selectedIds],
  );

  /* Best-effort unload flush through the SAME AutosaveQueue; browsers may
   * cancel in-flight requests, so beforeunload also asks for confirmation. */
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (shouldWarnOnUnload(saveState, queueRef.current.hasPending())) {
        flush();
        e.preventDefault();
        e.returnValue = '';
      }
    };
    const onPageHide = () => {
      if (queueRef.current.hasPending()) flush();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flush, saveState]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (queueRef.current.hasPending()) flush();
    },
    [flush],
  );

  const selected = useMemo(() => findBlock(blocks, selectedId ?? '') ?? null, [blocks, selectedId]);

  return {
    blocks,
    theme,
    selectedId,
    selectedIds,
    selectionAnchor: selectionAnchorRef.current,
    selected,
    saveState,
    hiddenIds,
    lockedIds,
    expandedIds,
    undo,
    redo,
    undoDisabled: past.length === 0,
    redoDisabled: future.length === 0,
    addBlock,
    addBlockToContainer,
    updateProps,
    updateTheme,
    moveBlock,
    moveBlockToIndex,
    moveBlockTo,
    duplicateBlock,
    deleteBlock,
    setSelectedId: selectBlock,
    selectBlock,
    selectRange,
    selectAllTopLevel,
    clearSelection,
    groupSelection,
    ungroupSelection,
    deleteSelected,
    duplicateSelected,
    setPosition,
    nudgeSelected,
    toggleExpanded,
    toggleHidden,
    toggleLocked,
    retrySave,
    flush,
    hasPending: () => queueRef.current.hasPending(),
  };
}
