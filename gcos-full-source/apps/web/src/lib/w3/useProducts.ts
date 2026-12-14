/**
 * 商品数据源。
 *
 * 三个明确状态，界面必须据此显示不同文案，不允许混同：
 *   live         —— 真实接口返回，可以直接展示价格与购买入口
 *   demo         —— 本地演示数据（每条带 isDemo 标记，渲染时出「演示」角标）
 *   unavailable  —— 接口失败，不展示任何商品，也不回落到演示数据
 */
"use client";

import * as React from "react";

import { listProducts, type MerchantProduct } from "./api";
import { DEMO_PRODUCT_MAP, DEMO_PRODUCTS } from "./demo";
import type { SiteProduct } from "./render";

export type ProductSourceStatus = "loading" | "live" | "demo" | "unavailable";

export interface ProductSource {
  status: ProductSourceStatus;
  byId: Record<string, SiteProduct | undefined>;
  list: SiteProduct[];
  error?: { code: string; message: string; requestId: string };
  refresh: () => void;
}

function toSiteProduct(p: MerchantProduct): SiteProduct {
  return {
    id: p.id,
    title: p.title,
    ...(p.summary ? { summary: p.summary } : {}),
    ...(p.priceLabel ? { priceLabel: p.priceLabel } : {}),
    ...(p.imageUrl ? { imageUrl: p.imageUrl } : {}),
    ...(p.status ? { status: p.status } : {}),
  };
}

/**
 * @param demoSession 当前是否处于本地演示会话。演示会话直接使用演示商品，
 *                    并且**不会**尝试请求真实接口（避免把 401 当成"没有商品"）。
 */
export function useProductSource(demoSession: boolean): ProductSource {
  const [state, setState] = React.useState<{
    status: ProductSourceStatus;
    byId: Record<string, SiteProduct | undefined>;
    list: SiteProduct[];
    error?: { code: string; message: string; requestId: string };
  }>(() =>
    demoSession
      ? { status: "demo", byId: DEMO_PRODUCT_MAP, list: DEMO_PRODUCTS }
      : { status: "loading", byId: {}, list: [] }
  );

  // 演示会话下，任何在途的真实请求结果都必须丢弃：
  // 否则一个迟到的 500 会把已切好的演示数据源覆盖成「不可用」。
  const demoRef = React.useRef(demoSession);
  demoRef.current = demoSession;

  const load = React.useCallback(async () => {
    if (demoRef.current) return;
    setState((prev) => ({ ...prev, status: "loading" }));
    const res = await listProducts();
    if (demoRef.current) return;
    if (!res.ok) {
      setState({
        status: "unavailable",
        byId: {},
        list: [],
        error: { code: res.error.code, message: res.error.message, requestId: res.error.request_id },
      });
      return;
    }
    const list = res.data.map(toSiteProduct);
    if (demoRef.current) return;
    setState({
      status: "live",
      list,
      byId: Object.fromEntries(list.map((p) => [p.id, p])),
    });
  }, []);

  React.useEffect(() => {
    if (demoSession) {
      setState({ status: "demo", byId: DEMO_PRODUCT_MAP, list: DEMO_PRODUCTS });
      return;
    }
    void load();
  }, [demoSession, load]);

  return { ...state, refresh: () => void load() };
}
