/**
 * GCOS Website Builder W1-B — frontend block contract.
 *
 * This mirrors the W1-A backend Block Registry (16 types + ALLOWED_PROP_KEYS).
 * It is DATA ONLY: no business rules, no DB access. The backend registry stays
 * the authority — this file only lets the editor render forms and produce
 * supported props. Every prop key here exists in the backend whitelist, so the
 * autosave payload never smuggles price/HTML/arbitrary render attributes.
 */

export const BLOCK_TYPES = [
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
/** W1 legacy union is widened to the full registered catalogue in W3. */
export type BlockType = string;

export type FieldKind =
  | 'text'
  | 'textarea'
  | 'url'
  | 'color'
  | 'select'
  | 'align'
  | 'image'
  | 'images'
  | 'product'
  | 'products'
  | 'socialLinks'
  | 'faqItems'
  | 'links'
  | 'items';

export interface FieldDef {
  key: string;
  label: string;
  kind: FieldKind;
  hint?: string;
  options?: Array<{ value: string; label: string }>;
  placeholder?: string;
}

export type BlockCategory = '基础内容' | '商业内容' | '社交与互动' | '页面结构';
/** W3 product catalogue categories (mirror of the backend Block Registry). */
export type W3BlockCategory = '布局' | '内容' | '导航' | '商业' | '创作者' | '营销';

export interface BlockSpec {
  type: BlockType;
  label: string;
  category: BlockCategory;
  description: string;
  /** Default props only use whitelisted keys. */
  defaults: Record<string, unknown>;
  fields: FieldDef[];
  /** Backend requires product_id / file_id references of a specific shape. */
  usesProducts?: boolean;
  usesImages?: boolean;
  /** Supports nested children (container). */
  container?: boolean;
}

const ALIGN_FIELD: FieldDef = {
  key: 'align',
  label: '对齐方式',
  kind: 'align',
  options: [
    { value: 'left', label: '左对齐' },
    { value: 'center', label: '居中' },
    { value: 'right', label: '右对齐' },
  ],
};

const COLOR_FIELD: FieldDef = { key: 'color', label: '文字颜色', kind: 'color' };
const BG_FIELD: FieldDef = { key: 'background', label: '区块背景', kind: 'color' };

export const BLOCK_SPECS: BlockSpec[] = [
  {
    type: 'header',
    label: '页头 Header',
    category: '基础内容',
    description: '品牌名称与 Logo，网站顶部导航区',
    defaults: { title: '我的品牌', href: '/', layout: 'simple' },
    fields: [
      { key: 'title', label: '品牌名称', kind: 'text', placeholder: '输入品牌名称' },
      { key: 'brandFileId', label: '品牌 Logo', kind: 'image', hint: '从文件库选择图片' },
      { key: 'href', label: '点击链接', kind: 'url', placeholder: 'https:// 或 / 开头' },
      {
        key: 'layout',
        label: '显示方式',
        kind: 'select',
        options: [
          { value: 'simple', label: '简洁' },
          { value: 'centered', label: '居中' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    usesImages: true,
  },
  {
    type: 'footer',
    label: '页脚 Footer',
    category: '页面结构',
    description: '版权文字与底部链接',
    defaults: { text: '© 2026 保留所有权利', align: 'center' },
    fields: [
      { key: 'text', label: '版权文字', kind: 'textarea' },
      { key: 'links', label: '底部链接', kind: 'links' },
      ALIGN_FIELD,
    ],
  },
  {
    type: 'hero',
    label: '主视觉 Hero',
    category: '基础内容',
    description: '大标题、副标题、主图与行动按钮',
    defaults: {
      title: '欢迎来到我的网站',
      subtitle: '在这里写下吸引人的介绍',
      href: '/',
      label: '了解更多',
      layout: 'centered',
    },
    fields: [
      { key: 'title', label: '主标题', kind: 'text' },
      { key: 'subtitle', label: '副标题', kind: 'textarea' },
      { key: 'imageFileId', label: '主视觉图片', kind: 'image' },
      { key: 'label', label: '按钮文案', kind: 'text' },
      { key: 'href', label: '按钮链接', kind: 'url' },
      {
        key: 'layout',
        label: '布局',
        kind: 'select',
        options: [
          { value: 'centered', label: '居中' },
          { value: 'left', label: '左对齐' },
          { value: 'split', label: '图文分栏' },
        ],
      },
    ],
    usesImages: true,
  },
  {
    type: 'text',
    label: '文本 Text',
    category: '基础内容',
    description: '普通正文段落，支持基础排版',
    defaults: { text: '在这里输入正文内容。', align: 'left' },
    fields: [{ key: 'text', label: '正文内容', kind: 'textarea' }, ALIGN_FIELD, COLOR_FIELD],
  },
  {
    type: 'image',
    label: '图片 Image',
    category: '基础内容',
    description: '从文件库选择一张图片',
    defaults: { alt: '图片', width: '100%' },
    fields: [
      { key: 'fileId', label: '图片文件', kind: 'image' },
      { key: 'alt', label: '替代文字', kind: 'text' },
      {
        key: 'width',
        label: '宽度',
        kind: 'select',
        options: [
          { value: '100%', label: '100%' },
          { value: '75%', label: '75%' },
          { value: '50%', label: '50%' },
        ],
      },
    ],
    usesImages: true,
  },
  {
    type: 'button',
    label: '按钮 Button',
    category: '基础内容',
    description: '行动按钮，支持文案与链接',
    defaults: { label: '点击这里', href: '/', style: 'solid' },
    fields: [
      { key: 'label', label: '按钮文案', kind: 'text' },
      { key: 'href', label: '按钮链接', kind: 'url' },
      {
        key: 'style',
        label: '按钮样式',
        kind: 'select',
        options: [
          { value: 'solid', label: '实心' },
          { value: 'outline', label: '描边' },
          { value: 'ghost', label: '轻量' },
        ],
      },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左' },
          { value: 'center', label: '中' },
          { value: 'right', label: '右' },
        ],
      },
    ],
  },
  {
    type: 'divider',
    label: '分隔线 Divider',
    category: '基础内容',
    description: '区块之间的分隔线',
    defaults: { style: 'solid', spacing: '16px' },
    fields: [
      {
        key: 'style',
        label: '线条样式',
        kind: 'select',
        options: [
          { value: 'solid', label: '实线' },
          { value: 'dashed', label: '虚线' },
          { value: 'dotted', label: '点线' },
        ],
      },
      {
        key: 'spacing',
        label: '上下间距',
        kind: 'select',
        options: [
          { value: '8px', label: '小' },
          { value: '16px', label: '中' },
          { value: '32px', label: '大' },
        ],
      },
    ],
  },
  {
    type: 'container',
    label: '容器 Container',
    category: '基础内容',
    description: '包裹其他区块，设置宽度与背景',
    defaults: { width: '100%', background: '#ffffff', padding: '16px' },
    fields: [
      {
        key: 'width',
        label: '内容宽度',
        kind: 'select',
        options: [
          { value: '100%', label: '100%' },
          { value: '80%', label: '80%' },
          { value: '60%', label: '60%' },
        ],
      },
      BG_FIELD,
      {
        key: 'padding',
        label: '内边距',
        kind: 'select',
        options: [
          { value: '8px', label: '小' },
          { value: '16px', label: '中' },
          { value: '32px', label: '大' },
        ],
      },
    ],
    container: true,
  },
  {
    type: 'product_list',
    label: '商品列表 Product List',
    category: '商业内容',
    description: '展示多个真实商品，自动读取商品数据',
    defaults: { productIds: [], layout: 'grid', count: 4 },
    fields: [
      { key: 'productIds', label: '选择商品', kind: 'products' },
      {
        key: 'layout',
        label: '展示布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
        ],
      },
      {
        key: 'count',
        label: '显示数量',
        kind: 'select',
        options: [
          { value: '2', label: '2 个' },
          { value: '4', label: '4 个' },
          { value: '8', label: '8 个' },
        ],
      },
      { key: 'category', label: '分类标签', kind: 'text' },
    ],
    usesProducts: true,
  },
  {
    type: 'product_card',
    label: '商品卡片 Product Card',
    category: '商业内容',
    description: '突出展示一个真实商品',
    defaults: { productId: '', layout: 'card' },
    fields: [
      { key: 'productId', label: '选择商品', kind: 'product' },
      {
        key: 'layout',
        label: '展示方式',
        kind: 'select',
        options: [
          { value: 'card', label: '卡片' },
          { value: 'compact', label: '紧凑' },
        ],
      },
    ],
    usesProducts: true,
  },
  {
    type: 'service_list',
    label: '服务列表 Service List',
    category: '商业内容',
    description: '展示服务或商品条目',
    defaults: { productIds: [], category: '服务', layout: 'list' },
    fields: [
      {
        key: 'productIds',
        label: '关联商品（可选）',
        kind: 'products',
        hint: '仅展示真实商品，不输入价格',
      },
      { key: 'category', label: '服务标题', kind: 'text' },
      {
        key: 'layout',
        label: '展示方式',
        kind: 'select',
        options: [
          { value: 'list', label: '列表' },
          { value: 'grid', label: '网格' },
        ],
      },
    ],
    usesProducts: true,
  },
  {
    type: 'portfolio_gallery',
    label: '作品画廊 Portfolio Gallery',
    category: '商业内容',
    description: '展示多张作品图片',
    defaults: { fileIds: [], layout: 'grid' },
    fields: [
      { key: 'fileIds', label: '作品图片', kind: 'image' },
      {
        key: 'layout',
        label: '展示布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'masonry', label: '瀑布流' },
        ],
      },
    ],
    usesImages: true,
  },
  {
    type: 'social_links',
    label: '社交链接 Social Links',
    category: '社交与互动',
    description: '展示社交平台账号链接',
    defaults: { links: [], style: 'icons' },
    fields: [
      { key: 'links', label: '社交链接', kind: 'socialLinks' },
      {
        key: 'style',
        label: '显示样式',
        kind: 'select',
        options: [
          { value: 'icons', label: '图标' },
          { value: 'text', label: '文字' },
        ],
      },
    ],
  },
  {
    type: 'faq',
    label: '常见问题 FAQ',
    category: '社交与互动',
    description: '问题与答案列表',
    defaults: { items: [{ q: '常见问题', a: '在这里填写答案' }] },
    fields: [{ key: 'items', label: '问答列表', kind: 'faqItems' }],
  },
  {
    type: 'contact',
    label: '联系方式 Contact',
    category: '社交与互动',
    description: '邮箱、电话与社交入口',
    defaults: { email: 'hello@example.com', phone: '' },
    fields: [
      { key: 'email', label: '联系邮箱', kind: 'text' },
      { key: 'phone', label: '联系电话', kind: 'text' },
      { key: 'links', label: '社交入口', kind: 'links' },
    ],
  },
  {
    type: 'announcement',
    label: '公告 Announcement',
    category: '社交与互动',
    description: '顶部公告文字与链接',
    defaults: { text: '欢迎光临！', href: '/', style: 'info' },
    fields: [
      { key: 'text', label: '公告文字', kind: 'text' },
      { key: 'href', label: '公告链接', kind: 'url' },
      {
        key: 'style',
        label: '显示样式',
        kind: 'select',
        options: [
          { value: 'info', label: '信息' },
          { value: 'warning', label: '提醒' },
          { value: 'success', label: '成功' },
        ],
      },
    ],
  },
];

export const BLOCK_CATEGORIES: BlockCategory[] = ['基础内容', '商业内容', '社交与互动', '页面结构'];

/* -------------------------------------------------------------------------- */
/* W3 BLOCK_SCHEMAS — static mirror of the backend registry metadata.         */
/* The backend remains the authority; this table only drives real forms and   */
/* the block library. No new renderer, no W3-only data model.                  */
/* -------------------------------------------------------------------------- */

export interface BlockSchema {
  type: string;
  /** Human-readable label for the block library and layer tree. */
  label: string;
  category: W3BlockCategory;
  version: number;
  defaults: Record<string, unknown>;
  fields: FieldDef[];
  dataBindings: string[];
  responsive: boolean;
  container?: boolean;
  requiredBindings?: string[];
}

const A = [
  { value: 'left', label: '左对齐' },
  { value: 'center', label: '居中' },
  { value: 'right', label: '右对齐' },
];
const L = [
  { value: 'grid', label: '网格' },
  { value: 'list', label: '列表' },
  { value: 'stack', label: '堆叠' },
  { value: 'split', label: '分栏' },
];
const C = [
  { value: '1', label: '1' },
  { value: '2', label: '2' },
  { value: '3', label: '3' },
  { value: '4', label: '4' },
];
const P = [
  { value: '8px', label: '小' },
  { value: '16px', label: '中' },
  { value: '32px', label: '大' },
];
const fl = (
  key: string,
  label: string,
  kind: FieldKind = 'text',
  options?: FieldDef['options'],
  hint?: string,
): FieldDef => ({ key, label, kind, ...(options ? { options } : {}), ...(hint ? { hint } : {}) });

function sch(
  type: string,
  category: W3BlockCategory,
  defaults: Record<string, unknown>,
  fields: FieldDef[],
  dataBindings: string[] = [],
  extra: Partial<BlockSchema> = {},
): BlockSchema {
  return {
    type,
    label: extra.label ?? type.replace(/_/g, ' '),
    category,
    version: 1,
    defaults,
    fields,
    dataBindings,
    responsive: true,
    ...extra,
  };
}

/** Legacy 16 types are kept in the catalogue with W3 category labels. */
const legacyCategory = (s: BlockSpec): W3BlockCategory =>
  s.type === 'container' || s.type === 'divider'
    ? '布局'
    : s.type === 'faq' || s.type === 'announcement'
      ? '营销'
      : s.category === '商业内容'
        ? '商业'
        : s.category === '社交与互动' || s.type === 'contact'
          ? '导航'
          : '内容';
const legacyBindings: Record<string, string[]> = {
  header: ['brandFileId'],
  hero: ['imageFileId'],
  image: ['fileId'],
  portfolio_gallery: ['fileIds'],
  product_card: ['productId'],
  product_list: ['productIds'],
  service_list: ['productIds'],
};
const LEGACY_SCHEMAS: BlockSchema[] = BLOCK_SPECS.map((s) => ({
  type: s.type,
  label: s.label,
  category: legacyCategory(s),
  version: 1,
  defaults: s.defaults,
  fields: s.fields,
  dataBindings: legacyBindings[s.type] ?? [],
  responsive: s.type !== 'header' && s.type !== 'contact',
  ...(s.container ? { container: true } : {}),
}));

export const BLOCK_SCHEMAS: BlockSchema[] = [
  ...LEGACY_SCHEMAS,
  /* 布局 */
  sch(
    'section',
    '布局',
    { title: '', layout: 'stack', spacing: '32px', background: '#ffffff' },
    [
      fl('title', '区块标题'),
      fl('layout', '布局', 'select', L),
      fl('spacing', '间距', 'select', P),
      fl('background', '背景', 'color'),
    ],
    [],
    { container: true },
  ),
  sch(
    'grid',
    '布局',
    { columns: '2', spacing: '16px' },
    [fl('columns', '列数', 'select', C), fl('spacing', '间距', 'select', P)],
    [],
    { container: true },
  ),
  sch(
    'columns',
    '布局',
    { columns: '2', spacing: '16px' },
    [fl('columns', '列数', 'select', C), fl('spacing', '间距', 'select', P)],
    [],
    { container: true },
  ),
  sch('spacer', '布局', { spacing: '32px' }, [fl('spacing', '间距', 'select', P)]),
  sch('tabs', '布局', { items: [{ title: '标签一', text: '内容一' }] }, [
    fl('items', '标签页', 'items'),
  ]),
  /* 内容 */
  sch('heading', '内容', { title: '标题', align: 'left' }, [
    fl('title', '标题'),
    fl('subtitle', '副标题'),
    fl('align', '对齐方式', 'align', A),
  ]),
  sch('rich_text', '内容', { text: '在这里输入正文内容。', align: 'left' }, [
    fl('text', '正文内容', 'textarea'),
    fl('align', '对齐方式', 'align', A),
  ]),
  sch(
    'image_gallery',
    '内容',
    { fileIds: [], layout: 'grid' },
    [fl('fileIds', '图片', 'images'), fl('layout', '展示布局', 'select', L)],
    ['fileIds'],
  ),
  sch('video', '内容', { title: '视频', href: '', layout: 'centered' }, [
    fl('title', '视频标题'),
    fl('href', '视频地址', 'url', undefined, '仅 https 或站内路径'),
    fl('layout', '布局', 'select'),
  ]),
  sch('icon', '内容', { label: '图标', align: 'center' }, [
    fl('label', '图标说明'),
    fl('align', '对齐方式', 'align', A),
  ]),
  sch('badge', '内容', { label: '标签', style: 'info' }, [
    fl('label', '标签文字'),
    fl('style', '样式', 'select'),
  ]),
  sch('quote', '内容', { text: '引文内容', caption: '作者' }, [
    fl('text', '引文内容', 'textarea'),
    fl('caption', '署名'),
  ]),
  sch('accordion', '内容', { items: [{ q: '问题', a: '答案' }] }, [
    fl('items', '问答列表', 'items'),
  ]),
  sch('testimonials', '内容', { items: [{ title: '客户评价', text: '评价内容' }] }, [
    fl('items', '评价列表', 'items'),
  ]),
  /* 导航 */
  sch(
    'navbar',
    '导航',
    { title: '我的品牌', layout: 'simple' },
    [
      fl('title', '品牌名称'),
      fl('brandFileId', '品牌 Logo', 'image'),
      fl('links', '导航链接', 'links'),
      fl('layout', '布局', 'select'),
    ],
    ['brandFileId'],
  ),
  sch('breadcrumb', '导航', { links: [{ label: '首页', url: '/' }] }, [
    fl('links', '面包屑', 'links'),
  ]),
  sch('menu', '导航', { links: [{ label: '菜单', url: '/' }] }, [
    fl('links', '菜单项', 'links'),
    fl('layout', '布局', 'select', L),
  ]),
  /* 商业 */
  sch(
    'product_grid',
    '商业',
    { productIds: [], columns: '3' },
    [
      fl('productIds', '选择商品', 'products'),
      fl('columns', '列数', 'select', C),
      fl('category', '分类标签'),
    ],
    ['productIds'],
  ),
  sch(
    'product_detail',
    '商业',
    { productId: '', layout: 'stack' },
    [fl('productId', '选择商品', 'product'), fl('layout', '展示方式', 'select')],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  sch(
    'product_category',
    '商业',
    { category: '精选', productIds: [], layout: 'grid' },
    [
      fl('category', '分类名称'),
      fl('productIds', '分类商品', 'products'),
      fl('layout', '布局', 'select', L),
    ],
    ['productIds'],
  ),
  sch(
    'service_card',
    '商业',
    { productId: '', title: '服务', layout: 'card' },
    [
      fl('title', '服务标题'),
      fl('productId', '关联真实商品', 'product'),
      fl('layout', '展示方式', 'select'),
    ],
    ['productId'],
  ),
  sch(
    'service_package',
    '商业',
    { productIds: [], title: '服务套餐', layout: 'list' },
    [
      fl('title', '套餐标题'),
      fl('productIds', '关联真实商品', 'products'),
      fl('layout', '布局', 'select', L),
    ],
    ['productIds'],
  ),
  sch(
    'price_display',
    '商业',
    { productId: '', layout: 'inline' },
    [
      fl('productId', '选择商品', 'product', undefined, '价格只读，由 GCOS 商品系统提供'),
      fl('layout', '展示方式', 'select'),
    ],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  sch(
    'purchase_button',
    '商业',
    { productId: '', label: '立即购买', href: '/checkout' },
    [
      fl('productId', '选择商品', 'product', undefined, '必须绑定真实商品'),
      fl('label', '按钮文案'),
      fl('href', '站内结算路径', 'url'),
    ],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  sch(
    'checkout_entry',
    '商业',
    { productId: '', label: '前往结算', href: '/checkout' },
    [
      fl('productId', '选择商品', 'product'),
      fl('label', '入口文案'),
      fl('href', '站内结算路径', 'url'),
    ],
    ['productId'],
    { requiredBindings: ['productId'] },
  ),
  sch('order_information', '商业', { title: '订单信息', text: '订单状态由 GCOS 订单系统提供' }, [
    fl('title', '标题'),
    fl('text', '说明文字', 'textarea'),
  ]),
  /* 创作者 */
  sch(
    'portfolio_grid',
    '创作者',
    { fileIds: [], layout: 'grid', columns: '3' },
    [
      fl('fileIds', '作品图片', 'images'),
      fl('layout', '布局', 'select', L),
      fl('columns', '列数', 'select', C),
    ],
    ['fileIds'],
  ),
  sch(
    'project_showcase',
    '创作者',
    { title: '项目展示', fileIds: [], text: '项目说明' },
    [
      fl('title', '项目标题'),
      fl('fileIds', '项目图片', 'images'),
      fl('text', '项目说明', 'textarea'),
    ],
    ['fileIds'],
  ),
  sch(
    'artwork_gallery',
    '创作者',
    { fileIds: [], layout: 'grid' },
    [fl('fileIds', '作品图片', 'images'), fl('layout', '展示布局', 'select', L)],
    ['fileIds'],
  ),
  sch(
    'creator_profile',
    '创作者',
    { title: '创作者', text: '个人简介', fileId: '' },
    [fl('title', '名称'), fl('text', '简介', 'textarea'), fl('fileId', '头像', 'image')],
    ['fileId'],
  ),
  sch(
    'commission_information',
    '创作者',
    { title: '委托说明', text: '委托流程与时间由服务方说明' },
    [fl('title', '标题'), fl('text', '说明', 'textarea'), fl('href', '更多说明', 'url')],
  ),
  sch(
    'service_introduction',
    '创作者',
    { title: '服务介绍', text: '在这里介绍服务内容', fileId: '' },
    [fl('title', '标题'), fl('text', '介绍', 'textarea'), fl('fileId', '配图', 'image')],
    ['fileId'],
  ),
  /* 营销 */
  sch(
    'feature_grid',
    '营销',
    { title: '核心优势', items: [{ title: '优势', text: '说明' }], columns: '3' },
    [fl('title', '标题'), fl('items', '优势列表', 'items'), fl('columns', '列数', 'select', C)],
  ),
  sch('call_to_action', '营销', { title: '立即开始', label: '了解更多', href: '/' }, [
    fl('title', '标题'),
    fl('subtitle', '副标题'),
    fl('label', '按钮文案'),
    fl('href', '链接', 'url'),
  ]),
  sch('announcement_banner', '营销', { text: '欢迎光临！', href: '/', style: 'info' }, [
    fl('text', '横幅文字'),
    fl('href', '链接', 'url'),
    fl('style', '样式', 'select'),
  ]),
  sch('pricing_table', '营销', { items: [{ title: '方案', text: '请到 GCOS 商品系统查看价格' }] }, [
    fl('items', '方案列表', 'items'),
  ]),
  sch('statistics', '营销', { title: '数据概览', items: [{ title: '指标', text: '数值' }] }, [
    fl('title', '标题'),
    fl('items', '指标列表', 'items'),
  ]),
  sch(
    'logo_wall',
    '营销',
    { title: '合作伙伴', fileIds: [] },
    [fl('title', '标题'), fl('fileIds', 'Logo 图片', 'images')],
    ['fileIds'],
  ),
];

export const W3_BLOCK_CATEGORIES: W3BlockCategory[] = [
  '布局',
  '内容',
  '导航',
  '商业',
  '创作者',
  '营销',
];
export const SCHEMA_BY_TYPE: Record<string, BlockSchema> = Object.fromEntries(
  BLOCK_SCHEMAS.map((s) => [s.type, s]),
);
/** Backward-compatible lookup: W3 schema metadata wins, legacy fields remain. */
export const SPEC_BY_TYPE: Record<string, BlockSpec> = Object.fromEntries(
  BLOCK_SCHEMAS.map((s) => [
    s.type,
    {
      type: s.type as BlockType,
      label: s.type,
      category: '基础内容' as BlockCategory,
      description: s.type,
      defaults: s.defaults,
      fields: s.fields,
      ...(s.container ? { container: true } : {}),
    },
  ]),
);
// Preserve human-friendly labels/descriptions for the original 16 types.
for (const legacy of BLOCK_SPECS) SPEC_BY_TYPE[legacy.type] = legacy;

export interface Block {
  type: BlockType;
  v?: number;
  id?: string;
  props?: Record<string, unknown>;
  children?: Block[];
}

/** Generate a stable client-side id (never sent as business data). */
let counter = 0;
export function nextClientId(): string {
  counter += 1;
  return `b_${Date.now().toString(36)}_${counter}`;
}

/** Create a fresh block with a stable client id and whitelisted defaults. */
export function createBlock(type: BlockType): Block {
  const spec = SPEC_BY_TYPE[type];
  return {
    type,
    v: 1,
    id: nextClientId(),
    props: { ...spec.defaults },
    ...(spec.container ? { children: [] } : {}),
  };
}

export function cloneBlock(block: Block): Block {
  return {
    ...block,
    id: nextClientId(),
    props: { ...(block.props ?? {}) },
    children: block.children?.map(cloneBlock),
  };
}

/**
 * Server drafts (W1-A) store blocks without a client id. Assign a stable id to
 * every block so it can be selected/edited after a refresh. `id` is an allowed
 * structural field in the W1-A block contract, so this does not change data
 * semantics — it only restores editor addressability.
 */
export function hydrateBlocks(blocks: Block[]): Block[] {
  return blocks.map((b) => ({
    ...b,
    id: b.id && b.id.length > 0 ? b.id : nextClientId(),
    ...(b.children ? { children: hydrateBlocks(b.children) } : {}),
  }));
}
