# 下一阶段专项任务执行顺序

- 任务编号：`GCOS-MVP05-S2-CREDGEN-PG-PREPARATION-CONSOLIDATION-001`
- 文件性质：EXECUTION ORDER / AUTHORIZATION SCOPE
- 结论：后续不再提交泛化 readiness 报告；按 A → B → C 三个可独立授权的专项任务推进。

---

## §1 三个可执行任务

### A. 隔离 Python 环境与 psycopg2 依赖准备

- 建议编号：`GCOS-MVP05-S2-CREDGEN-PSYCOPG2-ISOLATED-ENV-001`
- 方案：`PSYCOPG2_ISOLATED_ENVIRONMENT_PLAN.md`
- 授权内容：
  - 创建隔离 venv（`I:/.gcos_venvs/credgen_py312`，或同等短路径）；
  - 以 pinned `psycopg2-binary==2.9.13` 与 PyPI SHA-256 安装；
  - 执行导入/版本/libpq 静态验证；
  - 在隔离环境重跑离线 118 项测试；
  - 生成 A 任务证据与 SHA 清单。
- 明确禁止：
  - 不修改 WorkBuddy 内置 Python 3.13；
  - 不修改系统 Python 3.12；
  - 不连接 PostgreSQL；
  - 不读取凭证秘密；
  - 不执行 SQL/Docker/Migration。
- 完成判据：`A-TASK PASS`，依赖可复现、版本正确、零数据库连接。

### B. PostgreSQL 当前状态只读核验

- 建议编号：`GCOS-MVP05-S2-CREDGEN-PG-STATE-READONLY-VERIFY-001`
- 任务书：`POSTGRES_READONLY_VERIFICATION_TASKBOOK.md`
- 授权内容：
  - 使用受控只读管理身份建立连接；
  - 执行 V-01～V-10 只读查询；
  - 关闭 R-43、R-44、DB 身份、角色权限、四元组、SSL、4d/U-23、SEC-14 本地边界的 UNKNOWN；
  - 逐项保存 stdout/stderr/meta、查询 SHA 与秘密扫描结果。
- 明确禁止：
  - 不执行任何写 SQL；
  - 不改 `pg_hba`、角色、权限、口令、配置；
  - 不使用 `gcos_app` 登录；
  - 不启动/停止 Docker；
  - 不执行真实凭证发布或 T-08。
- 完成判据：`READONLY VERIFICATION PASS`，无 UNKNOWN 被写成 PASS。

### C. 真实独立进程 T-08 验证

- 建议编号：`GCOS-MVP05-S2-CREDGEN-T08-REAL-INDEPENDENT-AUTH-001`
- 方案：`T08_INDEPENDENT_AUTH_TASKBOOK.md`
- 授权内容：
  - 在受控测试环境完成发布前候选凭证认证；
  - 由 credgen 通过 `subprocess` 启动独立 T-08 进程；
  - 验证发布后正式认证、两次计数、进程边界、Fail-Closed 与秘密隔离；
  - 执行认证失败负向探针。
- 明确禁止：
  - 不得用 credgen 内部函数替代 T-08；
  - 不得输出或保存真实秘密；
  - 不得在生产凭证上执行，除非另有明确授权；
  - 不得自动重试或自动恢复；
  - 不得因认证失败删除已发布文件。
- 完成判据：`T08 REAL AUTH PASS`，两次认证真实、独立、恰好一次，SEC-14 零泄露。

---

## §2 依赖关系

```text
A ──► B ──► C
│           ▲
└───────────┘
```

- **B 依赖 A**：B 的 psycopg2 路径需要隔离环境；若用既有 psql 客户端执行部分查询，也必须记录为“替代路径”，不能宣称 A 已关闭。
- **C 依赖 A + B**：C 需要 psycopg2 可用，且 R-43/R-44/四元组/拓扑必须先通过只读核验。
- **C 不依赖再次批准 D-23/D-24**：两项已登记 `FOUNDER APPROVED`，不得重复要求创始人签署。
- **A 不依赖任何环境核验**：它是纯本地隔离依赖准备。

---

## §3 最快执行顺序

### 第 1 步：立即授权 A

这是**下一项最小执行授权**。只授权隔离 venv 与 pinned psycopg2 安装/验证，不授予数据库访问。

### 第 2 步：A PASS 后授权 B

A 的证据齐备后，授权 B 做只读连接与系统目录核验。B 的目标是把所有运行态 UNKNOWN 变成 PASS 或明确 FAIL；不得把 UNKNOWN 写成 PASS。

### 第 3 步：B PASS 后授权 C

B 确认 R-43/R-44/四元组/直连拓扑/SSL 后，才授权 C 做真实独立进程认证。C 使用受控测试凭证，不自动进入生产凭证轮换。

---

## §4 可并行项

| 可并行项 | 条件 | 说明 |
|---|---|---|
| A 的依赖准备 与 B 证据目录模板/查询文本 SHA 预生成 | 不需要数据库连接 | 可并行；B 的实际 SQL 执行仍需等 A PASS |
| A 的依赖验证 与 B 的 SEC-14 本地静态扫描（V-10） | 不需要数据库连接 | 可并行；两者都只做本地检查 |
| B 的配置元数据只读盘点 与 A | 不读取秘密、不连接数据库 | 可并行；只收集 host/port/db/user/sslmode 非敏感字段 |
| C 的负向脚本评审 与 A/B | 不执行真实认证 | 可并行；只评审方案与断言，不运行 C |

不得并行的项：

- B 的实际数据库连接与 C 的真实认证；
- 任何真实认证与生产凭证发布；
- A 的安装与系统 Python 修改（后者禁止）。

---

## §5 距离真实 PostgreSQL 验证还差什么

当前不能进入真实 PostgreSQL 验证。剩余条件按最小集合列出：

1. **A PASS**：隔离 Python 3.12.10 + psycopg2 2.9.13 可复现、可回滚、零数据库连接。
2. **B PASS**：当前实例、库、角色、权限、R-43、R-44、四元组、SSL、直连拓扑、SEC-14 本地边界均有实测证据。
3. **C PASS**：发布前预检与发布后 T-08 是两次真实、独立、恰好一次的认证；失败探针全部 Fail-Closed；秘密扫描零命中。
4. **受控测试凭证**：C 只能使用受控测试角色/凭证；生产凭证轮换需另案授权。
5. **最终收尾**：A/B/C 完成后分别执行 SHA 清单、独立复核（如需）和永久备份。

完成以上五项后，才可以把整体状态从 `BLOCKED` 改为“可申请真实 PostgreSQL 验证授权”；本文件本身不授予 A/B/C 的执行权。

---

## §6 停止声明

本轮已完成决策登记、依赖方案、只读核验任务书、T-08 方案、收敛矩阵和执行顺序。未连接数据库，未执行 SQL，未安装依赖，未启动 Docker，未修改源码或冻结决策，未发布或认证真实凭证。

下一步应只批准 A。
