"use client";

import * as React from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Group,
  ImagePlus,
  Link2,
  Lock,
  Unlock,
  Ungroup,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";

import { SCHEMA_BY_TYPE, type BlockFieldSchema, RESPONSIVE_BREAKPOINTS } from "@/lib/w3/registry";
import { displayOf } from "@/lib/w3/display";
import type { EditorSession } from "@/lib/w3/session";
import type { BlockNode, Device } from "@/lib/w3/types";
import { DEVICE_LABEL } from "@/lib/w3/types";
import { flatten } from "@/lib/w3/tree";
import { checkField } from "@/lib/w3/validate";
import type { ProductSource } from "@/lib/w3/useProducts";
import { cn } from "@/lib/utils";

/* ------------------------------ 基础控件 ------------------------------ */

function EInput(props: React.InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props;
  return (
    <input
      {...rest}
      className={cn(
        "h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-[12px] text-ink outline-none transition-colors placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100",
        className
      )}
    />
  );
}

function ETextarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const { className, ...rest } = props;
  return (
    <textarea
      {...rest}
      className={cn(
        "w-full rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[12px] leading-5 text-ink outline-none transition-colors placeholder:text-slate-400 focus:border-brand-400 focus:ring-2 focus:ring-brand-100",
        className
      )}
    />
  );
}

function ESelect({
  value,
  options,
  onChange,
  disabled,
}: {
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[12px] text-ink outline-none focus:border-brand-400 focus:ring-2 focus:ring-brand-100 disabled:opacity-50"
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

const ALIGN_OPTIONS = [
  { value: "left", label: "左对齐" },
  { value: "center", label: "居中" },
  { value: "right", label: "右对齐" },
];

const FALLBACK_OPTIONS: Record<string, Array<{ value: string; label: string }>> = {
  layout: [
    { value: "grid", label: "网格" },
    { value: "list", label: "列表" },
    { value: "stack", label: "堆叠" },
    { value: "split", label: "分栏" },
    { value: "centered", label: "居中" },
    { value: "simple", label: "简洁" },
    { value: "left", label: "左对齐" },
  ],
  style: [
    { value: "solid", label: "实心" },
    { value: "outline", label: "描边" },
    { value: "ghost", label: "文字" },
    { value: "info", label: "信息" },
    { value: "warn", label: "提醒" },
    { value: "dashed", label: "虚线" },
    { value: "dotted", label: "点线" },
    { value: "icons", label: "图标" },
    { value: "text", label: "文字" },
  ],
  spacing: ["8px", "16px", "24px", "32px", "48px", "64px"].map((v) => ({ value: v, label: v })),
  padding: ["0px", "8px", "16px", "24px", "32px"].map((v) => ({ value: v, label: v })),
  width: [
    { value: "100%", label: "100%" },
    { value: "90%", label: "90%" },
    { value: "80%", label: "80%" },
    { value: "70%", label: "70%" },
    { value: "60%", label: "60%" },
  ],
  columns: ["1", "2", "3", "4"].map((v) => ({ value: v, label: `${v} 列` })),
  count: ["2", "3", "4", "6", "8"].map((v) => ({ value: v, label: `${v} 个` })),
  align: ALIGN_OPTIONS,
  font: [
    { value: "sans", label: "无衬线" },
    { value: "serif", label: "衬线" },
    { value: "mono", label: "等宽" },
    { value: "rounded", label: "圆体" },
  ],
};

function optionsFor(field: BlockFieldSchema, key: string) {
  return field.options ?? FALLBACK_OPTIONS[key] ?? ALIGN_OPTIONS;
}

/* ------------------------------ 属性面板 ------------------------------ */

export function Inspector({
  session,
  products,
  onRequestMedia,
}: {
  session: EditorSession;
  products: ProductSource;
  onRequestMedia: (blockId: string, key: string, multiple: boolean) => void;
}) {
  const { state, actions } = session;
  const page = state.pages.find((p) => p.id === state.activePageId);
  const blocks = page?.blocks ?? [];
  const flat = React.useMemo(() => flatten(blocks), [blocks]);

  const selectedIds = state.selection.filter(Boolean);
  const selected = selectedIds.length === 1 ? flat.find((f) => f.id === selectedIds[0]) : undefined;

  if (!page) return <div className="p-6 text-[12px] text-slate-500">未选择页面</div>;

  if (selectedIds.length > 1) {
    const picked = selectedIds
      .map((id) => flat.find((f) => f.id === id))
      .filter((f): f is (typeof flat)[number] => Boolean(f));
    const parents = new Set(picked.map((f) => f.parentId ?? "root"));
    const sameParent = parents.size === 1;
    const alignable = picked.filter((f) => {
      const schema = SCHEMA_BY_TYPE.get(f.node.type);
      return Boolean(schema?.fields.some((field) => field.key === "align"));
    }).length;

    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-surface-line px-4 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
              <Group className="h-3.5 w-3.5" />
            </span>
            <div>
              <div className="text-[13px] font-semibold text-ink">已选中 {selectedIds.length} 个组件</div>
              <div className="text-[10px] text-slate-400">
                {sameParent ? "同一父级 · 可编组" : `${parents.size} 个不同父级 · 不能直接编组`}
              </div>
            </div>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
          <section>
            <SectionTitle>统一对齐</SectionTitle>
            <div className="grid grid-cols-3 gap-1.5">
              {[
                { v: "left" as const, label: "左对齐", icon: AlignLeft },
                { v: "center" as const, label: "居中", icon: AlignCenter },
                { v: "right" as const, label: "右对齐", icon: AlignRight },
              ].map((item) => {
                const AIcon = item.icon;
                return (
                  <button
                    key={item.v}
                    type="button"
                    data-align={item.v}
                    disabled={alignable === 0}
                    onClick={() => actions.alignSelection(item.v)}
                    className="flex flex-col items-center gap-1 rounded-lg border border-surface-line py-2 text-[10px] text-slate-600 hover:border-brand-300 hover:bg-brand-50/50 disabled:opacity-40"
                  >
                    <AIcon className="h-3.5 w-3.5" />
                    {item.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[10px] leading-4 text-slate-400">
              {alignable > 0
                ? `${alignable} 个组件支持 align 字段；其余会被跳过，不会强塞 schema 里没有的属性。`
                : "选中的组件都没有 align 字段，无法统一对齐。"}
            </p>
          </section>

          <section>
            <SectionTitle>结构</SectionTitle>
            <div className="space-y-1.5">
              <button
                type="button"
                data-action="group"
                disabled={!sameParent || picked.length < 2}
                onClick={() => actions.groupSelection(selectedIds)}
                className="flex w-full items-center gap-2 rounded-lg border border-surface-line px-3 py-2 text-left text-[12px] text-slate-700 hover:border-brand-300 hover:bg-brand-50/50 disabled:opacity-40"
              >
                <Group className="h-3.5 w-3.5 text-slate-400" />
                编组为容器
                <span className="ml-auto text-[10px] text-slate-400">用 container 实现</span>
              </button>
              <button
                type="button"
                onClick={actions.copySelection}
                className="flex w-full items-center gap-2 rounded-lg border border-surface-line px-3 py-2 text-left text-[12px] text-slate-700 hover:border-brand-300 hover:bg-brand-50/50"
              >
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                复制到剪贴板
                <span className="ml-auto text-[10px] text-slate-400">⌘C</span>
              </button>
              <button
                type="button"
                onClick={() => selectedIds.forEach((id) => actions.duplicateBlock(id))}
                className="flex w-full items-center gap-2 rounded-lg border border-surface-line px-3 py-2 text-left text-[12px] text-slate-700 hover:border-brand-300 hover:bg-brand-50/50"
              >
                <Copy className="h-3.5 w-3.5 text-slate-400" />
                各自复制一份
              </button>
              <button
                type="button"
                data-action="delete-many"
                onClick={() => actions.removeBlocks(selectedIds)}
                className="flex w-full items-center gap-2 rounded-lg border border-red-200 px-3 py-2 text-left text-[12px] font-medium text-up hover:bg-red-50"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除这 {selectedIds.length} 个组件
                <span className="ml-auto text-[10px] text-red-400">一次撤销可恢复</span>
              </button>
            </div>
          </section>

          <p className="text-[10px] leading-4 text-slate-400">
            多选不会把不同组件的属性强行写成同一个值：这里只提供「所有选中项都有能力接受」的操作。
          </p>
        </div>
      </div>
    );
  }

  if (!selected) {
    return (
      <div className="flex h-full flex-col">
        <div className="border-b border-surface-line px-4 py-3">
          <div className="text-[13px] font-semibold text-ink">属性设置</div>
          <div className="mt-1 text-[11px] text-slate-500">{page.title} · {flat.length} 个区块</div>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center px-6 pb-16 text-center">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-400">
            <AlignLeft className="h-4 w-4" />
          </div>
          <p className="mt-3 text-[12px] font-medium text-slate-600">选中画布里的组件</p>
          <p className="mt-1 text-[11px] leading-5 text-slate-400">
            这里的属性表单会根据组件类型动态生成，
            只显示该组件真实支持、且会被服务端接受的字段。
          </p>
        </div>
      </div>
    );
  }

  const schema = SCHEMA_BY_TYPE.get(selected.node.type);
  const display = displayOf(selected.node.type);

  if (!schema) {
    return (
      <div className="p-5">
        <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-[12px] text-red-700">
          该区块类型 <code>{selected.node.type}</code> 未在 Block Registry 中注册，
          编辑器不提供属性编辑，也不会提交这种数据。
        </div>
        <button
          onClick={() => actions.removeBlock(selected.id)}
          className="mt-3 w-full rounded-lg border border-red-200 py-2 text-[12px] text-up hover:bg-red-50"
        >
          删除该区块
        </button>
      </div>
    );
  }

  const Icon = display.icon;
  const locked = state.locked.includes(selected.id);
  const hidden = selected.node.props?.visible === false;
  const issuesForBlock = session.issues.filter((i) => i.path.startsWith(pathOf(blocks, selected.id)));

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-surface-line px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
            <Icon className="h-3.5 w-3.5" />
          </span>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-ink">{display.name}</div>
            <div className="truncate text-[10px] text-slate-400">
              {schema.category} · {selected.node.type}
              {selected.depth > 1 ? ` · 第 ${selected.depth} 层` : ""}
            </div>
          </div>
        </div>
        <div className="mt-2.5 flex items-center gap-1">
          <IconBtn label="上移" onClick={() => moveWithinParent(session, selected.id, -1)}>
            <ArrowUp className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="下移" onClick={() => moveWithinParent(session, selected.id, 1)}>
            <ArrowDown className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label="复制" onClick={() => actions.duplicateBlock(selected.id)}>
            <Copy className="h-3.5 w-3.5" />
          </IconBtn>
          <IconBtn label={locked ? "解除锁定" : "锁定"} onClick={() => actions.toggleLock(selected.id)}>
            {locked ? <Unlock className="h-3.5 w-3.5" /> : <Lock className="h-3.5 w-3.5" />}
          </IconBtn>
          <IconBtn label={hidden ? "恢复显示" : "隐藏"} onClick={() => actions.toggleVisible(selected.id)}>
            {hidden ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
          </IconBtn>
          {selected.node.children?.length ? (
            <IconBtn label="解组" onClick={() => actions.ungroup(selected.id)}>
              <Ungroup className="h-3.5 w-3.5" />
            </IconBtn>
          ) : null}
          <div className="ml-auto" />
          <IconBtn label="删除" danger onClick={() => actions.removeBlock(selected.id)}>
            <Trash2 className="h-3.5 w-3.5" />
          </IconBtn>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="space-y-4 px-4 py-4">
          {locked || hidden ? (
            <div className="space-y-1">
              {locked ? (
                <div className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-2 text-[11px] leading-4 text-slate-600">
                  <span className="font-medium">该组件已锁定</span>：画布上不能拖动。锁定不写入草稿
                  （区块 schema 没有 locked 字段），刷新后自动解除。
                </div>
              ) : null}
              {hidden ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] leading-4 text-amber-800">
                  <span className="font-medium">该组件已隐藏</span>：props.visible=false，预览与公开站都不会渲染，
                  但数据仍在草稿里。
                </div>
              ) : null}
            </div>
          ) : null}

          {issuesForBlock.length > 0 ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2">
              <div className="text-[11px] font-medium text-amber-800">该组件有 {issuesForBlock.length} 处待修正</div>
              <ul className="mt-1 space-y-0.5">
                {issuesForBlock.slice(0, 3).map((issue, i) => (
                  <li key={i} className="text-[10px] leading-4 text-amber-700">
                    · {issue.message}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {schema.fields.length === 0 ? (
            <p className="text-[11px] text-slate-500">该组件没有可编辑字段，仅通过拖放与删除操作。</p>
          ) : null}

          {schema.fields.map((field) => (
            <FieldRow
              key={field.key}
              field={field}
              node={selected.node}
              session={session}
              products={products}
              onRequestMedia={onRequestMedia}
            />
          ))}

          <ResponsiveSection node={selected.node} session={session} device={state.device} schemaKeys={schema.fields.map((f) => f.key)} />

          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <div className="text-[10px] font-medium text-slate-500">区块 ID</div>
            <div className="mt-0.5 break-all font-mono text-[10px] text-slate-400">{selected.id}</div>
            <div className="mt-1.5 text-[10px] leading-4 text-slate-400">
              仅用于同屏定位，不属于业务字段；保存时会随区块一起提交。
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <div className="mb-1.5 text-[10px] font-semibold uppercase tracking-wide text-slate-400">{children}</div>;
}

function IconBtn({
  children,
  label,
  onClick,
  danger,
}: {
  children: React.ReactNode;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-lg border border-surface-line text-slate-500 transition-colors hover:bg-slate-50",
        danger ? "hover:border-red-200 hover:text-up" : "hover:text-ink"
      )}
    >
      {children}
    </button>
  );
}

function moveWithinParent(session: EditorSession, id: string, delta: number) {
  const page = session.state.pages.find((p) => p.id === session.state.activePageId);
  if (!page) return;
  const found = flatten(page.blocks).find((f) => f.id === id);
  if (!found) return;
  const siblings = found.parentId
    ? page.blocks && flatten(page.blocks).filter((f) => f.parentId === found.parentId)
    : flatten(page.blocks).filter((f) => f.parentId === null);
  const nextIndex = found.index + delta;
  if (nextIndex < 0 || nextIndex >= siblings.length) return;
  session.actions.moveBlock(id, { parentId: found.parentId, index: nextIndex + (delta > 0 ? 1 : 0) });
}

/** 计算某节点在文档中的路径，用于把校验问题映射回区块。 */
function pathOf(blocks: BlockNode[], id: string): string {
  const walk = (list: BlockNode[], prefix: string): string | null => {
    for (let i = 0; i < list.length; i += 1) {
      const node = list[i];
      if (node.id === id) return `${prefix}.${i}`;
      if (node.children?.length) {
        const hit = walk(node.children, `${prefix}.${i}.children`);
        if (hit) return hit;
      }
    }
    return null;
  };
  return walk(blocks, "blocks") ?? "blocks.-1";
}

/* ------------------------------ 单字段 ------------------------------ */

function FieldRow({
  field,
  node,
  session,
  products,
  onRequestMedia,
}: {
  field: BlockFieldSchema;
  node: BlockNode;
  session: EditorSession;
  products: ProductSource;
  onRequestMedia: (blockId: string, key: string, multiple: boolean) => void;
}) {
  const id = node.id ?? "";
  const value = node.props[field.key];
  const error = checkField(field.kind, field.key, value);

  const set = (v: unknown) => session.actions.setProp(id, field.key, v);

  let control: React.ReactNode = null;

  switch (field.kind) {
    case "textarea":
      control = (
        <ETextarea
          rows={field.key === "text" || field.key === "content" ? 5 : 3}
          value={typeof value === "string" ? value : ""}
          onChange={(e) => set(e.target.value)}
          placeholder={field.hint ?? ""}
        />
      );
      break;
    case "url":
      control = (
        <EInput
          value={typeof value === "string" ? value : ""}
          onChange={(e) => set(e.target.value)}
          placeholder="https://… 或 /page"
        />
      );
      break;
    case "color":
      control = (
        <div className="flex items-center gap-2">
          <input
            type="color"
            value={typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#8b6cff"}
            onChange={(e) => set(e.target.value)}
            className="h-8 w-10 cursor-pointer rounded border border-slate-200 bg-white p-0.5"
            aria-label={`${field.label}取色`}
          />
          <EInput
            value={typeof value === "string" ? value : ""}
            onChange={(e) => set(e.target.value)}
            placeholder="#8b6cff"
          />
        </div>
      );
      break;
    case "align":
      control = (
        <div className="flex gap-1">
          {ALIGN_OPTIONS.map((o) => {
            const IconCmp = o.value === "left" ? AlignLeft : o.value === "center" ? AlignCenter : AlignRight;
            return (
              <button
                key={o.value}
                type="button"
                aria-label={o.label}
                aria-pressed={value === o.value}
                onClick={() => set(o.value)}
                className={cn(
                  "flex h-8 flex-1 items-center justify-center rounded-lg border transition-colors",
                  value === o.value
                    ? "border-brand-400 bg-brand-50 text-brand-700"
                    : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50"
                )}
              >
                <IconCmp className="h-3.5 w-3.5" />
              </button>
            );
          })}
        </div>
      );
      break;
    case "select":
      control = (
        <ESelect
          value={typeof value === "string" ? value : typeof value === "number" ? String(value) : ""}
          options={optionsFor(field, field.key)}
          onChange={(v) => set(v)}
        />
      );
      break;
    case "image": {
      const fileId = typeof value === "string" ? value : "";
      control = (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5">
            <ImagePlus className="h-3.5 w-3.5 shrink-0 text-slate-400" />
            <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500">
              {fileId || "未选择"}
            </span>
            {fileId ? (
              <button type="button" onClick={() => set("")} aria-label="清除图片" className="text-slate-400 hover:text-up">
                <X className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => onRequestMedia(id, field.key, false)}
            className="w-full rounded-lg border border-surface-line py-1.5 text-[11px] text-slate-600 hover:bg-slate-50"
          >
            从素材库选择
          </button>
        </div>
      );
      break;
    }
    case "images": {
      const ids = Array.isArray(value) ? (value as string[]) : [];
      control = (
        <div className="space-y-1.5">
          {ids.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-2 py-2 text-center text-[10px] text-slate-400">
              还没有图片
            </div>
          ) : (
            <ul className="space-y-1">
              {ids.map((fid, i) => (
                <li key={`${fid}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                  <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-slate-500">{fid}</span>
                  <button
                    type="button"
                    aria-label="移除"
                    onClick={() => set(ids.filter((_, idx) => idx !== i))}
                    className="text-slate-400 hover:text-up"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <button
            type="button"
            onClick={() => onRequestMedia(id, field.key, true)}
            className="w-full rounded-lg border border-surface-line py-1.5 text-[11px] text-slate-600 hover:bg-slate-50"
          >
            添加图片
          </button>
        </div>
      );
      break;
    }
    case "product": {
      const pid = typeof value === "string" ? value : "";
      control = (
        <div className="space-y-1.5">
          <ESelect
            value={pid}
            onChange={(v) => set(v)}
            options={[{ value: "", label: products.status === "loading" ? "商品加载中…" : "未绑定" }, ...products.list.map((p) => ({ value: p.id, label: `${p.title}${p.isDemo ? "（演示）" : ""}${p.priceLabel ? ` · ${p.priceLabel}` : ""}` }))]}
            disabled={products.status === "loading" || products.status === "unavailable"}
          />
          {products.status === "unavailable" ? (
            <div className="rounded-lg border border-red-200 bg-red-50 px-2 py-1.5 text-[10px] leading-4 text-red-700">
              商品接口不可用（{products.error?.code}），无法绑定真实商品。不会用假商品替代。
              <button type="button" onClick={products.refresh} className="ml-1 underline">
                重试
              </button>
            </div>
          ) : null}
          {products.status === "demo" ? (
            <div className="rounded-lg border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] leading-4 text-amber-800">
              当前为演示数据源：商品名与价格为样例，发布前需替换为真实商品。
            </div>
          ) : null}
        </div>
      );
      break;
    }
    case "products": {
      const ids = Array.isArray(value) ? (value as string[]) : [];
      control = (
        <div className="space-y-1.5">
          {ids.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 px-2 py-2 text-center text-[10px] text-slate-400">
              还没有绑定商品
            </div>
          ) : (
            <ul className="space-y-1">
              {ids.map((pid, i) => (
                <li key={`${pid}-${i}`} className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1">
                  <span className="min-w-0 flex-1 truncate text-[10px] text-slate-600">
                    {products.byId[pid]?.title ?? `未知商品 ${pid.slice(-4)}`}
                  </span>
                  <button
                    type="button"
                    aria-label="移除商品"
                    onClick={() => set(ids.filter((_, idx) => idx !== i))}
                    className="text-slate-400 hover:text-up"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <ESelect
            value=""
            onChange={(v) => {
              if (!v) return;
              if (ids.includes(v)) return;
              set([...ids, v]);
            }}
            options={[{ value: "", label: "＋ 添加商品" }, ...products.list.filter((p) => !ids.includes(p.id)).map((p) => ({ value: p.id, label: `${p.title}${p.isDemo ? "（演示）" : ""}` }))]}
            disabled={products.status !== "live" && products.status !== "demo"}
          />
        </div>
      );
      break;
    }
    case "items":
      control = (
        <RepeaterField
          items={Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []}
          keys={field.key === "items" ? ["title", "text"] : ["title", "text"]}
          onChange={(next) => set(next)}
          emptyLabel="还没有条目"
        />
      );
      break;
    case "links":
      control = (
        <RepeaterField
          items={Array.isArray(value) ? (value as Array<Record<string, unknown>>) : []}
          keys={["label", "url"]}
          onChange={(next) => set(next)}
          emptyLabel="还没有链接"
        />
      );
      break;
    default:
      control = (
        <EInput
          value={typeof value === "string" ? value : value === undefined ? "" : String(value)}
          onChange={(e) => set(e.target.value)}
          placeholder={field.hint ?? ""}
        />
      );
  }

  return (
    <div data-inspector-field={field.key}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <label className="text-[11px] font-medium text-slate-600">{field.label}</label>
        <span className="font-mono text-[9px] text-slate-300">{field.key}</span>
      </div>
      {control}
      {field.hint ? <p className="mt-1 text-[10px] leading-4 text-slate-400">{field.hint}</p> : null}
      {error ? <p className="mt-1 text-[10px] leading-4 text-up">{error}</p> : null}
    </div>
  );
}

/* ------------------------------ 列表编辑器 ------------------------------ */

function RepeaterField({
  items,
  keys,
  onChange,
  emptyLabel,
}: {
  items: Array<Record<string, unknown>>;
  keys: string[];
  onChange: (next: Array<Record<string, unknown>>) => void;
  emptyLabel: string;
}) {
  const update = (index: number, key: string, value: string) => {
    const next = items.map((item, i) => (i === index ? { ...item, [key]: value } : item));
    onChange(next);
  };
  const move = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [row] = next.splice(index, 1);
    next.splice(target, 0, row);
    onChange(next);
  };

  return (
    <div className="space-y-2">
      {items.length === 0 ? (
        <div className="rounded-lg border border-dashed border-slate-200 px-2 py-2 text-center text-[10px] text-slate-400">
          {emptyLabel}
        </div>
      ) : null}
      {items.map((item, index) => (
        <div key={index} className="rounded-lg border border-slate-200 bg-slate-50/60 p-2">
          <div className="mb-1 flex items-center gap-1">
            <span className="text-[10px] font-medium text-slate-400">#{index + 1}</span>
            <div className="ml-auto flex items-center gap-0.5">
              <button type="button" aria-label="上移" onClick={() => move(index, -1)} className="text-slate-400 hover:text-ink">
                <ArrowUp className="h-3 w-3" />
              </button>
              <button type="button" aria-label="下移" onClick={() => move(index, 1)} className="text-slate-400 hover:text-ink">
                <ArrowDown className="h-3 w-3" />
              </button>
              <button
                type="button"
                aria-label="删除"
                onClick={() => onChange(items.filter((_, i) => i !== index))}
                className="text-slate-400 hover:text-up"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="space-y-1">
            {keys.map((key) => (
              <EInput
                key={key}
                value={typeof item[key] === "string" ? (item[key] as string) : ""}
                onChange={(e) => update(index, key, e.target.value)}
                placeholder={key === "url" ? "https://… 或 /path" : key === "q" ? "问题" : key === "a" ? "答案" : key === "label" ? "链接文字" : key === "text" ? "内容" : "标题"}
              />
            ))}
          </div>
        </div>
      ))}
      <button
        type="button"
        onClick={() =>
          onChange([
            ...items,
            Object.fromEntries(keys.map((k) => [k, k === "url" ? "/" : ""])),
          ])
        }
        className="flex w-full items-center justify-center gap-1 rounded-lg border border-dashed border-slate-300 py-1.5 text-[11px] text-slate-500 hover:border-brand-300 hover:bg-brand-50/40 hover:text-brand-700"
      >
        <Link2 className="h-3 w-3" /> 添加一条
      </button>
    </div>
  );
}

/* ------------------------------ 响应式 ------------------------------ */

const RESPONSIVE_FIELDS: Array<{ key: string; label: string; options: Array<{ value: string; label: string }> }> = [
  { key: "align", label: "对齐", options: ALIGN_OPTIONS },
  { key: "columns", label: "列数", options: ["1", "2", "3", "4"].map((v) => ({ value: v, label: `${v} 列` })) },
  { key: "width", label: "宽度", options: FALLBACK_OPTIONS.width },
  { key: "spacing", label: "间距", options: FALLBACK_OPTIONS.spacing },
  { key: "order", label: "排序", options: ["0", "1", "2", "3", "4", "5"].map((v) => ({ value: v, label: v })) },
];

function ResponsiveSection({
  node,
  session,
  device,
  schemaKeys,
}: {
  node: BlockNode;
  session: EditorSession;
  device: Device;
  schemaKeys: string[];
}) {
  const id = node.id ?? "";
  const responsive = (node.props.responsive as Record<string, Record<string, unknown>> | undefined) ?? {};
  const current = responsive[device] ?? {};
  const hidden = current.visible === false;
  const overrides = Object.keys(responsive);

  return (
    <div className="rounded-xl border border-surface-line">
      <div className="flex items-center justify-between border-b border-surface-line px-3 py-2">
        <div className="text-[11px] font-semibold text-ink">响应式</div>
        <span className="text-[10px] text-slate-400">
          {device === "desktop" ? "全设备默认" : `${DEVICE_LABEL[device]}专属`}
        </span>
      </div>
      <div className="space-y-2.5 px-3 py-2.5">
        {device === "desktop" ? (
          <p className="text-[10px] leading-4 text-slate-500">
            当前编辑的是所有设备的默认值。切换到平板 / 手机，可以只覆盖对齐、列数、宽度、间距、顺序与显示。
          </p>
        ) : (
          <p className="text-[10px] leading-4 text-slate-500">
            只覆盖列出的 6 个字段；未设置的字段继承桌面端。服务端只接受这些安全 token。
          </p>
        )}

        <label className="flex items-center justify-between text-[11px] text-slate-600">
          在此设备隐藏
          <input
            type="checkbox"
            checked={hidden}
            onChange={(e) =>
              session.actions.setResponsive(id, device, { visible: !e.target.checked }, e.target.checked ? [] : ["visible"])
            }
            className="h-3.5 w-3.5 accent-[#8b6cff]"
          />
        </label>

        {RESPONSIVE_FIELDS.filter((f) => schemaKeys.includes(f.key) || f.key === "visible").map((field) => {
          const raw = current[field.key];
          const inherited = node.props[field.key];
          return (
            <div key={field.key}>
              <div className="mb-1 flex items-center justify-between">
                <span className="text-[11px] text-slate-600">{field.label}</span>
                <div className="flex items-center gap-1">
                  {raw !== undefined ? (
                    <span className="rounded bg-brand-50 px-1 text-[9px] text-brand-700">已覆盖</span>
                  ) : (
                    <span className="text-[9px] text-slate-400">继承 {String(inherited ?? "—")}</span>
                  )}
                  {raw !== undefined ? (
                    <button
                      type="button"
                      aria-label={`恢复${field.label}`}
                      onClick={() => session.actions.setResponsive(id, device, {}, [field.key])}
                      className="text-slate-400 hover:text-ink"
                    >
                      <RotateCcw className="h-3 w-3" />
                    </button>
                  ) : null}
                </div>
              </div>
              <ESelect
                value={raw === undefined ? "" : String(raw)}
                onChange={(v) => {
                  if (!v) {
                    session.actions.setResponsive(id, device, {}, [field.key]);
                    return;
                  }
                  session.actions.setResponsive(id, device, {
                    [field.key]: field.key === "order" ? Number(v) : v,
                  });
                }}
                options={[{ value: "", label: "继承默认" }, ...field.options]}
              />
            </div>
          );
        })}

        {overrides.length > 0 ? (
          <div className="rounded-lg bg-slate-50 px-2 py-1.5 text-[10px] text-slate-500">
            已覆盖断点：{overrides.map((b) => DEVICE_LABEL[b as Device] ?? b).join("、")}
          </div>
        ) : null}

        <p className="text-[9px] leading-4 text-slate-400">
          编辑端与公开站使用同一份渲染器；响应式是否在服务端渲染器同样生效，已在交付说明中标注为待验证项。
        </p>
      </div>
    </div>
  );
}

export { RESPONSIVE_BREAKPOINTS };
