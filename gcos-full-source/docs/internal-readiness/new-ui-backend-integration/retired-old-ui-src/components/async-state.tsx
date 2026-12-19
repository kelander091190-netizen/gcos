/**
 * Shared loading/error/empty presentation for async pages.
 * Presentational only: no business rules, no data fetching, no auth state.
 */
import React from 'react';

export function AsyncLoading({ label = '加载中…' }: { label?: string }) {
  return (
    <div className="loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" /> {label}
    </div>
  );
}

export function AsyncError({
  message,
  onRetry,
  retryLabel = '重试',
  secondary,
  code,
  children,
}: {
  message: string;
  onRetry?: () => void;
  retryLabel?: string;
  secondary?: React.ReactNode;
  code?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className="ui-error" role="alert">
      <p>{message}</p>
      {code ? <p className="ui-cell-sub">错误码：{code}</p> : null}
      {secondary}
      {children}
      {onRetry && (
        <button className="btn btn-outline btn-sm" type="button" onClick={onRetry}>
          {retryLabel}
        </button>
      )}
    </div>
  );
}

export function AsyncEmpty({
  message,
  hint,
  action,
}: {
  message: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="ui-empty" role="status">
      <p>{message}</p>
      {hint && <p className="ui-cell-sub">{hint}</p>}
      {action}
    </div>
  );
}

/** Permission-denied state. UX only — authorization is enforced server-side. */
export function PermissionDenied({ scope = '当前操作' }: { scope?: string }) {
  return (
    <div className="ui-error" role="alert">
      <p>
        <strong>无权限访问</strong>：你的角色不具备{scope}权限。如需访问，请联系管理员。
      </p>
    </div>
  );
}

/**
 * Render exactly one of loading / error / empty / content.
 * Callers MUST NOT render placeholder zeros while loading or after a failure.
 */
export function AsyncBoundary({
  loading,
  error,
  onRetry,
  errorCode,
  isEmpty,
  emptyMessage,
  emptyHint,
  children,
}: {
  loading: boolean;
  error: string | null;
  onRetry?: () => void;
  errorCode?: string;
  isEmpty?: boolean;
  emptyMessage?: string;
  emptyHint?: string;
  children: React.ReactNode;
}) {
  if (loading) return <AsyncLoading />;
  if (error) return <AsyncError message={error} onRetry={onRetry} code={errorCode} />;
  if (isEmpty) return <AsyncEmpty message={emptyMessage || '暂无数据'} hint={emptyHint} />;
  return <>{children}</>;
}
