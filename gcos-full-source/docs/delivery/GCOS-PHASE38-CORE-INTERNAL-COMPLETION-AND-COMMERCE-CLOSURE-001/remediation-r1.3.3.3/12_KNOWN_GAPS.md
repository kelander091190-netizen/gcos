# R1.3.3.3 — 已知缺口与未决事项

本轮内部身份安全目标已达成，但以下事项仍 BLOCKED / NOT_READY，需授权或外部处理。
不将内部实现缺陷归类为外部阻塞，也不将外部阻塞写成内部缺陷。

## 1. 生产就绪（PRODUCTION_READINESS = NOT_READY）

- 生产必须配置 `GCOS_TENANT_ASSERTION_SECRET`（32 字节）与
  `GCOS_BUYER_ASSERTION_SECRET`（32 字节 hex）；未配置时所有身份路径 fail closed。
  密钥轮换机制未验证。
- 权威迁移账本仅覆盖至 0042；0073/0074/0075/0076/0077 未登记（既有约定，未授权补登）。
- 未执行任何生产数据库迁移；所有验证仅在隔离 PG16。

## 2. 部署就绪（DEPLOYMENT_READINESS = CONDITIONAL）

- 隔离 PG16 与 NestJS 全绿，但真实 Provider（支付/KYC/KYB/Corridor/税务）、
  S3/ClamAV/BullMQ 真实运行态、邮件/短信真实送达尚未接入。
- 真实资金操作、真实身份认证不在授权范围。

## 3. 外部阻塞（8 项）

真实 KYC/KYB、Corridor、税务、法律合同、外部身份服务（ONB-003、PAY-006/009、
ADM-004、GEO-001/003/004/005）——需外部服务与凭证，非内部实现缺陷。

## 4. 授权阻塞（6 项）

STORE-003、CAT-006/007/008、PAY-013、GEO-002——需创始人裁决，不能自行提升状态。

## 5. 待裁决 / 验证（不在本轮授权）

- 逐 Worker 角色权限矩阵的运行时审计（本轮给出代码级矩阵 05，完整运行时授权待独立审计）。
- 完整浏览器 E2E 未跑（本轮为 API+PG16+NestJS 级验证）。
- 历史迁移严格逆序回滚不可解（需走 pg_dump），0076/0077 Down 仅限隔离测试。
- 生产灾备与服务连续性（OPS-005，NOT_IMPLEMENTED）。

## 6. 证据完整性历史说明

R1.3.3 / R1.3.3.1 的历史 manifest 对当前 HEAD 有少量 hash 差异，源因为后续轮次对同名文件
的合法修改（见 `07_EVIDENCE_INTEGRITY_AUDIT.md`），非证据造缺。R1.3.3.2 的 14 个日志因
`*.log` 被 gitignore 曾未进 Git，本轮已用 `git add -f` 补齐并提交。

## 7. Gate 汇总

| Gate | 结果 |
|---|---|
| TENANT_IDENTITY_GATE | PASS |
| BUYER_IDENTITY_GATE | PASS |
| PLATFORM_IDENTITY_GATE | PASS |
| WORKER_IDENTITY_GATE | PASS |
| GLOBAL_RLS_GATE | PASS |
| APPLICATION_COMPATIBILITY_GATE | PASS |
| COMMERCE_REGRESSION_GATE | PASS |
| EVIDENCE_INTEGRITY_GATE | PASS |
| R1_3_3_1_AUDIT_GATE | PASS |
| INTERNAL_SECURITY_GATE | PASS |
| PRODUCTION_READINESS | NOT_READY |
| DEPLOYMENT_READINESS | CONDITIONAL |

按任务书纪律：交付后立即停止，等待 ChatGPT 独立审计，不启动 Phase39 / R1.4。
