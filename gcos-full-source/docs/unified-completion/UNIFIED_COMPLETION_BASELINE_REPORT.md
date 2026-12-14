# GCOS 统一完工源码基线报告

任务编号：`GCOS-UNIFIED-COMPLETION-SOURCE-BASELINE-001`

任务性质：只读全项目联合盘点。不是 Phase25，不代表商业发布授权，不修改业务源码、PRD、Migration、数据库、生产环境或外部 Provider 状态。

## 1. 结论

```text
UNIFIED_SOURCE_BASELINE: COMPLETE
AUDIT_MODE: READ_ONLY
PRD_ORIGINAL_STATUS_MODIFIED: NO
MIGRATION_EXECUTED: NO
PRODUCTION_OPERATION: NO
RUNTIME_E2E_RERUN: NO
COMMERCIAL_RELEASE: NOT_READY
NEXT_PHASE_IMPLEMENTATION: NOT_AUTHORIZED
```

## 2. 权威基线

| 基线 | SHA-256 |
| --- | --- |
| baseline/m0/01_PRD/GCOS_Core_Product_Production_PRD_v2.2.docx | 771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd |
| docs/prd-audit/matrix_136.json | 0a5257998e946a86a915699e7a4ed7c1c3f0ac0fbec9778de28ced2a51c4cd97 |
| docs/internal-readiness/phase20/P20_REQUIREMENT_TRACEABILITY_MATRIX.json | c1b1841ebc932cecf19c8aa873a5ff3b29a1a631a53175f2f41abc92b8fd651f |
| docs/internal-readiness/phase24/PHASE24_FINAL_READINESS_DECISION.md | 37210d5d95674b80f59f89b368e2e6474a9f743c2859e7ca189fe929ad86f601 |

冻结与 0043：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、PAY-SM `b2eb4b06…`、0043 `fec919d2…`，均与原基线一致。

## 3. 文件清单与哈希（本报告自身除外）

| # | 顶层文件 | 字节 | SHA-256 |
| ---: | --- | ---: | --- |
| 1 | AUTH_RBAC_RLS_AND_SECURITY_MATRIX.md | 14953 | 7988815f3d7cee25cc90db455a32e69c306118a71b6994c826a4a8b238a866e0 |
| 2 | BUSINESS_WORKFLOW_AND_STATE_MACHINE.md | 14451 | 008b6cce8ef8f5dde583aa86ebdd8054faa5f9e8761ac60db3c1025592fb9e1b |
| 3 | COMPLETE_BACKEND_API_INVENTORY.md | 39850 | 1174d1c0d4bd4588d67a8afcae9cf0462e2cebc73d5c3c9351517dd2beac1dd8 |
| 4 | COMPLETE_DATABASE_AND_PERSISTENCE_INVENTORY.md | 8170 | 9bd6ffb16a3052b0c23d7f66a2bfb18c6d7cf4739a38ec207a034fe6e07caf7e |
| 5 | COMPLETE_FRONTEND_ROUTE_AND_PAGE_INVENTORY.md | 91731 | e304cd902f564977e1348a0f3e228e0a2c199e64447390aa351292765d261ed0 |
| 6 | COMPLETE_TEST_AND_EVIDENCE_INVENTORY.md | 1962 | b174edefe7ec5051e892850df3c084a6e93df7c7f47daf28dbc611fa4c953f5b |
| 7 | EXTERNAL_AND_AUTHORIZATION_BLOCKERS.md | 6550 | 6e23f402faac8e5c7a02444ae1fc375c9182f374c9de154bee26573cfd50d00e |
| 8 | PRD_REMAINING_MATRIX.csv | 119276 | b54b8a59075c671f3aca0041c7d94fca4e2a96518c5cc65bfe5d2ceef8060ce1 |
| 9 | UNIFIED_IMPLEMENTATION_DEPENDENCY_MAP.md | 3825 | bbf41214687bc2520ecc03d0aec3d7ed8452b6459eccf3e66987159a2d3d603b |
| 10 | W1_W2_W3_COMPLETE_SPEC.md | 4621 | 53d0f4fbc9071f11c730b80bfe72033d2fc871d177068de0148eca95e9c17024 |
| 11 | WEB_AI_UI_INTEGRATION_CONTRACT.md | 5695 | c43982a2950f77c0cf6de3cd4c39e3ab22c93759755ef89cc01eb38819a081e7 |

顶层哈希覆盖：11 份；总字节 311084。机器契约另见 `contracts/evidence_manifest.sha256`，覆盖 12 份证据文件。

## 4. 联合统计

```text
TOP_LEVEL_DELIVERY_FILES: 12
PRD_REQUIREMENTS: 136
DONE: 51
PARTIAL: 53
NOT_IMPLEMENTED: 15
BLOCKED_EXTERNAL: 8
BLOCKED_AUTH: 9
API_OPERATIONS: 276
OPENAPI_PATHS: 247
CONTROLLER_FILES: 43
DATABASE_TABLES_DEDUPED: 126
FRONTEND_PAGE_TSX: 77
PAGE_API_MAPPINGS: 201
ERROR_CODES: 90
TS_INTERFACES: 85
W3_BLOCK_TYPES: 54
```

## 5. 主要缺口

| 缺口 | 当前状态 | 解除条件 |
| --- | --- | --- |
| 数字服务履约 | BLOCKED_MIGRATION_0043 | 单独授权并执行 0028→0042→0043，验证 DEFINER reader 与 RLS |
| 退款权威证据链 | 422 REFUND_AUTHORITATIVE_EVIDENCE_MISSING | 为虚构订单提供权威 binding/settlement evidence，不得放宽冻结语义 |
| Buyer Master ID | 401 AUTH_UNAUTHENTICATED | 邮箱验证、显式 Claim、账户绑定审计；不得邮箱自动合并 |
| 默认 Repository | memory | 逐实体在线 cutover 授权与重启/负向证据 |
| Ops/Dispute/Risk/SLA | PARTIAL | 持久化 API、状态机、分页过滤负向 E2E |
| ClamAV | BLOCKED_EXTERNAL | 隔离 ClamAV/MinIO/Worker 与测试样本 |
| W3 D2 / W2 独立运行态 | UNVERIFIED | 浏览器全矩阵与独立流程重跑 |
| 真实 Provider / 资金 / 身份 / 邮件 / 生产部署 | 未授权 | 逐项创始人批准 + 合同/Sandbox/法律税务 |

## 6. 校验

- PRD DOCX、matrix_136.json、三冻结哈希、0043 文件哈希均只读重算且与基线一致。
- 当前源码重新扫描：77 `page.tsx`、43 Controller、276 operation、247 unique paths、54 block schema、1,911 DTO 字段行、90 错误码。
- `contracts/evidence_manifest.sha256` 12/12 校验一致。
- 本任务未重跑全量测试/E2E；Phase24 既有结果为 API 1009 passed/171 skipped、Web 269、Worker 22、Contracts 76、Shared 53、E2E 9 PASS/5 PARTIAL/2 BLOCKED。

## 7. 停止

本次只读基线完成。下一步统一总设计必须以此目录为唯一事实输入，不得自行提升 PRD 状态或扩大授权。
