"use client";

/** 写操作按钮：统一 loading、错误呈现与禁用语义；不得模拟成功。 */
import { useState, type ReactNode } from "react";
import { AlertCircle } from "lucide-react";
import { Button } from "./primitives";
import type { ApiResult } from "@/lib/api-client";

type AsyncAction = () => Promise<ApiResult<unknown> | unknown>;

export function AsyncButton({
  action,
  children,
  onSuccess,
  onError,
  className,
  variant = "primary",
  size = "md",
  disabled,
  confirmText,
  title,
}: {
  action: AsyncAction;
  children: ReactNode;
  onSuccess?: (data: unknown) => void;
  onError?: (message: string, code: string) => void;
  className?: string;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  disabled?: boolean;
  confirmText?: string;
  title?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    if (busy || disabled) return;
    if (confirmText && !window.confirm(confirmText)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await action();
      if (res && typeof res === "object" && "ok" in res) {
        const result = res as ApiResult<unknown>;
        if (!result.ok) {
          const message = `${result.error.code}: ${result.error.message}`;
          setError(message);
          onError?.(message, result.error.code);
          return;
        }
        onSuccess?.(result.data);
        return;
      }
      onSuccess?.(res);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      onError?.(message, "CLIENT_ERROR");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex flex-col gap-1">
      <Button variant={variant} size={size} className={className} disabled={disabled} loading={busy} onClick={run} title={title}>
        {children}
      </Button>
      {error && (
        <span className="flex items-center gap-1 text-[11px] text-up" role="alert">
          <AlertCircle className="h-3 w-3 shrink-0" /> {error}
        </span>
      )}
    </span>
  );
}
