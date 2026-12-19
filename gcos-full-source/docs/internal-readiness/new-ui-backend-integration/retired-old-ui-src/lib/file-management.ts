/**
 * Merchant file-management presentation rules (MVP-04.2A-B2-B2).
 *
 * PURE LOGIC ONLY — no React, no fetch, no business side effects. Every list /
 * detail / download / rescan outcome is decided by the server; this module only
 * decides what to *display* and orchestrates calls via injected functions so it
 * can be unit-tested deterministically.
 *
 * Security invariants encoded here:
 *  - status and scan_status are ALWAYS two independent dimensions. We never
 *    collapse them into one invented status and never infer "safe" from status
 *    alone.
 *  - An "available + clean" file is only a DOWNLOAD CANDIDATE. The final
 *    authority is the server's GET /files/:id/download-url response.
 *  - rescan is gated by status; the caller wraps it in a single-flight guard so
 *    a double click can never submit twice.
 *  - Polling is bounded, read-only (GET detail only), and cancellable on unmount.
 */
import type { ApiResult, FileView, ProductView } from './auth-api';
import { isOk } from './auth-api';

/* ------------------------------------------------------------------ */
/* Dual-dimension status display                                        */
/* ------------------------------------------------------------------ */

export type StatusTone = 'ok' | 'warn' | 'bad' | 'unknown';

export interface ScanStateView {
  /** Known semantic bucket; "unknown" is never treated as safe. */
  kind: 'downloadable' | 'blocked' | 'scanning' | 'pending' | 'error' | 'unknown';
  label: string;
  tone: StatusTone;
  /** True only for the exact available+clean pair (still needs server grant). */
  downloadCandidate: boolean;
}

/**
 * Map the (status, scan_status) PAIR to a display state.
 * Combinations not explicitly enumerated are unknown: we show the raw values,
 * never claim a successful scan and never allow download.
 */
export function scanState(status: string, scanStatus: string): ScanStateView {
  const pair = `${status}+${scanStatus}`;
  switch (pair) {
    case 'available+clean':
      return {
        kind: 'downloadable',
        label: '扫描通过 · 可申请下载',
        tone: 'ok',
        downloadCandidate: true,
      };
    case 'blocked+infected':
      return { kind: 'blocked', label: '已拦截 · 检出风险', tone: 'bad', downloadCandidate: false };
    case 'quarantined+error':
      return { kind: 'error', label: '扫描异常 · 保持隔离', tone: 'bad', downloadCandidate: false };
    case 'quarantined+pending':
      return { kind: 'pending', label: '等待扫描', tone: 'warn', downloadCandidate: false };
    case 'scanning+scanning':
      return { kind: 'scanning', label: '安全扫描中…', tone: 'warn', downloadCandidate: false };
    case 'pending+pending':
      return { kind: 'pending', label: '上传流程未完成', tone: 'warn', downloadCandidate: false };
    default:
      return {
        kind: 'unknown',
        label: '未知/异常状态组合',
        tone: 'unknown',
        downloadCandidate: false,
      };
  }
}

/** failed / skipped are display-safe but never equal clean. */
export function isFailedOrSkipped(f: Pick<FileView, 'status' | 'scan_status'>): boolean {
  return f.status === 'failed' || f.scan_status === 'skipped';
}

/** A download button is only *displayed* when all four observable conditions hold. */
export function isDownloadCandidate(f: FileView, linkedProducts?: ProductView[]): boolean {
  const linked = linkedProducts ? findLinkedProducts(f.id, linkedProducts).length > 0 : true;
  return (
    linked &&
    f.status === 'available' &&
    f.scan_status === 'clean' &&
    Boolean(f.final_object_key) &&
    Boolean(f.final_version_id)
  );
}

/** Backend rescan accepts only these statuses (file.service.ts rescan()). */
const RESCAN_STATUSES = ['quarantined', 'blocked', 'failed'];
export function isRescanAllowed(f: Pick<FileView, 'status'>): boolean {
  return RESCAN_STATUSES.includes(f.status);
}

/* ------------------------------------------------------------------ */
/* Safe display helpers                                                 */
/* ------------------------------------------------------------------ */

export function placeholder(value: string | number | null | undefined, fallback = '—'): string {
  if (value === null || value === undefined || value === '') return fallback;
  return String(value);
}

/** Human-readable size. Accepts integer bytes from the API. */
export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined) return '—';
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString();
}

const PURPOSE_LABEL: Record<string, string> = {
  product_cover: '商品封面',
  digital_delivery: '数字交付',
};
export function purposeLabel(p: string): string {
  return PURPOSE_LABEL[p] ?? p;
}

/* ------------------------------------------------------------------ */
/* Product reverse lookup (read-only)                                   */
/* ------------------------------------------------------------------ */

export interface LinkedProduct {
  id: string;
  name: string;
  status: string;
  archived: boolean;
}

/** A product is archived when its status is archived or archived_at is set. */
export function isArchived(p: ProductView): boolean {
  return p.status === 'archived' || Boolean(p.archived_at);
}

/**
 * Reverse-map one file to ALL products that reference it as cover or digital
 * file. A file may legitimately be referenced by many products — we never stop
 * at the first match.
 */
export function findLinkedProducts(fileId: string, products: ProductView[]): LinkedProduct[] {
  return products
    .filter((p) => p.cover_file_id === fileId || p.digital_file_id === fileId)
    .map((p) => ({ id: p.id, name: p.name, status: p.status, archived: isArchived(p) }));
}

export type AssocState = { state: 'ready'; products: ProductView[] } | { state: 'unavailable' };

/**
 * Turn a product-list API result into a display state. A FAILED lookup must
 * surface "关联信息暂不可用" — it must never be disguised as "未关联商品".
 */
export function assocState(result: ApiResult<ProductView[]> | null): AssocState {
  if (!result || !isOk(result)) return { state: 'unavailable' };
  return { state: 'ready', products: result.data };
}

export const ASSOC_UNAVAILABLE_TEXT = '关联信息暂不可用';
export const ASSOC_NONE_TEXT = '未关联商品';

/** Count for the list column; null means lookup failed (never shown as 0). */
export function linkedCount(fileId: string, assoc: AssocState): number | null {
  if (assoc.state === 'unavailable') return null;
  return findLinkedProducts(fileId, assoc.products).length;
}

/* ------------------------------------------------------------------ */
/* Rescan single-flight guard                                           */
/* ------------------------------------------------------------------ */

export interface GuardResult<T> {
  skipped: boolean;
  value?: T;
  error?: unknown;
}

/**
 * Guarantees at most one in-flight invocation. A second call returns
 * { skipped: true } without touching the wrapped function — this is what makes
 * "rescan request in-flight disables button" enforceable rather than cosmetic.
 */
export function createSingleFlight<T>(fn: () => Promise<T>) {
  let busy = false;
  return {
    isBusy: () => busy,
    async run(): Promise<GuardResult<T>> {
      if (busy) return { skipped: true };
      busy = true;
      try {
        return { skipped: false, value: await fn() };
      } catch (error) {
        return { skipped: false, error };
      } finally {
        busy = false;
      }
    },
  };
}

/* ------------------------------------------------------------------ */
/* Bounded, cancellable rescan polling                                  */
/* ------------------------------------------------------------------ */

/** Reaching these pairs means the scan reached a terminal outcome. */
export function isTerminal(f: Pick<FileView, 'status' | 'scan_status'>): boolean {
  const st = scanState(f.status, f.scan_status);
  if (st.kind === 'downloadable' || st.kind === 'blocked' || st.kind === 'error') return true;
  // failed / skipped are also terminal (display-safe, never "success").
  if (isFailedOrSkipped(f)) return true;
  return false;
}

export interface RescanDeps {
  rescan: (id: string) => Promise<ApiResult<FileView>>;
  getFile: (id: string) => Promise<ApiResult<FileView>>;
  sleep: (ms: number) => Promise<void>;
  now: () => number;
  intervalMs?: number;
  timeoutMs?: number;
  isCancelled?: () => boolean;
  onFile?: (f: FileView) => void;
}

export type RescanOutcome =
  | { kind: 'done'; file: FileView }
  | { kind: 'timeout'; file: FileView | null }
  | { kind: 'cancelled'; file: FileView | null }
  | { kind: 'error'; error: { code: string; message: string } };

function failOf(r: { error: { code: string; message: string } }): {
  code: string;
  message: string;
} {
  return { code: r.error.code, message: r.error.message };
}

/**
 * Run rescan once, then poll GET /files/:id (read-only) until a terminal state,
 * timeout, cancellation, or a real API error. Never calls rescan again.
 */
export async function runRescanFlow(fileId: string, deps: RescanDeps): Promise<RescanOutcome> {
  const interval = deps.intervalMs ?? 2000;
  const timeout = deps.timeoutMs ?? 60000;
  const cancelled = () => (deps.isCancelled ? deps.isCancelled() : false);

  if (cancelled()) return { kind: 'cancelled', file: null };

  const started = deps.rescan(fileId);
  const res = await started;
  if (cancelled()) return { kind: 'cancelled', file: null };
  if (!isOk(res)) return { kind: 'error', error: failOf(res) };

  let latest: FileView = res.data;
  deps.onFile?.(latest);
  if (isTerminal(latest)) return { kind: 'done', file: latest };

  const deadline = deps.now() + timeout;
  // maxPolls is a hard backstop so the loop is bounded even if a faulty clock
  // never advances; the primary bound is the wall-clock deadline below.
  const maxPolls = Math.ceil(timeout / Math.max(1, interval)) + 2;
  for (let poll = 0; poll < maxPolls; poll++) {
    if (cancelled()) return { kind: 'cancelled', file: latest };
    if (deps.now() >= deadline) return { kind: 'timeout', file: latest };

    await deps.sleep(interval);
    if (cancelled()) return { kind: 'cancelled', file: latest };
    if (deps.now() >= deadline) return { kind: 'timeout', file: latest };

    const detail = await deps.getFile(fileId);
    if (cancelled()) return { kind: 'cancelled', file: latest };
    if (!isOk(detail)) return { kind: 'error', error: failOf(detail) };

    latest = detail.data;
    deps.onFile?.(latest);
    if (isTerminal(latest)) return { kind: 'done', file: latest };
  }
  // Bounded loop exhausted without reaching a terminal state.
  return { kind: 'timeout', file: latest };
}
