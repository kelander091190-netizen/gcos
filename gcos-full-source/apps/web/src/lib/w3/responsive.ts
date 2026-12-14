/**
 * W3 响应式视口判定。
 *
 * 注意：types.ts 的 DEVICE_WIDTH 是编辑器画布标尺，不是浏览器断点；
 * 这里才是公开站根据真实视口选择响应式覆盖的入口。
 * 公开站与编辑器/预览仍然共用同一个 SiteRenderer，不引入第二套渲染器。
 */
import type { Device } from './types';

export const VIEWPORT_BREAKPOINT = {
  /** ≤ 640px 视为手机 */
  mobileMax: 640,
  /** ≤ 1024px 视为平板，其余视为桌面 */
  tabletMax: 1024,
} as const;

export function deviceFromViewportWidth(width: number): Device {
  if (!Number.isFinite(width) || width <= 0) return 'desktop';
  if (width <= VIEWPORT_BREAKPOINT.mobileMax) return 'mobile';
  if (width <= VIEWPORT_BREAKPOINT.tabletMax) return 'tablet';
  return 'desktop';
}
