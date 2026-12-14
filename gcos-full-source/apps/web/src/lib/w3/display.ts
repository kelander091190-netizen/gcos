/**
 * W3 区块的「产品层」显示信息。
 *
 * 注意：这里只有**显示名称、说明、图标**，属于 UI 层命名，不改变任何契约。
 * 区块 type、分类、字段、默认值、绑定键全部来自 ./registry.ts（官方 registry 逐字副本），
 * 因此不会出现「擅自新增 Block Type」。
 *
 * 分组（category）直接取 registry 的 6 个官方分类，顺序按编辑习惯排列。
 */
import {
  AlignLeft,
  Award,
  BarChart3,
  Briefcase,
  ChevronDown,
  Columns3,
  CreditCard,
  FileText,
  Files,
  Frame,
  GalleryThumbnails,
  Grid3x3,
  Heading,
  HelpCircle,
  Image as ImageIcon,
  Images,
  Info,
  Layers,
  LayoutGrid,
  Mail,
  Megaphone,
  Menu,
  Minus,
  MousePointerClick,
  MoveVertical,
  Navigation,
  Package,
  Palette,
  Quote,
  Receipt,
  Rows3,
  Share2,
  ShoppingBag,
  ShoppingCart,
  Sparkles,
  Square,
  Star,
  Tag,
  Type,
  User,
  Video,
  type LucideIcon,
} from "lucide-react";

import { LEGACY_BLOCK_TYPES, SCHEMA_BY_TYPE, type BlockCategory } from "./registry";

export interface BlockDisplay {
  /** 商户看到的组件名 */
  name: string;
  /** 一句话说明用途 */
  desc: string;
  icon: LucideIcon;
}

/** 54 个已注册类型的显示信息（键集合必须与 registry.BLOCK_TYPES 完全一致）。 */
export const BLOCK_DISPLAY: Record<string, BlockDisplay> = {
  /* 布局 7 */
  container: { name: "内容容器", desc: "带背景与内边距的容器，可放入其他组件", icon: Square },
  section: { name: "区块", desc: "成组的版块，可嵌套组件并设置间距", icon: Rows3 },
  grid: { name: "网格布局", desc: "按列排布子组件，支持 1–4 列", icon: Grid3x3 },
  columns: { name: "分栏", desc: "左右分栏容器", icon: Columns3 },
  spacer: { name: "留白", desc: "控制区块之间的垂直间距", icon: MoveVertical },
  divider: { name: "分隔线", desc: "实线 / 虚线 / 点线分隔", icon: Minus },
  tabs: { name: "选项卡", desc: "多标签切换内容", icon: Layers },

  /* 内容 15 */
  header: { name: "页头", desc: "品牌名与 Logo，可点击回到首页", icon: Frame },
  footer: { name: "页脚", desc: "版权文字与底部链接", icon: AlignLeft },
  hero: { name: "首屏主视觉", desc: "大标题 + 副标题 + 主图 + 按钮", icon: Sparkles },
  text: { name: "文本段落", desc: "一段正文，可设置对齐与颜色", icon: Type },
  heading: { name: "标题", desc: "区块标题与副标题", icon: Heading },
  rich_text: { name: "富文本", desc: "较长的正文内容", icon: FileText },
  image: { name: "图片", desc: "单张图片，来自素材库", icon: ImageIcon },
  image_gallery: { name: "图片画廊", desc: "多张图片组合展示", icon: Images },
  video: { name: "视频", desc: "嵌入 https 视频链接", icon: Video },
  icon: { name: "图标", desc: "强调用的图形符号", icon: Star },
  badge: { name: "徽标", desc: "小号状态或标签文字", icon: Tag },
  quote: { name: "引用", desc: "引文与署名", icon: Quote },
  accordion: { name: "折叠面板", desc: "可展开收起的条目", icon: ChevronDown },
  button: { name: "按钮", desc: "跳转按钮，链接需为 https 或站内路径", icon: MousePointerClick },
  testimonials: { name: "客户评价", desc: "多组客户好评", icon: Star },

  /* 导航 5 */
  navbar: { name: "导航栏", desc: "站内导航与品牌入口", icon: Navigation },
  menu: { name: "菜单", desc: "一组站内链接", icon: Menu },
  breadcrumb: { name: "面包屑", desc: "层级路径导航", icon: MousePointerClick },
  social_links: { name: "社交链接", desc: "外部社交平台入口", icon: Share2 },
  contact: { name: "联系方式", desc: "邮箱、电话与社交入口", icon: Mail },

  /* 商业 12 */
  product_card: { name: "商品卡片", desc: "绑定一个真实商品，价格由商品系统提供", icon: ShoppingBag },
  product_list: { name: "商品列表", desc: "按列表展示多个真实商品", icon: Rows3 },
  product_grid: { name: "商品网格", desc: "网格展示多个真实商品", icon: LayoutGrid },
  product_detail: { name: "商品详情", desc: "单个商品的完整信息", icon: Package },
  product_category: { name: "商品分类", desc: "按分类聚合商品", icon: Grid3x3 },
  service_card: { name: "服务卡片", desc: "一项服务的介绍卡", icon: Briefcase },
  service_package: { name: "服务套餐", desc: "多档服务组合", icon: Layers },
  price_display: { name: "价格展示", desc: "只读价格，来自商品系统", icon: Tag },
  purchase_button: { name: "购买按钮", desc: "跳转 GCOS 结算流程", icon: ShoppingCart },
  checkout_entry: { name: "结算入口", desc: "引导到结算页的入口", icon: CreditCard },
  order_information: { name: "订单说明", desc: "说明订单与交付方式", icon: Receipt },
  service_list: { name: "服务列表", desc: "多项服务并列展示", icon: Files },

  /* 创作者 7 */
  portfolio_gallery: { name: "作品画廊", desc: "创作者作品图片墙", icon: GalleryThumbnails },
  portfolio_grid: { name: "作品网格", desc: "按网格排布作品", icon: LayoutGrid },
  project_showcase: { name: "项目展示", desc: "重点项目陈列", icon: Frame },
  artwork_gallery: { name: "画作画廊", desc: "插画 / 画作展示", icon: Images },
  creator_profile: { name: "创作者资料", desc: "头像、名称与简介", icon: User },
  commission_information: { name: "约稿说明", desc: "接稿规则与流程说明", icon: Info },
  service_introduction: { name: "服务介绍", desc: "服务能力与范围说明", icon: Briefcase },

  /* 营销 8 */
  announcement: { name: "公告条", desc: "顶部一行公告文字", icon: Megaphone },
  announcement_banner: { name: "活动横幅", desc: "带链接的推广横幅", icon: Megaphone },
  pricing_table: { name: "价格表", desc: "方案对比，价格需以商品系统为准", icon: Tag },
  feature_grid: { name: "功能网格", desc: "多条卖点并列", icon: LayoutGrid },
  call_to_action: { name: "行动号召", desc: "引导访客下一步操作", icon: MousePointerClick },
  faq: { name: "常见问题", desc: "问答列表", icon: HelpCircle },
  statistics: { name: "数据指标", desc: "关键数字展示", icon: BarChart3 },
  logo_wall: { name: "合作伙伴", desc: "合作品牌 Logo 墙", icon: Award },
};

/** 官方 6 个分类，按组件库展示顺序。 */
export const CATEGORY_ORDER: BlockCategory[] = ["布局", "内容", "商业", "导航", "创作者", "营销"];

export const CATEGORY_META: Record<BlockCategory, { hint: string }> = {
  布局: { hint: "搭结构" },
  内容: { hint: "写内容" },
  商业: { hint: "卖商品" },
  导航: { hint: "串页面" },
  创作者: { hint: "秀作品" },
  营销: { hint: "促转化" },
};

/** 商业分类在面板里再分三组，避免 12 个组件平铺。 */
export const COMMERCE_GROUPS: Array<{ label: string; types: string[] }> = [
  { label: "商品", types: ["product_card", "product_grid", "product_list", "product_detail", "product_category", "price_display"] },
  { label: "服务", types: ["service_card", "service_package", "service_list", "service_introduction", "commission_information"] },
  { label: "转化", types: ["purchase_button", "checkout_entry", "order_information", "pricing_table"] },
];

const FALLBACK: BlockDisplay = { name: "未注册区块", desc: "该类型不在 Block Registry 中", icon: Palette };

/** 未知类型也必须能显示，但不能被当成可用组件。 */
export function displayOf(type: string): BlockDisplay {
  return BLOCK_DISPLAY[type] ?? { ...FALLBACK, name: `未注册区块 · ${type}` };
}

export function isRegistered(type: string): boolean {
  return SCHEMA_BY_TYPE.has(type);
}

export function isLegacy(type: string): boolean {
  return LEGACY_BLOCK_TYPES.includes(type);
}

/** 组件库分组：分类 → 组件（顺序固定，便于键盘导航）。 */
export function libraryGroups(): Array<{ category: BlockCategory; types: string[] }> {
  return CATEGORY_ORDER.map((category) => ({
    category,
    types: SCHEMA_BY_TYPE.size
      ? Array.from(SCHEMA_BY_TYPE.values())
          .filter((s) => s.category === category)
          .map((s) => s.type)
      : [],
  })).filter((g) => g.types.length > 0);
}
