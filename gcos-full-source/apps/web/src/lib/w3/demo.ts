/**
 * 本地演示会话数据。
 *
 * 用途：未连接后端时，让商户仍能完整走一遍编辑流程（而不是面对空白画布）。
 * 诚实性约束：
 *   - 所有区块类型都来自 registry 的 54 个合法类型；
 *   - 商品带 isDemo 标记，界面上必须显示「演示」，且演示绑定会阻断发布；
 *   - 素材是本地 SVG 占位图，素材面板标注「演示素材」；
 *   - 会话顶部常驻「演示会话 · 未连接后端」标识，保存/发布不做假成功。
 */
import { buildBlock } from "./build";
import type { SiteProduct } from "./render";
import type { BlockNode, PageDoc } from "./types";
import type { ThemeTokens } from "./registry";

export const DEMO_SITE = {
  id: "demo-site-studio-koto",
  name: "Studio Koto",
  slug: "studio-koto",
  status: "draft",
};

export const DEMO_THEME: ThemeTokens = {
  brand: "#8b6cff",
  bg: "#ffffff",
  fg: "#0a0a0d",
  muted: "#6b7280",
  radius: "14px",
  font: "sans",
  accent: "#f5b544",
};

const pid = (n: number) => `01JQZ8XK4M2N5P7R9T3V6W8YB${n}`;
const fid = (n: number) => `01JQZ9F7H2K4M6P8R0T3V5W7X${n}`;

/** 演示商品（价格文案仅用于展示排版，来源标记为 demo） */
export const DEMO_PRODUCTS: SiteProduct[] = [
  { id: pid(0), title: "Koto 品牌视觉模板包", summary: "12 套版式 + 字体搭配 + 色彩规范，Figma 与 AI 双格式。", priceLabel: "¥ 1,280", status: "active", imageUrl: "/w3-demo/asset-1.svg", isDemo: true },
  { id: pid(1), title: "字体排印指南 · PDF", summary: "86 页中英混排规则，附 24 个可复用排版样例。", priceLabel: "¥ 268", status: "active", imageUrl: "/w3-demo/asset-2.svg", isDemo: true },
  { id: pid(2), title: "一对一品牌咨询 · 60 分钟", summary: "线上会议，梳理定位、视觉与上线节奏，含会后纪要。", priceLabel: "¥ 1,800", status: "active", imageUrl: "/w3-demo/asset-3.svg", isDemo: true },
  { id: pid(3), title: "Logo 设计 · 标准包", summary: "3 版初稿、2 轮修改、全套源文件与使用规范。", priceLabel: "¥ 4,600", status: "active", imageUrl: "/w3-demo/asset-4.svg", isDemo: true },
  { id: pid(4), title: "插画商用授权", summary: "单幅插画的中文区商业使用授权，含 2 次改编。", priceLabel: "¥ 980", status: "active", imageUrl: "/w3-demo/asset-5.svg", isDemo: true },
  { id: pid(5), title: "创作者会员 · 季度", summary: "每季度 2 次作品点评 + 全部模板更新。", priceLabel: "¥ 599", status: "active", imageUrl: "/w3-demo/asset-6.svg", isDemo: true },
];

export const DEMO_PRODUCT_MAP: Record<string, SiteProduct> = Object.fromEntries(
  DEMO_PRODUCTS.map((p) => [p.id, p])
);

/** 演示素材：fileId → 本地占位图。素材面板会标注这是演示素材。 */
export const DEMO_FILES: Array<{ id: string; name: string; url: string; contentType: string }> = [
  { id: fid(0), name: "hero-cover.svg", url: "/w3-demo/hero.svg", contentType: "image/svg+xml" },
  { id: fid(1), name: "portrait.svg", url: "/w3-demo/portrait.svg", contentType: "image/svg+xml" },
  { id: fid(2), name: "work-01.svg", url: "/w3-demo/asset-1.svg", contentType: "image/svg+xml" },
  { id: fid(3), name: "work-02.svg", url: "/w3-demo/asset-2.svg", contentType: "image/svg+xml" },
  { id: fid(4), name: "work-03.svg", url: "/w3-demo/asset-3.svg", contentType: "image/svg+xml" },
  { id: fid(5), name: "work-04.svg", url: "/w3-demo/asset-4.svg", contentType: "image/svg+xml" },
  { id: fid(6), name: "brand-logo.svg", url: "/w3-demo/logo-mark.svg", contentType: "image/svg+xml" },
];

export const DEMO_FILE_MAP: Record<string, string> = Object.fromEntries(
  DEMO_FILES.map((f) => [f.id, f.url])
);

function block(type: string, props: Record<string, unknown> = {}, children?: BlockNode[]): BlockNode {
  const base = buildBlock(type);
  if (!base) throw new Error(`demo fixture 使用了未注册类型：${type}`);
  const node: BlockNode = { ...base, props: { ...base.props, ...props } };
  if (children) node.children = children;
  return node;
}

const navLinks = [
  { label: "作品", url: "/work" },
  { label: "服务", url: "/services" },
  { label: "关于", url: "/about" },
];

function navbar() {
  return block("navbar", { title: "Studio Koto", brandFileId: fid(6), links: navLinks, layout: "simple" });
}

function footer() {
  return block("footer", {
    text: "© 2026 Studio Koto · 保留所有权利",
    align: "center",
    links: [
      { label: "隐私政策", url: "/legal/privacy" },
      { label: "服务条款", url: "/legal/terms" },
    ],
  });
}

export const DEMO_PAGES: PageDoc[] = [
  {
    id: "page-home",
    slug: "",
    title: "首页",
    isHome: true,
    status: "draft",
    blocks: [
      block("announcement_banner", { text: "春季上新 · 数字商品 9 折，活动至 4 月 30 日", href: "/services", style: "info" }),
      navbar(),
      block("hero", {
        title: "为独立创作者打造的品牌视觉系统",
        subtitle: "模板、字体与咨询，帮你在 7 天内上线一个像样的品牌网站。",
        label: "浏览作品",
        href: "/work",
        layout: "centered",
        imageFileId: fid(0),
      }),
      block("feature_grid", {
        title: "为什么选我们",
        columns: "3",
        items: [
          { title: "48 小时交付", text: "标准包从确认到交付不超过两个工作日。" },
          { title: "可商用授权", text: "所有模板含中文区商业使用授权，无需二次付费。" },
          { title: "源头文件", text: "Figma / Illustrator 源文件一并交付，方便二次修改。" },
        ],
      }),
      block("product_grid", { title: "在售商品", productIds: [pid(0), pid(1), pid(5)], columns: "3" }),
      block("testimonials", {
        items: [
          { title: "林 · 独立插画师", text: "拿到模板当天就把作品集上线了，客户说看起来像请了设计团队。" },
          { title: "陈 · 播客主理人", text: "排版规则那本 PDF 解决了我三年的封面丑问题。" },
        ],
      }),
      block("call_to_action", {
        title: "不确定从哪开始？",
        subtitle: "先聊聊你的定位与预算，我们会给出可执行的方案。",
        label: "预约咨询",
        href: "/services",
      }),
      footer(),
    ],
  },
  {
    id: "page-work",
    slug: "work",
    title: "作品",
    isHome: false,
    status: "draft",
    blocks: [
      navbar(),
      block("heading", { title: "作品", subtitle: "2023 – 2026 部分项目，含品牌、包装与数字产品。" }),
      block("portfolio_grid", { fileIds: [fid(2), fid(3), fid(4), fid(5)], columns: "2" }),
      block("statistics", {
        title: "一些数字",
        items: [
          { title: "服务创作者", text: "86" },
          { title: "上线网站", text: "124" },
          { title: "复购率", text: "63%" },
          { title: "平均交付", text: "2 天" },
        ],
      }),
      footer(),
    ],
  },
  {
    id: "page-services",
    slug: "services",
    title: "服务",
    isHome: false,
    status: "draft",
    blocks: [
      navbar(),
      block("heading", { title: "服务", subtitle: "从一次性设计到长期陪跑，按你的阶段选择。" }),
      block("service_list", { productIds: [pid(2), pid(3)], layout: "list", category: "咨询与定制" }),
      block("pricing_table", {
        items: [
          { title: "起步", text: "模板 + 自助上线，适合刚起步的个人创作者。" },
          { title: "标准", text: "模板 + 1 次咨询 + 上线检查，最受欢迎。" },
          { title: "定制", text: "从 0 到 1 的品牌视觉与站点定制。" },
        ],
      }),
      block("faq", {
        items: [
          { q: "模板可以商用吗？", a: "可以。单次购买含中文区商业授权，二次销售需另行授权。" },
          { q: "多久能上线？", a: "使用模板通常 1–2 天；定制项目视范围 2–4 周。" },
          { q: "支持退款吗？", a: "数字商品交付后不支持退款，购买前可先看样例。" },
        ],
      }),
      footer(),
    ],
  },
  {
    id: "page-about",
    slug: "about",
    title: "关于",
    isHome: false,
    status: "draft",
    blocks: [
      navbar(),
      block("hero", {
        title: "关于 Studio Koto",
        subtitle: "一个两人工作室，专注独立创作者品牌与数字商品体验。",
        label: "",
        href: "/",
        layout: "split",
        imageFileId: fid(1),
      }),
      block("creator_profile", {
        title: "Koto · 主理人",
        text: "前互联网产品设计师，2019 年开始为独立创作者做品牌。相信好设计不是装饰，而是让人更快理解你在做什么。",
        fileId: fid(1),
      }),
      block("rich_text", {
        text: "我们只接能做出差异的项目。如果你正在做数字商品、课程或服务型业务，欢迎先看看我们的模板与案例，再决定是否合作。\n\n工作室目前固定在杭州，远程协作覆盖亚洲时区。",
      }),
      block("contact", { email: "hello@studiokoto.design", phone: "+86 571 8888 0000", links: [{ label: "小红书", url: "https://example.com/xiaohongshu" }] }),
      footer(),
    ],
  },
];
