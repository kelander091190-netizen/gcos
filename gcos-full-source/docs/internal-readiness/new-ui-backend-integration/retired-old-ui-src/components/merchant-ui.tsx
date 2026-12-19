'use client';

/**
 * Merchant UI primitives — visual parity with the independent reference UI
 * (gcos/src/components/ui.tsx), expressed with the production CSS-variable
 * design system. Presentation only: no data access, no business rules, no
 * tenant decisions. All statuses are passed in by a page that owns the data.
 */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { IconAlert, IconCheck, IconLock } from './icons';

export type Tone = 'brand' | 'blue' | 'mint' | 'amber' | 'red' | 'gray';

/** Chinese status -> color tone. Single source of truth, migrated verbatim
 * from the reference UI's StatusBadge.statusTone() (visual only). */
export function statusTone(s: string): Tone {
  if (
    [
      '正常',
      '已完成',
      '通过',
      '已结算',
      '已打款',
      '上架中',
      '启用',
      '已解决',
      '已处置',
      '已通过',
      '成功',
      '已裁定',
      'active',
      'paid',
      'clean',
      'available',
      'ready',
    ].includes(s)
  )
    return 'mint';
  if (
    [
      '限制交易',
      '暂停结算',
      '待审核',
      '待处理',
      '审核中',
      '草稿',
      '待结算',
      '处理中',
      '待支付',
      '待签订',
      'draft',
      'pending',
      'pending_payment',
      'scanning',
    ].includes(s)
  )
    return 'amber';
  if (
    [
      '永久封禁',
      '违规下架',
      '高危',
      '失败',
      '驳回',
      '命中',
      '已驳回',
      '已退款',
      '已关闭',
      'archived',
      'cancelled',
      'payment_failed',
      'blocked',
      'infected',
    ].includes(s)
  )
    return 'red';
  return 'gray';
}

/** Human label for machine status values used by the production API. The
 * mapping is presentational and never changes the underlying state machine. */
const STATUS_LABEL: Record<string, string> = {
  active: '已上架',
  draft: '草稿',
  archived: '已归档',
  paid: '已支付',
  pending_payment: '待支付',
  payment_failed: '支付失败',
  cancelled: '已取消',
  available: '可用',
  clean: '安全',
  scanning: '扫描中',
  quarantined: '隔离中',
};

export function statusLabel(s: string): string {
  return STATUS_LABEL[s] ?? s;
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = 'brand',
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  tone?: Tone;
}) {
  return (
    <div className={`ui-stat tone-${tone}`}>
      <div className="ui-stat-top">
        <div>
          <div className="ui-stat-label">{label}</div>
          <div className="ui-stat-value">{value}</div>
        </div>
        {icon && <div className="ui-stat-icon">{icon}</div>}
      </div>
      {sub && <div className="ui-stat-sub">{sub}</div>}
    </div>
  );
}

export function Badge({
  children,
  tone = 'gray',
  dot,
}: {
  children: ReactNode;
  tone?: Tone;
  dot?: boolean;
}) {
  return (
    <span className={`ui-badge tone-${tone}`}>
      {dot && <span className="ui-dot" />}
      {children}
    </span>
  );
}

export function StatusBadge({ s, human = false }: { s: string; human?: boolean }) {
  return (
    <Badge tone={statusTone(s)} dot>
      {human ? statusLabel(s) : s}
    </Badge>
  );
}

export function Card({
  title,
  extra,
  children,
  flush,
}: {
  title?: ReactNode;
  extra?: ReactNode;
  children: ReactNode;
  flush?: boolean;
}) {
  return (
    <section className="ui-card">
      {(title || extra) && (
        <div className="ui-card-head">
          {title && <h2>{title}</h2>}
          {extra}
        </div>
      )}
      <div className={`ui-card-body${flush ? ' flush' : ''}`}>{children}</div>
    </section>
  );
}

export type Column<T> = { title: string; key?: keyof T & string; render?: (row: T) => ReactNode };

export function Table<T>({
  columns,
  rows,
  empty = '暂无数据',
}: {
  columns: Column<T>[];
  rows: T[];
  empty?: ReactNode;
}) {
  if (!rows.length) return <div className="ui-empty">{empty}</div>;
  return (
    <div className="ui-table-scroll">
      <table className="ui-table">
        <thead>
          <tr>
            {columns.map((c, i) => (
              <th key={i}>{c.title}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map((c, j) => (
                <td key={j}>
                  {c.render
                    ? c.render(row)
                    : c.key
                      ? String((row as Record<string, unknown>)[c.key] ?? '—')
                      : ''}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Empty({ text = '暂无数据' }: { text?: ReactNode }) {
  return <div className="ui-empty">{text}</div>;
}

export function Toast({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <div className={`ui-toast ${msg.ok ? 'ok' : 'bad'}`} role="status">
      {msg.ok ? <IconCheck size={14} /> : <IconAlert size={14} />} {msg.text}
    </div>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  locked,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  locked?: string;
}) {
  // Phase 18 P18-C: real focus containment, not just aria attributes.
  // Focus starts inside, Tab/Shift+Tab cycles within the dialog, Escape closes,
  // and focus returns to the element that opened it. No business logic changes.
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const focusable = () =>
      Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((el) => el.offsetParent !== null);
    dialogRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = focusable();
      if (items.length === 0) {
        e.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || active === dialogRef.current)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="ui-modal-overlay" onClick={onClose}>
      <div
        ref={dialogRef}
        className="ui-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-modal-head">
          <h3 id={titleId}>{title}</h3>
          <button type="button" className="btn btn-icon btn-sm" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </div>
        <div className="ui-modal-body">
          {locked && (
            <div className="ui-notice amber" style={{ marginBottom: 16 }}>
              <IconLock size={16} />
              <span>{locked}</span>
            </div>
          )}
          {children}
        </div>
      </div>
    </div>
  );
}

export function Tabs<T extends string>({
  tabs,
  active,
  onChange,
}: {
  tabs: { key: T; label: string }[];
  active: T;
  onChange: (k: T) => void;
}) {
  return (
    <div className="filter-bar" style={{ borderBottom: '1px solid var(--border)', gap: 4 }}>
      {tabs.map((t) => (
        <button
          key={t.key}
          type="button"
          className={t.key === active ? 'btn btn-sm' : 'btn btn-sm btn-ghost'}
          onClick={() => onChange(t.key)}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Lightweight bar chart drawn with CSS (no Recharts dependency). Values are
 * provided by the caller from real API data; empty data renders an empty state. */
export function BarChart({ data }: { data: { label: string; value: number; display: string }[] }) {
  if (!data.length) return <Empty text="暂无可展示的趋势数据" />;
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="ui-bar-chart">
      {data.map((d, i) => (
        <div className="ui-bar-col" key={i} title={`${d.label}：${d.display}`}>
          <div className="ui-bar-value">{d.display}</div>
          <div
            className="ui-bar"
            style={{ height: `${Math.max(2, Math.round((d.value / max) * 100))}%` }}
          />
          <div className="ui-bar-label">{d.label}</div>
        </div>
      ))}
    </div>
  );
}
