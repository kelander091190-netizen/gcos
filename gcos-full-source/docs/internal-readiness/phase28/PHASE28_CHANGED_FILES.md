> 阶段：**GCOS-PHASE28-W3-CREATOR-EXPERIENCE-AND-PUBLIC-SITE-CLOSURE-001**
> PRD：GCOS_Core_Product_Production_PRD_v2.2（baseline/m0/01_PRD）
> 权威工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 审查方：ChatGPT（本文件不得自行宣布审计通过）
>
# Phase28 变更文件清单

BEFORE 快照：`docs/internal-readiness/phase28/before_snapshot/`（实施前逐文件复制，轻量，非全量备份）。

基线说明（如实）：`api-error.ts` 与 `website.service.test.ts` 是实施过程中才决定修改的，未进入初始快照；
其 BEFORE 基线取自 Phase27 修改前备份 `GCOS_BACKUP_20261211_141434/source_code/`。这两个文件在 Phase27 未改动，
故该备份内容等同 Phase28 修改前状态，diff 基线有效。其余 5 个文件使用实施前即时快照。

| 文件 | 变更 | 工作流 |
|---|---|---|
| apps/web/src/lib/w3/session.ts | 页面级 dirty/snapshot、不可变快照保存、冲突重载 | A |
| apps/web/src/lib/w3/api.ts | saveDraft 支持 baseUpdatedAt、返回 updated_at | A |
| apps/web/src/components/w3/TopBar.tsx | 冲突态"重新加载服务端版本"按钮 | A |
| apps/api/src/website/website.dto.ts | UpdateDraftDto.baseUpdatedAt | A |
| apps/api/src/website/website.service.ts | saveDraft compare-and-swap 409 | A |
| apps/api/src/common/api-error.ts | 新增 DRAFT_VERSION_CONFLICT 码 | A |
| apps/api/src/website/website.service.test.ts | 并发冲突集成测试 | A |
| apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts | 6 项状态机单测 | A |
| docs/internal-readiness/phase28/P28_BROWSER_GATE.mjs | 严格式浏览器门禁脚本 | F |

未改动：支付/退款/金额/资金冻结语义、PAY-SM、SessionGuard、PlatformGuard、任何 migration、0043/0044/0046。
