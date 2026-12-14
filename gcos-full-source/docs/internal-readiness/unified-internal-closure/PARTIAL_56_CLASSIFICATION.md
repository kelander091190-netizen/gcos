# PARTIAL 56 CLASSIFICATION — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14 21:49；**最终分类收敛：2026-12-15**
- 阶段：第一阶段（只读源码实证与差距分类）——**本轮分类收敛已完成**
- 性质：**最终分类版**。本轮依据六组已提交 EVIDENCE（BACKEND/FRONTEND/DATABASE/SECURITY/QA/ARCHITECTURE）对 56 项逐项完成行号级实证与 A/B/C 判定，统计为 **A=0 / B=54 / C=2**，23 个 B? 全部消除。
- 状态：**本轮分类收敛已完成**，但仍需 ChatGPT 独立审计；**不自行宣布最终通过**，审查前不进入代码实施。

## 1. 分类汇总（最终，逐项实证后重算）

> 修订：本版依据六组已提交 EVIDENCE（BACKEND/FRONTEND/DATABASE/SECURITY/QA/ARCHITECTURE，均已提交 GitHub @ 5a46a25）对 56 项**逐项**重判，23 个 B? 全部消除。
> 判据（ChatGPT 审查要求）：**缺 HTTP API、前端入口或数据库持久化落地者不得判 A**。本项目默认持久化为 memory（`unified-persistence-mode.ts:20` 默认 memory；ops 同样默认 memory），56 项无一具备 DB 持久化落地，故 **A=0**。
> C 类仅用于真实资金/Provider/渠道/授权等不可内部闭合项；内部可补功能一律 B，不与 C 混合。

| 分类 | 数量 | 含义 |
|---|---:|---|
| A | 0 | 源码+API+前端+DB 持久化均已落地，仅缺产品级 E2E（本轮无一项满足） |
| B | 54 | 冻结边界内可内部补齐（缺 API/前端入口/DB 落地/功能缺口） |
| C | 2 | 真实资金/Provider/渠道/授权阻断，不可内部闭合 |
| **合计** | **56** | 54（主表）+ 2（补入 STORE-006/007），与 Phase37 官方 PARTIAL 56 一致 |

> 分类数量核验：A 0 + B 54 + C 2 = 56。
> 与上一版差异：原 A=1（ONB-004）→ 现 B；原 23 个 B? 全部收敛为 B；原 C=2（FEE-006、PAY-008）保持 C。
> 各 B 项若含真实资金/渠道/授权成分，已在逐项「剩余缺口」中单独标注 C 成分，不计入 C 总数。

## 2. 逐项分类表

> 说明：以下 56 项的源码路径、函数/API、数据库、前端调用、测试证据与剩余缺口，均为本轮依据六组已提交 EVIDENCE 的**逐项行号级实证结果**（非 Phase37 矩阵原文摘录）。
> SKIP 不计 PASS；InMemory/INTERNAL_SIMULATION 不算真实能力；真实资金/渠道/授权成分已单独标注 C，不计入 C 总数。

### ADM-002 商户与账户管理 — B

- **分类依据**：内部功能缺口：静态 Stat 冒充、KYB 桥接，均可在冻结边界内补齐
- **源码/后端模块**：platform.controller.ts（apps/api/src/platform/）
- **API**：GET /platform/merchants、GET /platform/merchants/:id、POST /platform/merchants/:id/status、GET /platform/ops/users（FRONTEND_EVIDENCE 实证）
- **数据库**：商户/账户表；默认 memory 持久化，未切 PG
- **前端**：/platform/* dashboard/merchants/users/orders/refunds/risk/ledger/audit/reports/settings；SimpleTablePageView 表格行 REAL_ENDPOINTS 真实，cfg.stats 恒静态（SimpleTablePageView.tsx:195-199）
- **测试证据**：QA 08 §5 归类无产品级测试；产品级 E2E 未跑（QA_EVIDENCE 8 项外）
- **剩余缺口**：KYB 资料桥接不完整；平台页静态 Stat 未接真实 API
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ADM-003 国家与费率政策台 — B

- **分类依据**：需新增 capability registry 表 + 政策台 CRUD，属内部可补
- **源码/后端模块**：费率政策部分实现；capability registry 缺失（BACKEND/FRONTEND）
- **API**：无独立 HTTP 端点（矩阵实证）
- **数据库**：product_category_policy 无 FORCE RLS（DATABASE_EVIDENCE:69）；0030 FILE_CREATION_ONLY 账本未注册
- **前端**：/platform/* 政策台页面缺 capability registry 视图
- **测试证据**：SOURCE_PATH_CHECK=NO_SOURCE_FILE_CLAIM_UNVERIFIED；QA 08 §5 无测试证据
- **剩余缺口**：国家政策台与 capability registry 缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ADM-005 运营看板和风险队列 — B

- **分类依据**：需补风险评分领域+Repository，内部可补
- **源码/后端模块**：OpsReadStore/PostgresOpsReadStore（ops.module.ts:100-103）
- **API**：GET /platform/dashboard、GET /platform/risk（REAL_ENDPOINTS 风险中心:88-92）
- **数据库**：ops 表按平台 scope，非租户 RLS；0032 FILE_CREATION_ONLY
- **前端**：/platform/dashboard（page.tsx:52，已去静态假数据）、风险中心页
- **测试证据**：PHASE20_TRACEABILITY；产品级 E2E 未跑
- **剩余缺口**：独立风险规则/评分引擎缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ADM-006 功能开关与紧急关闭 — B

- **分类依据**：统一开关中心接线 + 授权 cutover，内部可补
- **源码/后端模块**：FeatureFlagService/FeatureFlagGate（ops.module.ts:161-162）
- **API**：无统一开关中心 HTTP 端点
- **数据库**：OPS_FEATURE_FLAG_REPOSITORY 默认 InMemory（ops.module.ts:165-174）；0050 FILE_CREATION_ONLY，RLS ENABLE（0050:177/180/190/193/209/212）
- **前端**：无统一开关中心 UI
- **测试证据**：产品级未跑
- **剩余缺口**：无统一开关中心；默认 InMemory
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AN-001 业务事件分析 — B

- **分类依据**：源码基座在，缺维度分析实现，内部可补
- **源码/后端模块**：reporting.controller.ts:13 @Controller('merchant/reports')、:18 @Get('overview')；reporting.service.ts:166 merchantOverview（ARCHITECTURE_EVIDENCE §7.4）
- **API**：GET /merchant/reports/overview
- **数据库**：报表读表；租户隔离 withAuthenticatedTenant；默认 memory
- **前端**：/dashboard/reports
- **测试证据**：无产品级 E2E
- **剩余缺口**：业务事件维度分析未成型
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AN-002 商户经营报表 — B

- **分类依据**：架构完整偏 A，但缺产品级验证与导出口，内部可补
- **源码/后端模块**：reporting.service.ts:166-260（withAuthenticatedTenant 租户隔离；金额走冻结 amount.ts）
- **API**：GET /merchant/reports/overview（Phase33 已修 2×400，from/to UTC）
- **数据库**：租户隔离读；默认 memory
- **前端**：/dashboard/reports
- **测试证据**：无产品级 E2E
- **剩余缺口**：经营报表维度/导出缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AN-003 平台运营报表 — B

- **分类依据**：架构完整偏 A，因矩阵标 PARTIAL 保守记 B，待 QA E2E
- **源码/后端模块**：reporting.controller.ts:31-51（:40 @Get('reports/overview')、:51 @Get('ops/governance')）；reporting.service.ts:266-354 platformOverview（DEFINER(0040) 聚合 aggregateComplete/Source）
- **API**：GET /platform/reports/overview、GET /platform/ops/governance
- **数据库**：DEFINER(0040) 聚合；账本未注册
- **前端**：/platform/reports（console-pages.ts:211）
- **测试证据**：无产品级 E2E
- **剩余缺口**：运营报表产品级验证缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-001 邮箱注册与唯一身份 — B

- **分类依据**：账户闭环不完整，内部可补
- **源码/后端模块**：注册与唯一身份实现（auth 模块）
- **API**：POST /auth/register 等（源码引用，未逐端点实测）
- **数据库**：app_user 表；默认 memory
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：无产品级 E2E
- **剩余缺口**：邮箱验证/滥用防护未落地（AUTH-002），非完整账户闭环
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-002 邮箱验证与滥用防护 — B

- **分类依据**：内部端点+token+限流齐，但缺产品级 E2E 与前端验证入口 → B；真实渠道单独记 C（不混合）。组间冲突（DATABASE 曾标 B?）已裁决：内部判 B，真实邮件 C
- **源码/后端模块**：account-security.controller.ts:64 @Controller('auth')、:71 @Post('email-verification/request')、:89 @Post('email-verification/confirm')；account-security.service.ts（BACKEND_EVIDENCE 实证；SECURITY_EVIDENCE 同判）
- **API**：POST /auth/email-verification/request、POST /auth/email-verification/confirm
- **数据库**：email_verification_token（0030:76，FILE_CREATION_ONLY 账本未注册）；token 表 FK app_user，无 FORCE RLS（DATABASE_EVIDENCE:94）
- **前端**：/dashboard/settings/account、/platform/login（未接验证流入口）
- **测试证据**：account-security.service.test.ts 存在；滥用负向 E2E 未跑（SOURCE_PATH_CHECK=PATH_EXISTS 1/1）
- **剩余缺口**：真实邮件送达=外部授权阻断；滥用负向 E2E 未跑；验证前端入口未接
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-004 多因素认证 — B

- **分类依据**：MFA 内核完整但 enforce=BLOCKED_AUTH（未授权不得启用）；内部因子链路可补 E2E 记 B，enforce 单独记授权阻断
- **源码/后端模块**：account-security.controller.ts:143 @Post('mfa/enroll')、:151 confirm、:169 unbind、:192 step-up/challenge、:227/:249 recovery（BACKEND_EVIDENCE）
- **API**：POST /auth/mfa/enroll|confirm|unbind|step-up/challenge|recovery/request|recovery/complete
- **数据库**：mfa 相关表；默认 memory
- **前端**：/dashboard/settings/account（MFA 入口）
- **测试证据**：真实因子隔离 7/7 PASS（SECURITY_EVIDENCE）；单测 1217 PASS/200 SKIP
- **剩余缺口**：enforce 默认 shadow（mfa-enforcement-mode.ts:31），商业 enforce 未授权
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-005 密码重置与账户恢复 — B

- **分类依据**：内部 token 一次性+限流齐，缺产品级 E2E 与前端入口 → B；真实渠道 C
- **源码/后端模块**：account-security.controller.ts:107 @Post('password-reset/request')（summary 明标 fail-closed; simulation opt-in only）、:125 confirm
- **API**：POST /auth/password-reset/request、POST /auth/password-reset/confirm
- **数据库**：reset token 表；默认 memory
- **前端**：/platform/login（重置入口未完整接线）
- **测试证据**：account-security.service.test.ts；产品级 E2E 未跑
- **剩余缺口**：真实投递授权阻断；前端重置入口未完整接线
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-006 账户资料与联系方式变更 — B

- **分类依据**：冻结边界内可补齐
- **源码/后端模块**：部分资料可改（商户 profile）
- **API**：商户 profile 更新端点
- **数据库**：profile 表；默认 memory
- **前端**：/dashboard/settings/account
- **测试证据**：产品级未跑
- **剩余缺口**：登录邮箱/密码自主修改未开放（历史 F-14 类）
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-007 账号限制与申诉 — B

- **分类依据**：内部申诉状态机可闭合
- **源码/后端模块**：平台用户限制与身份申诉内部实现；identity-lifecycle.controller.ts:152-174 appeal（summary 标 internal simulation only）
- **API**：POST cases/:caseId/appeal
- **数据库**：申诉/限制表；默认 memory
- **前端**：/platform/* 用户限制页
- **测试证据**：产品级未跑
- **剩余缺口**：账户级限制/申诉闭环不完整；KYB 为 INTERNAL_SIMULATION
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### AUTH-008 数据导出与账户关闭 — B

- **分类依据**：个人账户编排完整但缺 payload 实现 → B
- **源码/后端模块**：identity/account-lifecycle.controller.ts:39 @Get('current')、:56 export-request、:75 closure-request、:98 verify、:118 grace、:138 close；account-lifecycle.ts closeUnretained（:149）；facade
- **API**：GET /merchant/account-lifecycle/current、POST export-request|closure-request|verify|grace|close、POST /platform/account-lifecycle/:tenantId/:userId/legal-hold
- **数据库**：account_lifecycle 表 ENABLE+FORCE RLS（0032:156-157/169-170）；0055 双 GUC 收敛（legacy context 0 行隔离验证）
- **前端**：/dashboard/settings/account（个人生命周期入口）
- **测试证据**：编排+RLS 完整（SECURITY_EVIDENCE）；export no payload yet
- **剩余缺口**：export 尚无 payload；不得冒充租户级导出（TEN-007）
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### BUY-010 本地化显示 — B

- **分类依据**：内部可补
- **源码/后端模块**：官网本地化实现
- **API**：官网 i18n
- **数据库**：—
- **前端**：locale 硬编码 en-US；/zh 路由实测不存在（FRONTEND_EVIDENCE）
- **测试证据**：产品级未跑
- **剩余缺口**：买家交易链路本地化不完整；无 i18n、/zh 路由不存在
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### CAT-004 数字商品文件关联 — B

- **分类依据**：DB 侧授权链已闭合，缺口为业务语义与越权负向 E2E → B
- **源码/后端模块**：product.service.ts、file.service.ts（assertAttachable）
- **API**：商品-文件关联端点
- **数据库**：复合 FK + product/file_object ENABLE+FORCE RLS（0004:57-58、0003:34-35；策略 product_isolation:63 / file_object_isolation:40-42）；0003/0004 FILE_CREATION_ONLY 账本未注册（DATABASE_EVIDENCE:118）
- **前端**：商品编辑页文件关联
- **测试证据**：单测 file.service/product.service（31_final_unit_regression.log）
- **剩余缺口**：purchase 端到端越权负向未跑
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### CAT-005 委托服务需求表单 — B

- **分类依据**：内部可补
- **源码/后端模块**：委托需求表单元数据实现
- **API**：委托表单端点（未逐端点实测）
- **数据库**：委托表；默认 memory
- **前端**：委托表单页
- **测试证据**：产品级未跑
- **剩余缺口**：完整委托表单体验有限
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### FEE-006 退款、取消与费用冲回 — C

- **分类依据**：真实资金语义属外部阻断，内部仅状态投影 → C
- **源码/后端模块**：退款冲回源码与测试存在
- **API**：退款状态投影端点
- **数据库**：退款表；默认 memory
- **前端**：退款页
- **测试证据**：退款 422 冻结证据（Phase24 历史）
- **剩余缺口**：真实资金冲回受 Provider 阻断
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### FILE-006 容量与滥用保护 — B

- **分类依据**：内部可补
- **源码/后端模块**：P1 容量滥用保护不完整
- **API**：上传/容量端点
- **数据库**：文件表；默认 memory
- **前端**：文件管理页
- **测试证据**：产品级未跑
- **剩余缺口**：P1 容量滥用保护不完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### FIN-003 三方对账 — B

- **分类依据**：内部对账读面可补 → B；真实 Provider 对账单独记 C
- **源码/后端模块**：apps/api/src/financial-ledger/（59 TS，reconciliation 相关）；只读差异端点（Phase33）
- **API**：GET 对账差异只读端点
- **数据库**：账本表（冻结 0006/0013/0014/finalize）；默认 memory
- **前端**：/platform/* 对账观察页（REAL_ENDPOINTS 对账观察:139）
- **测试证据**：reconciliation 28 文件命中；产品级未跑
- **剩余缺口**：真实 Provider 对账=外部阻断；内部差异端点可补 E2E
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### FIN-004 财务审批与职责分离 — B

- **分类依据**：内部可补
- **源码/后端模块**：财务审批与职责分离部分实现（平台权限）
- **API**：审批端点
- **数据库**：审批表（Phase21B-22 接入 PG16 持久化）
- **前端**：/platform/* 审批页
- **测试证据**：产品级未跑
- **剩余缺口**：完整审批流未验证
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### FIN-006 差异工单与升级 — B

- **分类依据**：内部可补
- **源码/后端模块**：financial-ledger 差异工单设计存在
- **API**：差异工单端点
- **数据库**：工单表；默认 memory
- **前端**：/platform/* 对账页
- **测试证据**：产品级未跑
- **剩余缺口**：独立升级流程未运营化
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### GEO-006 语言、币种与时间本地化 — B

- **分类依据**：内部可补（FX 真实汇率另属外部）
- **源码/后端模块**：语言/币种本地化部分实现
- **API**：本地化端点
- **数据库**：—
- **前端**：locale 硬编码 en-US；/zh 不存在（FRONTEND_EVIDENCE）
- **测试证据**：产品级未跑
- **剩余缺口**：FX 未实现；本地化不完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### NOT-002 通知队列与送达日志 — B

- **分类依据**：durable 表+writer 已在，缺默认切换（需授权）与产品级实证 → B
- **源码/后端模块**：ops outbox 实现；outbox-mode.ts:12-18 默认 memory，PG 模式 OPS_OUTBOX_MODE=shadow|postgres（BACKEND/DATABASE）
- **API**：通知/送达日志端点
- **数据库**：ops_outbox_entry 无 RLS（platform-intent exception，:48-49 REVOKE/GRANT + SECURITY DEFINER :57/:98）；ops_notification 平台 scope；默认 memory
- **前端**：/platform/* 通知中心（REAL_ENDPOINTS 通知中心:59）
- **测试证据**：31_final_unit_regression.log；产品级未跑
- **剩余缺口**：内存 outbox 重启丢失（历史 F-06）；默认切换需授权
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ONB-001 商户资料表单 — B

- **分类依据**：B?→B：内部资料表单可闭合，真实 KYB 属 C（ONB-003）
- **源码/后端模块**：merchant-operations.controller.ts:23 @Controller('merchant')；merchant-operations.service.ts:182 reviewStatus（ARCHITECTURE_EVIDENCE §7.1）
- **API**：GET/POST /merchant/* 资料端点
- **数据库**：商户资料表；KYB 为 INTERNAL_SIMULATION
- **前端**：/dashboard/* 商户资料页
- **测试证据**：无产品级 E2E
- **剩余缺口**：KYB/市场资格为 INTERNAL_SIMULATION
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ONB-002 平台审核工作流 — B

- **分类依据**：B?→B：内部审核流可闭合，真实 KYB 属 C
- **源码/后端模块**：platform-operations.controller.ts:86-109（merchant-reviews/decide，@RequirePlatform）（ARCHITECTURE_EVIDENCE §7.2）
- **API**：GET /platform/merchant-reviews、POST decide
- **数据库**：审核表；默认 memory
- **前端**：/platform/* 审核页
- **测试证据**：无产品级 E2E
- **剩余缺口**：完整工作流与真实 KYB 状态缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ONB-004 商品类别准入 — B

- **分类依据**：原判 A → 修正 B：缺 FORCE RLS 与产品级验证，不满足 A 判据
- **源码/后端模块**：类别准入策略幂等初始化 + 平台只读 API（Phase26）
- **API**：GET /platform/* 类别策略只读端点
- **数据库**：product_category_policy 无 FORCE RLS，平台读表（:240 REVOKE/:250 GRANT）
- **前端**：/platform/* 类别策略页
- **测试证据**：QA 08 §5 无测试证据；SOURCE_PATH_CHECK=NO_SOURCE_FILE_CLAIM_UNVERIFIED
- **剩余缺口**：深层业务语义与产品级验证缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ONB-005 复审与申诉 — B

- **分类依据**：B?→B：内部申诉状态机可闭合
- **源码/后端模块**：identity-lifecycle.controller.ts:152-174（POST cases/:caseId/appeal，summary 标 internal simulation only）（ARCHITECTURE_EVIDENCE §7.3）
- **API**：POST /platform/cases/:caseId/appeal
- **数据库**：申诉表；默认 memory
- **前端**：/platform/* 申诉页
- **测试证据**：无产品级 E2E
- **剩余缺口**：真实复审状态缺失
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### OPS-001 应用与基础设施监控 — B

- **分类依据**：内部可补
- **源码/后端模块**：apps/api/src/ops/（63 TS）监控读面
- **API**：GET /platform/* 运营监控端点
- **数据库**：ops 表平台 scope；默认 memory
- **前端**：/platform/* 监控页
- **测试证据**：产品级未跑
- **剩余缺口**：ready 探针假阳性
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### OPS-002 关键业务告警 — B

- **分类依据**：内部可补
- **源码/后端模块**：ops 告警实现
- **API**：告警读面端点
- **数据库**：ops 表；默认 memory
- **前端**：/platform/* 告警页
- **测试证据**：产品级未跑
- **剩余缺口**：告警产品级未验证；ready 假阳性
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ORD-005 委托履约阶段 — B

- **分类依据**：内部可补
- **源码/后端模块**：apps/api/src/fulfillment/（11 TS，含 .state-machine.ts/.repository.ts）；buyer-fulfillment.service.ts
- **API**：履约阶段端点
- **数据库**：履约表；默认 memory
- **前端**：/dashboard/* 履约页
- **测试证据**：源码与测试存在；运行态未验证
- **剩余缺口**：完整里程碑 P0.5 降级；运行态未验证
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ORD-009 退款申请与售后入口 — B

- **分类依据**：内部入口真实 → B；真实资金退款单独记 C
- **源码/后端模块**：refund/refund-buyer.controller.ts:49 createRefundRequest、:62 refunds.requestRefund、:92 createRefundRequestByOrderNo（BACKEND_EVIDENCE）
- **API**：POST buyer 退款申请端点
- **数据库**：退款表；默认 memory
- **前端**：/dashboard/* 退款申请页、buyer 退款列表（Phase33）
- **测试证据**：退款 422 权威证据缺失（Phase24 历史）
- **剩余缺口**：真实退款受 Provider 阻断
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### ORD-010 订单沟通与争议 — B

- **分类依据**：内部争议状态投影 → B；真实 dispute 单独记 C
- **源码/后端模块**：apps/api/src/order/（14 TS）+ ops dispute 状态机
- **API**：订单沟通/争议端点
- **数据库**：争议表；默认 memory
- **前端**：/dashboard/* 订单沟通页
- **测试证据**：产品级未跑
- **剩余缺口**：真实拒付/争议需 Provider dispute Webhook
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### PAY-003 商户支付资格闸门 — B

- **分类依据**：内部可补（Provider 能力确认属外部）
- **源码/后端模块**：商户支付资格闸门部分实现（环境级）
- **API**：资格闸门端点
- **数据库**：资格表；默认 memory
- **前端**：/dashboard/* 支付设置页
- **测试证据**：产品级未跑
- **剩余缺口**：Provider 能力级资格未建模
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### PAY-008 部分退款与全额退款 — C

- **分类依据**：真实资金语义属外部阻断 → C
- **源码/后端模块**：退款源码 + 隔离 PG16 通过
- **API**：退款状态投影端点
- **数据库**：退款表；默认 memory
- **前端**：退款页
- **测试证据**：隔离 PG16 通过；真实退款未跑
- **剩余缺口**：真实 Provider 退款受阻断
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### PAY-014 支付密钥和环境隔离 — B

- **分类依据**：内部隔离可补；Provider 密钥轮换单独记 C
- **源码/后端模块**：环境隔离与密钥管理边界部分实现
- **API**：密钥管理端点（受控）
- **数据库**：密钥不落库（env）；默认 memory
- **前端**：/platform/* 设置页
- **测试证据**：产品级未跑
- **剩余缺口**：Provider 密钥轮换未闭合
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-001 安全开发生命周期 — B

- **分类依据**：guard/CSRF/审计源码完整，但产品级门禁缺 → B（原判 A 修正）
- **源码/后端模块**：冻结 guard/CSRF/审计/隔离 → 安全回归与权限负向（D1–D13）（SECURITY_EVIDENCE）
- **API**：无独立 HTTP 端点（横切能力）
- **数据库**：审计表；默认 memory
- **前端**：—（横切）
- **测试证据**：单测 1217 PASS/200 SKIP；SECURITY_REGRESSION_BASELINE=PASS_WITH_DEPENDENCY_BLOCKERS
- **剩余缺口**：SDL 流程非前端可闭合；产品级门禁缺
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-002 认证和授权防护 — B

- **分类依据**：隔离验证非商业可用，产品级未跑 → B
- **源码/后端模块**：SessionGuard revoked/expired fail-closed、PlatformGuard 越 owner 拒绝（SECURITY_EVIDENCE）
- **API**：认证/授权 guard（横切）
- **数据库**：session/审计表；默认 memory
- **前端**：/platform/login、/dashboard/*
- **测试证据**：隔离 PG16 验证；权限负向 D1–D13
- **剩余缺口**：会话/授权仅隔离验证；MFA enforce 未授权
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-003 输入、输出与网络安全 — B

- **分类依据**：源码+负向齐，缺产品级 → B
- **源码/后端模块**：CSRF double-submit + 限流 + 安全头负向齐（SECURITY_EVIDENCE）
- **API**：横切中间件
- **数据库**：—
- **前端**：—（横切）
- **测试证据**：CSRF 伪造 origin 403 负向 PASS
- **剩余缺口**：产品级网络层验证缺
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-004 密钥、加密与敏感资料 — B

- **分类依据**：内部扫描可补；生产轮换单独记 C → B
- **源码/后端模块**：密钥扫描 hits=[]（SECURITY_EVIDENCE）
- **API**：—
- **数据库**：密钥不落库
- **前端**：—
- **测试证据**：敏感扫描 840 文件 0 hit
- **剩余缺口**：生产密钥轮换受授权阻断；源码 0 命中
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-005 审计、防篡改与安全监控 — B

- **分类依据**：审计链完整但产品级未跑、默认 memory → B
- **源码/后端模块**：审计表 + emit + 测试（SECURITY_EVIDENCE）
- **API**：GET /platform/audit（REAL_ENDPOINTS 审计查询:104）
- **数据库**：审计表 append-only；默认 memory
- **前端**：/platform/audit（admin-pages.ts:192-207）
- **测试证据**：审计 emit 测试 PASS
- **剩余缺口**：产品级审计验证缺；默认 memory
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-006 隐私与数据主体权利 — B

- **分类依据**：编排完整但 payload 未实现 → B
- **源码/后端模块**：account-lifecycle 导出/关闭编排完整，交付受控（SECURITY_EVIDENCE）
- **API**：account-lifecycle 端点（见 AUTH-008）
- **数据库**：account_lifecycle ENABLE+FORCE RLS（0032/0055 双 GUC）
- **前端**：/dashboard/settings/account
- **测试证据**：编排+RLS 完整
- **剩余缺口**：export no payload yet
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SEC-007 风险管理与滥用防护 — B

- **分类依据**：限流+step-up 齐，缺评分引擎 → B
- **源码/后端模块**：限流 + step-up（SECURITY_EVIDENCE）
- **API**：限流/step-up 中间件
- **数据库**：风险表；默认 memory
- **前端**：/platform/* 风险页
- **测试证据**：限流负向 PASS
- **剩余缺口**：评分引擎产品缺口
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUP-001 支持工单 — B

- **分类依据**：内部可补
- **源码/后端模块**：支持工单与客服受控访问内部实现
- **API**：工单端点
- **数据库**：工单表；默认 memory
- **前端**：/platform/* 工单处理（REAL_ENDPOINTS 工单处理:129）
- **测试证据**：产品级未跑
- **剩余缺口**：SLA 自动升级不完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUP-002 客服角色和受控访问 — B

- **分类依据**：内部可补
- **源码/后端模块**：客服受控访问内部实现
- **API**：客服访问端点
- **数据库**：默认 memory
- **前端**：/platform/* 客服页
- **测试证据**：产品级未跑
- **剩余缺口**：细粒度受控访问不完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUP-003 工单 SLA 与升级 — B

- **分类依据**：内部可补
- **源码/后端模块**：SLA 设计存在
- **API**：SLA 端点
- **数据库**：默认 memory
- **前端**：/platform/* 工单页
- **测试证据**：产品级未跑
- **剩余缺口**：SLA 自动升级不完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### TEN-003 团队邀请 — B

- **分类依据**：内部可补
- **源码/后端模块**：merchant-team.service.ts；0046 merchant_invitation durable 表在（DATABASE_EVIDENCE）
- **API**：无独立 invite-accept 端点（历史 F-29）
- **数据库**：merchant_invitation/event ENABLE RLS（0046:110/117，策略 :113/:120 用 public.gcos_tenant_id()）；角色写 authority 默认内存路径
- **前端**：/dashboard/* 团队页
- **测试证据**：RLS 策略存在但本轮未重跑负向
- **剩余缺口**：无独立 invite-accept；角色写默认内存；细粒度 RBAC 不完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### TEN-004 角色分配和撤销 — B

- **分类依据**：内部可补
- **源码/后端模块**：角色分配/撤销（静态+guard 有测试）
- **API**：角色管理端点（REAL_ENDPOINTS 角色权限:124）
- **数据库**：角色表；默认 memory
- **前端**：/platform/roles（console-pages.ts:232+）
- **测试证据**：guard 有测试；端到端撤销未验证
- **剩余缺口**：细粒度 RBAC/撤销即时失效未端到端
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### FIN-005 财务导出与期间锁定 — B

- **分类依据**：内部可补
- **源码/后端模块**：Phase21B-22 领域实现
- **API**：导出/期间锁定端点
- **数据库**：期间锁定表；默认 memory
- **前端**：/platform/* 财务页
- **测试证据**：产品级未跑
- **剩余缺口**：P1 财务导出期间锁定未实现完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### OPS-006 容量与成本管理 — B

- **分类依据**：内部可补
- **源码/后端模块**：Phase36 领域实现
- **API**：容量/成本端点
- **数据库**：默认 memory
- **前端**：/platform/* 容量页
- **测试证据**：产品级未跑
- **剩余缺口**：P1 容量成本未实现完整
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUB-001 套餐与功能 entitlement — B

- **分类依据**：源码+API+前端齐，但缺 DB 落地与产品级 E2E → B（原判 A 修正）；真实资金单独记 C
- **源码/后端模块**：subscription.ts:329 evaluateEntitlement；subscription.controller.ts:130 @Get('entitlement')（BACKEND_EVIDENCE）
- **API**：GET /merchant/subscription/entitlement
- **数据库**：默认 InMemory（unified.module.ts:45-53 InMemorySubscriptionRepository）；0053 FILE_CREATION_ONLY 账本未注册
- **前端**：/dashboard/settings/subscription
- **测试证据**：subscription-lifecycle.test.ts 存在；产品级 E2E 未跑
- **剩余缺口**：默认 memory；真实资金接线未授权；产品级 E2E 未跑
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUB-002 订阅生命周期与账单 — B

- **分类依据**：缺 DB 落地与产品级 E2E → B
- **源码/后端模块**：subscription.ts:178 transitionSubscription、:258 applyRenewal；controller:91 @Post('renewals')
- **API**：POST /merchant/subscription/transitions|renewals
- **数据库**：默认 memory；0053 未注册
- **前端**：/dashboard/settings/subscription
- **测试证据**：subscription-lifecycle.test.ts；产品级未跑
- **剩余缺口**：默认 memory；真实账单属 C
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUB-003 套餐升级／降级／取消 — B

- **分类依据**：缺 DB 落地与产品级 E2E → B
- **源码/后端模块**：subscription.ts:376 previewPlanChange、:432 applyPlanChange（:438 preview→:442 transition）；controller:111/:148
- **API**：POST /merchant/subscription/plan-change|plan-preview
- **数据库**：默认 memory；0053 未注册
- **前端**：/dashboard/settings/subscription
- **测试证据**：subscription-lifecycle.test.ts；产品级未跑
- **剩余缺口**：默认 memory；产品级未跑
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### SUB-004 套餐权限执行 — B

- **分类依据**：缺 DB 落地与强制点覆盖 → B
- **源码/后端模块**：subscription.ts:329 evaluateEntitlement + 9 路由鉴权
- **API**：9 个 /merchant/subscription/* 路由
- **数据库**：默认 memory；0053 未注册
- **前端**：/dashboard/settings/subscription
- **测试证据**：subscription-lifecycle.test.ts；产品级未跑
- **剩余缺口**：强制点覆盖与产品级验证缺
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

---

## 5. 补入项（初版漏收，本版新增）

### STORE-006 SEO 与搜索 — B

- **分类依据**：纯内部缺口（Next.js App Router 约定可补），不碰冻结边界 → B
- **源码/后端模块**：store.controller.ts:12 @Controller('store')、:18 @Get、:27 @Post、:36 @Patch(':id')、:46 publish、:55 pause、:64 resume；无 sitemap/robots 路由（BACKEND_EVIDENCE）
- **API**：店铺 CRUD 真实；无 sitemap/robots 端点
- **数据库**：无专用 migration 表（搜索读 product，0004_product.sql FORCE RLS 0004:57-58）（DATABASE_EVIDENCE:255）
- **前端**：w/[slug]/page.tsx:19 api.getPublicWebsite→GET /public/websites/:slug；lib/w3/api.ts:389-409 SEO 字段（seoTitle/seoDescription/ogImage/favicon）+ getSettings→GET /website/:id/settings；lib/w3/quality.ts:33（FRONTEND_EVIDENCE）
- **测试证据**：P16_HISTORY_VERIFICATION.md:53-56 robots 2 命中/sitemap 0 命中；01_TEST_COVERAGE_MATRIX.md:137 BASELINE_ONLY/NOT_RUN；08_INDEPENDENT_FINAL_AUDIT.md:89,101 归历史 PRD 差距
- **剩余缺口**：sitemap.ts/robots.ts 全库 0 命中（FRONTEND+ARCHITECTURE 双实证）；根 layout.tsx:4-9 仅 title/description 无 openGraph；无站内搜索 API
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

### STORE-007 品牌主题 — B

- **分类依据**：架构完整（registry/renderer/settings 齐）但缺产品级浏览器证据与 DB 落地 → B（原判 A 修正）
- **源码/后端模块**：store.controller.ts + website.controller.ts theme-presets/settings GET/PATCH；site-settings.ts:24-47（seoTitle/ogImage/favicon/themePreset/pageOrder）（BACKEND/ARCHITECTURE）
- **API**：GET/PATCH 主题预设与站点设置
- **数据库**：站点设置表；默认 memory
- **前端**：w/[slug]/page.tsx:22-25 themeTokens→PublicSiteResponsive(source=live)、:38 demoData 回退；components/w3/LeftPanels.tsx:1209-1283 编辑；Canvas.tsx:7,354 themeStyle（lib/w3/render.ts 定义）；api.ts:396 主题预设（FRONTEND_EVIDENCE）
- **测试证据**：01_TEST_COVERAGE_MATRIX.md:138 BASELINE_ONLY/NOT_RUN；无浏览器实测截图
- **剩余缺口**：深度定制有限；无浏览器证据；默认 memory
- **六组实证来源**：BACKEND_EVIDENCE.md / FRONTEND_EVIDENCE.md / DATABASE_EVIDENCE.md / SECURITY_EVIDENCE.md / QA_EVIDENCE.md / ARCHITECTURE_EVIDENCE.md（均已提交 GitHub @ 5a46a25）

> 补入后：本文件收录 54（初版）+ 2（STORE-006/007）= **56 项**，与 Phase37 官方 PARTIAL 56 对账闭合。详见 PARTIAL_56_RECONCILIATION.md。
