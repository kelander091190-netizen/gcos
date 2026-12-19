"use client";

import * as React from "react";

import { auditTabOrder, type TabAuditResult } from "@/lib/w3/a11y";
import { SiteRenderer, type RenderContext, type SiteProduct } from "@/lib/w3/render";
import type { BlockNode, Device, ThemeTokens } from "@/lib/w3/types";
import { DEVICE_WIDTH } from "@/lib/w3/types";
import type { ProductSource } from "@/lib/w3/useProducts";

/**
 * 把页面用**与公开站相同的渲染器**离屏渲染一份（preview 态、真实链接），
 * 再对这份 DOM 做 Tab 顺序审计。
 *
 * 之所以离屏渲染而不是直接扫画布：画布里每个区块外面套了编辑器的选择框
 * （role="button" tabindex=0），扫出来的顺序是编辑器自己的，不是读者的。
 */
export function TabOrderAudit({
  blocks,
  device,
  theme,
  products,
  imageUrl,
}: {
  blocks: BlockNode[];
  device: Device;
  theme: ThemeTokens;
  products: ProductSource;
  imageUrl: (fileId: string) => string | null;
}) {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const imageUrlRef = React.useRef(imageUrl);
  imageUrlRef.current = imageUrl;
  const [result, setResult] = React.useState<TabAuditResult | null>(null);
  const [expanded, setExpanded] = React.useState(false);

  const productStatus = products.status;
  const productMap = products.byId;

  const ctx: RenderContext = {
    mode: "preview",
    device,
    theme,
    products: productMap,
    productSource: productStatus,
    imageUrl: (id: string) => imageUrlRef.current(id),
    interactiveLinks: true,
  };

  // 依赖只取「会影响 DOM 结构」的量，避免 imageUrl 这类函数标识每次渲染都触发重扫
  React.useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    // 等一帧：离屏容器刚挂载时布局还没算，getClientRects 会是 0
    const raf = window.requestAnimationFrame(() => {
      setResult(auditTabOrder(host));
    });
    return () => window.cancelAnimationFrame(raf);
  }, [blocks, device, theme, productStatus, productMap]);

  const stops = result?.stops ?? [];
  const findings = result?.findings ?? [];

  return (
    <div
      className="rounded-lg border border-slate-200 bg-white"
      data-tab-audit="1"
      data-tab-stops={stops.length}
      data-tab-scanned={result?.scanned ?? 0}
      data-tab-warnings={findings.filter((f) => f.level === "warn").length}
    >
      {/* 离屏渲染：不 display:none（那样量不到尺寸），而是移到视口外 */}
      <div
        aria-hidden="true"
        data-tab-offscreen="1"
        className="pointer-events-none absolute overflow-hidden opacity-0"
        style={{ left: -20000, top: 0, width: DEVICE_WIDTH[device], height: 1 }}
      >
        <div ref={hostRef}>
          <SiteRenderer blocks={blocks} ctx={ctx} />
        </div>
      </div>

      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2 text-left"
      >
        <span className="text-[11px] font-medium text-slate-700">键盘 Tab 顺序审计</span>
        <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] text-slate-500">
          {result ? `${stops.length} 个停靠点` : "扫描中…"}
        </span>
        {findings.filter((f) => f.level === "warn").length > 0 ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[9px] text-amber-800">
            {findings.filter((f) => f.level === "warn").length} 项待改
          </span>
        ) : result ? (
          <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[9px] text-emerald-700">无阻断项</span>
        ) : null}
        <span className="ml-auto text-[9px] text-slate-400">{expanded ? "收起" : "展开"}</span>
      </button>

      {expanded ? (
        <div className="border-t border-slate-100 px-3 py-2">
          <div className="mb-1 text-[9px] leading-4 text-slate-400">
            用与公开站相同的渲染器离屏渲染后按浏览器规则排序（tabindex&gt;0 优先），不含编辑器选择框。
          </div>
          {findings.length > 0 ? (
            <ul data-tab-findings="1" className="mb-2 space-y-1">
              {findings.map((f) => (
                <li key={f.message} className="flex items-start gap-1.5">
                  <span
                    className={
                      f.level === "warn"
                        ? "mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"
                        : "mt-[3px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300"
                    }
                  />
                  <span className="text-[10px] leading-4 text-slate-600">
                    {f.message}
                    {f.detail ? <span className="text-slate-400"> · {f.detail}</span> : null}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          <ol className="max-h-40 space-y-0.5 overflow-auto pr-1">
            {stops.slice(0, 60).map((s) => (
              <li
                key={s.order}
                data-tab-stop={s.order}
                data-tab-tag={s.tag}
                className="flex items-baseline gap-1.5 text-[10px] leading-4"
              >
                <span className="w-4 shrink-0 text-right tabular-nums text-slate-400">{s.order}</span>
                <span className="shrink-0 rounded bg-slate-100 px-1 font-mono text-[9px] text-slate-500">{s.tag}</span>
                <span className={s.name ? "truncate text-slate-600" : "truncate text-red-600"}>
                  {s.name || "（无可读名称）"}
                </span>
                {s.href ? <span className="truncate text-slate-300">{s.href}</span> : null}
              </li>
            ))}
            {stops.length === 0 && result ? (
              <li className="text-[10px] text-slate-400">页面里没有可聚焦元素。</li>
            ) : null}
          </ol>
        </div>
      ) : null}
    </div>
  );
}
