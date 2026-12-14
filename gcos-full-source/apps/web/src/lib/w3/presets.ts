/**
 * 产品组件（复合组件）预设。
 *
 * PRD 2.3 / 5.2 明确要求：不得把 54 个 Schema 直接当成 54 个用户组件，
 * 必须区分「底层 Block Type」与「用户理解的产品组件」；复合组件必须由**已有 Block** 组合而成。
 *
 * 因此本文件：
 *  - 不新增任何 Block Type，全部经由 build.ts（只取 registry defaults）创建；
 *  - 只覆盖 schema.fields 中真实存在的字段，绝不夹带自造字段；
 *  - 组合出的子树深度 ≤ 4（MAX_DEPTH），可安全插入任意合法容器；
 *  - 一个预设可以产出多个顶层区块（例如「整站起手式」），由 session.insertPreset 一次落地。
 */
import { SCHEMA_BY_TYPE } from "./registry";
import { buildBlock } from "./build";
import type { BlockNode } from "./types";

/** PRD 5.2 的六类「用户视角分类」，不等同于 registry 的 6 个内部 category。 */
export type PresetGroup = "布局结构" | "品牌展示" | "商业展示" | "网站导航" | "转化内容" | "基础内容";

export const PRESET_GROUP_ORDER: PresetGroup[] = [
  "基础内容",
  "布局结构",
  "品牌展示",
  "商业展示",
  "网站导航",
  "转化内容",
];

export interface PresetDef {
  id: string;
  name: string;
  desc: string;
  group: PresetGroup;
  /** 产出 1..n 个顶层区块 */
  build: () => BlockNode[];
}

/**
 * 创建区块并只允许覆盖 schema 已声明的字段。
 * 传错键名会被丢弃 —— 宁可少一个字段，也不往持久化数据里写入契约外属性。
 */
function mk(type: string, patch?: Record<string, unknown>, children?: BlockNode[]): BlockNode {
  const node = buildBlock(type);
  if (!node) throw new Error(`preset 使用了未注册的区块类型：${type}`);
  const schema = SCHEMA_BY_TYPE.get(type)!;
  const allowed = new Set(schema.fields.map((f) => f.key));
  if (patch) {
    for (const [key, value] of Object.entries(patch)) {
      if (!allowed.has(key)) continue;
      if (value === undefined) continue;
      node.props[key] = value as never;
    }
  }
  if (schema.container && children && children.length > 0) node.children = children;
  return node;
}

function section(title: string, children: BlockNode[], background?: string): BlockNode {
  return mk(
    "section",
    { title, layout: "stack", spacing: "32px", ...(background ? { background } : {}) },
    children
  );
}

export const PRESETS: PresetDef[] = [
  /* ------------------------------ 基础内容 ------------------------------ */
  {
    id: "title-text",
    name: "标题 + 段落",
    group: "基础内容",
    desc: "一个带说明的两级标题区，常见于每个版块的开头",
    build: () => [
      section("标题 + 段落", [
        mk("heading", { title: "版块标题", subtitle: "一句话说明这个版块在讲什么", align: "left" }),
        mk("text", { text: "在这里补充更具体的内容。文字在属性面板里随时可以改。", align: "left" }),
      ]),
    ],
  },

  /* ------------------------------ 布局结构 ------------------------------ */
  {
    id: "two-col",
    name: "双列布局",
    group: "布局结构",
    desc: "左右两个容器，放入任意组件；手机上自动收成一列",
    build: () => [
      mk("columns", { columns: "2", spacing: "24px" }, [mk("container"), mk("container")]),
    ],
  },
  {
    id: "three-col",
    name: "三列布局",
    group: "布局结构",
    desc: "三栏均分，适合并列特性、流程步骤",
    build: () => [
      mk("columns", { columns: "3", spacing: "20px" }, [mk("container"), mk("container"), mk("container")]),
    ],
  },
  {
    id: "card-grid",
    name: "卡片网格",
    group: "布局结构",
    desc: "三列网格容器，每格是一张空卡片",
    build: () => [
      mk("grid", { columns: "3", spacing: "20px" }, [
        mk("container", { padding: "24px" }),
        mk("container", { padding: "24px" }),
        mk("container", { padding: "24px" }),
      ]),
    ],
  },
  {
    id: "hero-split",
    name: "首屏 · 左文右图",
    group: "布局结构",
    desc: "左侧标题与按钮、右侧配图的经典首屏（非 hero 区块，可自由拆改）",
    build: () => [
      section(
        "",
        [
          mk("columns", { columns: "2", spacing: "40px" }, [
            mk("container", { padding: "24px" }, [
              mk("heading", { title: "把你的品牌讲清楚", subtitle: "标题、说明与一个明确的行动按钮", align: "left" }),
              mk("text", { text: "用两三句话说明你提供什么、给谁、为什么值得选择。", align: "left" }),
              mk("button", { label: "查看作品", href: "/", style: "solid", align: "left" }),
            ]),
            mk("container", { padding: "24px" }, [mk("image", { alt: "首屏配图", width: "100%" })]),
          ]),
        ],
        "#f8f7ff"
      ),
    ],
  },

  /* ------------------------------ 品牌展示 ------------------------------ */
  {
    id: "brand-intro",
    name: "品牌介绍",
    group: "品牌展示",
    desc: "标题 + 图文两栏，讲清你是谁",
    build: () => [
      section("品牌介绍", [
        mk("heading", { title: "关于我", subtitle: "一句话定位", align: "left" }),
        mk("columns", { columns: "2", spacing: "32px" }, [
          mk("container", { padding: "8px" }, [
            mk("rich_text", { text: "在这里写下你的背景、擅长的方向，以及客户为什么选择你。", align: "left" }),
          ]),
          mk("container", { padding: "8px" }, [mk("image", { alt: "品牌图片", width: "100%" })]),
        ]),
      ]),
    ],
  },
  {
    id: "brand-features",
    name: "品牌特色",
    group: "品牌展示",
    desc: "三条并排卖点，标题可改、条目可增删",
    build: () => [
      section("品牌特色", [
        mk("feature_grid", {
          title: "为什么选择我",
          columns: "3",
          items: [
            { title: "专业交付", text: "说明你的交付标准与周期" },
            { title: "原创设计", text: "说明你的创意来源与方法" },
            { title: "售后支持", text: "说明修改与沟通方式" },
          ],
        }),
      ]),
    ],
  },
  {
    id: "brand-gallery",
    name: "品牌图片墙",
    group: "品牌展示",
    desc: "网格图片展示，适合作品、环境、产品实拍",
    build: () => [
      section("图片墙", [mk("heading", { title: "一些近作", align: "left" }), mk("image_gallery", { layout: "grid" })]),
    ],
  },

  /* ------------------------------ 商业展示 ------------------------------ */
  {
    id: "product-showcase",
    name: "商品展示区",
    group: "商业展示",
    desc: "三列商品网格，绑定 GCOS 真实商品（价格只读，来自商品接口）",
    build: () => [
      section("商品展示", [
        mk("heading", { title: "在售商品", subtitle: "点击卡片进入商品详情", align: "left" }),
        mk("product_grid", { columns: "3" }),
      ]),
    ],
  },
  {
    id: "service-showcase",
    name: "服务展示区",
    group: "商业展示",
    desc: "服务列表，绑定真实服务类商品",
    build: () => [
      section("服务展示", [
        mk("heading", { title: "可预约的服务", align: "left" }),
        mk("service_list", { layout: "list", category: "服务" }),
      ]),
    ],
  },
  {
    id: "pricing-block",
    name: "价格说明",
    group: "商业展示",
    desc: "方案对比表；价格数字不可手写，需在 GCOS 商品中维护",
    build: () => [
      section("价格说明", [
        mk("heading", { title: "方案与价格", align: "left" }),
        mk("pricing_table", {
          items: [
            { title: "基础方案", text: "适合个人创作者 · 价格请在商品系统维护" },
            { title: "进阶方案", text: "适合小团队 · 价格请在商品系统维护" },
          ],
        }),
      ]),
    ],
  },

  /* ------------------------------ 网站导航 ------------------------------ */
  {
    id: "site-footer",
    name: "页脚",
    group: "网站导航",
    desc: "版权信息 + 社交入口，整站通用",
    build: () => [
      mk("container", { background: "#0f172a", padding: "32px" }, [
        mk("footer", { text: "© 2026 保留所有权利", align: "center" }),
        mk("social_links", { style: "icons" }),
      ]),
    ],
  },

  /* ------------------------------ 转化内容 ------------------------------ */
  {
    id: "cta-band",
    name: "转化横幅",
    group: "转化内容",
    desc: "一句主张加一个按钮，放在页面中段或结尾",
    build: () => [
      mk("call_to_action", {
        title: "想聊一个项目？",
        subtitle: "留下需求，我会在 24 小时内回复",
        label: "联系我",
        href: "/contact",
      }),
    ],
  },
  {
    id: "faq-block",
    name: "常见问题",
    group: "转化内容",
    desc: "折叠问答，减少重复沟通",
    build: () => [
      section("常见问题", [
        mk("heading", { title: "常见问题", align: "left" }),
        mk("faq", {
          items: [
            { q: "交付周期多久？", a: "在这里填写真实周期" },
            { q: "可以修改几次？", a: "在这里填写修改政策" },
          ],
        }),
      ]),
    ],
  },
  {
    id: "testimonial-block",
    name: "客户评价",
    group: "转化内容",
    desc: "引用式评价区",
    build: () => [
      section("客户评价", [
        mk("heading", { title: "他们怎么说", align: "center" }),
        mk("testimonials", {
          items: [
            { title: "客户 A", text: "在这里填写真实评价" },
            { title: "客户 B", text: "在这里填写真实评价" },
          ],
        }),
      ]),
    ],
  },
  {
    id: "contact-block",
    name: "联系入口",
    group: "转化内容",
    desc: "邮箱、电话与社交链接",
    build: () => [
      section("联系", [
        mk("heading", { title: "联系我", align: "left" }),
        mk("contact", { email: "", phone: "" }),
        mk("social_links", { style: "icons" }),
      ]),
    ],
  },
];

/** 整站起手式：一次插入页头 + 首屏 + 商品 + 页脚，让空白网站 30 秒内成型。 */
export const STARTER_PRESET: PresetDef = {
  id: "starter-site",
  name: "整站起手式",
  group: "网站导航",
  desc: "页头 + 首屏 + 商品展示 + 页脚，一键铺满空白页（共 12 个区块）",
  build: () => {
    const header = mk("header", { title: "我的品牌", href: "/", layout: "simple" });
    const hero = PRESETS.find((p) => p.id === "hero-split")!.build();
    const products = PRESETS.find((p) => p.id === "product-showcase")!.build();
    const cta = PRESETS.find((p) => p.id === "cta-band")!.build();
    const footer = PRESETS.find((p) => p.id === "site-footer")!.build();
    return [header, ...hero, ...products, ...cta, ...footer];
  },
};

export const ALL_PRESETS: PresetDef[] = [...PRESETS, STARTER_PRESET];

export const PRESET_BY_ID: Map<string, PresetDef> = new Map(ALL_PRESETS.map((p) => [p.id, p]));

export function presetsByGroup(): Array<{ group: PresetGroup; items: PresetDef[] }> {
  return PRESET_GROUP_ORDER.map((group) => ({
    group,
    items: ALL_PRESETS.filter((p) => p.group === group),
  })).filter((g) => g.items.length > 0);
}

/** 生成预设的区块数组（调用方负责插入）。 */
export function buildPreset(id: string): BlockNode[] | null {
  const preset = PRESET_BY_ID.get(id);
  if (!preset) return null;
  return preset.build();
}
