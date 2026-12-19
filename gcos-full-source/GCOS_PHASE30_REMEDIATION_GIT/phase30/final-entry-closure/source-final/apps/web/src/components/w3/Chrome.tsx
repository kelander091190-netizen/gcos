'use client';

import * as React from 'react';
import { AlertTriangle, CheckCircle2, Info, Minus, Plus, X, XCircle } from 'lucide-react';

import { cn } from '@/lib/utils';
import { SiteRenderer, commerceEntryHref, type RenderContext } from '@/lib/w3/render';
import type { EditorSession } from '@/lib/w3/session';
import type { Device } from '@/lib/w3/types';
import { DEVICE_LABEL, DEVICE_WIDTH } from '@/lib/w3/types';
import type { ProductSource } from '@/lib/w3/useProducts';

/* ------------------------------ 底部状态栏 ------------------------------ */

export function StatusBar({
  session,
  blockCount,
  productStatus,
}: {
  session: EditorSession;
  blockCount: number;
  productStatus: ProductSource['status'];
}) {
  const { state, actions } = session;
  const selected = state.selection.length;
  return (
    <div className="flex h-8 shrink-0 items-center gap-3 border-t border-surface-line bg-white px-3 text-[10px] text-slate-500">
      <span className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => actions.setZoom(state.zoom - 0.1)}
          aria-label="缩小"
          className="flex h-5 w-5 items-center justify-center rounded hover:bg-slate-100"
        >
          <Minus className="h-3 w-3" />
        </button>
        <button
          type="button"
          onClick={() => actions.setZoom(1)}
          className="w-10 rounded px-1 py-0.5 text-center hover:bg-slate-100"
          title="恢复 100%"
        >
          {Math.round(state.zoom * 100)}%
        </button>
        <button
          type="button"
          onClick={() => window.dispatchEvent(new Event('w3:fit'))}
          className="ml-1 rounded px-1.5 py-0.5 hover:bg-slate-100"
          title="按当前设备宽度自适应"
        >
          适应
        </button>
        <button
          type="button"
          onClick={() => actions.setZoom(state.zoom + 0.1)}
          aria-label="放大"
          className="flex h-5 w-5 items-center justify-center rounded hover:bg-slate-100"
        >
          <Plus className="h-3 w-3" />
        </button>
      </span>

      <span className="h-3 w-px bg-surface-line" />
      <span>
        {DEVICE_LABEL[state.device]} · {DEVICE_WIDTH[state.device]}px
      </span>

      <span className="h-3 w-px bg-surface-line" />
      <span>{blockCount} 个区块</span>
      {state.lastAutoSavedAt ? (
        <>
          <span className="h-3 w-px bg-surface-line" />
          <span>自动保存 {state.lastAutoSavedAt}</span>
        </>
      ) : null}
      {selected > 0 ? (
        <>
          <span className="h-3 w-px bg-surface-line" />
          <span className="text-brand-700">已选中 {selected} 个</span>
        </>
      ) : null}

      <span className="ml-auto flex items-center gap-2">
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            productStatus === 'live' && 'bg-emerald-50 text-emerald-700',
            productStatus === 'demo' && 'bg-amber-50 text-amber-700',
            productStatus === 'unavailable' && 'bg-red-50 text-red-700',
            productStatus === 'loading' && 'bg-slate-100 text-slate-500',
          )}
        >
          商品：
          {productStatus === 'live'
            ? '真实接口'
            : productStatus === 'demo'
              ? '演示数据'
              : productStatus === 'loading'
                ? '加载中'
                : '不可用'}
        </span>
        <span
          className={cn(
            'rounded px-1.5 py-0.5',
            state.source === 'live' ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-700',
          )}
        >
          {state.source === 'live' ? '后端已连接' : '本地演示'}
        </span>
        <span>
          ⌘Z 撤销 · ⌘S 保存 · Alt+↑↓ 排序 · Del 删除
          {state.autoSave && state.source === 'live' ? ' · 自动保存已开启' : ''}
        </span>
      </span>
    </div>
  );
}

/* -------------------------------- 提示条 -------------------------------- */

const TONE = {
  info: { cls: 'border-slate-200 bg-white', icon: Info, color: 'text-slate-500' },
  success: {
    cls: 'border-emerald-200 bg-emerald-50',
    icon: CheckCircle2,
    color: 'text-emerald-600',
  },
  warn: { cls: 'border-amber-200 bg-amber-50', icon: AlertTriangle, color: 'text-amber-600' },
  error: { cls: 'border-red-200 bg-red-50', icon: XCircle, color: 'text-red-600' },
} as const;

export function Toasts({ session }: { session: EditorSession }) {
  const { state, actions } = session;

  React.useEffect(() => {
    if (state.toasts.length === 0) return;
    const timer = setTimeout(() => {
      const oldest = state.toasts[0];
      actions.dismissToast(oldest.id);
    }, 7000);
    return () => clearTimeout(timer);
  }, [state.toasts, actions]);

  if (state.toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed bottom-12 right-4 z-[70] flex w-[320px] flex-col gap-2">
      {state.toasts.map((t) => {
        const tone = TONE[t.tone];
        const Icon = tone.icon;
        return (
          <div
            key={t.id}
            className={cn(
              'pointer-events-auto flex items-start gap-2 rounded-xl border px-3 py-2 shadow-lg',
              tone.cls,
            )}
            role="status"
          >
            <Icon className={cn('mt-0.5 h-3.5 w-3.5 shrink-0', tone.color)} />
            <div className="min-w-0 flex-1">
              <div className="text-[11px] font-medium text-ink">{t.title}</div>
              {t.detail ? (
                <div className="mt-0.5 break-words text-[10px] leading-4 text-slate-500">
                  {t.detail}
                </div>
              ) : null}
            </div>
            <button
              type="button"
              aria-label="关闭提示"
              onClick={() => actions.dismissToast(t.id)}
              className="text-slate-400 hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

/* -------------------------------- 预览 -------------------------------- */

export function PreviewOverlay({
  session,
  products,
  imageUrl,
  onClose,
}: {
  session: EditorSession;
  products: ProductSource;
  imageUrl: (fileId: string) => string | null;
  onClose: () => void;
}) {
  const { state, actions } = session;
  const page = state.pages.find((p) => p.id === state.activePageId);
  const [device, setDevice] = React.useState<Device>(state.device);
  const entryHref = React.useMemo(
    () => commerceEntryHref(state.site?.storeSlug ?? null),
    [state.site?.storeSlug],
  );

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const ctx: RenderContext = {
    mode: 'preview',
    device,
    theme: state.theme,
    products: products.byId,
    productSource: products.status,
    imageUrl,
    // 预览必须与公开站指向同一条真实商业入口，否则「预览能点、发布后 404」。
    // 店铺未公开或服务端未返回 storeSlug 时为 null，入口按 fail-closed 禁用。
    productHref: entryHref,
    checkoutHref: entryHref,
    interactiveLinks: true,
  };

  return (
    <div data-w3-preview="1" className="fixed inset-0 z-[80] flex flex-col bg-[#0f1015]/95">
      <div className="flex h-12 shrink-0 items-center gap-3 px-4 text-white/90">
        <span className="text-[12px] font-medium">预览 · {page?.title ?? '页面'}</span>
        <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px]">
          使用与公开站相同的渲染器（SiteRenderer）
        </span>
        <div className="ml-auto flex items-center gap-1 rounded-lg bg-white/10 p-0.5">
          {(['desktop', 'tablet', 'mobile'] as Device[]).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setDevice(d)}
              aria-pressed={device === d}
              className={cn(
                'rounded-md px-2 py-1 text-[10px]',
                device === d ? 'bg-white text-ink' : 'text-white/70 hover:text-white',
              )}
            >
              {DEVICE_LABEL[d]}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => {
            actions.setDevice(device);
            onClose();
          }}
          className="rounded-lg bg-white/10 px-2.5 py-1 text-[10px] text-white/80 hover:bg-white/20"
        >
          用此设备继续编辑
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label="关闭预览"
          className="flex h-7 w-7 items-center justify-center rounded-lg bg-white/10 hover:bg-white/20"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-4 pb-8">
        <div
          className="mx-auto overflow-hidden rounded-xl bg-white shadow-2xl"
          style={{ maxWidth: DEVICE_WIDTH[device] }}
        >
          <SiteRenderer blocks={page?.blocks ?? []} ctx={ctx} />
        </div>
      </div>
    </div>
  );
}
