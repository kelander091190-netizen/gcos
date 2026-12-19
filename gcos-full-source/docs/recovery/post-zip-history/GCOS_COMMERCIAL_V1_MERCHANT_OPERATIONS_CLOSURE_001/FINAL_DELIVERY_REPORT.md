# GCOS-COMMERCIAL-V1-MERCHANT-OPERATIONS-CLOSURE-001 — 最终交付报告

任务性质：Commercial V1 第一阶段真实业务能力建设  
优先级：P0  
执行基线：MVP-05 Checkout / PAY-SM / PAY-EI / Financial Ledger / Digital Delivery / Refund R2 已验收  
本轮授权：允许源码实施、源码级测试与构建；不允许数据库连接、SQL、Migration、角色或权限变更；不允许真实 Provider、真实资金、生产部署。  
最终判定：**COMMERCIAL V1 PHASE 1 SOURCE CLOSURE: PASS**  
商业发布状态：**COMMERCIAL RELEASE STATUS: NOT READY**

---

## 1. 只读盘点结论

盘点按 `IMPLEMENTED / PARTIAL / UI_ONLY / MOCK_ONLY / MISSING / BLOCKED` 标记，不按文件名或页面存在判定完成。

| 领域 | 盘点前状态 | 本轮后状态 | 依据与剩余边界 |
|---|---|---|---|
| 商户资料与店铺 CRUD | IMPLEMENTED（后端） | IMPLEMENTED | SessionGuard + tenantId 来自 session；已补真实发布/暂停/恢复 API 与服务端校验 |
| 店铺公开发布 | PARTIAL | IMPLEMENTED | 服务端校验资料、店铺、至少一条 `status=available` 且 `scan_status=clean` 的数字商品；写 `gcos_financial_write_audit()`；返回 `/s/{slug}` |
| 商品管理与上架 | IMPLEMENTED（CRUD）/ PARTIAL（发布门禁） | IMPLEMENTED（源码） | `changeStatus(active)` 校验归属、金额、名称、数字商品、`digital_file_id` 与文件可附加性；本轮未连库重验 RLS |
| 购物车 / Quote / Checkout / 支付 / 订单履约 | IMPLEMENTED | IMPLEMENTED（复用） | 未复制或重写已验收交易核心；PAY-SM / PAY-EI 冻结语义未改 |
| 商户订单经营 | IMPLEMENTED | IMPLEMENTED（复用） | 复用 `OrderService.listMerchantOrders()` / `getMerchantOrder()` |
| 商户退款视图 | MISSING | PARTIAL | 新增 list/detail/request API；detail 显式校验 `record.tenantId === tenantId`；普通 mock 订单的 DB 层退款执行仍见第 7 节 |
| 商户交易记录 | MISSING | IMPLEMENTED（只读组合） | 订单快照 + Refund R2 + `gcos_financial_get_event()` 只读索引；不暴露钱包、余额、资金池或修改入口 |
| 商户 KYB / 审核决策 | MISSING | MISSING / BLOCKED | `tenant_status` 仅 active/suspended/closed；正式 approve/reject/needs-info 需 Migration 0026 |
| 平台登录与 RBAC | IMPLEMENTED | IMPLEMENTED | 独立 `gcos_platform_session`；DB DEFINER 解析权限；冻结 `platform.guard.ts` SHA 保持不变 |
| 平台商户暂停/恢复 | IMPLEMENTED | IMPLEMENTED | 新增 password step-up；原文不持久化、不日志化 |
| 平台退款审核 | BLOCKED（权限位缺失 + DB reader 角色缺失） | PARTIAL | 源码路径已打通；冻结 PlatformGuard 仍参与守卫，新增 CommercialPlatformGuard 映射现有权限位；专用权限位/reader 角色仍待 Migration 0026 |
| 平台账务查询 | MISSING | PARTIAL | 仅 `FINANCIAL_EVENT_INDEX`；`raw_journal_access = BLOCKED_UNAUTHORIZED_ROLE`，不直接 SELECT journal 表 |
| 平台风险提示 | MISSING | IMPLEMENTED | 由真实 suspended 商户、UNKNOWN 退款、NEEDS_REVIEW 账务、已支付但无交付权益订单派生 |
| Payout / Wallet / 结算 | BLOCKED | BLOCKED | 未创建、未启用、未接线；前端保留 locked 状态 |
| GCOS-Win11 原始参考包 | BLOCKED（工作区缺失） | BLOCKED | 仅有取证报告与迁移矩阵；UI 按现有 design tokens（`--brand:#8b6cff`、浅色商户工作区、深色平台侧栏）实施 |

---

## 2. 实际交付功能清单

### 2.1 商户经营闭环

1. **店铺生命周期**
   - `POST /store/:id/publish`
   - `POST /store/:id/pause`
   - `POST /store/:id/resume`
   - 服务端发布门禁：商户资料完整、店铺归属正确、至少一条已扫描且 clean 的数字商品。
   - 发布/暂停/恢复均写租户范围生命周期审计。

2. **商品上架门禁**
   - `product.changeStatus(..., 'active')` 升级为真实校验，不再接受无文件、未扫描或金额非法商品直接上架。

3. **退款经营入口**
   - `GET /merchant/refunds`
   - `POST /merchant/refunds`
   - `GET /merchant/refunds/:refundId`
   - 商户只能查看/申请本租户退款；无权审批、提交 Provider 或恢复 UNKNOWN。

4. **交易与账务记录**
   - `GET /merchant/transactions`
   - `GET /merchant/review-status`
   - 明确展示 KYB 审核未实现、运营暂停/恢复可用。

5. **前端页面**
   - `/dashboard/refunds`：退款申请、列表、状态统计。
   - `/dashboard/transactions`：订单/退款/账务事件只读索引。
   - `/dashboard/store`：发布、暂停公开、恢复公开与真实公开地址。
   - 商户侧栏解锁退款管理、交易记录；结算提现保持 locked。

### 2.2 平台运营闭环

1. **商户运营**
   - 商户暂停/恢复增加 `confirmPassword` 二次授权。
   - `PlatformService.verifyStepUp()` 使用现有 `verifyPassword()` 校验平台账号密码。

2. **退款运营**
   - 平台退款列表改为通过 `platform.merchants()` 枚举租户后，走租户范围 Refund DEFINER 路径，避免 `listForTenant('')` 触发 `42501`。
   - review / decision / submit / resolve UNKNOWN 均要求 password step-up。
   - `PlatformRefundController` 同时挂载冻结 `PlatformGuard` 与新增 `CommercialPlatformGuard`；路由权限位使用现有 DB 权限，兼容冻结守卫。

3. **账务与风险**
   - `GET /platform/orders/:orderNo/detail`
   - `GET /platform/ledger`
   - `GET /platform/risk`
   - 账务接口明确返回 `mode=FINANCIAL_EVENT_INDEX`、`raw_journal_access=BLOCKED_UNAUTHORIZED_ROLE`。
   - 风险接口从真实状态派生异常，不使用静态假数据。

4. **前端页面**
   - `/platform/refunds`、`/platform/ledger`、`/platform/risk`。
   - `/platform/merchants/[id]` 增加二次授权密码输入。
   - 平台侧栏新增退款审核、账务查询、风险提示。

---

## 3. API 清单

| 方法 | 路径 | 身份/权限 | 说明 |
|---|---|---|---|
| POST | `/store/:id/publish` | 商户 Session | 服务端校验后发布公开店铺并写审计 |
| POST | `/store/:id/pause` | 商户 Session | 暂停公开访问，不影响本地管理 |
| POST | `/store/:id/resume` | 商户 Session | 恢复公开访问并写审计 |
| GET | `/merchant/refunds` | 商户 Session | 本租户退款列表，可按 orderNo 过滤 |
| POST | `/merchant/refunds` | 商户 Session | 基于权威订单上下文发起退款申请 |
| GET | `/merchant/refunds/:refundId` | 商户 Session | 显式 tenant 归属校验后返回详情 |
| GET | `/merchant/transactions` | 商户 Session | 只读订单/退款/账务索引 |
| GET | `/merchant/review-status` | 商户 Session | 运营状态 + KYB 未实现披露 |
| GET | `/platform/orders/:orderNo/detail` | 平台 `platform:order:read` | 平台订单详情 |
| GET | `/platform/ledger` | 平台 `platform:ledger:read` → `platform:audit:read` | 财务事件索引；原始 journal BLOCKED |
| GET | `/platform/risk` | 平台 `platform:risk:read` → `platform:order:read` | 异常风险索引 |
| GET | `/platform/refunds` | 平台 `platform:refund:read` → `platform:order:read` | 租户枚举后的退款列表 |
| GET | `/platform/refunds/:refundId/result` | 同上 | 退款结果 |
| POST | `/platform/refunds/:refundId/review` | `platform:refund:decide` → `platform:audit:read` + step-up | 进入 UNDER_REVIEW |
| POST | `/platform/refunds/:refundId/decision` | 同上 + step-up | 批准/拒绝 |
| POST | `/platform/refunds/:refundId/submit` | 同上 + step-up | 提交 Mock 退款并确认 |
| POST | `/platform/refunds/:refundId/resolve-unknown` | 同上 + step-up | 基于可信 evidence 恢复 UNKNOWN |

---

## 4. 修改文件与 SHA256 清单

完整清单见：

- `COMMERCIAL_V1_SHA256.txt`（44 条，`sha256sum -c` 44/44 OK，见 `evidence/SHA256_VERIFY.log`）
- `evidence/COMMERCIAL_V1_FROZEN_BOUNDARY.log`

清单覆盖范围：本轮新增/修改的后端源码、前端源码、测试、最终报告、授权请求与证据文件。  
所有 SHA256 均以最终交付文件为准重新计算；清单自身不列入清单以避免循环哈希。

---

## 5. 测试结果

### 5.1 类型检查与构建

| 项目 | 命令结果 | 证据 |
|---|---|---|
| API typecheck | PASS | `evidence/TYPECHECK_API.log` |
| Web typecheck | PASS | `evidence/TYPECHECK_WEB.log` |
| API full test | PASS：51 files / 489 tests passed，12 files / 159 tests skipped | `evidence/API_FULL_TEST.log` |
| Web full test | PASS：12 files / 110 tests passed | `evidence/WEB_FULL_TEST.log` |
| API NestJS build | PASS | `evidence/API_BUILD.log` |
| Web Next.js build | PASS：29 静态页生成，所有路由编译通过 | `evidence/WEB_BUILD.log` |

> 159 个 API skipped tests 主要是需要真实 DB / Redis / HTTP 运行态的既有集成测试。本阶段未获得数据库连接或 Migration 授权，因此不把 skipped 计为 PASS。

### 5.2 商户租户隔离测试

证据：`evidence/API_FULL_TEST.log` 中 `commercial-v1.test.ts` 7/7 PASS。

- 跨租户退款详情：另一租户的 refundId 返回 404。
- 退款列表：`refunds.listForTenant()` 只接收 session 中的 tenantId。
- 退款申请：订单上下文必须 `context.tenantId === tenantId`，否则 404。
- 店铺发布：store 查询带 `id + tenant_id`；商品查询带 `tenant_id + store_id`。
- 交易记录：`withTenant()` 使用 session tenant，无客户端 tenant 参数入口。

本轮未重新执行数据库层 RLS 运行态测试；既有 PG16 验收基线保持不变。

### 5.3 平台 RBAC 与审计测试

- 权限别名映射 4/4 PASS：refund/ledger/risk 能力映射到冻结 DB 中已有 least-privilege 位。
- password step-up：正确密码通过，错误密码返回 401。
- 平台退款路由元数据包含冻结 `PlatformGuard` 与 `CommercialPlatformGuard`。
- 平台风险派生：suspended merchant、UNKNOWN refund、paid-but-no-entitlement order 均从真实输入派生。
- 店铺发布成功时调用 `gcos_financial_write_audit()`，并提交 `tenantId/actorId/action/targetTable/targetId/afterDigest/reasonCode/policyVersion`。
- 冻结 `apps/api/src/platform/platform.guard.ts` SHA 未改变。

### 5.4 冻结边界

`evidence/COMMERCIAL_V1_FROZEN_BOUNDARY.log`：

```text
checked=130 pass=130 intentional_changes=7 failures=0
```

保留不变：

- PAY-SM / PAY-EI 冻结语义。
- Migration 0001–0025。
- 权威 V2 Migration 控制 SQL 与 baseline extension。
- G0 决策档案、DR-REF-001～013、退款设计提案。
- 历史报告与早期证据。

7 项 intentional changes 均是 Commercial V1 明确源码改动，当前 SHA 已写入冻结边界日志和总 SHA 清单。

---

## 6. 未完成事项与阻断原因

| 项目 | 状态 | 阻断原因 |
|---|---|---|
| 商户 KYB / approve / reject / needs-info | BLOCKED | 现有 `tenant_status` 无审核状态；平台写函数只接受 active/suspended；需 Migration 0026 |
| 原始 Ledger journal 平台查询 | BLOCKED | 14 张 financial 表对 `gcos_app` 无表级 SELECT；需专用平台只读角色 + DEFINER 列表函数 + Migration 0026 |
| 平台退款专用权限位与 reader 角色 | BLOCKED | 0007 无 `platform:refund:*` / `platform:ledger:read` / `platform:risk:read`；专用 reader 需要新 DEFINER 入口与 GUC |
| 普通 mock 订单退款执行 | BLOCKED | `quoteId=null` / 无 journal 导致 `REFUND_ULID_INVALID`、`FINANCIAL_REVERSAL_JOURNAL_MISSING` |
| 真实 Provider / 真实资金 / Payout / Wallet | BLOCKED | 本任务明确禁止；商业发布仍 NOT READY |
| 生产云部署 | BLOCKED | 本任务明确禁止 |
| GCOS-Win11 原始参考包 | BLOCKED | 工作区中缺失原始 ZIP，仅有二手取证报告 |

---

## 7. 下一阶段建议

1. 仅批准 `MIGRATION_0026_AUTHORIZATION_REQUEST.md` 中列出的最小 SQL/权限变更；不得扩大到钱包、Payout、真实 Provider。
2. 在隔离 PG16 完成 Migration 0026 Up/Down、RLS、DEFINER、权限矩阵和平台跨租户 fail-closed 测试。
3. 重新运行本节中被 skipped 的 DB/Redis/HTTP 集成测试，并把结果纳入 Commercial V1 Phase 2 验收。
4. 对 mock 订单退款制定正式策略：允许 no-journal fail-closed 退款路径，或要求所有可退款订单必须先有结算 journal；二选一需创始人裁决。
5. 只有在上述阻断关闭、真实 Provider 合同/API/KYB/法律税务闭合后，才重新评估 `COMMERCIAL RELEASE STATUS`。

---

## 8. P0 备份状态

完整 P0 备份到 `<BACKUP_ROOT>` **BLOCKED**：`I:` 磁盘 158G 已用、仅剩 639M，备份在 `shutil.copy2()` 阶段报 `WinError 112 磁盘空间不足`，未产生正式 backup ID。未删除或 prune 任何历史备份。

已生成 E 盘交付快照作为保全：`GCOS_COMMERCIAL_V1_DELIVERY_SNAPSHOT_20261203_1914.zip`。该快照不是正式 `GCOS_BACKUP_*`。详见 `P0_BACKUP_STATUS.md`。

## 9. 最终判定

```text
COMMERCIAL V1 PHASE 1 SOURCE CLOSURE: PASS
API TYPECHECK: PASS
WEB TYPECHECK: PASS
API FULL TEST: 489 PASS / 159 SKIPPED / 0 FAIL
WEB FULL TEST: 110 PASS / 0 FAIL
API BUILD: PASS
WEB BUILD: PASS
FROZEN BOUNDARY: 130 PASS / 7 INTENTIONAL CHANGES / 0 FAIL
DELIVERY SHA256 MANIFEST: 44/44 OK
FULL P0 BACKUP TO <BACKUP_ROOT>: BLOCKED (DISK FULL)
E: DELIVERY SNAPSHOT: PASS (NOT A FORMAL GCOS_BACKUP_ID)
DATABASE / SQL / MIGRATION 0001-0026: NOT EXECUTED THIS PHASE
REAL PROVIDER / REAL FUNDS / PRODUCTION: NOT STARTED
COMMERCIAL RELEASE STATUS: NOT READY
```
