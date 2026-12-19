"use client";

/**
 * Phase: new UI → real backend integration.
 * Demo mode (NEXT_PUBLIC_DEMO_MODE !== "false") keeps the original labelled demo rows.
 * Real mode fetches authoritative data through the same-origin /api/v1 proxy.
 */
import { useEffect, useRef, useState } from "react";
import { apiGet, DEMO_MODE } from "./api-client";

export interface RealListState<T> {
  rows: T[];
  loading: boolean;
  error: string | null;
}

function pickList(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== "object") return [];
  const obj = payload as Record<string, unknown>;
  for (const key of ["items", "rows", "list", "data", "orders", "products", "merchants"]) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  return [];
}

export function useRealList<T>(
  path: string | null,
  map?: (row: unknown) => T,
): RealListState<T> {
  const [rows, setRows] = useState<T[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Keep the latest mapper in a ref so callers may pass an inline arrow without
  // retriggering the fetch effect every render (React "Maximum update depth").
  const mapRef = useRef(map);
  mapRef.current = map;

  useEffect(() => {
    if (!path || DEMO_MODE) {
      setRows([]);
      setLoading(false);
      setError(null);
      return;
    }
    let active = true;
    setLoading(true);
    setError(null);
    apiGet<unknown>(path)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setError(`${res.error.code}: ${res.error.message}`);
          setRows([]);
          return;
        }
        const list = pickList(res.data);
        const mapper = mapRef.current;
        setRows(list.map((row) => (mapper ? mapper(row) : (row as T))));
      })
      .catch((err: unknown) => {
        if (active) setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [path]);

  return { rows, loading, error };
}
