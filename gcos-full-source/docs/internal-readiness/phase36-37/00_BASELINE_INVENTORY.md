# GCOS Phase36+37 全项目真实基线盘点

- 总任务：`GCOS-PHASE36-37-UNIFIED-FINALIZATION-001`
- 设计任务：`GCOS-PHASE36-37-DESIGN-AND-TEAM-EXECUTION-001`
- 盘点时间：2026-12-13 23:20 GMT+8
- 权威工作区：`E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127`
- 盘点性质：只读基线，不以 GitHub 副本覆盖 E 盘，不以历史报告代替源码实证。

## 1. PRD 与需求矩阵

| 项目 | 实测值 |
|---|---|
| PRD 文档 | `baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx` |
| PRD SHA-256 | `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd` |
| 136 项需求映射 | `docs/unified-completion-input/PRD_IMPLEMENTATION_MAPPING.md` |
| 映射 SHA-256 | `4ad10c554154bdf2dba32186b2a055e23641cb69d6240a6dc71e40189fd888d6` |
| 原始矩阵 SHA-256 | `0a5257998e946a86a915699e7a4ed7c1c3f0ac0fbec9778de28ced2a51c4cd97` |
| 原始分布 | DONE 51 / PARTIAL 53 / NOT_IMPLEMENTED 15 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9 |

读取说明：本轮尝试通过本地 Word 通道直接读取 PRD docx，但 `tencent-docx` 与 `editor_sdk` 连续报 `WinError 10048`（本机端口地址占用），未能取得全文段落流。为避免伪造“已读全文”，本基线以 SHA-256 校验一致的唯一权威 PRD 文档及其已归档 136 项映射为需求事实源，并将该工具限制登记为待 F 组独立复核项；PRD 文档与原始矩阵均未被修改。

## 2. 源码与测试基线（E 盘实测）

| 项目 | 实测值 |
|---|---|
| API Controller 文件 | 49 |
| API 路由装饰器 | GET 136 / POST 150 / PATCH 14 / DELETE 4 / OTHER 1，共 305 |
| Web page/route 文件 | 86 |
| 测试文件 | 196 |
| 迁移 Up 文件 | 55（0001_auth_tenant.sql … 0053_phase33_subscription_lifecycle.sql） |
| 迁移 Down 文件 | 55 |
| Phase30 报告 | 16 份 Markdown |
| Phase31 报告 | 20 份 Markdown |
| Phase32 报告 | 15 份 Markdown |
| Phase33 报告 | 31 份 Markdown |

## 3. 冻结边界实测

| 文件 | SHA-256 | 结论 |
|---|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de` | 与 Phase33 基线一致 |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81` | 与 Phase33 基线一致 |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9` | 与 Phase33 基线一致 |

结论：Phase36+37 实施期间三文件哈希必须保持不变；任何变更都视为越界。

## 4. 迁移与账本状态

- 文件层迁移 0001–0053 连续，0001–0051 为历史迁移，0052/0053 为 Phase33 新增。
- A 组实测：权威账本 V2 seed 仅覆盖 0001–0022；0023–0053 均为 `FILE CREATION ONLY / 未注册`。
- 0052/0053 已在隔离 PG16 验证，但未进入权威迁移账本、无生产 APPLIED 记录。
- Phase36 新增迁移从 0054 起；不得改历史迁移，不得伪造 APPLIED，不得执行生产 Migration。
- 历史严格逆序 Down caveat 保留，全库恢复仍走 `pg_dump` 路径。

## 5. 备份与交付基线

- 唯一滚动备份：`I:/GCOS/CURRENT`，retention=1。
- Phase33 交付清单：104 文件，Manifest SHA-256 `0a5357c89ecdfa64819ac9a31f6888a93e3cb757aa31f887b4fcedc70a924fbd`。
- Phase33 后三份新增只读核验报告已提交到 GitHub main，HEAD `9f4213a636a880f1033dc6eab9bdb9202ece195e`（以最终交付时复核为准）。
- 已确认待修复备份问题：
  1. `BACKUP_METADATA.json` 的 `includedFiles=58256` / `includedBytes=969281004` 为 Phase32 静态快照；实测 CURRENT 为 58,331 文件 / 969,810,077 字节。
  2. `SOURCE_HASH_MANIFEST.tsv` 与 `CURRENT_HASH_MANIFEST.tsv` 末行把 TAB 写成字面反引号，需修复并重算。

## 6. 分组基线输入摘要

### A 组（已完成 #2）
- 大面积默认 InMemory：fulfillment、account-lifecycle、merchant-entity-binding、ops 六端口、subscription/unified、provider-binding、webhook-audit、fee-snapshot。
- 可由内部工程闭合的重点项：Webhook 审计 PG 持久化、Outbox RLS、AccountLifecycle 双 GUC 收敛、MerchantEntityBinding 隔离验证。
- 双 GUC 口径不统一：0050/0052 使用 `app.platform_ops_scope + app.platform_actor_id`，0032/0024 仍有旧式单值平台上下文。

### B 组（已完成 #3）
- 七套状态机互不覆盖；PAY-SM 冻结，唯一履约出口为 `OrderSettlementAdapter.markPaidOnce`。
- 未发现第二套“支付成功→履约”通道。
- Webhook 审计默认 InMemory；订阅 PG 模式新状态受 0044 CHECK 约束限制，需新迁移闭合。
- 对账差异 Controller 接线需最终复核。

### C/D/E/F 组
- 基线调查进行中，结果写入各自 `01_*.md` 后并入总账。

## 7. 授权边界

冻结且未授权：真实 KYC/KYB Provider、真实身份证件、真实支付 Provider LIVE、真实资金、第三方合同/账户/法律税务确认、生产部署与生产 DB。Mock/Sandbox/Synthetic 必须保留 `NOT_LIVE` / `authoritative:false` / `INTERNAL_SIMULATION` 标识。

## 8. 基线结论

全项目真实基线已建立，136 项需求映射和源码/迁移/API/测试数字均来自 E 盘实测或 SHA-256 校验一致的事实源。Phase36 各组实施任务解除阻塞；后续任何 PASS 必须由 F 组基于原始证据独立判定。
