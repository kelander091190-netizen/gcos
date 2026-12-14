'use client';

/**
 * Phase31 统一真实数据列表 hook。
 * - 只走 apiGetWithRetry（同源 /api/v1 + 5xx/网络最多重试 3 次，4xx 不重试）
 * - 明确区分 loading / error / empty / ready 四态，绝不返回示例数据
 * - path 为 null 或 enabled=false 时不发请求（用于显式 BLOCKED 页面）
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { apiGetWithRetry, apiRequest, type ApiResult } from './api-client';
import { describeError } from './errors';
import type { ResourceStatus } from '@/components/ui/ResourceState';

export function pickList(
  payload: unknown,
  keys: string[] = [
    'items',
    'rows',
    'list',
    'data',
    'orders',
    'products',
    'merchants',
    'events',
    'tickets',
    'disputes',
    'notifications',
  ],
): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (!payload || typeof payload !== 'object') return [];
  const obj = payload as Record<string, unknown>;
  for (const key of keys) {
    if (Array.isArray(obj[key])) return obj[key] as unknown[];
  }
  // 有些端点把列表放在 data.{key} 中
  if (obj.data && typeof obj.data === 'object') return pickList(obj.data, keys);
  return [];
}

export function formatApiError(result: Extract<ApiResult<unknown>, { ok: false }>): string {
  const meta = describeError(result.error.code, result.error.message);
  const action = meta.action ? ` ${meta.action}` : '';
  return `${result.error.code}: ${meta.message}${action}`;
}

export interface ApiListState<T> {
  rows: T[];
  status: ResourceStatus;
  loading: boolean;
  error: string | null;
  requestId: string | null;
  reload: () => void;
}

export function useApiList<T>(
  path: string | null,
  options: {
    enabled?: boolean;
    map?: (row: unknown) => T;
    listKeys?: string[];
  } = {},
): ApiListState<T> {
  const { enabled = true, map, listKeys } = options;
  const [rows, setRows] = useState<T[]>([]);
  const [status, setStatus] = useState<ResourceStatus>(path && enabled ? 'loading' : 'empty');
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const mapRef = useRef(map);
  mapRef.current = map;
  const keysRef = useRef(listKeys);
  keysRef.current = listKeys;

  useEffect(() => {
    if (!path || !enabled) {
      setRows([]);
      setStatus('empty');
      setError(null);
      return;
    }
    let active = true;
    setStatus('loading');
    setError(null);
    setRequestId(null);
    apiGetWithRetry<unknown>(path)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setRows([]);
          setStatus('error');
          setError(formatApiError(res));
          setRequestId(res.error.request_id);
          return;
        }
        const list = pickList(res.data, keysRef.current);
        const mapper = mapRef.current;
        setRows(mapper ? list.map(mapper) : (list as T[]));
        setStatus(list.length === 0 ? 'empty' : 'ready');
        setRequestId(res.request_id);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setRows([]);
        setStatus('error');
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
    };
  }, [path, enabled, nonce]);

  const reload = useCallback(() => setNonce((v) => v + 1), []);
  return { rows, status, loading: status === 'loading', error, requestId, reload };
}

export interface ApiDetailState<T> {
  data: T | null;
  status: ResourceStatus;
  loading: boolean;
  error: string | null;
  requestId: string | null;
  reload: () => void;
}

/** 单资源版本：服务端返回 null / 空对象时进入 empty 态。 */
export function useApiDetail<T>(path: string | null, enabled = true): ApiDetailState<T> {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<ResourceStatus>(path && enabled ? 'loading' : 'empty');
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!path || !enabled) {
      setData(null);
      setStatus('empty');
      setError(null);
      return;
    }
    let active = true;
    setStatus('loading');
    setError(null);
    apiGetWithRetry<unknown>(path)
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setData(null);
          setStatus('error');
          setError(formatApiError(res));
          setRequestId(res.error.request_id);
          return;
        }
        const payload =
          res.data && typeof res.data === 'object' && 'data' in res.data
            ? (res.data as { data: unknown }).data
            : res.data;
        const isEmpty =
          payload === null ||
          payload === undefined ||
          (typeof payload === 'object' && Array.isArray(payload) && payload.length === 0) ||
          (typeof payload === 'object' &&
            !Array.isArray(payload) &&
            Object.keys(payload as object).length === 0);
        setData((isEmpty ? null : payload) as T | null);
        setStatus(isEmpty ? 'empty' : 'ready');
        setRequestId(res.request_id);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setData(null);
        setStatus('error');
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
    };
  }, [path, enabled, nonce]);

  const reload = useCallback(() => setNonce((v) => v + 1), []);
  return { data, status, loading: status === 'loading', error, requestId, reload };
}

/**
 * POST 查询版本：用于需要 (order_no, access_token) 凭据的只读查询端点
 * （如 POST /public/orders/:orderNo/query）。凭据只放请求体，绝不进 URL/日志。
 * 仅用于无副作用的查询端点；真正的写操作应走 AsyncButton，不得用本 hook 自动重放。
 */
export function useApiPostDetail<T>(
  path: string | null,
  body: unknown,
  enabled = true,
): ApiDetailState<T> {
  const [data, setData] = useState<T | null>(null);
  const [status, setStatus] = useState<ResourceStatus>(path && enabled ? 'loading' : 'empty');
  const [error, setError] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);
  const bodyKey = useRef('');
  bodyKey.current = JSON.stringify(body ?? null);

  useEffect(() => {
    if (!path || !enabled) {
      setData(null);
      setStatus('empty');
      setError(null);
      return;
    }
    let active = true;
    setStatus('loading');
    setError(null);
    setRequestId(null);
    apiRequest<T>(path, {
      method: 'POST',
      body: JSON.stringify(body ?? {}),
    })
      .then((res) => {
        if (!active) return;
        if (!res.ok) {
          setData(null);
          setStatus('error');
          setError(formatApiError(res));
          setRequestId(res.error.request_id);
          return;
        }
        const payload =
          res.data && typeof res.data === 'object' && 'data' in res.data
            ? (res.data as { data: unknown }).data
            : res.data;
        const isEmpty =
          payload === null ||
          payload === undefined ||
          (typeof payload === 'object' &&
            !Array.isArray(payload) &&
            Object.keys(payload as object).length === 0);
        setData((isEmpty ? null : payload) as T | null);
        setStatus(isEmpty ? 'empty' : 'ready');
        setRequestId(res.request_id);
      })
      .catch((e: unknown) => {
        if (!active) return;
        setData(null);
        setStatus('error');
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      active = false;
    };
    // bodyKey 稳定序列化依赖，避免 body 每次渲染新建对象导致无限请求。
  }, [path, enabled, nonce, bodyKey.current]);

  const reload = useCallback(() => setNonce((v) => v + 1), []);
  return { data, status, loading: status === 'loading', error, requestId, reload };
}
