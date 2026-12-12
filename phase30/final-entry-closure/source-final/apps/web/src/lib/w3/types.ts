/**
 * W3 文档模型。
 *
 * 结构与后端 Page Schema 一致：一页 = 一棵 BlockNode 树（draft_blocks）。
 * 没有第二套模型：编辑器直接编辑这棵树，保存时原样提交给
 * PATCH /website/pages/:pageId/draft 的 { blocks, themeTokens }。
 */
import type { Device, ThemeTokens } from './registry';

export type { Device, ThemeTokens };

export type BlockProps = Record<string, unknown>;

/** 与后端 BlockNode 对齐：type 必填，id/v/props/children 可选。 */
export interface BlockNode {
  /** 编辑器局部稳定 id，长度 ≤ 64（后端允许 string ≤ 64，用于同屏定位） */
  id?: string;
  type: string;
  v?: number;
  props: BlockProps;
  children?: BlockNode[];
}

export type PageStatus = 'draft' | 'published' | 'unknown';

export interface PageDoc {
  id: string;
  slug: string;
  title: string;
  isHome: boolean;
  status: PageStatus;
  blocks: BlockNode[];
}

export interface SiteDoc {
  id: string;
  name: string;
  slug: string;
  /** 服务端返回的站点状态原文，未归一化，避免臆造状态机 */
  status: string;
  publishedAt?: string;
  /** 站点是否已有发布版本（GET /publish 的结果） */
  hasRelease: boolean;
  /**
   * 站点绑定店铺的公开 slug；店铺未公开或服务端未返回时为 null。
   * 预览态用它生成与公开站一致的商业入口路径，缺失时入口按 fail-closed 禁用。
   */
  storeSlug?: string | null;
}

export interface EditorDocument {
  site: SiteDoc | null;
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
}

/** 保存状态机：只有真实 API 返回 2xx 才进入 saved。 */
export type SaveState = 'clean' | 'dirty' | 'saving' | 'saved' | 'failed' | 'conflict';

export interface EditorError {
  code: string;
  message: string;
  requestId: string;
  retryable: boolean;
  /** 出错的操作，用于把错误展示在对应位置 */
  scope: 'load' | 'save' | 'publish' | 'page' | 'template' | 'media' | 'product' | 'theme';
  at: string;
}

export interface FieldIssue {
  /** 相对路径，例如 blocks.2.props.href */
  path: string;
  message: string;
}

export type LeftTab = 'pages' | 'components' | 'layers' | 'templates' | 'media' | 'design';

export interface InsertTarget {
  /** null 表示插到页面根层级 */
  parentId: string | null;
  /** 在该父级的第 index 个子节点之前插入；等于长度表示追加 */
  index: number;
}

export interface EditorSnapshot {
  pages: PageDoc[];
  activePageId: string | null;
  theme: ThemeTokens;
}

export const DEVICE_LABEL: Record<Device, string> = {
  desktop: '桌面',
  tablet: '平板',
  mobile: '手机',
};

/** 画布视口宽度（编辑器内部标尺，不代表真实断点实现） */
export const DEVICE_WIDTH: Record<Device, number> = {
  desktop: 1240,
  tablet: 834,
  mobile: 390,
};
