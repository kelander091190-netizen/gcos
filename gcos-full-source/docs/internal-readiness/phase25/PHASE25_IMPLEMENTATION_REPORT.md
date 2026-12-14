# GCOS Phase 25 商户核心经营闭环 — 实施总报告

任务：`GCOS-PHASE25-MERCHANT-COMMERCE-CORE-LOOP-001` · 2026-12-10/11
执行：WorkBuddy · 独立架构/验收：ChatGPT（本轮未收到其审阅结论）

## 1. 基线与备份

- 正式工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`（已确认存在，且为唯一修改对象）。
- 读取基线：Phase24 最终判定/缺口登记册、双后台源码对齐交付索引与映射报告、全量迁移隔离验证库报告。
- **真实修改前备份**：`I:/GCOS/GCOS_BACKUP_20261211_003438`（53,622 文件 / 9,010,214,922 bytes / CRC PASS / 恢复样本 12/12 PASS），生成于本轮开始前，未包含本轮改动。
- 本轮开始时另启动备份 `GCOS_BACKUP_20261211_012418`（`--code-change --no-prune`，保留历史备份）：55,292 文件 / 9,477,697,057 bytes / 22 ZIP / CRC PASS / 恢复样本 12/12 PASS；索引中保留 2 份备份（按本轮任务书“保留全部历史备份”，与既有 retention=1 偏好冲突，已如实披露）。该备份遍历跨越了代码修改时刻：抽查 `source_code` 桶含修复标记、`project_workspace` 桶不含，因此**不能作为严格的修改前快照**；严格修改前快照仍是 `003438`。已知缺失源 `C:\Users\Administrator\Downloads\GCOS-Win11一键启动包` 按既有规则如实记录。
- 冻结三哈希未变：`session.guard ae4ce7cd…`、`platform.guard 1f2cf6c2…`、`payment-state-machine b2eb4b06…`。未执行 0043/0044/0046，未修改 0014a。

## 2. 实际代码变更（共 5 个源码文件，其中 1 个功能修复）

| 文件 | 性质 |
| --- | --- |
| `apps/api/src/product/product.service.ts` | **功能修复 P25-FIX-01**：抽出统一 `assertPublishable()`；`create(status='active')` 与 `changeStatus('active')` 共用同一门禁（店铺归属、金额、名称/数字类型、扫描干净文件、ONB-004 分类准入） |
| `apps/api/src/product/product.service.test.ts` | 新增“create-as-active 不得绕过发布门禁”真实 PG 用例；原金额完整性用例改为草稿创建（断言仍为金额/币种/更新） |
| `apps/api/src/product/category-gate-wiring.test.ts` | 静态接线断言适配共享门禁：两个调用点均须在 INSERT/UPDATE 之前 |
| `apps/api/src/platform/owner-revoke-grant.static.test.ts` | 仅 Prettier 格式化（原仓库既有格式告警） |
| `apps/web/tsconfig.json` | 仅 Prettier 格式化（原仓库既有格式告警） |

未改支付/退款状态机、金额计算、SessionGuard/PlatformGuard、0014a 与任何 migration。产物目录 `apps/api/dist`、`apps/web/.next_phase25` 为构建结果。

## 3. 模块结果

### A 商户—经营主体—Store—Website（PARTIAL）
E2E 证明商户身份可经 `tenant → store → website` 真实关联找到自有资源：建店 201、建站 201、页面列表 200、发布 201；跨商户读取订单 404、改商品 404。
`merchant_entity_binding` 的 PG 路径依赖未执行 0043，仍为 `INTERNAL_SIMULATION`；不得升级为 VERIFIED。

### B W3 基础发布链路（PARTIAL）
草稿保存 200、发布 201、公开地址 `/w/{slug}` 200 且浏览器截图显示已发布文本；发布状态 API 200；公开渲染只读发布版本（继承 Phase24 测试 5/5）。
浏览器未逐项点击“预览/版本历史/回滚”全部按钮，故不判 COMPLETE。`_SINGLE_ENGINE` 未破坏，无第二套编辑器/页面模型。

### C 数字商品经营能力（PARTIAL）
商品创建 201（真实 PG）、编辑/上下架 200/200、公开列表与详情 200、下架后详情 404；封面/交付文件经 `assertAttachable` 校验 purpose/status/scan_status。
文件上传与 ClamAV 扫描在本环境无 MinIO/ClamAV，文件对象为**明确标注的隔离库 SQL 夹具**，不宣称上传扫描完成。修复了“创建时直接 active 绕过发布门禁”缺陷；发现新隔离库分类策略表为空会导致公开目录为空（需平台种子，非代码缺陷，已以夹具补齐用于验证）。

### D 买家浏览与购买（VERIFIED_COMPLETE，限隔离+Mock）
买家会话 200、下单 201、Mock 支付 201、订单查询 201、买家订单列表 200、公开详情 200。`paymentFactMode=MOCK_ONLY`，`is_mock_payment=true`；未声称真实收款。

### E 数字商品安全交付（PARTIAL）
支付后权益 1 条、授权下载 201、签名 URL 含 `X-Amz-Signature`/`X-Amz-Expires`；错误 token 403；未支付新订单下载 403；Mock 支付重放幂等 201 且订单状态不回退。
缺项：MinIO/ClamAV 真实环境；签名 URL 含内网 endpoint `127.0.0.1:9000` 与对象 key（短期签名非永久公开地址，但内网地址暴露需架构评审）；服务履约 `BLOCKED_MIGRATION_0043`；退款后权益撤销链未端到端验证。

### F 商户订单经营（VERIFIED_COMPLETE，限本轮范围）
订单列表/详情 API 200，浏览器桌面截图显示 2 笔真实虚构订单、金额、支付/订单/交付状态；筛选控件与导出按钮存在，未逐按钮点击验证全部行为。退款展示沿用冻结语义，未改状态机。

### G B-02 买家退款订单标识（PARTIAL）
前端/后端均使用公开订单号路径 `POST /buyer/orders/:orderNo/refund-requests`；合法订单返回 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING`（冻结证据规则，未放宽）；跨买家同路径 404；旧 PAY-008 内部 ID 路由保留兼容。
未完成的“有权威 binding/settlement evidence 的合法退款落库”仍属 Phase24 G-P24-01 阻断。

### H B-05 购物车与恢复（PARTIAL）
`POST /buyer/carts/prepare` 200，`GET /buyer/carts/recover` 200，新会话 recover 200；跨会话仅凭相同邮箱认领返回 404 `BUYER_CART_NOT_FOUND`——这是设计上的 fail-closed（禁止邮箱字符串自动合并），不是缺陷。
已验证服务端持久候选与显式认领路径；未验证“邮箱验证+显式 Claim 后的 LINKED_IDENTITY 认领”，该链依赖身份绑定，保留 BLOCKED/PARTIAL。

### I API 对齐与运行验证（PARTIAL）
本轮逐请求验证了核心闭环 30+ 端点（Method/Path/DTO/响应/认证/权限/租户/错误/DB行为），明细见 `PHASE25_API_CONTRACT_ALIGNMENT.md`；未重跑全部 203 前端端点，沿用双后台报告的 169 精确匹配/抽查结论。

## 4. 测试与门禁

```text
API 全量（隔离 PG16, RUN_DB_TESTS=1）：1121 passed / 0 failed / 107 skipped（1228）
  · 1 个测试文件 FAIL 为 cart.postgres.integration.test.ts 冻结库名断言
    （期望 gcos_mvp05_s2_test，实际 gcos_full_mig_verify_008），非断言失败
Web 全量：269 passed / 0 failed（47 文件）
新增/修复定向测试：10 passed（product.service 5 + category-gate-wiring 5）
typecheck / lint / format:check / verify:baseline(21/21) / verify-migration-ledger(54/54)：全部 exit 0
API build PASS；Web build PASS（.next_phase25，API_UPSTREAM=3102）
敏感扫描：12,577 文件 0 hit（排除 41 个扫描器脚本自身正则）
冻结三哈希：未变
```

原始日志在 `docs/internal-readiness/phase25/runtime/`。

## 5. 浏览器验收

真实 Edge headless 桌面 1440×900 与移动 390×844，15 张截图 + 33 条 API 请求/响应状态日志（最终运行 0 条 4xx）。
覆盖：登录、工作台、W3 编辑器、店铺设置、商品列表/详情、订单列表、公开店铺（显示真实商品 P25 数字商品 USD 19.99）、商品详情、结算页、W3 公开站、移动端公开店铺/商品/W3。明细见 `PHASE25_BROWSER_ACCEPTANCE.md`。

## 6. 新发现缺陷与阻断

| ID | 内容 | 状态 |
| --- | --- | --- |
| P25-DEF-01 | 商品创建可直接置 active，绕过分类/文件上架门禁 | **已修复** + 真实 PG 回归测试 |
| P25-DEF-02 | 全新隔离库 `product_category_policy` 无种子行 → 公开目录为空 | 环境/平台配置缺口；本轮用显式夹具验证，需平台补种子 |
| P25-DEF-03 | 授权下载签名 URL 含内网 MinIO endpoint/对象 key | 需架构评审（CDN/网关域名），本轮不改 |
| P25-DEF-04 | 退款 422 `REFUND_AUTHORITATIVE_EVIDENCE_MISSING` | 冻结语义，未放宽（继承 G-P24-01） |
| P25-DEF-05 | MinIO/ClamAV/BullMQ 真实环境缺失 | BLOCKED_EXTERNAL |
| P25-DEF-06 | 0043/0044/0046 未授权，服务履约/实体绑定 PG/订阅/事故 BLOCKED | BLOCKED_AUTH |
| P25-DEF-07 | 0014a `pg_depend` 方向写反（继承） | 仅建议，未改脚本 |
| P25-DEF-08 |  buyer 身份 LINKED_IDENTITY 认领未验证 | PARTIAL（继承 G-P24-02） |

环境操作（非产品代码）：隔离实例 `gcos_app` 口令调整为既有测试口令；隔离 Redis `FLUSHDB` 清除测试限流计数；夹具写入 `file_object`/`product_category_policy`/第二商户账号。均只发生在隔离测试实例，未接触生产。

## 7. 下一轮前置修正清单

1. 为 0043 取得单独授权并验证 `merchant_entity_binding`/`service_order` 两个 DEFINER reader，再升级模块 A/E。
2. 提供 MinIO/ClamAV/BullMQ 隔离镜像，补齐真实上传—扫描—下载闭环。
3. 建立平台分类策略种子/管理 API，避免新库公开目录为空。
4. 在冻结语义获批前提下补齐退款权威证据链（G-P24-01）。
5. 完成邮箱验证+显式 Claim 后的购物车身份认领 E2E。
6. 评审签名下载 URL 是否应通过 CDN/网关域名隐藏内网 endpoint。
7. 浏览器逐按钮验收 W3 预览/版本历史/回滚、订单筛选/导出。

## 8. 交付索引

`docs/internal-readiness/phase25/`
- `PHASE25_FINAL_READINESS_DECISION.md`（17 项总判定）
- `PHASE25_IMPLEMENTATION_REPORT.md`（本文）
- `PHASE25_CHANGED_FILES.md`
- `PHASE25_API_CONTRACT_ALIGNMENT.md`
- `PHASE25_DATABASE_RLS_REPORT.md`
- `PHASE25_BROWSER_ACCEPTANCE.md`
- `PHASE25_SECURITY_REGRESSION.md`
- `runtime/*.log`, `runtime/P25_E2E*.json`, `runtime/browser/*.png`
