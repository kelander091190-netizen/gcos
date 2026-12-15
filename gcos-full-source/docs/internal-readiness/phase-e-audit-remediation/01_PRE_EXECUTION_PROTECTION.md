# 01 执行前保护：基线、备份与冻结边界

- 任务：`GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE`
- 执行日期（UTC+8）：2026-12-15 20:15 起
- 角色：WorkBuddy（代码修改、测试、构建、证据、提交）；ChatGPT（独立审计，不以自报结果代替验收）

## 1. 远端基线与分支边界

| 项 | 值 | 核对方式 |
|---|---|---|
| 交付分支 | `delivery/full-source-20261214` | `git ls-remote https://github.com/kelander091190-netizen/gcos.git refs/heads/delivery/full-source-20261214` |
| 远端 HEAD（基线） | `44cbb566f8ed6ceab5faa504637c022e5deb584e` | 同上，2026-12-15 20:15 核对 |
| `main` | `aeeb3afde795c2aa420bf9b8df99c031f2bffa6c` | 同上；本轮不修改、不合并、不建 PR、不强推 |

说明：基线 `44cbb566…` 即上一轮阶段 E 交付的文档回填提交，其父为交付主体 `c71b4b9985fefb29edcc48c21c6387170c0360e9`；工作区 `E:\AI智能\2026-11-27-22-41-29\GCOS_WORKSPACE_20261127` 为唯一权威源（无 `.git`），提交经临时克隆走本机 git HTTPS 凭据完成。

## 2. 备份

### 2.1 历史备份（保留，未清理）

`I:\GCOS` 既有完整备份 2 份（本轮开始前）：

- `GCOS_BACKUP_20261215_164701`（上一轮最终状态；`CURRENT` 指向，103,747/103,747 文件）
- `GCOS_BACKUP_20261215_021217`

### 2.2 本轮全量备份（`--code-change --no-prune`）

- 启动时间：2026-12-15 20:17:47（UTC+8），后台执行：
  `python GCOS_BACKUP_SYSTEM/gcos_backup.py backup --code-change --code-change-summary "GCOS-PHASE-E-AUDIT-REMEDIATION-AND-CLOSURE: ..." --no-prune`
- 原始日志：`/e/tmp/remediation_backup.log`（结束后抄入 `evidence/`）
- 备份 ID / 文件数 / 字节数 / CRC 校验结果：见本文 §2.4 回填段（备份完成后写入）

### 2.3 定向整改前快照（全量备份复制阶段并发保护）

因全量备份复制阶段耗时较长，在**第一次源码编辑之前**（2026-12-15 20:26 左右）对全部将触及的源码与文档做定向快照并逐个记录 SHA-256：

| 项 | 值 |
|---|---|
| 位置 | `E:\GCOS_PRE_REMEDIATION_SNAPSHOT_20261215` |
| 清单 | `SNAPSHOT_MANIFEST.json`（createdAt / baselineCommit / roots / 每文件 path+bytes+sha256） |
| 文件数 | 882 |
| 总字节 | 6,047,142 |
| 覆盖根 | `packages/shared/src`、`apps/api/src`、`apps/web/src`、`docs/internal-readiness/post-delivery-audit-remediation`、`scripts`、`packages/shared/package.json` |
| 排除 | `node_modules`、`__pycache__`、`.next`、`dist` |

用途：① 整改前后逐文件对比的原始副本；② 若全量备份复制阶段与编辑并发导致个别文件版本不确定，可用本快照 + 远端基线 `44cbb566…` 还原精确的整改前状态。

### 2.4 备份完成回填

（待全量备份结束后回填：备份 ID、文件数、字节数、CRC/verify 结果、`CURRENT` 指针状态、与定向快照的关系说明）

## 3. 冻结边界（执行前实测，整改后复核）

| 文件 | SHA-256 前 16 位（整改前） |
|---|---|
| `apps/api/src/auth/session.guard.ts` | `ae4ce7cd4bcafe66` |
| `apps/api/src/platform/platform.guard.ts` | `1f2cf6c27ef6fe05` |
| `packages/contracts/src/payment-state-machine.ts` | `b2eb4b063146dd3f` |
| `infrastructure/db/` UP 迁移文件数 | 57（本轮不新增/不修改） |

## 4. 本轮禁止事项（执行前声明）

- 不执行生产数据库操作、生产部署、真实 Provider 操作、未经授权的 Migration（`infrastructure/db` 迁移零改动）。
- 不修改 MFA shadow 状态（`MFA_ENFORCEMENT_MODE` 不变），不绕过 RLS。
- 不改变阶段 E 已冻结的资金、退款、结算与身份业务语义；金额字符串/BigInt 精确换算/`amountMinor` 数据合同与 `ISO_4217_EXPONENTS` 精度规则不回退；不重新引入前端固定 `/100`。
- 不修改 `main`、不强推、不擅自创建 PR；仅向 `delivery/full-source-20261214` 追加提交。
- 不启用真实 MinIO/ClamAV 外部服务；不宣称真实上传扫描链路已验收；不虚报漏洞扫描/渗透测试完成。
- 原 PRD 136 项完成矩阵不因本次整改自动升级；`COMMERCIAL_RELEASE=NOT_READY` 不变。
