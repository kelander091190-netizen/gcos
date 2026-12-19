"use client";

import * as React from "react";

import { deviceFromViewportWidth } from "@/lib/w3/responsive";
import type { Device } from "@/lib/w3/types";
import {
  PublicSiteView,
  demoFileUrl,
  demoProducts,
  publicImageUrl,
  type PublicSiteData,
} from "./PublicSite";

/**
 * 公开站的响应式设备探测壳。
 *
 * 它只负责把真实视口宽度转换成 Device，再交给唯一的 SiteRenderer；
 * 不复制渲染逻辑，也不引入第二套公开站页面。
 */
export function PublicSiteResponsive({
  slug,
  data,
  pageSlug,
}: {
  slug: string;
  data: PublicSiteData;
  pageSlug?: string;
}) {
  const [device, setDevice] = React.useState<Device>("desktop");

  React.useEffect(() => {
    const sync = () => setDevice(deviceFromViewportWidth(window.innerWidth));
    sync();
    window.addEventListener("resize", sync, { passive: true });
    return () => window.removeEventListener("resize", sync);
  }, []);

  const fileUrl = data.source === "demo" ? demoFileUrl : publicImageUrl(slug);
  const products = data.source === "demo" ? demoProducts() : undefined;

  return (
    <PublicSiteView
      data={data}
      pageSlug={pageSlug}
      fileUrl={fileUrl}
      products={products}
      device={device}
    />
  );
}
