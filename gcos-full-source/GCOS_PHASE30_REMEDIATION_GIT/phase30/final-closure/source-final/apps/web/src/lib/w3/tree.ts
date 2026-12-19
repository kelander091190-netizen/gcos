/**
 * W3 区块树操作（全部不可变，返回新树）。
 *
 * 这些函数只做结构变换，不含业务规则；深度上限与「非容器不可有子节点」
 * 由 ./validate.ts 与后端 registry 共同约束，这里提前做结构性拒绝，
 * 避免用户拖出一个必然被服务端 400 的结构。
 */
import { BLOCK_SCHEMA_VERSION, MAX_DEPTH, SCHEMA_BY_TYPE } from "./registry";
import type { BlockNode, InsertTarget } from "./types";

let seq = 0;
/** 编辑器局部 id：稳定、短、可打印。后端允许 string ≤ 64。 */
export function uid(prefix = "blk"): string {
  seq = (seq + 1) % 1_000_000;
  return `${prefix}_${Date.now().toString(36)}${seq.toString(36)}`;
}

export function cloneDeep(node: BlockNode): BlockNode {
  return {
    ...node,
    props: JSON.parse(JSON.stringify(node.props ?? {})) as BlockNode["props"],
    ...(node.children ? { children: node.children.map(cloneDeep) } : {}),
  };
}

/** 带新 id 的深拷贝（复制 / 粘贴用）。 */
export function reid(node: BlockNode): BlockNode {
  const copy = cloneDeep(node);
  copy.id = uid();
  if (copy.children) copy.children = copy.children.map(reid);
  return copy;
}

export interface FlatNode {
  node: BlockNode;
  id: string;
  depth: number;
  parentId: string | null;
  index: number;
}

export function flatten(blocks: BlockNode[]): FlatNode[] {
  const out: FlatNode[] = [];
  const visit = (list: BlockNode[], depth: number, parentId: string | null) => {
    list.forEach((node, index) => {
      out.push({ node, id: node.id ?? "", depth, parentId, index });
      if (node.children?.length) visit(node.children, depth + 1, node.id ?? null);
    });
  };
  visit(blocks, 1, null);
  return out;
}

export function findNode(
  blocks: BlockNode[],
  id: string
): { node: BlockNode; parentId: string | null; index: number; depth: number } | null {
  const hit = flatten(blocks).find((f) => f.id === id);
  return hit ? { node: hit.node, parentId: hit.parentId, index: hit.index, depth: hit.depth } : null;
}

/** 子树自身层数（自己算 1 层）。 */
export function levelsOf(node: BlockNode): number {
  if (!node.children?.length) return 1;
  return 1 + Math.max(...node.children.map(levelsOf));
}

/** 节点在文档中的层号（根为 1）。 */
export function depthOf(blocks: BlockNode[], id: string): number | null {
  return findNode(blocks, id)?.depth ?? null;
}

export function countNodes(blocks: BlockNode[]): number {
  return flatten(blocks).length;
}

function mapList(
  list: BlockNode[],
  fn: (node: BlockNode, index: number) => BlockNode | null
): BlockNode[] {
  const out: BlockNode[] = [];
  list.forEach((node, index) => {
    const next = fn(node, index);
    if (next) out.push(next);
  });
  return out;
}

function mapById(
  list: BlockNode[],
  id: string,
  fn: (node: BlockNode) => BlockNode
): BlockNode[] {
  return mapList(list, (node) => {
    if (node.id === id) return fn(node);
    if (node.children?.length) {
      return { ...node, children: mapById(node.children, id, fn) };
    }
    return node;
  });
}

export function updateProps(
  blocks: BlockNode[],
  id: string,
  patch: Record<string, unknown>
): BlockNode[] {
  return mapById(blocks, id, (node) => ({ ...node, props: { ...node.props, ...patch } }));
}

export function updateResponsive(
  blocks: BlockNode[],
  id: string,
  device: string,
  patch: Record<string, unknown>,
  removeKeys: string[] = []
): BlockNode[] {
  return mapById(blocks, id, (node) => {
    const current = (node.props.responsive as Record<string, Record<string, unknown>>) ?? {};
    const nextDevice: Record<string, unknown> = { ...(current[device] ?? {}), ...patch };
    for (const key of removeKeys) delete nextDevice[key];
    const responsive: Record<string, Record<string, unknown>> = { ...current };
    if (Object.keys(nextDevice).length === 0) delete responsive[device];
    else responsive[device] = nextDevice;
    const props = { ...node.props };
    if (Object.keys(responsive).length === 0) delete props.responsive;
    else props.responsive = responsive;
    return { ...node, props };
  });
}

/** P30-RM: bounded per-device free-position patch (one immutable tree update = one undo entry). */
export function updatePosition(
  blocks: BlockNode[],
  id: string,
  device: string,
  patch: Record<string, unknown>,
  removeKeys: string[] = []
): BlockNode[] {
  return mapById(blocks, id, (node) => {
    const current = (node.props.position as Record<string, Record<string, unknown>>) ?? {};
    const nextDevice: Record<string, unknown> = { ...(current[device] ?? {}), ...patch };
    for (const key of removeKeys) delete nextDevice[key];
    const position: Record<string, Record<string, unknown>> = { ...current };
    if (Object.keys(nextDevice).length === 0) delete position[device];
    else position[device] = nextDevice;
    const props = { ...node.props };
    if (Object.keys(position).length === 0) delete props.position;
    else props.position = position;
    return { ...node, props };
  });
}

export function removeNode(
  blocks: BlockNode[],
  id: string
): { tree: BlockNode[]; removed: BlockNode | null } {
  let removed: BlockNode | null = null;
  const walk = (list: BlockNode[]): BlockNode[] =>
    mapList(list, (node) => {
      if (node.id === id) {
        removed = node;
        return null;
      }
      if (node.children?.length) return { ...node, children: walk(node.children) };
      return node;
    });
  const tree = walk(blocks);
  return { tree, removed };
}

/** 目标父级是否存在、是否可容纳子节点。 */
export function canHostChildren(blocks: BlockNode[], parentId: string | null, containers: Set<string>): boolean {
  if (parentId === null) return true;
  const found = findNode(blocks, parentId);
  if (!found) return false;
  return containers.has(found.node.type);
}

export interface PlaceResult {
  ok: boolean;
  tree: BlockNode[];
  reason?: string;
}

/**
 * 把 node 插入到 target 位置。
 * 深度检查：目标父级层号 d，插入后新节点层号 d+1，其子树占 levelsOf(node)，
 * 要求 d + levelsOf(node) ≤ MAX_DEPTH。
 */
export function insertNode(
  blocks: BlockNode[],
  node: BlockNode,
  target: InsertTarget,
  containers: Set<string>
): PlaceResult {
  if (target.parentId !== null && !canHostChildren(blocks, target.parentId, containers)) {
    return { ok: false, tree: blocks, reason: "该区块不能容纳子组件" };
  }
  const parentDepth = target.parentId === null ? 0 : depthOf(blocks, target.parentId) ?? 0;
  const needed = parentDepth + levelsOf(node);
  if (needed > MAX_DEPTH) {
    return {
      ok: false,
      tree: blocks,
      reason: `最多嵌套 ${MAX_DEPTH} 层，当前插入会达到第 ${needed} 层`,
    };
  }

  if (target.parentId === null) {
    const tree = [...blocks];
    tree.splice(Math.min(target.index, tree.length), 0, node);
    return { ok: true, tree };
  }

  const tree = mapById(blocks, target.parentId, (parent) => {
    const children = [...(parent.children ?? [])];
    children.splice(Math.min(target.index, children.length), 0, node);
    return { ...parent, children };
  });
  return { ok: true, tree };
}

function containsId(node: BlockNode, id: string): boolean {
  if (node.id === id) return true;
  return (node.children ?? []).some((child) => containsId(child, id));
}

/** 把已有节点搬到新位置（同一棵树内），含环检测。 */
export function moveNode(
  blocks: BlockNode[],
  id: string,
  target: InsertTarget,
  containers: Set<string>
): PlaceResult {
  const found = findNode(blocks, id);
  if (!found) return { ok: false, tree: blocks, reason: "找不到该组件" };
  if (target.parentId === id) return { ok: false, tree: blocks, reason: "不能拖到自己里面" };
  if (target.parentId && findNode(blocks, target.parentId)) {
    const parent = findNode(blocks, target.parentId)!.node;
    if (containsId(found.node, target.parentId) || found.node.id === parent.id) {
      return { ok: false, tree: blocks, reason: "不能把组件拖进它自己的子级" };
    }
  }

  // 同父级内移动时，移除后索引会左移一位
  let index = target.index;
  if (found.parentId === target.parentId && found.index < target.index) index -= 1;

  const { tree: without } = removeNode(blocks, id);
  const placed = insertNode(without, found.node, { ...target, index }, containers);
  return placed;
}

export function duplicateNode(
  blocks: BlockNode[],
  id: string,
  containers: Set<string>
): PlaceResult {
  const found = findNode(blocks, id);
  if (!found) return { ok: false, tree: blocks, reason: "找不到该组件" };
  const copy = reid(found.node);
  return insertNode(blocks, copy, { parentId: found.parentId, index: found.index + 1 }, containers);
}

/** 确保每个节点都有 id（服务端历史数据可能没有）。 */
export function ensureIds(blocks: BlockNode[]): BlockNode[] {
  return blocks.map((node) => ({
    ...node,
    id: node.id && node.id.length <= 64 ? node.id : uid(),
    props: node.props ?? {},
    ...(node.children ? { children: ensureIds(node.children) } : {}),
  }));
}

/** 收集引用，用于发布前检查与素材使用统计。 */
export function collectRefs(blocks: BlockNode[]): {
  productIds: string[];
  fileIds: string[];
  boundBlocks: number;
} {
  const productIds = new Set<string>();
  const fileIds = new Set<string>();
  let boundBlocks = 0;
  for (const { node } of flatten(blocks)) {
    const props = node.props ?? {};
    let bound = false;
    for (const [key, value] of Object.entries(props)) {
      if (key === "productId" && typeof value === "string" && value) {
        productIds.add(value);
        bound = true;
      } else if (key === "productIds" && Array.isArray(value)) {
        value.forEach((v) => typeof v === "string" && productIds.add(v));
        bound = value.length > 0;
      } else if ((key === "fileId" || key === "imageFileId" || key === "brandFileId") && typeof value === "string" && value) {
        fileIds.add(value);
      } else if (key === "fileIds" && Array.isArray(value)) {
        value.forEach((v) => typeof v === "string" && fileIds.add(v));
      }
    }
    if (bound) boundBlocks += 1;
  }
  return { productIds: [...productIds], fileIds: [...fileIds], boundBlocks };
}

/* ------------------------------ 编组 / 批量 ------------------------------ */

/**
 * 把同一父级下的若干区块包进一个容器区块（PRD 5.1.8 Group）。
 * 不新增区块类型：容器就是 registry 里已有的 container。
 */
export function groupNodes(
  blocks: BlockNode[],
  ids: string[],
  containerType = "container"
): { ok: true; tree: BlockNode[]; groupId: string } | { ok: false; reason: string } {
  const unique = Array.from(new Set(ids.filter(Boolean)));
  if (unique.length < 2) return { ok: false, reason: "至少选中 2 个区块才能编组" };
  const flat = flatten(blocks);
  const hits = unique.map((id) => flat.find((f) => f.id === id));
  if (hits.some((h) => !h)) return { ok: false, reason: "选区里有区块已经不存在，请重新选择" };
  const first = hits[0]!;
  const parentKey = first.parentId ?? "root";
  if (hits.some((h) => (h!.parentId ?? "root") !== parentKey)) {
    return { ok: false, reason: "只能对同一父级下的区块编组：请先在图层里把它们的层级对齐" };
  }
  const deepest = Math.max(...unique.map((id) => levelsOf(findNode(blocks, id)!.node)));
  const parentDepth = first.parentId ? (findNode(blocks, first.parentId)?.depth ?? 0) : 0;
  if (parentDepth + 1 + deepest > MAX_DEPTH) {
    return { ok: false, reason: `编组后会变成第 ${parentDepth + 1 + deepest} 层，超过 ${MAX_DEPTH} 层上限` };
  }

  const groupId = uid("grp");
  const wrap = (list: BlockNode[]): BlockNode[] => {
    const inThisList = list.some((n) => n.id !== undefined && unique.includes(n.id));
    let next = list;
    if (list.some((n) => n.children?.length)) {
      next = list.map((n) => {
        if (!n.children?.length) return n;
        const children = wrap(n.children);
        return children === n.children ? n : { ...n, children };
      });
    }
    if (!inThisList) return next;
    const picked = next.filter((n) => n.id !== undefined && unique.includes(n.id));
    const kept = next.filter((n) => !(n.id !== undefined && unique.includes(n.id)));
    const firstIdx = next.findIndex((n) => n.id !== undefined && unique.includes(n.id));
    const insertAt = next.slice(0, firstIdx).filter((n) => !(n.id !== undefined && unique.includes(n.id))).length;
    const defaults = SCHEMA_BY_TYPE.get(containerType)?.defaults ?? {};
    const group: BlockNode = {
      id: groupId,
      type: containerType,
      v: BLOCK_SCHEMA_VERSION,
      // 只用 registry 声明的默认值，不手写属性（避免造出 schema 不认识的字段）
      props: JSON.parse(JSON.stringify(defaults)) as BlockNode["props"],
      children: picked,
    };
    kept.splice(insertAt, 0, group);
    return kept;
  };

  const tree = wrap(blocks);
  return { ok: true, tree, groupId };
}

/** 解组：把容器里的子区块提到容器原位置（容器必须为空才会被移除）。 */
export function ungroupNode(
  blocks: BlockNode[],
  id: string
): { ok: true; tree: BlockNode[]; released: number } | { ok: false; reason: string } {
  const hit = findNode(blocks, id);
  if (!hit) return { ok: false, reason: "该区块不存在" };
  const children = hit.node.children ?? [];

  const walk = (list: BlockNode[]): BlockNode[] => {
    const out: BlockNode[] = [];
    for (const node of list) {
      if (node.id === id) {
        out.push(...children);
        continue;
      }
      if (node.children?.length) out.push({ ...node, children: walk(node.children) });
      else out.push(node);
    }
    return out;
  };

  return { ok: true, tree: walk(blocks), released: children.length };
}

/** 批量改属性（一次历史记录）：只对真正存在的区块生效。 */
export function updatePropsMany(
  blocks: BlockNode[],
  ids: string[],
  patch: Record<string, unknown>
): BlockNode[] {
  const set = new Set(ids);
  const walk = (list: BlockNode[]): BlockNode[] =>
    list.map((node) => {
      const next = set.has(node.id ?? "")
        ? { ...node, props: { ...node.props, ...patch } }
        : node;
      return next.children?.length ? { ...next, children: walk(next.children) } : next;
    });
  return walk(blocks);
}

/** 批量删除，保留一次历史记录；父节点被删时子节点一起消失。 */
export function removeMany(blocks: BlockNode[], ids: string[]): { tree: BlockNode[]; removed: number } {
  const set = new Set(ids);
  let removed = 0;
  const walk = (list: BlockNode[]): BlockNode[] =>
    list
      .filter((node) => {
        if (set.has(node.id ?? "")) {
          removed += countSubtree(node);
          return false;
        }
        return true;
      })
      .map((node) => (node.children?.length ? { ...node, children: walk(node.children) } : node));
  const tree = walk(blocks);
  return { tree, removed };
}

function countSubtree(node: BlockNode): number {
  return 1 + (node.children ?? []).reduce((sum, child) => sum + countSubtree(child), 0);
}

/**
 * Phase30 30.4: 连续范围选择。
 * 基于当前页 flatten(page.blocks) 的可见先序区间：隐藏区块及其整棵子树不参与选择。
 * 锚点不存在（切页/删除/撤销后）时回落为只选目标点。
 */
export function rangeSelectionIds(
  blocks: BlockNode[],
  anchorId: string | null | undefined,
  targetId: string,
): string[] {
  const flat = flatten(blocks);
  const parentOf = new Map(flat.map((f) => [f.id, f.parentId]));
  const isHiddenBranch = (f: (typeof flat)[number]): boolean => {
    if (f.node.props?.visible === false) return true;
    let cursor = f.parentId;
    while (cursor) {
      const parent = flat.find((candidate) => candidate.id === cursor);
      if (!parent) return false;
      if (parent.node.props?.visible === false) return true;
      cursor = parentOf.get(cursor) ?? null;
    }
    return false;
  };
  const visible = flat.filter((f) => !isHiddenBranch(f));
  const indexOf = (id: string) => visible.findIndex((f) => f.id === id);
  const targetIndex = indexOf(targetId);
  if (targetIndex < 0) return [];
  const anchorIndex = anchorId ? indexOf(anchorId) : -1;
  if (anchorIndex < 0) return [targetId];
  const [from, to] = anchorIndex <= targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
  return visible.slice(from, to + 1).map((f) => f.id);
}
