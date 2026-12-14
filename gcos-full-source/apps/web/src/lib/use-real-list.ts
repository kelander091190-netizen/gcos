"use client";

/**
 * 兼容层：旧页面使用的 useRealList 现在统一委托给 useApiList。
 * 显式演示模式（NEXT_PUBLIC_DEMO_MODE=true）下不请求真实接口；默认/生产环境一律真实 API。
 */
import { DEMO_MODE } from "./api-client";
import { useApiList } from "./use-api-list";

export interface RealListState<T> {
  rows: T[];
  loading: boolean;
  error: string | null;
}

export function useRealList<T>(path: string | null, map?: (row: unknown) => T): RealListState<T> {
  const state = useApiList<T>(path, { enabled: !DEMO_MODE, map });
  return { rows: state.rows, loading: state.loading, error: state.error };
}
