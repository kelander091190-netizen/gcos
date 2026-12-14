/**
 * 发布前的**本地静态检查**（PRD 18 质量检查）。
 *
 * 明确边界：
 *  - 这里只做前端能确定的判断（字段是否为空、引用了没有、隐藏了多少），
 *    不冒充后端校验，也不冒充 SEO 评分。
 *  - error 会阻断发布（与 session.publish 的 errors 判定一致）；
 *    warn / hint 只提示，不阻断——因为最终是否可发布以服务端响应为准。
 */
import { SCHEMA_BY_TYPE } from "./registry";
import type { BlockNode } from "./types";
import { flatten } from "./tree";

export interface QualityItem {
  level: "warn" | "hint";
  message: string;
  detail?: string;
}

export function qualityReport(blocks: BlockNode[]): QualityItem[] {
  const flat = flatten(blocks);
  const items: QualityItem[] = [];

  const missingAlt = flat.filter((f) => {
    if (!SCHEMA_BY_TYPE.get(f.node.type)?.fields.some((x) => x.key === "alt")) return false;
    const alt = f.node.props?.alt;
    return typeof alt !== "string" || alt.trim() === "";
  });
  if (missingAlt.length > 0) {
    items.push({
      level: "warn",
      message: `${missingAlt.length} 张图片缺少替代文字（alt）`,
      detail: "图片 alt 是无障碍与 SEO 的基础项；在右侧属性面板的「图片描述」里补上。",
    });
  }

  const deadButtons = flat.filter((f) => {
    if (!SCHEMA_BY_TYPE.get(f.node.type)?.fields.some((x) => x.key === "href")) return false;
    const href = f.node.props?.href;
    return typeof href !== "string" || href.trim() === "";
  });
  if (deadButtons.length > 0) {
    items.push({
      level: "warn",
      message: `${deadButtons.length} 个按钮/链接没有目标地址`,
      detail: "没有 href 的按钮点了不会有反应，建议改成站内路径或完整 https 地址。",
    });
  }

  const emptyProductBlocks = flat.filter((f) => {
    const schema = SCHEMA_BY_TYPE.get(f.node.type);
    if (!schema || !schema.dataBindings.includes("productIds")) return false;
    const ids = f.node.props?.productIds;
    return !Array.isArray(ids) || ids.length === 0;
  });
  if (emptyProductBlocks.length > 0) {
    items.push({
      level: "warn",
      message: `${emptyProductBlocks.length} 个商品区块还没有绑定商品`,
      detail: "在属性面板里选择真实商品；未绑定时公开站不会编造商品。",
    });
  }

  const hiddenCount = flat.filter((f) => f.node.props?.visible === false).length;
  if (hiddenCount > 0) {
    items.push({
      level: "hint",
      message: `${hiddenCount} 个区块被隐藏（props.visible=false）`,
      detail: "隐藏的区块不会出现在公开页面，但仍在草稿数据里。",
    });
  }

  const hasHeading = flat.some((f) => f.node.type === "heading" || f.node.type === "hero");
  if (flat.length > 0 && !hasHeading) {
    items.push({
      level: "hint",
      message: "页面没有标题类区块",
      detail: "首屏加一个标题（heading）或 Hero，访客更容易理解这个页面是做什么的。",
    });
  }

  if (flat.length > 60) {
    items.push({
      level: "hint",
      message: `这个页面有 ${flat.length} 个区块`,
      detail: "区块越多首屏渲染越慢，建议把内容拆到多个页面（上限 100 个）。",
    });
  }

  const hasFooter = flat.some((f) => f.node.type === "footer");
  if (flat.length > 3 && !hasFooter) {
    items.push({ level: "hint", message: "页面没有页脚", detail: "页脚通常放政策链接与联系方式，能提升可信度。" });
  }

  return items;
}
