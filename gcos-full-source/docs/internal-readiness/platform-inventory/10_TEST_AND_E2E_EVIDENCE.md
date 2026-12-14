# 10_TEST_AND_E2E_EVIDENCE.md

- 任务：GCOS-PLATFORM-INTEGRATION-AND-CAPABILITY-CLOSURE-001
- 基线 HEAD：1d5b58cda4935b05a58b68177f8ff899f2429ff7
- 测试时间：2026-12-15 05:42–05:45
- 原则：SKIP 不冒充 PASS，Mock/InMemory/INTERNAL_SIMULATION 不计真实能力

---

## 1. 本轮最终测试结果

| 测试 | 结果 | 退出码 | 日志 | SHA-256 |
|---|---|---:|---|---|
| API 全量 | **1252 passed / 203 skipped（174 files passed / 19 skipped，共 193 files / 1455 tests）** | 0 | `API_FULL_REGRESSION.log` | 7d9ce444…def9f246b |
| Web 全量 | **142 passed（13 files）** | 0 | `WEB_FULL_REGRESSION.log` | df8c976c…9f7df507f |
| API typecheck | 0 error（空输出） | 0 | `API_TSC.log` | e3b0c442…（空文件=0输出） |
| API eslint | 0 error（空输出） | 0 | `API_LINT.log` | e3b0c442… |
| Web typecheck | 0 error（空输出） | 0 | `WEB_TSC.log` | e3b0c442… |
| Web eslint | 0 error（空输出） | 0 | `WEB_LINT.log` | e3b0c442… |
| 生产构建 `npm run build` | BUILD_EXIT=0 | 0 | `PRODUCTION_BUILD_FINAL.log` | 5dc82887…70b203d1b |

**对比基线**：API 1247→1252（+5 = FeeSnapshot mode 5 单测）；Web 135→142（+7 = static-seo 单测）。无回归。

---

## 2. 继承的关键测试证据（本轮未重跑，引用已落盘日志）

| 测试 | 结果 | 日志 | SHA-287 |
|---|---|---|---|
| HTTP 集成（真实 NestJS） | **21/21 PASS** | `../unified-internal-closure-implementation/evidence/HTTP_AUDIT_TEST_FINAL.log` | 3d300a38…7b264c |
| PG16 隔离集成（凭据开闸） | **8/8 PASS，零残留** | `.../PG16_INTEGRATION_RUN_VERBOSE.log` | f9088e3a…ea0a0ea1c |
| PG16 测试前/后基线 | 逐字节一致（零残留） | `.../PG16_PRE_TEST_BASELINE.txt` / `PG16_POST_TEST_BASELINE.txt` | 7f099698… |
| 七项状态复核 | KEEP 0/7，全降级 | `F_QA_AUDIT/01_SEVEN_ITEMS_RECLASSIFICATION_AUDIT.md` | 112d8670… |
| 审计整改报告 | 9 端点 fail-closed + 4 真实 HTTP 缺陷修复 | `../unified-internal-closure-implementation/05_AUDIT_REMEDIATION_REPORT.md` | — |

---

## 3. 本轮新增测试明细

### 3.1 FeeSnapshot mode（backend-lead）
- `fee-snapshot-persistence-mode.test.ts`：5 项 —— 默认 memory / 显式 memory / 显式 postgres（大小写空白）/ 非法值抛错 / 空白值抛错。**5/5 PASS**
- `fee-snapshot-persistence.test.ts`：3 项 PG16 集成，双门控 `FEE_SNAPSHOT_PERSISTENCE_MODE=postgres` + `FEE_SNAPSHOT_PG_RUNTIME=1`，默认 **3 skipped**。`SKIP_REASON` 明示：未 opt-in 且无隔离 PG16 授权/0052 表未注册。**SKIP 不算 PASS**，未强跑失败。
- 现有 fee 测试：fee-policy 14 / fee-snapshot.adapter 6 / buyer-refund contract 3，全绿。

### 3.2 W3 SEO（w3-lead）
- `static-seo.test.ts`：7 项 —— GET handler、占位域名、XML 结构、禁止虚构 URL 断言等。**7/7 PASS**

---

## 4. 测试层次覆盖（QA 盘点 I_TEST_PRD.md）

| 层 | 文件/测试数 | 结果 |
|---|---|---|
| Unit/Other | 99 / 805 | 含在 API 1252 |
| Security | 24 / 132 | 含在 API 1252 |
| Repository/DB | 22 / 202 | 含在 API 1252 |
| Domain | 15 / 110 | 含在 API 1252 |
| Integration/E2E | 8 / 55 | 13 pass / 42 skip（环境相关） |
| Contract/Config | 8 / 30 | 含在 API 1252 |
| Regression | 7 / 50 | 含在 API 1252 |
| RBAC | 5 / 34 | 含在 API 1252 |
| Tenant Isolation | 2 / 8 | 含在 API 1252 |
| Controller HTTP | 1 / 21 | 21/21 PASS（独立日志） |

**SKIP 原因类别**：PG/schema fixture 未开闸、MinIO/ClamAV/BullMQ、MFA 未授权、诊断性夹具、部分用例子集 —— 均有原因，不计 PASS。

---

## 5. 8 条端到端业务流程覆盖度（任务书 13.3）

| 流程 | 覆盖度 | 说明 |
|---|---|---|
| A 商户注册→KYB→审核→店铺 | 部分 | 环节有各自测试，未串成 E2E |
| B 商品→发布→浏览→Checkout→Mock支付→订单 | **基本覆盖** | buyer 流程有集成测试 |
| C 订单→权益→访问→履约 | 部分 | fact.to 出口有单测，跨链未 E2E |
| D 退款申请→审核→状态→审计 | 部分 | 各环节有测试，未串链 |
| E 订阅→用量→额度→超额 | 内部领域/Repository | 无产品级 E2E |
| F W3模板→编辑→保存→Release→发布→访问 | 部分 | phase27/28/29 有专项测试，未全链 E2E |
| G Traffic 授权→素材→发布→回执→UTM | **未覆盖** | BLOCKED_EXTERNAL（无真实平台） |
| H Social 授权→内容→发布/互动→事件 | **未覆盖** | BLOCKED_EXTERNAL + BLOCKED_AUTH |

**结论**：A-F 多数可内部补齐（后续轮次，本轮聚焦已授权契约/假数据/FeeSnapshot/SEO）；G/H 需外部平台与账号授权，保持 BLOCKED。

---

## 6. 生产编译配置实证（任务书 13.2）

- `npm run build`（nest build = tsc）BUILD_EXIT=0。
- dist 中 `usage.controller.js:73` 存在 `__metadata("design:paramtypes",[RecordUsageDto,Object])` → 生产 DTO 元数据正常。
- `main.ts:25-27` 严格 ValidationPipe。
- 测试态 vitest/esbuild 不发射 file-local DTO 元数据（`security-wiring.test.ts:90-92` 手工补元数据印证），属测试基础设施问题，非生产缺陷。

---

## 7. 证据保存位置

本轮：`docs/internal-readiness/platform-inventory/*.log`
继承：`docs/internal-readiness/unified-internal-closure-implementation/evidence/*`

所有日志含原始输出（非摘要），退出码单独记录于本报告表格。
