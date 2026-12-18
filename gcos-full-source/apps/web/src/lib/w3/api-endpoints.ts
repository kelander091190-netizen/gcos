/**
 * W3 模板中心端点映射（Phase30 30.5）。
 * 只引用 src/lib/api-endpoints.ts 由 OpenAPI 契约生成的既有路径，不新增自造端点，
 * 也不改变任何既有映射关系。templateId 只出现在 URL，调用方不得把它塞进 body。
 */
import { API_PATHS, fillPath } from '@/lib/api-endpoints';

export const W3_TEMPLATE_ENDPOINTS = {
  gallery: API_PATHS.website.website_templates_gallery_get,
  list: API_PATHS.website.website_templates_get,
  detail: (templateId: string) =>
    fillPath(API_PATHS.website.website_templates_templateId_get, { templateId }),
  save: API_PATHS.website.website_templates_post,
  duplicate: (templateId: string) =>
    fillPath(API_PATHS.website.website_templates_templateId_duplicate_post, { templateId }),
  import: (templateId: string) =>
    fillPath(API_PATHS.website.website_templates_templateId_import_post, { templateId }),
} as const;
