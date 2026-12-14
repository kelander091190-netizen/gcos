# Phase32 权威账本登记技术准备（GAP-LEDGER-01 / BLOCKED_AUTH）

> 性质：**技术准备 + 隔离验证事实基线**。未修改任何权威控制文件，未在权威账本伪造 APPLIED，未连接生产库，未执行 0043/0044/0046-0049。
> 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
> 日期：2026-12-13　执行角色：impl-ops（WG32-06）

## 1. 授权边界（不可逾越）

- 权威控制源：`infrastructure/db/postgres_migration_ledger_control_v2.sql`，registry seed **仅 0001–0022**（24 ID / 48 UP+DOWN 行）。legacy 控制文件为 HISTORICAL NOT AUTHORITATIVE。
- 0043 / 0044 / 0046 / 0047 / 0048 / 0049：磁盘 `PRESENT_UNREGISTERED`，权威 registry/current/applied/attempt/baseline 全为 0 行。
- 结论：账本语义变更 / 控制文件版本升级 / 历史 DB 状态处置需创始人或变更委员会**独立书面授权**。本报告与本阶段实施**不构成授权**，不产生任何 APPLIED 记录。

## 2. 登记前置清单（逐项，全部满足前禁止补登）

| # | 前置项 | 要求 | 当前状态 |
|---|---|---|---|
| 1 | 目标库裁决 | 书面确定哪些隔离/生产库应处于哪个 migration 状态，禁止"磁盘存在=已执行"推定 | **NOT_DONE（需授权）** |
| 2 | 逐库结构核验 | 对每个目标库逐表/列/约束/RLS 实测，形成 per-db 结构快照 | 仅 `gcos_full_mig_verify_008` 对 0050 完成；0043/0044/0046-0049 历史库分叉未裁决 |
| 3 | 哈希固化 | 以新控制文件版本固化每个 UP/DOWN 的真实 SHA-256；不得使用占位符 | 0050 已测得哈希（见 §4）；权威文件未写入 |
| 4 | baseline 断言同步 | `postgres_migration_ledger_control_v2_baseline_extension.sql` 的 24 ID / 48 行 / JSON 24 项硬断言需随新 registry 升级 | **NOT_DONE** |
| 5 | UP/DOWN 成对 | 每个 migration 必须 UP + DOWN 严格成对并双向可执行 | 0050 成对并在隔离库 UP/DOWN/Re-Up 通过；0043/0044/0046-0049 文件成对但历史执行状态未知 |
| 6 | UNKNOWN/ATTEMPTING 清零 | 所有 attempt 记录必须为终态，禁止 UNKNOWN 阻塞全局 | 需逐库审计，NOT_DONE |
| 7 | 独立审批 | 账本控制文件版本升级与历史状态处理需独立书面审批 | **BLOCKED_AUTH** |

## 3. 本次新增迁移编号

- **0050**（`0050_phase32_feature_flag.sql` / `.down.sql`）：本工作包唯一新增迁移，编号由权威账本 seed 到 0022、磁盘文件到 0049 顺序确定（0051 已由 WG32-01 并行占用，本包不改号）。
- 仅 0050 在隔离库验证；**0043/0044/0046-0049 未执行、未验证、未登记**。

## 4. 本次新增迁移文件哈希（SHA-256，权威固化前实测）

| 文件 | SHA-256 |
|---|---|
| `infrastructure/db/0050_phase32_feature_flag.sql` | `317b7cf5aa82e3a5c3314bd25316a410236ebbd1dc7c165275f666d95c4f65a1` |
| `infrastructure/db/0050_phase32_feature_flag.down.sql` | `f3307b759ee1b844d6d12cba033b6e5128374e70f48ede7b262573f248b72354` |

> 上述哈希仅在本报告记录，供未来新控制文件固化使用；**未写入权威账本**。

## 5. 0050 隔离验证事实（gcos-migverify-pg16 / gcos_full_mig_verify_008）

- UP：5 张表（3 feature-flag + 2 admin durability）创建成功；5 表全部 RLS ENABLE+FORCE。
- PLATFORM 默认不可见：gcos_app 无 GUC 时 0 行；设置 `app.platform_ops_scope=1` + `app.platform_actor_id` 后可见。
- `default_enabled=TRUE` 被 CHECK 约束拒绝；五维 scope 行可写入并按 version 归档。
- append-only event：UPDATE 触发 `PHASE1_APPEND_ONLY_VIOLATION`（trigger）且 gcos_app 无 UPDATE 授权。
- 乐观锁：重复 (key,version) 被 UNIQUE 拒绝；新版本行以 INSERT 保留历史。
- PLATFORM_SRE 枚举值 + `{platform:dashboard:read, platform:role:manage}` 最小权限实测通过。
- 跨租户：仅 tenant GUC、无 platform scope 时 platform flag HEAD 0 行可见（fail-closed）。
- gcos_app 对 5 表无 DELETE 授权。
- DOWN：3 表 + 2 管理表 + policy/trigger 删除，权限函数恢复为 0007 四角色定义；PLATFORM_SRE 枚举值因 PG 不可 DROP 枚举标签而保留（已在迁移注释记录）。
- Re-Up：成功。

## 6. BLOCKED 汇总

- **BLOCKED_AUTH**：权威 V2 账本补登 0050 / 0043 / 0044 / 0046-0049 全部禁止，等待独立授权与清单 1–7 完成。
- **NOT_READY**：0043/0044/0046-0049 的历史执行状态、哈希固化、目标库分叉裁决均未完成。
- 本工作包未连接生产库，未修改任何权威控制文件。
