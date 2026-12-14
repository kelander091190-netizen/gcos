> 阶段：GCOS-PHASE29-W3-PRODUCT-COMPLETION-AND-PHASE28-REMEDIATION-001
> 代码基线：当前工作区实际源码（非报告推断） · 生成：2026-12-12T00:20+08:00
> 监督：ChatGPT 独立审查 · 本阶段不自行宣布商业就绪
>
# 02 · 源码差异

修改前快照：`docs/internal-readiness/phase29/before_snapshot/`（9 文件）。
本文件列出核心 diff 原文；完整逐文件 diff 见 `evidence/diffs/`。

## 关键修改语义
1. session.ts：新增 pageLoaded/PAGE_SERVER_SYNC/serverUpdatedAt 基线/无基线 fail-closed/冲突两步重载/页面账本清理。
2. api.ts：PageSummary.updatedAt、serverUpdatedAt()、saveDraft requireVersion 参数。
3. website.dto.ts：RollbackDto、ReleasePreviewView、UpdateDraftDto.requireVersion。
4. website.service.ts：DRAFT_VERSION_REQUIRED fail-closed、getReleasePreview、rollback(releaseId?)。
5. website.controller.ts：rollback 接受 body.releaseId、新增 releases/:id/preview。
6. api-error.ts：DRAFT_VERSION_REQUIRED。
7. TopBar.tsx：冲突两步重载按钮。
8. phase29-save-consistency.test.ts：新增 9 项单测。
9. website.service.test.ts：新增 2 项后端并发集成测试（BLOCKED_EXTERNAL）。

所有 diff 原文见 `evidence/diffs/`（由 before_snapshot 与当前源码生成）。
