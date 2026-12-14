# Phase 20 实施报告

任务：`GCOS-PHASE20-CORE-PERSISTENCE-AND-BUYER-COMMERCE-CLOSURE-001`  
日期：2026-12-09  
工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 结论

`PHASE20_IMPLEMENTATION: PASS_WITH_GAPS`

本阶段把已有持久化基础设施转化为**可验证但未切流**的能力，并闭合了 B-01 / B-02 / B-03 / B-05 的源码入口。未执行 Migration 0043，未做在线 cutover，未接真实 Provider，未操作真实资金，未改冻结语义。

商业发布判定仍为：`COMMERCIAL_RELEASE: NOT_READY`。

## 2. 实施前门禁

- 工作区确认为唯一权威源。
- 工作区非 Git 仓库：`fatal: not a git repository`，因此以文件级哈希、冻结哈希和非破坏性备份作为变更基线。
- 冻结三哈希 3/3 未变，详见 `evidence/P20_FROZEN_HASHES.txt`。
- 实施前正式备份：`GCOS_BACKUP_20261208_232910`，40,740 文件 / 6,263,390,733 bytes / CRC PASS / 12/12 恢复样本 PASS / NON_DESTRUCTIVE。
- 收尾完整备份尝试因 I 盘仅剩 90MB 失败（`WinError 112`），未产生新备份；当前 `show-current` 仍为上述实施前备份。失败暂存目录约 2.6GB；后续清理被批量删除安全门禁阻挡（`SAFE_DELETE_BULK_CONFIRM_REQUIRED`），未删除，保留现状并如实披露。

## 3. 已实施工作包

### 3.1 核心持久化

- 新增 Migration 0043 Up/Down 文件：service_profile / service_order / service_order_event / merchant_entity_binding，RLS FORCE + tenant policy + 最小 GRANT + 两个窄 DEFINER reader。
- Fulfillment 新增 `FULFILLMENT_PERSISTENCE_MODE=memory|postgres`，默认 memory；新增 PG Repository，`FulfillmentModule` 按模式选择唯一权威仓储。
- MerchantEntityBinding 新增 `MERCHANT_ENTITY_BINDING_PERSISTENCE_MODE=memory|postgres`，默认 memory；新增 PG Adapter 与 `deleteBinding` 端口，`IdentityModule` 按模式选择。
- 未改 Ops / Outbox / AccountLifecycle 的默认运行模式；本阶段只完成适配器只读验证。

### 3.2 买家商业链路

- **B-01**：公开站 DTO 返回真实 `store_slug`，由 `website.store_id → store.slug` 服务端解析；W3 商品卡生成 `/checkout/{storeSlug}/{productId}`。公开 DTO 不返回 tenant_id / store_id。
- **B-02**：新增 `POST /buyer/orders/:orderNo/refund-requests`；浏览器只提交展示订单号，服务端经 active guest trust anchor 解析 internal orderId，再调用原退款语义。
- **B-03**：新增 `GET /buyer/orders/:orderNo/fulfillment`；订单页展示服务端权威履约视图，前端不再从订单状态推断。
- **B-05**：新增 `GET /buyer/carts/recover` 与 `POST /buyer/carts/recover/:cartId/claim`；候选由服务端锚点解析，客户端不传 buyerId，不静默合并。

## 4. 明确未改变

- PAY-SM、Refund DR-REF-001～004、Cart / Quote / FeeLine / Checkout / Order / Ledger 既有语义。
- 三项冻结文件与冻结业务函数签名、intent 白名单、退款语义。
- 默认内存模式；`postgres` 是显式 opt-in 的隔离能力，不是在线切流。
- 生产 DB、生产/真实 Provider、真实资金、真实身份资料、生产邮件、云部署、生产 MFA enforce。
- W3 唯一 renderer/kernel 与视觉设计系统。

## 5. 工程门禁摘要

- typecheck：apps/api PASS，apps/web PASS。
- lint：apps/api PASS，apps/web PASS。
- format：全量 Prettier check PASS。
- 测试：apps/api 970 passed / 171 skipped / 0 failed；apps/web 264 passed / 0 failed。
- 定向测试：Phase20 API 33/33、Web 18/18、Ops/Outbox/Lifecycle 62/62。
- baseline 21/21 PASS；Migration ledger 54/54 PASS。
- build：packages + API + Web PASS。

完整证据见 `evidence/P20_FINAL_GATES.log`，文件哈希见 `evidence/P20_FILE_HASHES.sha256`。
