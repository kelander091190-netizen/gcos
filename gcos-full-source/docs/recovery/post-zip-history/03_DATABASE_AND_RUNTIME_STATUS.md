# 03 · 数据库与运行时状态

| 字段 | 内容 |
|---|---|
| 文档任务编号 | GCOS-POST-ZIP-DEVELOPMENT-CONTINUITY-001 |
| 性质 | PROJECT CONTINUITY RESTORATION / DOCUMENTATION ONLY |
| 标注体系 | `[E级 · 来源类别]`，定义见 `00_POST_ZIP_PROJECT_CONTEXT.md` §1 |
| 强制声明 | 本任务**未执行**任何数据库操作、未启动/停止任何服务、未查询任何数据库实例 |

---

## 1. PostgreSQL 16.6 测试环境（历史执行声明）

| 项目 | 内容 | 标注 |
|---|---|---|
| 隔离测试库 | PG16.6，库 `gcos_test`，监听 `127.0.0.1:5433` | `[E2 · H]`（CCS-013；未连接数据库 `[E5 · U]`） |
| 环境健康 | 最新恢复后测试环境 running/healthy | `[E2 · H]`（CCS-015；未启动服务 `[E5 · U]`） |
| 应用身份 | `gcos_app` 为 `NOSUPERUSER / NOBYPASSRLS` | `[E2 · H]`（CCS-016；未查询数据库 `[E5 · U]`） |
| 权限事实 | `gcos_app` 只有 SELECT，用于 fail-closed 校验 | `[E2 · H]`（CCS-029；未查询数据库 `[E5 · U]`） |
| 真实 PG 验证 | 后来在隔离测试环境恢复后推进 | `[E2 · H]`（CCS-012；本次未启动 PG `[E5 · U]`） |

> 以上均为对话补录的执行报告声明，**不是**当前实测。R4 已判定"PostgreSQL 真实验证完成 = 否"。

---

## 2. Migration 0001–0013 与 Patch

### 2.1 文件存在性（当前实测）

| 项目 | 内容 | 标注 |
|---|---|---|
| 源码 SQL 文件 | `infrastructure/db/` 下 28 个 `.sql` 文件：`0001`～`0012` 各 up/down、`0013_quote_fee` up/down、`0013_quote_access_write.patch` up/down | `[E3 · Z+C]` |
| `0001_auth_tenant` | 身份/租户；16 张业务表 `ENABLE + FORCE RLS`（历史声明） | `[E3 · Z+C]` + `[E2 · H]` |
| `0002`～`0012` | store / file / product / file_scan / orders_delivery / platform_admin / owner_uniqueness / lifecycle / audit_identity / website_builder / website_public_index_acl | `[E3 · Z+C]` |
| `0013_quote_fee` | quote / quote_fee / 门面函数（含 `gcos_quote_order_finalize`） | `[E3 · Z+C]` |
| `0013_quote_access_write.patch` | access create/revoke 写入补丁（源码注释标注为 PENDING、未授权） | `[E3 · Z+C]` |

### 2.2 执行状态声明（保留冲突，不裁决）

| 来源 | 执行状态 | 标注 |
|---|---|---|
| 2026-11-24 `MIGRATION_EXECUTION_LEDGER.md` | 0013 四项 SHA 登记，状态 `NOT EXECUTED`，授权未授予；登记基线 HEAD `41f7abec…cfa62`（历史陈述，无 `.git` 可验） | `[E2 · H]` |
| R1 对话补录（CCS-014） | Migration `0001–0012`、`0013` 与 Patch **已执行** | `[E2 · H]` |
| `quote.service.ts` 源码注释 | 0013 Up/Down **NOT EXECUTED**，门面与 quote 表在冻结 SQL 中存在但未部署 | `[E3 · Z+C]` |
| 判定 | 两者可能为不同时点/不同实例；当前材料不足以证明指向同一实例，**保留并标记 `NEEDS RECONCILIATION`** | `[E5 · U]` |

### 2.3 0013 四项 SHA（历史台账，均 `NOT EXECUTED` 登记）

| 项 | SHA（前缀） | 标注 |
|---|---|---|
| design | `0c4388df…cf463b` | `[E2 · H]` |
| up | `a7ef1228…adcc0bb` | `[E2 · H]` |
| down | `0c8c073e…cdb0` | `[E2 · H]` |
| final_acceptance | `33100ce1…12937` | `[E2 · H]` |

---

## 3. API 隔离启动与只读运行时验证（历史 PASS 声明）

| 项目 | 内容 | 标注 |
|---|---|---|
| API 隔离进程 | PID 18855，端口 3001 | `[E2 · H]`（CCS-017；未启动 API `[E5 · U]`） |
| 只读运行时验证 | API 数据库只读运行时验证报告结论 `PASS` | `[E2 · H]`（CCS-018；**历史 PASS 声明，当前未重新测试** `[E5 · U]`） |
| 报告原件 | 文件名与 SHA `NOT PROVIDED / NOT VERIFIED` | `[E5 · U]` |
| 状态类型 | 独立验收结论（声明级） | `[E2 · H]` |

---

## 4. Quote DB C1–F6 实际结果（BLOCKED）

| 项目 | 内容 | 标注 |
|---|---|---|
| 总结果 | C1–F6 执行报告结论 `BLOCKED` | `[E2 · H]`（CCS-019/DR-020） |
| C1 失败原因 | 真实 API 请求中因 `approved_currency` **空表**返回 HTTP 500 | `[E2 · H]`（CCS-020；未发起请求 `[E5 · U]`） |
| 交易记录 | Quote / Quote Access / Order / Binding / FeeLine 均未创建 | `[E2 · H]`（CCS-021；未查询数据库 `[E5 · U]`） |
| 测试前置数据 | 测试前置商户数据已创建并保留 | `[E2 · H]`（CCS-022；本任务未创建/修改数据） |
| 币种写入 | 未执行管理员币种写入 | `[E2 · H]`（CCS-023；本任务亦未写入） |
| 冻结资产 | 未修改冻结 SQL/Migration | `[E2 · H]`（CCS-024；本任务亦未修改） |
| C2–C6 | **无运行时业务通过证据**；不得把静态语义检查写成真实业务验证通过 | `[E5 · U]`（CCS-025） |
| 空表根因关联 | 初始币种清单为空（生产/测试均未批准）→ `approved_currency` 无行 → C1 fail-closed HTTP 500 | `[E2 · H]` + `[E3 · Z+C]`（D1-05 白名单设计与源码 fail-closed 注释可证机制，空表事实未实测） |

---

## 5. 币种与 `approved_currency` 治理状态

| 项目 | 状态 | 标注 |
|---|---|---|
| 初始币种清单（生产/测试） | 空 | `[E2 · H]`（CCS-028；未查询数据库 `[E5 · U]`） |
| `approved_currency` 白名单 | 设计存在（D1-05）；C1 因空表 500；未初始化/未写入 | `[E2 · H]` + `[E3 · Z+C]` |
| 币种写入授权 | 未授权；初始化身份、管理 API 均未实施 | `[E4 · F]` + `[E5 · U]` |
| `CURRENCY_NOT_APPROVED` HTTP 422 契约 | 尚未完成独立 ADR/API 实施 | `[E5 · U]`（CCS-041） |
| 平台币种管理 API | 尚未实施 | `[E5 · U]`（CCS-040） |
| EXT-004 币种清单 | 未批准 | `[E5 · U]`（CCS-042） |
| 真实支付 | 未启用；B 路径 capability `DISABLED` / `live_enabled=false` | `[E2 · H]` + `[E3 · Z]` |

---

## 6. 当前工作区运行时状态（本任务实测）

| 项目 | 实际状态 | 标注 |
|---|---|---|
| PostgreSQL | 未连接、未启动、未查询 | `[E3 · C]` |
| API / Web / Worker | 未启动、未停止 | `[E3 · C]` |
| SQL / Migration | 未执行、未修改、未格式化 | `[E3 · C]` |
| `.env` | 未修改；无真实 `.env`，仅 `.env.example` | `[E3 · C]` |
| 币种 | 未初始化、未写入 | `[E3 · C]` |
| C1–F6 | 未恢复执行 | `[E3 · C]` |
| Git | 未初始化、未提交、未伪造 HEAD/分支/Tag | `[E3 · C]` |

---

## 7. 停止声明

本文件登记的数据库与运行时内容，除"文件存在性"与"当前工作区状态"外均为历史声明或对话补录，全部未重新验证。Migration 0013 执行状态冲突、`approved_currency` 空表根因、历史 PASS 均按原样保留，不裁决、不补写。本任务未执行任何数据库操作或服务启停，完成后停止，等待创始人审核。
