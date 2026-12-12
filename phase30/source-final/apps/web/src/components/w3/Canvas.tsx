"use client";

import * as React from "react";
import { GripVertical, Lock, Plus } from "lucide-react";

import { CONTAINER_TYPES } from "@/lib/w3/registry";
import { BlockView, SiteRenderer, positionSnapshot, themeStyle, type RenderContext } from "@/lib/w3/render";
import type { EditorSession } from "@/lib/w3/session";
import type { BlockNode, InsertTarget } from "@/lib/w3/types";
import { DEVICE_WIDTH } from "@/lib/w3/types";
import { displayOf } from "@/lib/w3/display";
import { inlineTextField } from "@/lib/w3/inline";
import type { ProductSource } from "@/lib/w3/useProducts";
import { cn } from "@/lib/utils";

export type DragPayload =
  | { kind: "new"; type: string }
  | { kind: "preset"; presetId: string }
  | { kind: "move"; id: string }
  | null;

/**
 * 拖拽用自定义 MIME 承载载荷。
 * 不把状态当作唯一真相：浏览器在整个拖拽过程中会持有 dataTransfer，
 * 组件重新挂载、或从外部（例如另一个窗口）拖入时，仍然能正确落位。
 */
export const BLOCK_MIME = "application/x-gcos-block";
export const MOVE_MIME = "application/x-gcos-move";
export const PRESET_MIME = "application/x-gcos-preset";

/** P30-RM: only renderer-supported width tokens are exposed to the resize handle. */
const WIDTH_STEPS = ["60%", "70%", "80%", "90%", "100%"] as const;
const SNAP_CANVAS_PX = 8;
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function payloadKinds(dt: DataTransfer | null): "new" | "move" | "preset" | null {
  if (!dt) return null;
  const types = Array.from(dt.types ?? []);
  if (types.includes(BLOCK_MIME)) return "new";
  if (types.includes(PRESET_MIME)) return "preset";
  if (types.includes(MOVE_MIME)) return "move";
  return null;
}

function payloadFromData(dt: DataTransfer | null): DragPayload {
  if (!dt) return null;
  const types = Array.from(dt.types ?? []);
  if (types.includes(BLOCK_MIME)) return { kind: "new", type: dt.getData(BLOCK_MIME) };
  if (types.includes(PRESET_MIME)) return { kind: "preset", presetId: dt.getData(PRESET_MIME) };
  if (types.includes(MOVE_MIME)) return { kind: "move", id: dt.getData(MOVE_MIME) };
  return null;
}

interface CanvasProps {
  session: EditorSession;
  products: ProductSource;
  drag: DragPayload;
  setDrag: (payload: DragPayload) => void;
  imageUrl: (fileId: string) => string | null;
}

export function Canvas({ session, products, drag, setDrag, imageUrl }: CanvasProps) {
  const { state, actions } = session;
  const [active, setActive] = React.useState<InsertTarget | null>(null);
  /** 拖拽时的对齐参考线：真实量出来的容器内容区左右边缘与居中轴 */
  const [guides, setGuides] = React.useState<{ scope: string; left: number; right: number; center: number; width: number } | null>(null);
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLDivElement>(null);
  const activeRef = React.useRef<InsertTarget | null>(null);
  const rafRef = React.useRef(0);
  const fittedFor = React.useRef<string>("");

  /** 适应画布：按可视宽度自动缩放，避免桌面端 1240px 画布被左右裁切 */
  const fit = React.useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const available = el.clientWidth - 48;
    const raw = available / DEVICE_WIDTH[state.device];
    const target = Math.min(1, Math.max(0.5, Math.round(raw * 100) / 100));
    fittedFor.current = state.device;
    actions.setZoom(target);
  }, [actions, state.device]);

  React.useEffect(() => {
    if (fittedFor.current === state.device) return;
    fit();
  }, [fit, state.device]);

  React.useEffect(() => {
    const onFit = () => fit();
    window.addEventListener("w3:fit", onFit);
    return () => window.removeEventListener("w3:fit", onFit);
  }, [fit]);
  const page = state.pages.find((p) => p.id === state.activePageId);
  const blocks = page?.blocks ?? [];

  const findBlock = React.useCallback(
    (id: string): BlockNode | null => {
      const walk = (list: BlockNode[]): BlockNode | null => {
        for (const n of list) {
          if (n.id === id) return n;
          const hit = n.children ? walk(n.children) : null;
          if (hit) return hit;
        }
        return null;
      };
      return walk(blocks);
    },
    [blocks]
  );

  /**
   * 量出这次落点所在的**真实容器内容区**。
   *  - 页面级：画布左右边缘
   *  - 容器内：优先用第一个子区块的左右边缘（那就是内边距之内的内容区，不用猜 padding）
   *  - 空容器：退回容器盒子再按 computedStyle 扣掉 padding
   * 全部用 getBoundingClientRect 实测，再除以画布缩放，得到画布坐标系里的像素。
   */
  const measureGuides = React.useCallback(
    (target: InsertTarget | null) => {
      const root = canvasRef.current;
      if (!root || !target) {
        setGuides(null);
        return;
      }
      const zoom = state.zoom || 1;
      const rootRect = root.getBoundingClientRect();
      const toLocal = (px: number) => (px - rootRect.left) / zoom;

      let left = 0;
      let right = rootRect.width / zoom;
      let scope = "页面";

      if (target.parentId) {
        const host = root.querySelector<HTMLElement>(`[data-block-id="${target.parentId}"]`);
        const node = findBlock(target.parentId);
        const name = node ? displayOf(node.type).name : "容器";
        scope = node?.type === "section" ? "区块内容区" : `${name} 内容区`;
        if (host) {
          const child = host.querySelector<HTMLElement>("[data-w3-block]");
          if (!child) scope = `${name} 边界（暂无子项）`;
          if (child) {
            const r = child.getBoundingClientRect();
            left = toLocal(r.left);
            right = toLocal(r.right);
          } else {
            const r = host.getBoundingClientRect();
            const cs = window.getComputedStyle(host);
            left = toLocal(r.left) + (parseFloat(cs.paddingLeft) || 0);
            right = toLocal(r.right) - (parseFloat(cs.paddingRight) || 0);
          }
        }
      }

      if (!Number.isFinite(left) || !Number.isFinite(right) || right - left < 8) {
        setGuides(null);
        return;
      }
      setGuides({ scope, left, right, center: (left + right) / 2, width: right - left });
    },
    [findBlock, state.zoom]
  );

  /** 同一帧内只量一次；量在 rAF 里做，等落点指示线把布局撑开之后再取尺寸 */
  const scheduleMeasure = React.useCallback(
    (target: InsertTarget | null) => {
      activeRef.current = target;
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = window.requestAnimationFrame(() => measureGuides(target));
    },
    [measureGuides]
  );

  React.useEffect(() => {
    if (!drag) {
      setGuides(null);
      activeRef.current = null;
    }
  }, [drag]);

  React.useEffect(() => () => window.cancelAnimationFrame(rafRef.current), []);

  React.useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => {
      if (activeRef.current) measureGuides(activeRef.current);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [measureGuides]);

  const ctx: RenderContext = {
    mode: "edit",
    device: state.device,
    theme: state.theme,
    products: products.byId,
    productSource: products.status,
    imageUrl,
    interactiveLinks: false,
  };

  const handleDrop = (target: InsertTarget, payload: DragPayload) => {
    if (!payload) return;
    if (payload.kind === "new") actions.insertBlock(payload.type, target);
    else if (payload.kind === "preset") actions.insertPreset(payload.presetId, target);
    else actions.moveBlock(payload.id, target);
    setDrag(null);
    setActive(null);
    activeRef.current = null;
    setGuides(null);
  };

  const dropZoneProps = (target: InsertTarget): React.DOMAttributes<HTMLDivElement> => ({
    onDragOver: (e: React.DragEvent) => {
      const kind = drag ? drag.kind : payloadKinds(e.dataTransfer);
      if (!kind) return;
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = kind === "move" ? "move" : "copy";
      setActive(target);
      scheduleMeasure(target);
    },
    onDragLeave: () => setActive((prev) => (prev && prev.parentId === target.parentId && prev.index === target.index ? null : prev)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      handleDrop(target, drag ?? payloadFromData(e.dataTransfer));
    },
  });

  const renderBlock = (node: BlockNode, parentId: string | null, index: number): React.ReactNode => (
    <EditableBlock
      key={node.id ?? `${parentId ?? "root"}-${index}`}
      node={node}
      parentId={parentId}
      index={index}
      session={session}
      ctx={ctx}
      drag={drag}
      setDrag={setDrag}
      dropZoneProps={dropZoneProps}
      active={active}
      imageUrl={imageUrl}
      products={products}
    />
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[#f6f7fb]">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto px-6 py-8">
        <div className="mx-auto transition-[width] duration-200" style={{ width: DEVICE_WIDTH[state.device] * state.zoom }}>
          <div
            className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_18px_50px_-24px_rgba(15,23,42,0.28)]"
            style={{ transform: `scale(${state.zoom})`, transformOrigin: "top center", width: DEVICE_WIDTH[state.device] }}
          >
            <div onClick={() => actions.select([])}>
              {/* 画布必须承载同一份主题变量，否则 var(--w3-*) 无法解析，
                  会出现「预览有颜色、画布没颜色」的不一致 */}
              <div
                ref={canvasRef}
                data-w3-canvas="1"
                data-w3-guide-state={guides ? "active" : "idle"}
                data-w3-guide-scope={guides?.scope ?? ""}
                style={themeStyle(state.theme)}
              >
                {blocks.length === 0 ? (
                  <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 px-8 text-center">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-600">
                      <Plus className="h-5 w-5" />
                    </div>
                    <div className="text-[14px] font-medium text-ink">从左侧组件库拖入第一个区块</div>
                    <div className="max-w-sm text-[12px] leading-6 text-slate-500">
                      也可以先在「模板」面板套用一个模板，再逐块调整文字与图片。
                      当前页面还没有任何区块，所以公开访问时会显示为空页面。
                    </div>
                  </div>
                ) : (
                  blocks.map((node, index) => renderBlock(node, null, index))
                )}
                <DropLine
                  target={{ parentId: null, index: blocks.length }}
                  active={active}
                  dropZoneProps={dropZoneProps}
                  alwaysVisible={Boolean(drag)}
                  label="放到页面末尾"
                />
              </div>

              {/* 对齐参考线：覆盖层不参与布局，也不拦截拖放事件 */}
              {guides ? <AlignGuideOverlay guides={guides} /> : null}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ 对齐参考线 ------------------------------ */

function AlignGuideOverlay({
  guides,
}: {
  guides: { scope: string; left: number; right: number; center: number; width: number };
}) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-40"
      data-align-guide="1"
      data-guide-scope={guides.scope}
      data-guide-left={Math.round(guides.left)}
      data-guide-right={Math.round(guides.right)}
      data-guide-width={Math.round(guides.width)}
    >
      {/* 容器内才铺底色带：页面级铺满整幅画布会让人误以为是配色 */}
      {guides.scope !== "页面" ? (
        <div
          className="absolute inset-y-0 bg-brand-500/[0.05]"
          style={{ left: guides.left, width: Math.max(0, guides.right - guides.left) }}
        />
      ) : null}
      <div className="absolute inset-y-0 w-[2px] bg-brand-500/70" style={{ left: guides.left }} />
      <div className="absolute inset-y-0 w-[2px] bg-brand-500/70" style={{ left: Math.max(0, guides.right - 2) }} />
      <div
        data-guide-center="1"
        className="absolute inset-y-0 border-l-2 border-dashed border-brand-600/80"
        style={{ left: guides.center }}
      />
      <div
        className="absolute top-1 -translate-x-full rounded bg-brand-600/95 px-1 py-0.5 text-[10px] text-white"
        style={{ left: guides.left - 4 }}
      >
        左 {Math.round(guides.left)}
      </div>
      <div
        className="absolute top-1 rounded bg-brand-600/95 px-1.5 py-0.5 text-[10px] font-medium text-white"
        style={{ left: guides.center + 6 }}
      >
        居中轴 · {guides.scope}宽 {Math.round(guides.width)}px
      </div>
      <div className="absolute bottom-1 left-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] text-white">
        左 {Math.round(guides.left)} · 右 {Math.round(guides.right)} · 参考线来自实测布局
      </div>
    </div>
  );
}

/* ------------------------------ 拖放指示线 ------------------------------ */

function DropLine({
  target,
  active,
  dropZoneProps,
  alwaysVisible,
  label,
}: {
  target: InsertTarget;
  active: InsertTarget | null;
  dropZoneProps: (t: InsertTarget) => React.DOMAttributes<HTMLDivElement>;
  alwaysVisible?: boolean;
  label?: string;
}) {
  const isActive = active && active.parentId === target.parentId && active.index === target.index;
  return (
    <div
      {...dropZoneProps(target)}
      data-drop-line="1"
      data-target-parent={target.parentId ?? "root"}
      data-target-index={target.index}
      className={cn(
        "relative z-20 flex items-center justify-center transition-all",
        isActive ? "h-8" : alwaysVisible ? "h-6" : "h-0"
      )}
    >
      <div
        className={cn(
          "w-full rounded-full transition-all",
          isActive ? "h-[3px] bg-brand-500" : "h-0 bg-transparent"
        )}
      />
      {isActive ? (
        <span className="absolute -top-1 left-2 rounded bg-brand-600 px-1.5 py-0.5 text-[10px] font-medium text-white">
          {label ?? "放到这里"}
        </span>
      ) : null}
    </div>
  );
}

/* ------------------------------ 可编辑区块 ------------------------------ */

function EditableBlock({
  node,
  parentId,
  index,
  session,
  ctx,
  drag,
  setDrag,
  dropZoneProps,
  active,
  imageUrl,
  products,
}: {
  node: BlockNode;
  parentId: string | null;
  index: number;
  session: EditorSession;
  ctx: RenderContext;
  drag: DragPayload;
  setDrag: (p: DragPayload) => void;
  dropZoneProps: (t: InsertTarget) => React.DOMAttributes<HTMLDivElement>;
  active: InsertTarget | null;
  imageUrl: (fileId: string) => string | null;
  products: ProductSource;
}) {
  const { state, actions } = session;
  const id = node.id ?? "";
  const selected = state.selection.includes(id);
  const hovered = state.hover === id;
  const display = displayOf(node.type);
  const isContainer = CONTAINER_TYPES.has(node.type);
  const childCount = node.children?.length ?? 0;
  const locked = state.locked.includes(id);
  const hidden = node.props?.visible === false;
  const inlineField = inlineTextField(node.type);
  const [editing, setEditing] = React.useState<{ key: string; label: string; multiline: boolean; value: string } | null>(null);

  /* P30-RM: free positioning + bounded width scaling. Pointer drags are previewed
     locally and committed ONCE on pointerup, so undo/redo sees one real edit. */
  const position = positionSnapshot(node, state.device);
  const responsive = (node.props.responsive as Record<string, Record<string, unknown>> | undefined) ?? {};
  const rawWidth = String(responsive[state.device]?.width ?? "100%");
  const widthToken = (WIDTH_STEPS as readonly string[]).includes(rawWidth) ? rawWidth : "100%";
  const [pose, setPose] = React.useState<{ x: number; y: number } | null>(null);
  const poseRef = React.useRef<{ x: number; y: number } | null>(null);
  const moveRef = React.useRef<{ x0: number; y0: number; bx: number; by: number } | null>(null);
  const [widthPreview, setWidthPreview] = React.useState<string | null>(null);
  const widthPreviewRef = React.useRef<string | null>(null);
  const resizeRef = React.useRef<{ x0: number; base: number } | null>(null);

  const startMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (locked) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer events */ }
    moveRef.current = { x0: e.clientX, y0: e.clientY, bx: position.x, by: position.y };
    const initial = { x: position.x, y: position.y };
    poseRef.current = initial;
    setPose(initial);
  };

  const continueMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = moveRef.current;
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    const zoom = state.zoom || 1;
    const dx = Math.round((e.clientX - drag.x0) / zoom / SNAP_CANVAS_PX) * SNAP_CANVAS_PX;
    const dy = Math.round((e.clientY - drag.y0) / zoom / SNAP_CANVAS_PX) * SNAP_CANVAS_PX;
    const next = {
      x: Math.round(clamp(drag.bx + (dx / DEVICE_WIDTH[state.device]) * 100, -100, 100) * 10) / 10,
      y: Math.round(clamp(drag.by + dy, -100, 100)),
    };
    poseRef.current = next;
    setPose(next);
  };

  const finishMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!moveRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const final = poseRef.current ?? { x: position.x, y: position.y };
    moveRef.current = null;
    poseRef.current = null;
    setPose(null);
    actions.setPosition(id, state.device, { enabled: true, x: final.x, y: final.y });
  };

  const cancelMove = () => {
    moveRef.current = null;
    poseRef.current = null;
    setPose(null);
  };

  const startResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (locked) return;
    e.preventDefault();
    e.stopPropagation();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* synthetic pointer events */ }
    resizeRef.current = { x0: e.clientX, base: parseInt(widthToken, 10) || 100 };
    widthPreviewRef.current = widthToken;
    setWidthPreview(widthToken);
  };

  const continueResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    const drag = resizeRef.current;
    if (!drag) return;
    e.preventDefault();
    e.stopPropagation();
    const deltaPercent = ((e.clientX - drag.x0) / (DEVICE_WIDTH[state.device] * (state.zoom || 1))) * 100;
    const raw = drag.base + deltaPercent;
    let nearest: (typeof WIDTH_STEPS)[number] = WIDTH_STEPS[0];
    let best = Infinity;
    for (const token of WIDTH_STEPS) {
      const distance = Math.abs(parseInt(token, 10) - raw);
      if (distance < best) { best = distance; nearest = token; }
    }
    widthPreviewRef.current = nearest;
    setWidthPreview(nearest);
  };

  const finishResize = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!resizeRef.current) return;
    e.preventDefault();
    e.stopPropagation();
    const final = widthPreviewRef.current ?? widthToken;
    resizeRef.current = null;
    widthPreviewRef.current = null;
    setWidthPreview(null);
    if (final !== widthToken) actions.setResponsive(id, state.device, { width: final });
  };

  const cancelResize = () => {
    resizeRef.current = null;
    widthPreviewRef.current = null;
    setWidthPreview(null);
  };

  const previewStyle: React.CSSProperties | undefined =
    pose || widthPreview
      ? {
          ...(pose
            ? {
                marginLeft: `${((pose.x - position.x) / 100) * DEVICE_WIDTH[state.device]}px`,
                marginTop: `${pose.y - position.y}px`,
              }
            : {}),
          ...(widthPreview ? { maxWidth: widthPreview } : {}),
        }
      : undefined;

  const commitInline = () => {
    if (!editing) return;
    actions.setProp(id, editing.key, editing.value);
    setEditing(null);
  };

  const childCtx: RenderContext = {
    ...ctx,
    products: products.byId,
    wrapChild: (child, childIndex) => (
      <EditableBlock
        key={child.id ?? `c${childIndex}`}
        node={child}
        parentId={id}
        index={childIndex}
        session={session}
        ctx={ctx}
        drag={drag}
        setDrag={setDrag}
        dropZoneProps={dropZoneProps}
        active={active}
        imageUrl={imageUrl}
        products={products}
      />
    ),
  };

  return (
    <div
      className="relative"
      style={previewStyle}
      data-w3-block={id}
      data-block-type={node.type}
      data-w3-selected={selected ? "1" : "0"}
      data-w3-selection-anchor={state.selectionAnchor === id ? "1" : "0"}
      data-w3-position-enabled={position.enabled ? "1" : "0"}
      data-w3-position-x={String(pose?.x ?? position.x)}
      data-w3-position-y={String(pose?.y ?? position.y)}
      data-w3-width-token={widthPreview ?? widthToken}
      onMouseEnter={() => actions.hover(id)}
      onMouseLeave={() => actions.hover(null)}
      draggable={!locked && !pose && !widthPreview}
      onDragStart={(e) => {
        if (locked) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData(MOVE_MIME, id);
        e.dataTransfer.setData("text/plain", id);
        setDrag({ kind: "move", id });
      }}
      onDragEnd={() => setDrag(null)}
    >
      <DropLine target={{ parentId, index }} active={active} dropZoneProps={dropZoneProps} alwaysVisible={Boolean(drag)} />

      <div
        role="button"
        tabIndex={0}
        aria-label={`${display.name}${selected ? "（已选中）" : ""}`}
        aria-pressed={selected}
        onClick={(e) => {
          e.stopPropagation();
          // Phase30 30.4: Shift=连续范围（锚点到目标），Ctrl/Cmd=加减选。
          if (e.shiftKey) actions.select([id], { range: true });
          else if (e.metaKey || e.ctrlKey) actions.select([id], { additive: true });
          else actions.select([id]);
        }}
        onDoubleClick={(e) => {
          if (!inlineField || locked) return;
          e.stopPropagation();
          setEditing({
            key: inlineField.key,
            label: inlineField.label,
            multiline: inlineField.multiline,
            value: String(node.props?.[inlineField.key] ?? ""),
          });
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            actions.select([id]);
          }
        }}
        className={cn(
          "relative cursor-pointer outline-none transition-shadow",
          selected
            ? "ring-2 ring-brand-500 ring-offset-0"
            : hovered
              ? "ring-1 ring-brand-300"
              : "ring-0"
        )}
      >
        {(hovered || selected) && (
          <div className="pointer-events-none absolute -top-[22px] left-0 z-30 flex items-center gap-1">
            <span
              className={cn(
                "flex items-center gap-1 rounded-t px-1.5 py-0.5 text-[10px] font-medium",
                selected ? "bg-brand-600 text-white" : "bg-brand-100 text-brand-700"
              )}
            >
              <GripVertical className="h-2.5 w-2.5" />
              {display.name}
              {isContainer ? ` · ${childCount} 个子项` : ""}
              {locked ? " · 已锁定" : ""}
              {hidden ? " · 已隐藏" : ""}
            </span>
          </div>
        )}

        <BlockView block={node} ctx={childCtx} />

        {locked ? (
          <span className="pointer-events-none absolute right-1 top-1 z-30 flex items-center gap-1 rounded bg-slate-900/80 px-1.5 py-0.5 text-[10px] font-medium text-white">
            <Lock className="h-2.5 w-2.5" /> 已锁定
          </span>
        ) : null}

        {editing ? (
          <div className="absolute inset-x-0 top-0 z-40 rounded-lg border-2 border-brand-500 bg-white p-2 shadow-xl">
            <div className="mb-1 flex items-center justify-between text-[10px] text-slate-500">
              <span>
                就地编辑 · {editing.label}
                <span className="ml-1 text-slate-400">（Enter 保存 / Esc 取消）</span>
              </span>
              <span className="text-slate-400">写入 props.{editing.key}</span>
            </div>
            <textarea
              autoFocus
              data-inline-editor={editing.key}
              value={editing.value}
              onChange={(e) => setEditing({ ...editing, value: e.target.value })}
              onBlur={commitInline}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  setEditing(null);
                } else if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  commitInline();
                }
              }}
              rows={editing.multiline ? 4 : 2}
              className="w-full resize-y rounded border border-slate-200 px-2 py-1.5 text-[13px] leading-5 text-ink outline-none focus:border-brand-400"
            />
          </div>
        ) : null}
      </div>

      {/* 容器：拖拽时出现「放入容器」热区；静态时不占位，保证与预览一致 */}
      {isContainer && drag ? (
        <div
          {...dropZoneProps({ parentId: id, index: childCount })}
          data-drop-zone="container"
          data-drop-zone-parent={id}
          className={cn(
            "mx-3 my-2 flex h-9 items-center justify-center rounded-lg border border-dashed text-[11px] transition-colors",
            active && active.parentId === id
              ? "border-brand-500 bg-brand-50 text-brand-700"
              : "border-slate-300 bg-white/70 text-slate-500"
          )}
        >
          放入「{display.name}」容器
        </div>
      ) : null}

      {selected && !locked ? (
        <>
          <button
            type="button"
            aria-label="自由定位：拖动并按 8px 网格吸附"
            title="自由定位（8px 吸附）"
            data-w3-position-handle={id}
            onPointerDown={startMove}
            onPointerMove={continueMove}
            onPointerUp={finishMove}
            onPointerCancel={cancelMove}
            onClick={(e) => e.stopPropagation()}
            className="absolute -left-2 -top-2 z-50 h-4 w-4 cursor-move rounded-full border-2 border-white bg-brand-600 shadow"
          />
          <button
            type="button"
            aria-label="缩放宽度：拖动按 10% 步进吸附"
            title="缩放宽度（10% 步进）"
            data-w3-resize-handle={id}
            onPointerDown={startResize}
            onPointerMove={continueResize}
            onPointerUp={finishResize}
            onPointerCancel={cancelResize}
            onClick={(e) => e.stopPropagation()}
            className="absolute -bottom-2 -right-2 z-50 h-4 w-4 cursor-nwse-resize rounded-sm border-2 border-white bg-brand-600 shadow"
          />
        </>
      ) : null}
    </div>
  );
}

/* ------------------------------ 画布包装（预览/公开复用） ------------------------------ */

export function DeviceFrame({
  device,
  children,
  className,
}: {
  device: "desktop" | "tablet" | "mobile";
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full", className)} style={{ maxWidth: DEVICE_WIDTH[device] }}>
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        {children}
      </div>
    </div>
  );
}

export { SiteRenderer };
