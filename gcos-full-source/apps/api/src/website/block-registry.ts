import { BadRequestException } from '@nestjs/common';
import { apiError } from '../common/api-error';

/**
 * GCOS Website Builder W3 — shared Block Registry (server-side authority).
 *
 * W0/W1 defined 16 base types. W3 EXTENDS the SAME whitelist to cover the
 * product-tier component library (layout/content/nav/commerce/creator/marketing).
 * There is still exactly ONE registry, ONE Page Schema (draft_blocks), ONE
 * renderer and ONE save chain. No W3-specific engine is introduced.
 *
 * Security invariants kept from W0/W1:
 *  - unknown block types are rejected;
 *  - text/URLs are checked; script/markup/protocol smuggling is rejected;
 *  - style/responsive props accept SAFE PRESET TOKENS only (no ;{}()<> url());
 *  - product/file references are extracted as REAL ids for tenant RLS checks;
 *  - client-supplied price/amount is NEVER accepted as trusted business data;
 *  - block count, nesting depth and payload size are bounded.
 */

export const BLOCK_SCHEMA_VERSION = 3;

export type BlockCategory = '布局' | '内容' | '导航' | '商业' | '创作者' | '营销';

export interface BlockFieldSchema {
  key: string;
  label: string;
  kind: string;
  options?: Array<{ value: string; label: string }>;
  hint?: string;
}

export interface BlockSchema {
  type: string;
  category: BlockCategory;
  version: number;
  defaults: Record<string, unknown>;
  fields: BlockFieldSchema[];
  /** Real GCOS references only: productId/productIds/fileId/fileIds variants. */
  dataBindings: string[];
  /** Safe responsive token overrides are supported by this block. */
  responsive: boolean;
  /** Container blocks may hold a bounded child tree (MAX_DEPTH). */
  container?: boolean;
  /** These bindings MUST resolve to a real active product (no placeholder). */
  requiredBindings?: string[];
}

const ALIGN_OPTIONS = [
  { value: 'left', label: '左对齐' },
  { value: 'center', label: '居中' },
  { value: 'right', label: '右对齐' },
];
const LAYOUT_OPTIONS = [
  { value: 'grid', label: '网格' },
  { value: 'list', label: '列表' },
  { value: 'stack', label: '堆叠' },
  { value: 'split', label: '分栏' },
];

/**
 * Link target / rel whitelist. The renderer only accepts these exact values and
 * rejects any other string outright, so the editor never offers free text.
 * The empty string means "not configured" and falls back to the renderer default
 * (external links: _blank + noopener noreferrer; internal links: no attributes).
 */
export const LINK_TARGET_OPTIONS = [
  { value: '', label: '默认（外链新窗口 / 站内当前窗口）' },
  { value: '_self', label: '当前窗口 (_self)' },
  { value: '_blank', label: '新窗口 (_blank)' },
  { value: '_parent', label: '父窗口 (_parent)' },
  { value: '_top', label: '顶层窗口 (_top)' },
];

export const LINK_REL_OPTIONS = [
  { value: '', label: '默认（外链 noopener noreferrer）' },
  { value: 'noopener noreferrer', label: 'noopener noreferrer' },
  { value: 'nofollow', label: 'nofollow' },
  { value: 'noopener noreferrer nofollow', label: 'noopener noreferrer nofollow' },
  { value: 'ugc', label: 'ugc' },
  { value: 'sponsored', label: 'sponsored' },
];

/** product_list 「显示数量」 options; the renderer only accepts integers in 1..50. */
export const COUNT_OPTIONS = [
  { value: '2', label: '2 个' },
  { value: '3', label: '3 个' },
  { value: '4', label: '4 个' },
  { value: '6', label: '6 个' },
  { value: '8', label: '8 个' },
  { value: '12', label: '12 个' },
];

function f(
  key: string,
  label: string,
  kind = 'text',
  options?: BlockFieldSchema['options'],
  hint?: string,
): BlockFieldSchema {
  return { key, label, kind, ...(options ? { options } : {}), ...(hint ? { hint } : {}) };
}
function schema(
  type: string,
  category: BlockCategory,
  defaults: Record<string, unknown>,
  fields: BlockFieldSchema[],
  dataBindings: string[] = [],
  extra: Partial<BlockSchema> = {},
): BlockSchema {
  return {
    type,
    category,
    version: 1,
    defaults,
    fields,
    dataBindings,
    responsive: true,
    ...extra,
  };
}

/**
 * The complete registered component catalogue. This is the authoritative
 * metadata table: backend validation is the source of truth and editor forms
 * are generated from it. The frontend keeps a generated local copy at
 * apps/web/src/lib/w3/registry.ts (extracted from this server file by script);
 * that copy drives editor forms and client-side pre-validation only, while
 * validation authority stays here. See that file's header for the generation
 * source and the Phase30 divergences synced back to this server registry.
 */
export const BLOCK_SCHEMAS: BlockSchema[] = [
  /* ---------------------------- 布局 ---------------------------- */
  schema(
    'container',
    '布局',
    { width: '100%', background: '#ffffff', padding: '16px' },
    [
      f('width', '内容宽度', 'select', [
        { value: '100%', label: '100%' },
        { value: '80%', label: '80%' },
      ]),
      f('background', '区块背景', 'color'),
      f('padding', '内边距', 'select'),
      f('align', '对齐方式', 'align', ALIGN_OPTIONS),
    ],
    [],
    { container: true },
  ),
  schema(
    'section',
    '布局',
    { layout: 'stack', spacing: '32px', background: '#ffffff' },
    [
      f('title', '区块标题'),
      f('layout', '布局', 'select', LAYOUT_OPTIONS),
      f('spacing', '间距', 'select'),
      f('background', '背景', 'color'),
    ],
    [],
    { container: true },
  ),
  schema(
    'grid',
    '布局',
    { columns: '2', spacing: '16px' },
    [
      f('columns', '列数', 'select', [
        { value: '1', label: '1' },
        { value: '2', label: '2' },
        { value: '3', label: '3' },
        { value: '4', label: '4' },
      ]),
      f('spacing', '间距', 'select'),
    ],
    [],
    { container: true },
  ),
  schema(
    'columns',
    '布局',
    { columns: '2', spacing: '16px' },
    [f('columns', '列数', 'select'), f('spacing', '间距', 'select')],
    [],
    { container: true },
  ),
  schema('spacer', '布局', { spacing: '32px' }, [f('spacing', '间距', 'select')]),
  schema('divider', '布局', { style: 'solid', spacing: '16px' }, [
    f('style', '线条样式', 'select', [
      { value: 'solid', label: '实线' },
      { value: 'dashed', label: '虚线' },
      { value: 'dotted', label: '点线' },
    ]),
    f('spacing', '上下间距', 'select'),
  ]),
  schema('tabs', '布局', { items: [{ title: '标签一', text: '内容一' }] }, [
    f('items', '标签页', 'items'),
  ]),

  /* ---------------------------- 内容 ---------------------------- */
  schema(
    'header',
    '内容',
    { title: '我的品牌', href: '/', layout: 'simple' },
    [
      f('title', '品牌名称'),
      f('brandFileId', '品牌 Logo', 'image'),
      f('href', '点击链接', 'url'),
      f('layout', '显示方式', 'select'),
    ],
    ['brandFileId'],
    { responsive: false },
  ),
  schema('footer', '内容', { text: '© 2026 保留所有权利', align: 'center' }, [
    f('text', '版权文字', 'textarea'),
    f('links', '底部链接', 'links'),
    f('align', '对齐方式', 'align', ALIGN_OPTIONS),
  ]),
  schema(
    'hero',
    '内容',
    {
      title: '欢迎来到我的网站',
      subtitle: '在这里写下吸引人的介绍',
      href: '/',
      label: '了解更多',
      layout: 'centered',
    },
    [
      f('title', '主标题'),
      f('subtitle', '副标题', 'textarea'),
      f('imageFileId', '主视觉图片', 'image'),
      f('label', '按钮文案'),
      f('href', '按钮链接', 'url'),
      f('layout', '布局', 'select'),
    ],
    ['imageFileId'],
  ),
  schema('text', '内容', { text: '在这里输入正文内容。', align: 'left' }, [
    f('text', '正文内容', 'textarea'),
    f('align', '对齐方式', 'align', ALIGN_OPTIONS),
    f('color', '文字颜色', 'color'),
  ]),
  schema('heading', '内容', { title: '标题', align: 'left' }, [
    f('title', '标题'),
    f('subtitle', '副标题'),
    f('align', '对齐方式', 'align', ALIGN_OPTIONS),
  ]),
  schema('rich_text', '内容', { text: '在这里输入正文内容。', align: 'left' }, [
    f('text', '正文内容', 'textarea'),
    f('align', '对齐方式', 'align', ALIGN_OPTIONS),
  ]),
  schema(
    'image',
    '内容',
    { alt: '图片', width: '100%' },
    [f('fileId', '图片文件', 'image'), f('alt', '替代文字'), f('width', '宽度', 'select')],
    ['fileId'],
  ),
  schema(
    'image_gallery',
    '内容',
    { fileIds: [], layout: 'grid' },
    [f('fileIds', '图片', 'images'), f('layout', '展示布局', 'select', LAYOUT_OPTIONS)],
    ['fileIds'],
  ),
  schema('video', '内容', { title: '视频', href: '', layout: 'centered' }, [
    f('title', '视频标题'),
    f('href', '视频地址', 'url', undefined, '仅 https 或站内路径；不执行脚本'),
    f('layout', '布局', 'select'),
  ]),
  schema('icon', '内容', { label: '图标', align: 'center' }, [
    f('label', '图标说明'),
    f('align', '对齐方式', 'align', ALIGN_OPTIONS),
  ]),
  schema('badge', '内容', { label: '标签', style: 'info' }, [
    f('label', '标签文字'),
    f('style', '样式', 'select'),
  ]),
  schema('quote', '内容', { text: '引文内容', caption: '作者' }, [
    f('text', '引文内容', 'textarea'),
    f('caption', '署名'),
  ]),
  schema('accordion', '内容', { items: [{ q: '问题', a: '答案' }] }, [
    f('items', '问答列表', 'items'),
  ]),
  schema('button', '内容', { label: '点击这里', href: '/', style: 'solid' }, [
    f('label', '按钮文案'),
    f('href', '按钮链接', 'url'),
    f('style', '样式', 'select'),
    f('align', '对齐方式', 'align', ALIGN_OPTIONS),
    f(
      'target',
      '打开方式',
      'select',
      LINK_TARGET_OPTIONS,
      '留空时外链默认新窗口打开，站内链接默认当前窗口',
    ),
    f('rel', 'rel 属性', 'select', LINK_REL_OPTIONS, '留空时外链默认 noopener noreferrer'),
  ]),
  schema('testimonials', '内容', { items: [{ title: '客户评价', text: '评价内容' }] }, [
    f('items', '评价列表', 'items'),
  ]),
  schema('announcement', '营销', { text: '欢迎光临！', href: '/', style: 'info' }, [
    f('text', '公告文字'),
    f('href', '公告链接', 'url'),
    f('style', '样式', 'select'),
  ]),
  schema('announcement_banner', '营销', { text: '欢迎光临！', href: '/', style: 'info' }, [
    f('text', '横幅文字'),
    f('href', '链接', 'url'),
    f('style', '样式', 'select'),
  ]),

  /* ---------------------------- 导航 ---------------------------- */
  schema(
    'navbar',
    '导航',
    { title: '我的品牌', layout: 'simple' },
    [
      f('title', '品牌名称'),
      f('brandFileId', '品牌 Logo', 'image'),
      f('links', '导航链接', 'links'),
      f('layout', '布局', 'select'),
    ],
    ['brandFileId'],
  ),
  schema('breadcrumb', '导航', { links: [{ label: '首页', url: '/' }] }, [
    f('links', '面包屑', 'links'),
  ]),
  schema('menu', '导航', { links: [{ label: '菜单', url: '/' }] }, [
    f('links', '菜单项', 'links'),
    f('layout', '布局', 'select', LAYOUT_OPTIONS),
  ]),
  schema('social_links', '导航', { links: [], style: 'icons' }, [
    f('links', '社交链接', 'links'),
    f('style', '显示样式', 'select'),
  ]),
  schema(
    'contact',
    '导航',
    { email: 'hello@example.com', phone: '' },
    [f('email', '联系邮箱'), f('phone', '联系电话'), f('links', '社交入口', 'links')],
    [],
    { responsive: false },
  ),

  /* ---------------------------- 商业 ---------------------------- */
  schema(
    'product_card',
    '商业',
    { productId: '', layout: 'card' },
    [
      f('productId', '选择商品', 'product', undefined, '只引用真实商品，价格由 GCOS 商品系统提供'),
      f('layout', '展示方式', 'select'),
    ],
    ['productId'],
  ),
  schema(
    'product_list',
    '商业',
    { productIds: [], layout: 'grid', count: 4 },
    [
      f('productIds', '选择商品', 'products'),
      f('layout', '展示布局', 'select', LAYOUT_OPTIONS),
      f('count', '显示数量', 'select', COUNT_OPTIONS, '只截断展示数量，不改变已绑定的商品引用'),
      f('category', '分类标签'),
    ],
    ['productIds'],
  ),
  schema(
    'product_grid',
    '商业',
    { productIds: [], columns: '3' },
    [
      f('productIds', '选择商品', 'products'),
      f('columns', '列数', 'select'),
      f('category', '分类标签'),
    ],
    ['productIds'],
  ),
  schema(
    'product_detail',
    '商业',
    { productId: '', layout: 'stack' },
    [f('productId', '选择商品', 'product'), f('layout', '展示方式', 'select')],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  schema(
    'product_category',
    '商业',
    { category: '精选', productIds: [], layout: 'grid' },
    [
      f('category', '分类名称'),
      f('productIds', '分类商品', 'products'),
      f('layout', '布局', 'select', LAYOUT_OPTIONS),
    ],
    ['productIds'],
  ),
  schema(
    'service_card',
    '商业',
    { productId: '', title: '服务', layout: 'card' },
    [
      f('title', '服务标题'),
      f('productId', '关联真实商品', 'product'),
      f('layout', '展示方式', 'select'),
    ],
    ['productId'],
  ),
  schema(
    'service_package',
    '商业',
    { productIds: [], title: '服务套餐', layout: 'list' },
    [
      f('title', '套餐标题'),
      f('productIds', '关联真实商品', 'products'),
      f('layout', '布局', 'select', LAYOUT_OPTIONS),
    ],
    ['productIds'],
  ),
  schema(
    'price_display',
    '商业',
    { productId: '', layout: 'inline' },
    [
      f('productId', '选择商品', 'product', undefined, '价格只读，来自 GCOS 商品系统'),
      f('layout', '展示方式', 'select'),
    ],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  schema(
    'purchase_button',
    '商业',
    { productId: '', label: '立即购买', href: '' },
    [
      f('productId', '选择商品', 'product', undefined, '必须绑定真实商品，跳转 GCOS Checkout'),
      f('label', '按钮文案'),
      f(
        'href',
        '站内结算路径',
        'url',
        undefined,
        '留空则使用站点真实的结算入口 /checkout/{storeSlug}/{productId}',
      ),
      f('target', '打开方式', 'select', LINK_TARGET_OPTIONS),
      f('rel', 'rel 属性', 'select', LINK_REL_OPTIONS),
    ],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  schema(
    'checkout_entry',
    '商业',
    { productId: '', label: '前往结算', href: '' },
    [
      f('productId', '选择商品', 'product'),
      f('label', '入口文案'),
      f(
        'href',
        '站内结算路径',
        'url',
        undefined,
        '留空则使用站点真实的结算入口 /checkout/{storeSlug}/{productId}',
      ),
      f('target', '打开方式', 'select', LINK_TARGET_OPTIONS),
      f('rel', 'rel 属性', 'select', LINK_REL_OPTIONS),
    ],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  schema(
    'order_information',
    '商业',
    { title: '订单信息', text: '订单状态由 GCOS 订单系统提供' },
    [f('title', '标题'), f('text', '说明文字', 'textarea')],
    [],
  ),
  schema(
    'service_list',
    '商业',
    { productIds: [], category: '服务', layout: 'list' },
    [
      f('productIds', '关联商品（可选）', 'products'),
      f('category', '服务标题'),
      f('layout', '展示方式', 'select', LAYOUT_OPTIONS),
    ],
    ['productIds'],
  ),
  schema(
    'pricing_table',
    '营销',
    { items: [{ title: '方案', text: '请到 GCOS 商品系统查看价格' }] },
    [f('items', '方案列表', 'items')],
    [],
  ),

  /* ---------------------------- 创作者 ---------------------------- */
  schema(
    'portfolio_gallery',
    '创作者',
    { fileIds: [], layout: 'grid' },
    [f('fileIds', '作品图片', 'images'), f('layout', '展示布局', 'select', LAYOUT_OPTIONS)],
    ['fileIds'],
  ),
  schema(
    'portfolio_grid',
    '创作者',
    { fileIds: [], layout: 'grid', columns: '3' },
    [
      f('fileIds', '作品图片', 'images'),
      f('layout', '布局', 'select', LAYOUT_OPTIONS),
      f('columns', '列数', 'select'),
    ],
    ['fileIds'],
  ),
  schema(
    'project_showcase',
    '创作者',
    { title: '项目展示', fileIds: [], text: '项目说明' },
    [f('title', '项目标题'), f('fileIds', '项目图片', 'images'), f('text', '项目说明', 'textarea')],
    ['fileIds'],
  ),
  schema(
    'artwork_gallery',
    '创作者',
    { fileIds: [], layout: 'grid' },
    [f('fileIds', '作品图片', 'images'), f('layout', '展示布局', 'select', LAYOUT_OPTIONS)],
    ['fileIds'],
  ),
  schema(
    'creator_profile',
    '创作者',
    { title: '创作者', text: '个人简介', fileId: '' },
    [f('title', '名称'), f('text', '简介', 'textarea'), f('fileId', '头像', 'image')],
    ['fileId'],
  ),
  schema(
    'commission_information',
    '创作者',
    { title: '委托说明', text: '委托流程与时间由服务方说明' },
    [f('title', '标题'), f('text', '说明', 'textarea'), f('href', '更多说明', 'url')],
  ),
  schema(
    'service_introduction',
    '创作者',
    { title: '服务介绍', text: '在这里介绍服务内容' },
    [f('title', '标题'), f('text', '介绍', 'textarea'), f('fileId', '配图', 'image')],
    ['fileId'],
  ),

  /* ---------------------------- 营销 ---------------------------- */
  schema(
    'feature_grid',
    '营销',
    { title: '核心优势', items: [{ title: '优势', text: '说明' }], columns: '3' },
    [f('title', '标题'), f('items', '优势列表', 'items'), f('columns', '列数', 'select')],
  ),
  schema('call_to_action', '营销', { title: '立即开始', label: '了解更多', href: '/' }, [
    f('title', '标题'),
    f('subtitle', '副标题'),
    f('label', '按钮文案'),
    f('href', '链接', 'url'),
  ]),
  schema('faq', '营销', { items: [{ q: '常见问题', a: '在这里填写答案' }] }, [
    f('items', '问答列表', 'items'),
  ]),
  schema('statistics', '营销', { title: '数据概览', items: [{ title: '指标', text: '数值' }] }, [
    f('title', '标题'),
    f('items', '指标列表', 'items'),
  ]),
  schema(
    'logo_wall',
    '营销',
    { title: '合作伙伴', fileIds: [] },
    [f('title', '标题'), f('fileIds', 'Logo 图片', 'images')],
    ['fileIds'],
  ),
];

export const BLOCK_TYPES = BLOCK_SCHEMAS.map((s) => s.type);
export type BlockType = string;
const BLOCK_TYPE_SET = new Set<string>(BLOCK_TYPES);
const SCHEMA_BY_TYPE = new Map(BLOCK_SCHEMAS.map((s) => [s.type, s]));

/** Backward-compatible view used by tests/older callers. */
export const LEGACY_BLOCK_TYPES = [
  'header',
  'footer',
  'hero',
  'text',
  'image',
  'button',
  'divider',
  'container',
  'social_links',
  'product_list',
  'product_card',
  'service_list',
  'portfolio_gallery',
  'faq',
  'contact',
  'announcement',
] as const;

/**
 * P3-3: the ONLY block prop keys that may be persisted / forwarded to a
 * renderer. Business values (price/amount) and markup are never keys here.
 */
export const ALLOWED_PROP_KEYS = new Set<string>([
  'text',
  'title',
  'subtitle',
  'label',
  'caption',
  'alt',
  'href',
  'url',
  'align',
  'color',
  'background',
  'spacing',
  'padding',
  'width',
  'height',
  'style',
  'layout',
  'radius',
  'font',
  'size',
  'columns',
  'count',
  'imagePosition',
  'showDivider',
  'target',
  'rel',
  'platform',
  'brandFileId',
  'imageFileId',
  'fileId',
  'fileIds',
  'productId',
  'productIds',
  'category',
  'links',
  'items',
  'email',
  'phone',
  'description',
  'content',
  'quote',
  'author',
  'icon',
  'variant',
  'responsive',
  'position',
]);

/** Hard limits to prevent payload abuse and pathological nesting. */
export const MAX_BLOCKS = 100;
export const MAX_DEPTH = 4;
export const MAX_TEXT_LEN = 4000;
export const MAX_URL_LEN = 2000;
export const MAX_JSON_CHARS = 2_000_000;

export interface BlockNode {
  type: string;
  v?: number;
  id?: string;
  props?: Record<string, unknown>;
  children?: BlockNode[];
  [key: string]: unknown;
}

export interface ProductReference {
  blockType: string;
  productId: string;
}
export interface FileReference {
  blockType: string;
  fileId: string;
}
export interface BlockValidationResult {
  blocks: BlockNode[];
  productRefs: ProductReference[];
  fileRefs: FileReference[];
  warnings: string[];
}

const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
const SAFE_URL_RE = /^(https:\/\/[^\s]+|\/(?!\/)[^\s]*)$/i;
const DANGEROUS_TEXT_RE =
  /<script|<\/script|javascript:|on(?:error|load|click|mouseover|focus)\s*=|<\s*iframe|<\s*object|<\s*embed|vbscript:|expression\s*\(/i;
/** Safe preset token: NO ;{}()<> so CSS/URL/script/HTML injection is impossible. */
const SAFE_TOKEN_RE = /^[A-Za-z0-9_#%.,\s+-]{1,80}$/;
const STYLE_TOKEN_KEYS = new Set([
  'align',
  'background',
  'color',
  'padding',
  'radius',
  'size',
  'spacing',
  'columns',
  'visible',
  'font',
]);
const RESPONSIVE_BREAKPOINTS = new Set(['desktop', 'tablet', 'mobile']);
const RESPONSIVE_TOKEN_KEYS = new Set(['align', 'columns', 'width', 'spacing', 'visible', 'order']);
const STRUCTURED_TEXT_KEYS = new Set([
  'q',
  'a',
  'title',
  'text',
  'subtitle',
  'label',
  'caption',
  'description',
  'value',
  'icon',
]);
const LINK_KEYS = new Set(['platform', 'label', 'url', 'href']);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function invalid(message: string, field: string): never {
  throw new BadRequestException(JSON.stringify(apiError('WEBSITE_BLOCK_INVALID', message, field)));
}

function assertSafeText(value: unknown, field: string, maxLen = MAX_TEXT_LEN): void {
  if (typeof value !== 'string') invalid(`${field} must be a string`, field);
  if ((value as string).length > maxLen) invalid(`${field} exceeds ${maxLen} characters`, field);
  if (DANGEROUS_TEXT_RE.test(value as string)) invalid(`${field} contains unsafe content`, field);
}

function assertSafeUrl(value: unknown, field: string): void {
  if (typeof value !== 'string') invalid(`${field} must be a string`, field);
  const s = value as string;
  if (s.length > MAX_URL_LEN) invalid(`${field} is too long`, field);
  if (!SAFE_URL_RE.test(s)) invalid(`${field} must be an https URL or a site-relative path`, field);
}

/** Preset-only visual tokens: explicitly forbids url(), braces, semicolons, markup. */
function assertSafeToken(value: unknown, field: string): void {
  if (typeof value !== 'string') invalid(`${field} must be a preset token string`, field);
  const s = value as string;
  if (!SAFE_TOKEN_RE.test(s) || DANGEROUS_TEXT_RE.test(s)) {
    invalid(`${field} must be a safe preset token`, field);
  }
}

function assertStyle(value: unknown, field: string): void {
  if (typeof value === 'string') {
    assertSafeToken(value, field);
    return;
  }
  if (!isPlainObject(value)) invalid(`${field} must be a preset token or token object`, field);
  for (const [key, val] of Object.entries(value)) {
    if (!STYLE_TOKEN_KEYS.has(key)) invalid(`Unsafe style key: ${key}`, field);
    if (typeof val === 'boolean') continue;
    if (typeof val === 'number' && Number.isFinite(val) && val >= -100 && val <= 100) continue;
    assertSafeToken(val, `${field}.${key}`);
  }
}

function assertResponsive(value: unknown, field: string): void {
  if (!isPlainObject(value)) invalid(`${field} must be an object`, field);
  for (const [bp, raw] of Object.entries(value)) {
    if (!RESPONSIVE_BREAKPOINTS.has(bp)) invalid(`Unknown responsive breakpoint: ${bp}`, field);
    if (!isPlainObject(raw)) invalid(`${field}.${bp} must be an object`, field);
    for (const [key, val] of Object.entries(raw)) {
      if (!RESPONSIVE_TOKEN_KEYS.has(key)) invalid(`Unsafe responsive key: ${key}`, field);
      if (typeof val === 'boolean') continue;
      if (typeof val === 'number' && Number.isInteger(val) && val >= 0 && val <= 12) continue;
      assertSafeToken(val, `${field}.${bp}.${key}`);
    }
  }
}

/**
 * Phase 18 P18-B controlled free positioning: only bounded numeric coordinates
 * per known breakpoint are accepted. No raw CSS, URL or arbitrary key survives.
 */
function assertPosition(value: unknown, field: string): void {
  if (!isPlainObject(value)) invalid(`${field} must be an object`, field);
  for (const [bp, raw] of Object.entries(value)) {
    if (!RESPONSIVE_BREAKPOINTS.has(bp)) invalid(`Unknown position breakpoint: ${bp}`, field);
    if (!isPlainObject(raw)) invalid(`${field}.${bp} must be an object`, field);
    for (const [key, val] of Object.entries(raw)) {
      const at = `${field}.${bp}.${key}`;
      if (key === 'enabled') {
        if (typeof val !== 'boolean') invalid(`${at} must be a boolean`, at);
        continue;
      }
      if (key !== 'x' && key !== 'y') invalid(`Unsafe position key: ${key}`, at);
      if (typeof val !== 'number' || !Number.isFinite(val) || val < -100 || val > 100) {
        invalid(`${at} must be a bounded number`, at);
      }
    }
  }
}

function assertProductId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !ULID_RE.test(value))
    invalid(`${field} must be a valid product ID`, field);
  return value as string;
}

function assertFileId(value: unknown, field: string): string {
  if (typeof value !== 'string' || !ULID_RE.test(value))
    invalid(`${field} must be a valid file ID`, field);
  return value as string;
}

/** Business price is NEVER client data. Reject it explicitly on bound blocks. */
function assertNoBusinessPrice(props: Record<string, unknown>, field: string): void {
  for (const key of Object.keys(props)) {
    if (/^(price|amount|amountMinor|amount_minor|currency|pricing_currency)$/i.test(key)) {
      invalid(`Client price is not allowed: ${key}`, field);
    }
  }
  for (const key of ['items', 'links']) {
    const arr = props[key];
    if (!Array.isArray(arr)) continue;
    for (const entry of arr) {
      if (!isPlainObject(entry)) continue;
      for (const sub of Object.keys(entry)) {
        if (/^(price|amount|amountMinor|amount_minor|pricing_currency)$/i.test(sub)) {
          invalid(`Client price is not allowed: ${key}[].${sub}`, field);
        }
      }
    }
  }
}

function validateStructured(key: string, value: unknown, field: string): void {
  if (!Array.isArray(value) || value.length > 50)
    invalid(`${field} must be an array of at most 50 entries`, field);
  for (const [i, entry] of (value as unknown[]).entries()) {
    if (!isPlainObject(entry)) invalid(`${field}[${i}] must be an object`, field);
    if (key === 'links') {
      if ('url' in entry) assertSafeUrl(entry.url, `${field}[${i}].url`);
      if ('href' in entry) assertSafeUrl(entry.href, `${field}[${i}].href`);
      if ('label' in entry) assertSafeText(entry.label, `${field}[${i}].label`, 120);
      if ('platform' in entry) assertSafeToken(entry.platform, `${field}[${i}].platform`);
      continue;
    }
    for (const [k, v] of Object.entries(entry)) {
      if (!STRUCTURED_TEXT_KEYS.has(k)) continue;
      assertSafeText(
        v,
        `${field}[${i}].${k}`,
        k === 'text' || k === 'a' || k === 'description' ? MAX_TEXT_LEN : 500,
      );
    }
    if ('href' in entry) assertSafeUrl(entry.href, `${field}[${i}].href`);
    if ('url' in entry) assertSafeUrl(entry.url, `${field}[${i}].url`);
    if ('fileId' in entry) fileRefsSink(entry.fileId, `${field}[${i}].fileId`);
  }
}

/** Collected through a module-local sink so validateStructured can extract refs. */
let refsSink: { productRefs: ProductReference[]; fileRefs: FileReference[] } | null = null;
function fileRefsSink(value: unknown, field: string): void {
  if (refsSink && value !== undefined && value !== null && value !== '') {
    refsSink.fileRefs.push({ blockType: 'structured', fileId: assertFileId(value, field) });
  }
}

function validateBinding(
  key: string,
  value: unknown,
  field: string,
  required: boolean,
  productRefs: ProductReference[],
  fileRefs: FileReference[],
): void {
  if (key === 'productIds' || key === 'fileIds') {
    const arr = value;
    if (!Array.isArray(arr) || arr.length > 50)
      invalid(`${field} must be an array of at most 50 IDs`, field);
    for (const [i, raw] of (arr as unknown[]).entries()) {
      if (key === 'productIds') {
        const id = assertProductId(raw, `${field}[${i}]`);
        productRefs.push({ blockType: field, productId: id });
      } else {
        fileRefs.push({ blockType: field, fileId: assertFileId(raw, `${field}[${i}]`) });
      }
    }
    return;
  }
  if (value === undefined || value === null || value === '') {
    if (required) invalid(`${field} must reference a real GCOS product`, field);
    return;
  }
  if (key.startsWith('productId')) {
    productRefs.push({ blockType: field, productId: assertProductId(value, field) });
  } else if (key.includes('FileId') || key === 'fileId') {
    fileRefs.push({ blockType: field, fileId: assertFileId(value, field) });
  }
}

/**
 * Validate one block against its registered schema. Unknown properties are
 * stripped on normalization; dangerous values in known fields are rejected.
 */
function validateBlock(
  block: BlockNode,
  depth: number,
  productRefs: ProductReference[],
  fileRefs: FileReference[],
  warnings: string[],
): void {
  if (!isPlainObject(block)) invalid('Each block must be an object', 'blocks');
  if (typeof block.type !== 'string' || !BLOCK_TYPE_SET.has(block.type)) {
    invalid(`Unknown or unregistered block type: ${String(block.type)}`, 'type');
  }
  if (depth > MAX_DEPTH) invalid(`Block nesting exceeds ${MAX_DEPTH} levels`, 'children');
  if (block.v !== undefined && (!Number.isInteger(block.v) || (block.v as number) < 1)) {
    invalid('Block version v must be a positive integer', 'v');
  }
  if (block.id !== undefined && (typeof block.id !== 'string' || block.id.length > 64)) {
    invalid('block.id must be a string of at most 64 characters', 'id');
  }

  const spec = SCHEMA_BY_TYPE.get(block.type)!;
  const props = block.props === undefined ? {} : block.props;
  if (!isPlainObject(props)) invalid('block.props must be an object', 'props');
  const required = new Set(spec.requiredBindings ?? []);
  // Legacy blocks strip client price on normalization; commercial blocks that
  // MUST show/act on a real product reject an injected price outright.
  if (required.size > 0) assertNoBusinessPrice(props, 'props');

  for (const key of spec.dataBindings) {
    validateBinding(key, props[key], `props.${key}`, required.has(key), productRefs, fileRefs);
  }

  const prevSink = refsSink;
  refsSink = { productRefs, fileRefs };
  try {
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === null || value === '') continue;
      if (spec.dataBindings.includes(key)) continue; // validated by validateBinding above
      if (key === 'style') assertStyle(value, 'props.style');
      else if (key === 'responsive') assertResponsive(value, 'props.responsive');
      else if (key === 'position') assertPosition(value, 'props.position');
      else if (key === 'links' || key === 'items') validateStructured(key, value, `props.${key}`);
      else if (key === 'href' || key === 'url') assertSafeUrl(value, `props.${key}`);
      else if (
        key === 'email' ||
        key === 'phone' ||
        key === 'text' ||
        key === 'title' ||
        key === 'subtitle' ||
        key === 'label' ||
        key === 'caption' ||
        key === 'alt' ||
        key === 'category' ||
        key === 'description' ||
        key === 'content' ||
        key === 'quote' ||
        key === 'author'
      ) {
        assertSafeText(
          value,
          `props.${key}`,
          key === 'text' || key === 'content' ? MAX_TEXT_LEN : 500,
        );
      } else if (key === 'columns' || key === 'count') {
        if (typeof value === 'number') {
          if (!Number.isInteger(value) || value < 1 || value > 50)
            invalid(`props.${key} out of range`, `props.${key}`);
        } else assertSafeToken(value, `props.${key}`);
      } else if (key === 'showDivider' || key === 'visible') {
        if (typeof value !== 'boolean') invalid(`props.${key} must be a boolean`, `props.${key}`);
      } else if (!ALLOWED_PROP_KEYS.has(key)) {
        // Unknown props are normalized away; never validated as trusted data.
        continue;
      } else {
        assertSafeToken(value, `props.${key}`);
      }
    }
  } finally {
    refsSink = prevSink;
  }

  if (spec.container && block.children !== undefined) {
    if (!Array.isArray(block.children)) invalid('container children must be an array', 'children');
    for (const child of block.children as BlockNode[]) {
      validateBlock(child, depth + 1, productRefs, fileRefs, warnings);
    }
  } else if (
    block.children !== undefined &&
    (!Array.isArray(block.children) || block.children.length > 0)
  ) {
    invalid(`Block type ${block.type} cannot have children`, 'children');
  }
}

/** Normalize structured arrays so no price/markup can be smuggled inside them. */
function normalizeStructured(key: string, value: unknown): unknown {
  if (!Array.isArray(value)) return value;
  const allowed = key === 'links' ? LINK_KEYS : STRUCTURED_TEXT_KEYS;
  return value.map((entry) => {
    if (!isPlainObject(entry)) return {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(entry)) {
      if (allowed.has(k) || k === 'fileId' || k === 'productId') out[k] = v;
    }
    return out;
  });
}

function normalizeBlockNode(node: BlockNode): BlockNode {
  const out: BlockNode = { type: node.type };
  if (node.v !== undefined) out.v = node.v;
  if (node.id !== undefined) out.id = node.id;
  const srcProps = node.props ?? {};
  const props: Record<string, unknown> = {};
  for (const key of Object.keys(srcProps)) {
    if (!ALLOWED_PROP_KEYS.has(key)) continue;
    props[key] =
      key === 'links' || key === 'items' ? normalizeStructured(key, srcProps[key]) : srcProps[key];
  }
  if (Object.keys(props).length > 0) out.props = props;
  if (node.children !== undefined) {
    out.children = (node.children as BlockNode[]).map(normalizeBlockNode);
  }
  return out;
}

export function normalizeBlocks(input: BlockNode[]): BlockNode[] {
  return input.map(normalizeBlockNode);
}

/** Validate a complete draft block tree under the shared Page Schema. */
export function validateBlocks(input: unknown): BlockValidationResult {
  if (!Array.isArray(input)) invalid('blocks must be an array', 'blocks');
  if (input.length > MAX_BLOCKS) invalid(`blocks exceed ${MAX_BLOCKS} entries`, 'blocks');
  if (JSON.stringify(input).length > MAX_JSON_CHARS) invalid('blocks payload too large', 'blocks');

  const productRefs: ProductReference[] = [];
  const fileRefs: FileReference[] = [];
  const warnings: string[] = [];
  const blocks = input as BlockNode[];
  for (const block of blocks) validateBlock(block, 1, productRefs, fileRefs, warnings);
  return { blocks: normalizeBlocks(blocks), productRefs, fileRefs, warnings };
}

/** Validate theme tokens: a flat object of bounded primitive CSS values. */
export function validateThemeTokens(input: unknown): Record<string, string> {
  const tokens = input === undefined || input === null ? {} : input;
  if (!isPlainObject(tokens)) invalid('themeTokens must be an object', 'themeTokens');
  const out: Record<string, string> = {};
  const allowed = new Set(['brand', 'bg', 'fg', 'muted', 'radius', 'font', 'accent']);
  for (const [key, value] of Object.entries(tokens)) {
    if (!allowed.has(key)) invalid(`Unknown theme token: ${key}`, 'themeTokens');
    assertSafeToken(value, `themeTokens.${key}`);
    out[key] = value as string;
  }
  return out;
}
