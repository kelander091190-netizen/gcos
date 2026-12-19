/**
 * GCOS W3 —— Block Registry 本地权威副本
 *
 * 来源：Frontend Handoff Package
 *   09_ARCHITECTURE/W1_W2_W3_AND_FRONTEND_ARCHITECTURE/block-registry.ts
 *   （服务端权威文件：apps/api/src/website/block-registry.ts）
 *
 * 本文件由脚本从上述源码逐字提取 schema 数组与常量生成，未手工改写任何
 * 类型名、字段名、字段 kind、默认值、绑定键或分类。校验权威仍在服务端；
 * 这里只用于：① 生成编辑器表单；② 本地前置校验，避免把必然被 400 的载荷发出去。
 *
 * 与 registry 保持一致的部分：54 个 block type、46 个可用 prop key、
 * MAX_BLOCKS / MAX_DEPTH / 文本与 URL 长度、URL 与安全 token 正则、
 * themeTokens 7 个白名单键、responsive 6 个白名单键。
 *
 * 变更记录（不再逐字等同服务端副本）：
 *   - GCOS-PHASE30-CLOSE-AND-PHASE31-MERCHANT-PLATFORM-COMPLETE-001：
 *     ① button / purchase_button / checkout_entry 增加 target、rel 两个可配置字段
 *        （这两个键原本已在 ALLOWED_PROP_KEYS 中可持久化，但编辑器不可配、渲染器不读取）；
 *     ② purchase_button / checkout_entry 的默认 href 由 "/checkout" 改为 ""，
 *        因为该路由在 Web 端不存在，真实路由是 /checkout/{storeSlug}/{productId}；
 *     ③ product_list 的 count 字段补上可选项，渲染器现在会真的按它截断。
 *     以上三处已同步修改服务端权威文件 apps/api/src/website/block-registry.ts。
 */

export const BLOCK_SCHEMA_VERSION = 3;

/**
 * 链接 target / rel 的可配置白名单。
 *
 * 渲染器（lib/w3/render.tsx）只接受这里列出的取值；任何不在白名单内的值
 * 在渲染时整串拒绝并回落到默认行为，因此编辑器不提供自由输入。
 * 空字符串表示「未配置」，由渲染器按既有默认规则处理。
 */
export const LINK_TARGET_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '默认（外链新窗口 / 站内当前窗口）' },
  { value: '_self', label: '当前窗口 (_self)' },
  { value: '_blank', label: '新窗口 (_blank)' },
  { value: '_parent', label: '父窗口 (_parent)' },
  { value: '_top', label: '顶层窗口 (_top)' },
];

export const LINK_REL_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '', label: '默认（外链 noopener noreferrer）' },
  { value: 'noopener noreferrer', label: 'noopener noreferrer' },
  { value: 'nofollow', label: 'nofollow' },
  { value: 'noopener noreferrer nofollow', label: 'noopener noreferrer nofollow' },
  { value: 'ugc', label: 'ugc' },
  { value: 'sponsored', label: 'sponsored' },
];

/** product_list 的「显示数量」可选项；渲染器只接受 1..50 的整数。 */
export const COUNT_OPTIONS: Array<{ value: string; label: string }> = [
  { value: '2', label: '2 个' },
  { value: '3', label: '3 个' },
  { value: '4', label: '4 个' },
  { value: '6', label: '6 个' },
  { value: '8', label: '8 个' },
  { value: '12', label: '12 个' },
];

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
  /** 只允许真实 GCOS 引用：productId / productIds / fileId / fileIds */
  dataBindings: string[];
  /** 该区块支持安全响应式 token 覆盖 */
  responsive: boolean;
  /** 容器区块可持有受限深度的子区块（MAX_DEPTH） */
  container?: boolean;
  /** 这些绑定必须解析到真实有效商品，不接受占位值 */
  requiredBindings?: string[];
}

/** 54 个已注册区块。索引顺序与源文件一致。 */
export const BLOCK_SCHEMAS: BlockSchema[] = [
  {
    type: 'container',
    category: '布局',
    version: 1,
    defaults: { width: '100%', background: '#ffffff', padding: '16px' },
    fields: [
      {
        key: 'width',
        label: '内容宽度',
        kind: 'select',
        options: [
          { value: '100%', label: '100%' },
          { value: '80%', label: '80%' },
        ],
      },
      { key: 'background', label: '区块背景', kind: 'color' },
      { key: 'padding', label: '内边距', kind: 'select' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
    ],
    dataBindings: [],
    responsive: true,
    container: true,
  },
  {
    type: 'section',
    category: '布局',
    version: 1,
    defaults: { layout: 'stack', spacing: '32px', background: '#ffffff' },
    fields: [
      { key: 'title', label: '区块标题', kind: 'text' },
      {
        key: 'layout',
        label: '布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
      { key: 'spacing', label: '间距', kind: 'select' },
      { key: 'background', label: '背景', kind: 'color' },
    ],
    dataBindings: [],
    responsive: true,
    container: true,
  },
  {
    type: 'grid',
    category: '布局',
    version: 1,
    defaults: { columns: '2', spacing: '16px' },
    fields: [
      {
        key: 'columns',
        label: '列数',
        kind: 'select',
        options: [
          { value: '1', label: '1' },
          { value: '2', label: '2' },
          { value: '3', label: '3' },
          { value: '4', label: '4' },
        ],
      },
      { key: 'spacing', label: '间距', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
    container: true,
  },
  {
    type: 'columns',
    category: '布局',
    version: 1,
    defaults: { columns: '2', spacing: '16px' },
    fields: [
      { key: 'columns', label: '列数', kind: 'select' },
      { key: 'spacing', label: '间距', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
    container: true,
  },
  {
    type: 'spacer',
    category: '布局',
    version: 1,
    defaults: { spacing: '32px' },
    fields: [{ key: 'spacing', label: '间距', kind: 'select' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'divider',
    category: '布局',
    version: 1,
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
      { key: 'spacing', label: '上下间距', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'tabs',
    category: '布局',
    version: 1,
    defaults: { items: [{ title: '标签一', text: '内容一' }] },
    fields: [{ key: 'items', label: '标签页', kind: 'items' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'header',
    category: '内容',
    version: 1,
    defaults: { title: '我的品牌', href: '/', layout: 'simple' },
    fields: [
      { key: 'title', label: '品牌名称', kind: 'text' },
      { key: 'brandFileId', label: '品牌 Logo', kind: 'image' },
      { key: 'href', label: '点击链接', kind: 'url' },
      { key: 'layout', label: '显示方式', kind: 'select' },
    ],
    dataBindings: ['brandFileId'],
    responsive: false,
  },
  {
    type: 'footer',
    category: '内容',
    version: 1,
    defaults: { text: '© 2026 保留所有权利', align: 'center' },
    fields: [
      { key: 'text', label: '版权文字', kind: 'textarea' },
      { key: 'links', label: '底部链接', kind: 'links' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'hero',
    category: '内容',
    version: 1,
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
      { key: 'layout', label: '布局', kind: 'select' },
    ],
    dataBindings: ['imageFileId'],
    responsive: true,
  },
  {
    type: 'text',
    category: '内容',
    version: 1,
    defaults: { text: '在这里输入正文内容。', align: 'left' },
    fields: [
      { key: 'text', label: '正文内容', kind: 'textarea' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
      { key: 'color', label: '文字颜色', kind: 'color' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'heading',
    category: '内容',
    version: 1,
    defaults: { title: '标题', align: 'left' },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'subtitle', label: '副标题', kind: 'text' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'rich_text',
    category: '内容',
    version: 1,
    defaults: { text: '在这里输入正文内容。', align: 'left' },
    fields: [
      { key: 'text', label: '正文内容', kind: 'textarea' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'image',
    category: '内容',
    version: 1,
    defaults: { alt: '图片', width: '100%' },
    fields: [
      { key: 'fileId', label: '图片文件', kind: 'image' },
      { key: 'alt', label: '替代文字', kind: 'text' },
      { key: 'width', label: '宽度', kind: 'select' },
    ],
    dataBindings: ['fileId'],
    responsive: true,
  },
  {
    type: 'image_gallery',
    category: '内容',
    version: 1,
    defaults: { fileIds: [], layout: 'grid' },
    fields: [
      { key: 'fileIds', label: '图片', kind: 'images' },
      {
        key: 'layout',
        label: '展示布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: ['fileIds'],
    responsive: true,
  },
  {
    type: 'video',
    category: '内容',
    version: 1,
    defaults: { title: '视频', href: '', layout: 'centered' },
    fields: [
      { key: 'title', label: '视频标题', kind: 'text' },
      { key: 'href', label: '视频地址', kind: 'url', hint: '仅 https 或站内路径；不执行脚本' },
      { key: 'layout', label: '布局', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'icon',
    category: '内容',
    version: 1,
    defaults: { label: '图标', align: 'center' },
    fields: [
      { key: 'label', label: '图标说明', kind: 'text' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'badge',
    category: '内容',
    version: 1,
    defaults: { label: '标签', style: 'info' },
    fields: [
      { key: 'label', label: '标签文字', kind: 'text' },
      { key: 'style', label: '样式', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'quote',
    category: '内容',
    version: 1,
    defaults: { text: '引文内容', caption: '作者' },
    fields: [
      { key: 'text', label: '引文内容', kind: 'textarea' },
      { key: 'caption', label: '署名', kind: 'text' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'accordion',
    category: '内容',
    version: 1,
    defaults: { items: [{ q: '问题', a: '答案' }] },
    fields: [{ key: 'items', label: '问答列表', kind: 'items' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'button',
    category: '内容',
    version: 1,
    defaults: { label: '点击这里', href: '/', style: 'solid' },
    fields: [
      { key: 'label', label: '按钮文案', kind: 'text' },
      { key: 'href', label: '按钮链接', kind: 'url' },
      { key: 'style', label: '样式', kind: 'select' },
      {
        key: 'align',
        label: '对齐方式',
        kind: 'align',
        options: [
          { value: 'left', label: '左对齐' },
          { value: 'center', label: '居中' },
          { value: 'right', label: '右对齐' },
        ],
      },
      {
        key: 'target',
        label: '打开方式',
        kind: 'select',
        options: LINK_TARGET_OPTIONS,
        hint: '留空时外链默认新窗口打开，站内链接默认当前窗口',
      },
      {
        key: 'rel',
        label: 'rel 属性',
        kind: 'select',
        options: LINK_REL_OPTIONS,
        hint: '留空时外链默认 noopener noreferrer',
      },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'testimonials',
    category: '内容',
    version: 1,
    defaults: { items: [{ title: '客户评价', text: '评价内容' }] },
    fields: [{ key: 'items', label: '评价列表', kind: 'items' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'announcement',
    category: '营销',
    version: 1,
    defaults: { text: '欢迎光临！', href: '/', style: 'info' },
    fields: [
      { key: 'text', label: '公告文字', kind: 'text' },
      { key: 'href', label: '公告链接', kind: 'url' },
      { key: 'style', label: '样式', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'announcement_banner',
    category: '营销',
    version: 1,
    defaults: { text: '欢迎光临！', href: '/', style: 'info' },
    fields: [
      { key: 'text', label: '横幅文字', kind: 'text' },
      { key: 'href', label: '链接', kind: 'url' },
      { key: 'style', label: '样式', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'navbar',
    category: '导航',
    version: 1,
    defaults: { title: '我的品牌', layout: 'simple' },
    fields: [
      { key: 'title', label: '品牌名称', kind: 'text' },
      { key: 'brandFileId', label: '品牌 Logo', kind: 'image' },
      { key: 'links', label: '导航链接', kind: 'links' },
      { key: 'layout', label: '布局', kind: 'select' },
    ],
    dataBindings: ['brandFileId'],
    responsive: true,
  },
  {
    type: 'breadcrumb',
    category: '导航',
    version: 1,
    defaults: { links: [{ label: '首页', url: '/' }] },
    fields: [{ key: 'links', label: '面包屑', kind: 'links' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'menu',
    category: '导航',
    version: 1,
    defaults: { links: [{ label: '菜单', url: '/' }] },
    fields: [
      { key: 'links', label: '菜单项', kind: 'links' },
      {
        key: 'layout',
        label: '布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'social_links',
    category: '导航',
    version: 1,
    defaults: { links: [], style: 'icons' },
    fields: [
      { key: 'links', label: '社交链接', kind: 'links' },
      { key: 'style', label: '显示样式', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'contact',
    category: '导航',
    version: 1,
    defaults: { email: 'hello@example.com', phone: '' },
    fields: [
      { key: 'email', label: '联系邮箱', kind: 'text' },
      { key: 'phone', label: '联系电话', kind: 'text' },
      { key: 'links', label: '社交入口', kind: 'links' },
    ],
    dataBindings: [],
    responsive: false,
  },
  {
    type: 'product_card',
    category: '商业',
    version: 1,
    defaults: { productId: '', layout: 'card' },
    fields: [
      {
        key: 'productId',
        label: '选择商品',
        kind: 'product',
        hint: '只引用真实商品，价格由 GCOS 商品系统提供',
      },
      { key: 'layout', label: '展示方式', kind: 'select' },
    ],
    dataBindings: ['productId'],
    responsive: true,
  },
  {
    type: 'product_list',
    category: '商业',
    version: 1,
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
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
      {
        key: 'count',
        label: '显示数量',
        kind: 'select',
        options: COUNT_OPTIONS,
        hint: '只截断展示数量，不改变已绑定的商品引用',
      },
      { key: 'category', label: '分类标签', kind: 'text' },
    ],
    dataBindings: ['productIds'],
    responsive: true,
  },
  {
    type: 'product_grid',
    category: '商业',
    version: 1,
    defaults: { productIds: [], columns: '3' },
    fields: [
      { key: 'productIds', label: '选择商品', kind: 'products' },
      { key: 'columns', label: '列数', kind: 'select' },
      { key: 'category', label: '分类标签', kind: 'text' },
    ],
    dataBindings: ['productIds'],
    responsive: true,
  },
  {
    type: 'product_detail',
    category: '商业',
    version: 1,
    defaults: { productId: '', layout: 'stack' },
    fields: [
      { key: 'productId', label: '选择商品', kind: 'product' },
      { key: 'layout', label: '展示方式', kind: 'select' },
    ],
    dataBindings: ['productId'],
    responsive: true,
    requiredBindings: ['productId'],
  },
  {
    type: 'product_category',
    category: '商业',
    version: 1,
    defaults: { category: '精选', productIds: [], layout: 'grid' },
    fields: [
      { key: 'category', label: '分类名称', kind: 'text' },
      { key: 'productIds', label: '分类商品', kind: 'products' },
      {
        key: 'layout',
        label: '布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: ['productIds'],
    responsive: true,
  },
  {
    type: 'service_card',
    category: '商业',
    version: 1,
    defaults: { productId: '', title: '服务', layout: 'card' },
    fields: [
      { key: 'title', label: '服务标题', kind: 'text' },
      { key: 'productId', label: '关联真实商品', kind: 'product' },
      { key: 'layout', label: '展示方式', kind: 'select' },
    ],
    dataBindings: ['productId'],
    responsive: true,
  },
  {
    type: 'service_package',
    category: '商业',
    version: 1,
    defaults: { productIds: [], title: '服务套餐', layout: 'list' },
    fields: [
      { key: 'title', label: '套餐标题', kind: 'text' },
      { key: 'productIds', label: '关联真实商品', kind: 'products' },
      {
        key: 'layout',
        label: '布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: ['productIds'],
    responsive: true,
  },
  {
    type: 'price_display',
    category: '商业',
    version: 1,
    defaults: { productId: '', layout: 'inline' },
    fields: [
      {
        key: 'productId',
        label: '选择商品',
        kind: 'product',
        hint: '价格只读，来自 GCOS 商品系统',
      },
      { key: 'layout', label: '展示方式', kind: 'select' },
    ],
    dataBindings: ['productId'],
    responsive: true,
    requiredBindings: ['productId'],
  },
  {
    type: 'purchase_button',
    category: '商业',
    version: 1,
    defaults: { productId: '', label: '立即购买', href: '' },
    fields: [
      {
        key: 'productId',
        label: '选择商品',
        kind: 'product',
        hint: '必须绑定真实商品，跳转 GCOS Checkout',
      },
      { key: 'label', label: '按钮文案', kind: 'text' },
      {
        key: 'href',
        label: '站内结算路径',
        kind: 'url',
        hint: '留空则使用站点真实的结算入口 /checkout/{storeSlug}/{productId}',
      },
      { key: 'target', label: '打开方式', kind: 'select', options: LINK_TARGET_OPTIONS },
      { key: 'rel', label: 'rel 属性', kind: 'select', options: LINK_REL_OPTIONS },
    ],
    dataBindings: ['productId'],
    responsive: true,
    requiredBindings: ['productId'],
  },
  {
    type: 'checkout_entry',
    category: '商业',
    version: 1,
    defaults: { productId: '', label: '前往结算', href: '' },
    fields: [
      { key: 'productId', label: '选择商品', kind: 'product' },
      { key: 'label', label: '入口文案', kind: 'text' },
      {
        key: 'href',
        label: '站内结算路径',
        kind: 'url',
        hint: '留空则使用站点真实的结算入口 /checkout/{storeSlug}/{productId}',
      },
      { key: 'target', label: '打开方式', kind: 'select', options: LINK_TARGET_OPTIONS },
      { key: 'rel', label: 'rel 属性', kind: 'select', options: LINK_REL_OPTIONS },
    ],
    dataBindings: ['productId'],
    responsive: true,
    requiredBindings: ['productId'],
  },
  {
    type: 'order_information',
    category: '商业',
    version: 1,
    defaults: { title: '订单信息', text: '订单状态由 GCOS 订单系统提供' },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'text', label: '说明文字', kind: 'textarea' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'service_list',
    category: '商业',
    version: 1,
    defaults: { productIds: [], category: '服务', layout: 'list' },
    fields: [
      { key: 'productIds', label: '关联商品（可选）', kind: 'products' },
      { key: 'category', label: '服务标题', kind: 'text' },
      {
        key: 'layout',
        label: '展示方式',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: ['productIds'],
    responsive: true,
  },
  {
    type: 'pricing_table',
    category: '营销',
    version: 1,
    defaults: { items: [{ title: '方案', text: '请到 GCOS 商品系统查看价格' }] },
    fields: [{ key: 'items', label: '方案列表', kind: 'items' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'portfolio_gallery',
    category: '创作者',
    version: 1,
    defaults: { fileIds: [], layout: 'grid' },
    fields: [
      { key: 'fileIds', label: '作品图片', kind: 'images' },
      {
        key: 'layout',
        label: '展示布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: ['fileIds'],
    responsive: true,
  },
  {
    type: 'portfolio_grid',
    category: '创作者',
    version: 1,
    defaults: { fileIds: [], layout: 'grid', columns: '3' },
    fields: [
      { key: 'fileIds', label: '作品图片', kind: 'images' },
      {
        key: 'layout',
        label: '布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
      { key: 'columns', label: '列数', kind: 'select' },
    ],
    dataBindings: ['fileIds'],
    responsive: true,
  },
  {
    type: 'project_showcase',
    category: '创作者',
    version: 1,
    defaults: { title: '项目展示', fileIds: [], text: '项目说明' },
    fields: [
      { key: 'title', label: '项目标题', kind: 'text' },
      { key: 'fileIds', label: '项目图片', kind: 'images' },
      { key: 'text', label: '项目说明', kind: 'textarea' },
    ],
    dataBindings: ['fileIds'],
    responsive: true,
  },
  {
    type: 'artwork_gallery',
    category: '创作者',
    version: 1,
    defaults: { fileIds: [], layout: 'grid' },
    fields: [
      { key: 'fileIds', label: '作品图片', kind: 'images' },
      {
        key: 'layout',
        label: '展示布局',
        kind: 'select',
        options: [
          { value: 'grid', label: '网格' },
          { value: 'list', label: '列表' },
          { value: 'stack', label: '堆叠' },
          { value: 'split', label: '分栏' },
        ],
      },
    ],
    dataBindings: ['fileIds'],
    responsive: true,
  },
  {
    type: 'creator_profile',
    category: '创作者',
    version: 1,
    defaults: { title: '创作者', text: '个人简介', fileId: '' },
    fields: [
      { key: 'title', label: '名称', kind: 'text' },
      { key: 'text', label: '简介', kind: 'textarea' },
      { key: 'fileId', label: '头像', kind: 'image' },
    ],
    dataBindings: ['fileId'],
    responsive: true,
  },
  {
    type: 'commission_information',
    category: '创作者',
    version: 1,
    defaults: { title: '委托说明', text: '委托流程与时间由服务方说明' },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'text', label: '说明', kind: 'textarea' },
      { key: 'href', label: '更多说明', kind: 'url' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'service_introduction',
    category: '创作者',
    version: 1,
    defaults: { title: '服务介绍', text: '在这里介绍服务内容' },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'text', label: '介绍', kind: 'textarea' },
      { key: 'fileId', label: '配图', kind: 'image' },
    ],
    dataBindings: ['fileId'],
    responsive: true,
  },
  {
    type: 'feature_grid',
    category: '营销',
    version: 1,
    defaults: { title: '核心优势', items: [{ title: '优势', text: '说明' }], columns: '3' },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'items', label: '优势列表', kind: 'items' },
      { key: 'columns', label: '列数', kind: 'select' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'call_to_action',
    category: '营销',
    version: 1,
    defaults: { title: '立即开始', label: '了解更多', href: '/' },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'subtitle', label: '副标题', kind: 'text' },
      { key: 'label', label: '按钮文案', kind: 'text' },
      { key: 'href', label: '链接', kind: 'url' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'faq',
    category: '营销',
    version: 1,
    defaults: { items: [{ q: '常见问题', a: '在这里填写答案' }] },
    fields: [{ key: 'items', label: '问答列表', kind: 'items' }],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'statistics',
    category: '营销',
    version: 1,
    defaults: { title: '数据概览', items: [{ title: '指标', text: '数值' }] },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'items', label: '指标列表', kind: 'items' },
    ],
    dataBindings: [],
    responsive: true,
  },
  {
    type: 'logo_wall',
    category: '营销',
    version: 1,
    defaults: { title: '合作伙伴', fileIds: [] },
    fields: [
      { key: 'title', label: '标题', kind: 'text' },
      { key: 'fileIds', label: 'Logo 图片', kind: 'images' },
    ],
    dataBindings: ['fileIds'],
    responsive: true,
  },
];

export const BLOCK_TYPES: string[] = BLOCK_SCHEMAS.map((s) => s.type);
export const SCHEMA_BY_TYPE: Map<string, BlockSchema> = new Map(
  BLOCK_SCHEMAS.map((s) => [s.type, s]),
);
export const CONTAINER_TYPES: Set<string> = new Set(
  BLOCK_SCHEMAS.filter((s) => s.container).map((s) => s.type),
);
export const BOUND_BLOCK_TYPES: Set<string> = new Set(
  BLOCK_SCHEMAS.filter((s) => s.dataBindings.length > 0).map((s) => s.type),
);

/** 唯一允许持久化的 prop 键（不含价格/金额/HTML）。 */
export const ALLOWED_PROP_KEYS: Set<string> = new Set([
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

/** W0/W1 时代的 16 个基础类型（用于区分「历史已上线」与「W3 扩展」）。 */
export const LEGACY_BLOCK_TYPES: string[] = [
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
];

/** 防滥用上限。 */
export const MAX_BLOCKS = 100;
export const MAX_DEPTH = 4;
export const MAX_TEXT_LEN = 4000;
export const MAX_URL_LEN = 2000;
export const MAX_JSON_CHARS = 2000000;
export const MAX_STRUCTURED_ENTRIES = 50;

/** 与后端一致的安全正则。 */
export const ULID_RE = /^[0-9A-HJKMNP-TV-Z]{26}$/;
export const SAFE_URL_RE = /^(https:\/\/[^\s]+|\/(?!\/)[^\s]*)$/i;
export const DANGEROUS_TEXT_RE =
  /<script|<\/script|javascript:|on(?:error|load|click|mouseover|focus)\s*=|<\s*iframe|<\s*object|<\s*embed|vbscript:|expression\s*\(/i;
export const SAFE_TOKEN_RE = /^[A-Za-z0-9_#%.,\s+-]{1,80}$/;

/** style / responsive / position 的白名单键与取值域。 */
export const STYLE_TOKEN_KEYS = [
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
] as const;
export const RESPONSIVE_BREAKPOINTS = ['desktop', 'tablet', 'mobile'] as const;
export const RESPONSIVE_TOKEN_KEYS = [
  'align',
  'columns',
  'width',
  'spacing',
  'visible',
  'order',
] as const;
/** P30-RM: bounded free-positioning keys mirror the server block-registry contract. */
export const POSITION_TOKEN_KEYS = ['enabled', 'x', 'y'] as const;
export const POSITION_MIN = -100;
export const POSITION_MAX = 100;
export const STRUCTURED_TEXT_KEYS = [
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
] as const;
export const LINK_KEYS = ['platform', 'label', 'url', 'href'] as const;

/** themeTokens 只接受这 7 个键，值与 prop token 同级安全。 */
export const THEME_TOKEN_KEYS = ['brand', 'bg', 'fg', 'muted', 'radius', 'font', 'accent'] as const;

/** 客户端绝不提交的价格类键（后端会 400）。 */
export const FORBIDDEN_PRICE_KEY_RE =
  /^(price|amount|amountMinor|amount_minor|currency|pricing_currency)$/i;

export type Device = (typeof RESPONSIVE_BREAKPOINTS)[number];
export type ThemeTokens = Partial<Record<(typeof THEME_TOKEN_KEYS)[number], string>>;
