# GCOS 统一实施摘要 — UNIFIED-FULL-COMPLETION-AND-IMPLEMENTATION-VERIFICATION-001

- 执行日期：2026-12-18（Asia/Shanghai）
- 基线 HEAD：`e1fafa5eae8e54f22cdca98e12771d4d0f7dcf97`（本地与远端 delivery 一致，clean，无更新提交）
- 分支：`delivery/full-source-20261214`（未改 main、未推送、未强推、未建/并 PR）
- 工作区：`<AUTHORITY_WORKSPACE>`（权威，未重建/复制）
- 备份：`<BACKUP_ROOT>\CURRENT`（单份滚动、no-prune）

## 本轮定位

按任务书"先验证已有实现、只补真实缺口、不重复盘点、不重写已正确系统"的原则执行。上一轮权威核验 `GAP_TRIAGE_002.md` 已确认：143 项矩阵中 DONE 55 / PARTIAL 64 / IMPLEMENTED_UNVERIFIED 5 / NOT_IMPLEMENTED 2 / BLOCKED_EXTERNAL 8 / BLOCKED_AUTH 9；64 项 PARTIAL 中绝大多数真实阻塞是授权/决策/外部依赖边界，不是代码缺失。

本轮聚焦**边界最清晰、可真实验收的上一轮独立审计遗留安全问题**（任务书第五章），把这些做实、做透、做验收，而不是虚标矩阵。

## 已实质完成并真实验收

### 审计 5.1 — Step-up 完整操作目标绑定
- 原状：Step-up ticket 只绑定 request body 哈希，未绑定 HTTP method / route / handler / path / query / 目标资源；同一 operation 下不同 handler 可共用 ticket。
- 改动：
  - 新增 `StepUpTarget` 与 `canonicalStepUpTarget()`（操作者/租户之外，绑定 operation + handler + method + route + path + query + resourceId）。
  - ticket 增加 `boundTargetHash`；challenge 可选 `target` + `requireTarget`；consume 强制校验完整目标（不同 handler / method / route / path / query / resource 均 fail-closed）。
  - 新增 `parseStepUpTarget()` fail-closed 解析与 `serverStepUpTarget()` 由 ExecutionContext 构造服务端权威目标。
  - interceptor consume 使用服务端权威 target；两个 challenge controller 支持声明 target。
  - 新增错误码 `MFA_STEP_UP_TARGET_REQUIRED` / `MFA_STEP_UP_TARGET_MISMATCH`。
- 向后兼容：未声明 target 的旧前端调用保持原 body-only 行为；声明 target 才启用完整绑定。
- 新增 9 个绑定测试（同 operation 不同 handler、path/query/method/route/resource 替换、缺 target、operation 不一致、规范化 key 顺序）。
- 验收：typecheck 0、lint 0、build 0、全量测试 1886 passed EXIT 0。

### 审计 5.2 — 账户关闭检查与状态转换竞态
- 原状：`verifyClosure()` 的义务检查与 `closeUnretained()` 的 CLOSED 状态写入分属不同事务；verify 通过后新增义务仍可被关闭。
- 改动：
  - 抽取 `assertClosurePrerequisitesOnClient(client, ...)`，可在既有事务内执行全部义务检查（订单/退款/争议/履约/结算/法律保留）。
  - `applyTransition()` 增加可选同事务 `preCommit` 守卫，在状态写入前执行。
  - `closeUnretained()` 传入 `preCommit`，在写入 CLOSED 的同一事务内重新检查全部义务；新义务出现即回滚。
  - 保持 fail-closed：scope 不完整在任何 DB 连接前拒绝。
- 新增 2 个测试（源码结构断言 + 竞态行为：GRACE 态下义务出现则 ABORT 且无 CLOSED 写入）。
- 验收：identity 测试 16/16、全量测试 1886 passed EXIT 0。

### 审计 5.3 — 验收脚本退出码传播
- 缺陷：`account_closure_003_seller_http_verify.sh` 末尾用 `echo | tee`，因 `exec > >(tee ...)` 使退出码恒为 0，FAIL>0 时仍返回成功。
- 改动：结尾显式按 PASS/FAIL 计数退出（FAIL>0 → 1；PASS<=0 → 2；否则 0）；SKIP 不计 PASS。
- 验收：bash -n 语法 OK；退出码逻辑三态验证（0/1/2）。

### 审计 5.4 — 已提交敏感证据
- 发现：209 个已提交证据文件含隔离环境一次性 session token / 明文测试密码 / 本地路径（均绑定 127.0.0.1 隔离环境，外部不可达）。
- 处置：按约束不改写远端历史、不强推；不删除隔离环境活跃 session（会自然过期，且不影响本地预览）。结论与风险边界如实记录于 03/04 文档，供独立审计与后续脱敏规范处理。

## 未在本轮虚标完成（如实保留）

- 5 项 IMPLEMENTED_UNVERIFIED（TEN-005/STORE-002/ORD-004/PAY-007/ADM-007）：代码齐备，仍缺归档的隔离 PG16 + HTTP 运行证据；不把"有代码"直接改 DONE。
- 2 项 NOT_IMPLEMENTED：FIN-005（导出/期间锁定运行证据）、OPS-005（独立灾备演练）——后者需生产基础设施授权。
- 56 项内部标记 PARTIAL：按 GAP_TRIAGE_002 真实结论，多为授权/决策/外部依赖阻塞，保持原状态，不为完成率虚标。
- 冻结项（0067/0068、Migration 0028/0042/0043、STORE-003/CAT-006~008/PAY-013/CMS-001~003/GEO-002）与 MFA enforce Shadow、Ledger 阶段 B：边界不变。

## 状态
- 内部功能完成度：本轮关闭 3 项审计遗留 + 1 项已识别并记录。
- `COMMERCIAL_RELEASE=NOT_READY`（不变）。
- 仍等待 ChatGPT 独立审计；不宣布商业发布 READY；未执行生产迁移/真实资金/真实 Provider。
