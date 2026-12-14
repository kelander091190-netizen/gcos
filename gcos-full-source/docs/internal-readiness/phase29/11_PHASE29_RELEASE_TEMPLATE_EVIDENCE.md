> 阶段：GCOS-PHASE29-W3-PRODUCT-COMPLETION-AND-PHASE28-REMEDIATION-001
> 代码基线：当前工作区实际源码（非报告推断） · 生成：2026-12-12T00:20+08:00
> 监督：ChatGPT 独立审查 · 本阶段不自行宣布商业就绪
>
# 11 · 版本与模板证据

## 版本（D，PARTIAL）
已实现（源码）：
- `GET /website/releases/:releaseId/preview` → `getReleasePreview()`：只读不可变 release 快照，
  从 `website_version` 读取 blocks，不读 draft；RLS + immutable=TRUE 校验，缺失版本 fail-closed。
- `POST /website/:websiteId/rollback`（body 可选 releaseId）→ `rollback(..., releaseId?)`：
  指定 release 设为 current，旧 current 变 previous；目标必须同 tenant/website 且 immutable。

验证状态：API build PASS；DB 运行验证 BLOCKED_EXTERNAL；UI 接线 NOT_IMPLEMENTED。

## 模板（E，BLOCKED_AUTH）
未实施平台/商户模板分层：需新增平台模板表/审核字段（未授权 Migration），
`TemplateService.listGallery()` 仍为租户查询，不等同平台精选模板中心。
