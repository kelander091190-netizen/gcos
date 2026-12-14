# PARTIAL 56 CLASSIFICATION — GCOS-UNIFIED-INTERNAL-CAPABILITY-CLOSURE-001

- 生成时间：2026-12-14 21:49
- 阶段：第一阶段（只读源码实证与差距分类）
- 性质：**修订版分类**（初版 + 补入 2 项 + SUB/USAGE 源码实证纠正）。基于 Phase37 矩阵证据列，源码路径/API/DB/前端为矩阵原文摘录；
  源码行号级实证、A/B/C 最终判定待各组回报后更新，未经 ChatGPT 独立审查不进入实施。

## 1. 分类汇总（与逐项表逐条核对，56 项闭合）

> 修订：初版汇总表仅统计 54 项（漏 STORE-006/007）且标题写"初判"。本版按本文件全部逐项条目重新点算，与 Phase37 官方 PARTIAL 56 对账闭合。
> 逐项表收录口径：§2 主表 54 条 + §5 补入 2 条（STORE-006、STORE-007）= 56 条唯一 PRD ID，无重复。

| 分类 | 数量 | 含义 |
|---|---:|---|
| A | 1 | 源码功能完整，仅缺产品级 E2E/浏览器/负向证据（ONB-004） |
| B | 28 | 冻结边界内可用内部代码/API/DB/前端补齐的纯内部缺口 |
| B? | 23 | 证据不足，待六组 EVIDENCE 行号级实证后收敛为 A/B/C |
| C | 2 | 受真实 Provider/资金/法律/授权/生产操作阻断，不可内部闭合（FEE-006、PAY-008） |
| 补入待实证 | 2 | STORE-006、STORE-007（初版漏收，本版补入，分类暂记 B，待 frontend/w3 实证） |
| **合计** | **56** | 54（主表）+ 2（补入），与 Phase37 官方 PARTIAL 56 一致 |

> 分类数量核验：主表 54 = A 1 + B 28 + B? 23 + C 2；加补入 2 = 56。B? 23 项与各 EVIDENCE 文件的最终判定待六组回报后逐项替换，本轮不提前宣称已分类完成。

## 2. 逐项分类表

> 说明：源码/API/DB/前端列摘自 Phase37 矩阵证据，**不代表已实证可解析**；
> 测试证据列为矩阵记录的既有测试，SKIP 不计 PASS。

### ADM-002 商户与账户管理 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：商户/账户管理读与状态变更实现；KYB 资料桥接不完整
- **源码/后端模块**：平台管理：platform.controller.ts；apps/api/src/platform/platform.controller.ts
- **API**：platform.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/*（dashboard/merchants/users/orders/refunds/risk/ledger/audit/reports/settings）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform.controller.ts -> apps/api/src/platform/platform.controller.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ADM-003 国家与费率政策台 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：费率政策部分实现；国家政策台与 capability registry 缺失
- **源码/后端模块**：平台管理：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/*（dashboard/merchants/users/orders/refunds/risk/ledger/audit/reports/settings）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ADM-005 运营看板和风险队列 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：运营看板与风险队列有读面；独立风险规则/评分缺失
- **源码/后端模块**：平台管理：platform.controller.ts；apps/api/src/platform/platform.controller.ts
- **API**：platform.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/*（dashboard/merchants/users/orders/refunds/risk/ledger/audit/reports/settings）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform.controller.ts -> apps/api/src/platform/platform.controller.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ADM-006 功能开关与紧急关闭 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：功能开关与紧急关闭部分实现；无统一开关中心
- **源码/后端模块**：平台管理：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/*（dashboard/merchants/users/orders/refunds/risk/ledger/audit/reports/settings）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### AN-001 业务事件分析 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：业务事件分析部分实现
- **源码/后端模块**：分析报表：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/reports、/platform/reports
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### AN-002 商户经营报表 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：商户经营报表部分实现
- **源码/后端模块**：分析报表：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/reports、/platform/reports
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### AN-003 平台运营报表 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：平台运营报表部分实现
- **源码/后端模块**：分析报表：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/reports、/platform/reports
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### AUTH-001 邮箱注册与唯一身份 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：注册与唯一身份实现；但邮箱验证/滥用防护未落地，非完整账户闭环
- **源码/后端模块**：身份认证与账户安全：apps/api/src/auth/auth.controller.ts；auth.service.ts
- **API**：POST /auth/register
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### AUTH-002 邮箱验证与滥用防护 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; 31_final_unit_regression.log; apps/
- **源码/后端模块**：身份认证与账户安全：apps/api/src/auth/account-security.controller.ts；account-security.service.ts；account-security.controller.ts
- **API**：account-security.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### AUTH-004 多因素认证 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; 31_final_unit_regression.log; apps/
- **源码/后端模块**：身份认证与账户安全：apps/api/src/auth/account-security.controller.ts；mfa-policy.ts；mfa-enforcement.interceptor.ts；account-security.controller.ts
- **API**：account-security.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### AUTH-005 密码重置与账户恢复 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：PRD_IMPLEMENTATION_MAPPING.md; GCOS_FINAL_MASTER_GAP_REGISTER.md; F_QA_AUDIT/02_TEST_EXECUTION_LOG.md; F_QA_AUDIT/08_INDEPENDENT_FINAL_AUDIT.md; 31_final_unit_regression.log; apps/
- **源码/后端模块**：身份认证与账户安全：apps/api/src/auth/account-security.controller.ts；account-security.service.ts
- **API**：account-security.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(PATH_EXISTS 1/1)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### AUTH-006 账户资料与联系方式变更 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：部分资料可改（商户 profile）；登录邮箱/密码修改未开放（历史 F-14 类）
- **源码/后端模块**：身份认证与账户安全：auth.controller.ts；merchant.controller.ts；apps/api/src/merchant/merchant.controller.ts
- **API**：auth.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_AMBIGUOUS auth.controller.ts (2); BASENAME_MATCH merchant.controller.ts -> apps/api/src/merchant/merchant.controller.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### AUTH-007 账号限制与申诉 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：平台用户限制与身份申诉有内部实现；账户级限制/申诉闭环不完整
- **源码/后端模块**：身份认证与账户安全：platform-ops.controller.ts；apps/api/src/ops/platform-ops.controller.ts
- **API**：platform-ops.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform-ops.controller.ts -> apps/api/src/ops/platform-ops.controller.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### AUTH-008 数据导出与账户关闭 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：account-lifecycle 提供身份导出/删除编排，但 reques…; F_QA_AUDIT/evidence/baseline_20261213_runtime_mfa_buyer.log; 04_SECURITY_AUDIT.md; 31_final_unit_regression.log
- **源码/后端模块**：身份认证与账户安全：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/account、/platform/login
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### BUY-010 本地化显示 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：官网本地化实现；买家交易链路本地化不完整
- **源码/后端模块**：买家结账：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/zh、/s/[slug]、/s/[slug]/p/[id]、/cart、/checkout、/pay/[orderNo]、/buyer/orders
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### CAT-004 数字商品文件关联 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：数字商品文件关联有实现；深层授权校验依赖文件模块
- **源码/后端模块**：商品目录：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/products、/dashboard/products/new、/dashboard/products/[id]
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### CAT-005 委托服务需求表单 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：委托需求表单元数据实现；完整委托表单体验有限
- **源码/后端模块**：商品目录：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/products、/dashboard/products/new、/dashboard/products/[id]
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### FEE-006 退款、取消与费用冲回 — 初判 C

- **分类依据**：涉及外部依赖，内部仅能做状态投影
- **缺口摘要**：退款冲回有源码与测试；真实资金冲回受 Provider 阻断
- **源码/后端模块**：费率引擎：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/reports、/dashboard/refunds、/platform/settings（能力横幅/观察）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### FILE-006 容量与滥用保护 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：P1 容量滥用保护不完整
- **源码/后端模块**：文件与数字交付：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/files、/files 下载授权链
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### FIN-003 三方对账 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：reconciliation 相关实现 28 文件命中，但 …; F_QA_AUDIT/evidence/23_db_verify_independent.log; apps/api/src/financial-ledger/governance/*; phase17/evidence/P17_BR…
- **源码/后端模块**：财务账本：reconciliation.service.ts；financial-observation.controller.ts；apps/api/src/financial-ledger/services/reconciliation.service.ts；apps/api/src/financial-ledger/observation/financial-observation.cont…
- **API**：financial-observation.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/ledger、/dashboard/transactions、/dashboard/settlement
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH reconciliation.service.ts -> apps/api/src/financial-ledger/services/reconciliation.service.ts; BASENAME_MATCH financial-observation.con
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### FIN-004 财务审批与职责分离 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：财务审批与职责分离部分实现（平台权限），完整审批流未验证
- **源码/后端模块**：财务账本：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/ledger、/dashboard/transactions、/dashboard/settlement
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### FIN-006 差异工单与升级 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：差异工单有设计；独立升级流程未运营化
- **源码/后端模块**：财务账本：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/ledger、/dashboard/transactions、/dashboard/settlement
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### GEO-006 语言、币种与时间本地化 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：语言/币种本地化部分实现；FX 未实现
- **源码/后端模块**：地区与合规：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/settings、/dashboard/settings/identity（能力横幅/未授权）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### NOT-002 通知队列与送达日志 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：通知队列与送达日志（内存 outbox）实现；重启丢失（历史 F-06 类）；后续…
- **源码/后端模块**：通知消息：ops.notification.ts；apps/api/src/ops/ops.notification.ts
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/notifications、/platform/notifications
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH ops.notification.ts -> apps/api/src/ops/ops.notification.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ONB-001 商户资料表单 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH merchant-operations.service.ts -> apps/api/src/merchant/merchant-operations.service.ts)；QA 08 §
- **源码/后端模块**：identity/cases
- **API**：identity、/platform/merchants\
- **数据库**：无独立 HTTP 端点/仅源码或领域实现引用
- **前端**：/dashboard/settings/profile\
- **测试证据**：见映射 DB 证据；未逐表落证
- **原始执行结果**：商户资料→平台审核→身份申诉；KYB/市场资格为 INTERNAL_SIMULATION
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ONB-002 平台审核工作流 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH platform-operations.service.ts -> apps/api/src/platform/platform-operations.service.ts)；QA 08 §
- **源码/后端模块**：identity/cases
- **API**：identity、/platform/merchants\
- **数据库**：无独立 HTTP 端点/仅源码或领域实现引用
- **前端**：/dashboard/settings/profile\
- **测试证据**：见映射 DB 证据；未逐表落证
- **原始执行结果**：商户资料→平台审核→身份申诉；KYB/市场资格为 INTERNAL_SIMULATION
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ONB-004 商品类别准入 — 初判 A

- **分类依据**：主要缺验证证据
- **缺口摘要**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **源码/后端模块**：identity/cases
- **API**：identity、/platform/merchants\
- **数据库**：无独立 HTTP 端点/仅源码或领域实现引用
- **前端**：/dashboard/settings/profile\
- **测试证据**：见映射 DB 证据；未逐表落证
- **原始执行结果**：商户资料→平台审核→身份申诉；KYB/市场资格为 INTERNAL_SIMULATION
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ONB-005 复审与申诉 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH identity-lifecycle.controller.ts -> apps/api/src/identity/identity-lifecycle.controller.ts)；QA 
- **源码/后端模块**：identity/cases
- **API**：identity、/platform/merchants\
- **数据库**：identity-lifecycle.controller.ts（源码引用，未逐端点浏览器实测）
- **前端**：/dashboard/settings/profile\
- **测试证据**：见映射 DB 证据；未逐表落证
- **原始执行结果**：商户资料→平台审核→身份申诉；KYB/市场资格为 INTERNAL_SIMULATION
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### OPS-001 应用与基础设施监控 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：监控与告警基础存在但 ready 探针假阳性
- **源码/后端模块**：运维可靠性：health.controller.ts；health.service.ts；apps/api/src/health/health.controller.ts；apps/api/src/health/health.service.ts
- **API**：health.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/incidents、/platform/system、/platform/ops/tasks（部分 NOT WIRED）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH health.controller.ts -> apps/api/src/health/health.controller.ts; BASENAME_MATCH health.service.ts -> apps/api/src/health/health.servic
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### OPS-002 关键业务告警 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：监控与告警基础存在但 ready 探针假阳性
- **源码/后端模块**：运维可靠性：health.controller.ts；health.service.ts；apps/api/src/health/health.controller.ts；apps/api/src/health/health.service.ts
- **API**：health.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/incidents、/platform/system、/platform/ops/tasks（部分 NOT WIRED）
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH health.controller.ts -> apps/api/src/health/health.controller.ts; BASENAME_MATCH health.service.ts -> apps/api/src/health/health.servic
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### ORD-005 委托履约阶段 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：委托履约阶段有源码与测试；完整里程碑为 P0.5 降级且运行态未验证；后…; B_BACKEND/07_TEST_REPORT.md; F_QA_AUDIT/evidence/23_db_verify_independent.log; phase17/evidence/P17_BROWSER_E2E_SUMMA…
- **源码/后端模块**：订单履约：fulfillment.controller.ts；apps/api/src/fulfillment/fulfillment.controller.ts
- **API**：fulfillment.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/orders、/dashboard/fulfillment、/dashboard/refunds、订单详情退款入口
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH fulfillment.controller.ts -> apps/api/src/fulfillment/fulfillment.controller.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### ORD-009 退款申请与售后入口 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：退款申请入口实现；真实退款受 Provider 阻断
- **源码/后端模块**：订单履约：refund-buyer.controller.ts；apps/api/src/refund/refund-buyer.controller.ts
- **API**：refund-buyer.controller.ts（源码引用，未逐端点浏览器实测）
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/orders、/dashboard/fulfillment、/dashboard/refunds、订单详情退款入口
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH refund-buyer.controller.ts -> apps/api/src/refund/refund-buyer.controller.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### ORD-010 订单沟通与争议 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：订单沟通与争议内部实现；运行态与订单级消息关联未完全验证
- **源码/后端模块**：订单履约：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/orders、/dashboard/fulfillment、/dashboard/refunds、订单详情退款入口
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### PAY-003 商户支付资格闸门 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：商户支付资格闸门部分实现（环境级）；Provider 能力级资格未建模
- **源码/后端模块**：支付退款：order.service.ts；deployment-environment.ts；apps/api/src/common/deployment-environment.ts
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/pay/[orderNo]、/dashboard/refunds、/dashboard/settings/provider
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_AMBIGUOUS order.service.ts (2); BASENAME_MATCH deployment-environment.ts -> apps/api/src/common/deployment-environment.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### PAY-008 部分退款与全额退款 — 初判 C

- **分类依据**：涉及外部依赖，内部仅能做状态投影
- **缺口摘要**：退款源码+隔离 PG16 通过；真实 Provider 退款受阻断
- **源码/后端模块**：支付退款：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/pay/[orderNo]、/dashboard/refunds、/dashboard/settings/provider
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### PAY-014 支付密钥和环境隔离 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：环境隔离与密钥管理边界部分实现；Provider 密钥轮换未闭合
- **源码/后端模块**：支付退款：deployment-environment.ts；apps/api/src/common/deployment-environment.ts
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/pay/[orderNo]、/dashboard/refunds、/dashboard/settings/provider
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(BASENAME_MATCH deployment-environment.ts -> apps/api/src/common/deployment-environment.ts)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-001 安全开发生命周期 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：见映射 DB 证据；未逐表落证
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-002 认证和授权防护 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：见映射 DB 证据；未逐表落证
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-003 输入、输出与网络安全 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：见映射 DB 证据；未逐表落证
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-004 密钥、加密与敏感资料 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：见映射 DB 证据；未逐表落证
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-005 审计、防篡改与安全监控 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：identity_access_audit；platform_audit_log
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-006 隐私与数据主体权利 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：见映射 DB 证据；未逐表落证
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SEC-007 风险管理与滥用防护 — 初判 B?

- **分类依据**：待源码实证确认
- **缺口摘要**：冻结 guard/CSRF/审计/隔离→安全回归与权限负向（D1–D13）
- **源码/后端模块**：risk、/dashboard/settings/account\
- **API**：audit\
- **数据库**：identity
- **前端**：/platform/roles\
- **测试证据**：安全隐私：见源码映射
- **原始执行结果**：见映射 DB 证据；未逐表落证
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### SUP-001 支持工单 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：支持工单与客服受控访问内部实现；SLA 自动升级不完整
- **源码/后端模块**：客服支持：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/tickets、/platform/tickets
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### SUP-002 客服角色和受控访问 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：支持工单与客服受控访问内部实现；SLA 自动升级不完整
- **源码/后端模块**：客服支持：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/tickets、/platform/tickets
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### SUP-003 工单 SLA 与升级 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：支持工单与客服受控访问内部实现；SLA 自动升级不完整
- **源码/后端模块**：客服支持：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/tickets、/platform/tickets
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）

### TEN-003 团队邀请 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29）
- **源码/后端模块**：多租户与团队：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/team、/platform/users、/platform/roles
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### TEN-004 角色分配和撤销 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：平台用户角色可管理；团队邀请与商户细粒度 RBAC 不完整（历史 F-29）
- **源码/后端模块**：多租户与团队：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/team、/platform/users、/platform/roles
- **测试证据**：PHASE20_TRACEABILITY; PRD_MATRIX_UNCHANGED_PHASE24; SOURCE_PATH_CHECK(NO_SOURCE_FILE_CLAIM_UNVERIFIED)；QA 08 §5 无测试证据分类
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE36）

### FIN-005 财务导出与期间锁定 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：围绕“财务导出与期间锁定”建立真实实现；P1 财务导出期间锁定未实现
- **源码/后端模块**：财务账本：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/ledger、/dashboard/transactions、/dashboard/settlement
- **测试证据**：历史无测试证据；无财务导出与期间锁定 API；按未执行/未验证处理
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 NOT_IMPLEMENTED / 总账 FIX_IN_PHASE37）

### OPS-006 容量与成本管理 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：围绕“容量与成本管理”建立真实实现；P1 容量成本未实现
- **源码/后端模块**：运维可靠性：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/platform/incidents、/platform/system、/platform/ops/tasks（部分 NOT WIRED）
- **测试证据**：历史无测试证据；无容量成本管理工具；按未执行/未验证处理
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 NOT_IMPLEMENTED / 总账 FIX_IN_PHASE37）

### SUB-001 套餐与功能 entitlement — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：源码已实现（8 态状态机 + 9 路由）；缺口为产品级验证、真实资金接线与 entitlement 强制
- **源码/后端模块**：订阅套餐：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/subscription（INTERNAL_SIMULATION/NOT_LIVE）
- **测试证据**（源码实证纠正）：apps/api/src/unified/subscription.ts（SUBSCRIPTION_STATES/transitionSubscription/applyRenewal/evaluateEntitlement/previewPlanChange/applyPlanChange）、subscription.controller.ts（@Controller merchant/subscription，9 路由）、subscription.service.ts、subscription.repository.ts、subscription-lifecycle.test.ts 均存在。历史 grep=0 / 未实现结论为旧版误判，已推翻。缺口=产品级 E2E 未实测。
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 NOT_IMPLEMENTED / 总账 FIX_IN_PHASE36）

### SUB-002 订阅生命周期与账单 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：源码已实现（transition/renewal）；缺口为产品级验证与真实账单
- **源码/后端模块**：订阅套餐：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/subscription（INTERNAL_SIMULATION/NOT_LIVE）
- **测试证据**（源码实证纠正）：apps/api/src/unified/subscription.ts（SUBSCRIPTION_STATES/transitionSubscription/applyRenewal/evaluateEntitlement/previewPlanChange/applyPlanChange）、subscription.controller.ts（@Controller merchant/subscription，9 路由）、subscription.service.ts、subscription.repository.ts、subscription-lifecycle.test.ts 均存在。历史 grep=0 / 未实现结论为旧版误判，已推翻。缺口=产品级 E2E 未实测。
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 NOT_IMPLEMENTED / 总账 FIX_IN_PHASE36）

### SUB-003 套餐升级／降级／取消 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：源码已实现（previewPlanChange/applyPlanChange）；缺口为产品级验证
- **源码/后端模块**：订阅套餐：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/subscription（INTERNAL_SIMULATION/NOT_LIVE）
- **测试证据**（源码实证纠正）：apps/api/src/unified/subscription.ts（SUBSCRIPTION_STATES/transitionSubscription/applyRenewal/evaluateEntitlement/previewPlanChange/applyPlanChange）、subscription.controller.ts（@Controller merchant/subscription，9 路由）、subscription.service.ts、subscription.repository.ts、subscription-lifecycle.test.ts 均存在。历史 grep=0 / 未实现结论为旧版误判，已推翻。缺口=产品级 E2E 未实测。
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 NOT_IMPLEMENTED / 总账 FIX_IN_PHASE37）

### SUB-004 套餐权限执行 — 初判 B

- **分类依据**：内部功能缺口，可在冻结边界内补齐
- **缺口摘要**：源码已实现（evaluateEntitlement）；缺口为产品级验证与强制点覆盖
- **源码/后端模块**：订阅套餐：见源码映射
- **API**：无独立 HTTP 端点/仅源码或领域实现引用
- **数据库**：见映射 DB 证据；未逐表落证
- **前端**：/dashboard/settings/subscription（INTERNAL_SIMULATION/NOT_LIVE）
- **测试证据**（源码实证纠正）：apps/api/src/unified/subscription.ts（SUBSCRIPTION_STATES/transitionSubscription/applyRenewal/evaluateEntitlement/previewPlanChange/applyPlanChange）、subscription.controller.ts（@Controller merchant/subscription，9 路由）、subscription.service.ts、subscription.repository.ts、subscription-lifecycle.test.ts 均存在。历史 grep=0 / 未实现结论为旧版误判，已推翻。缺口=产品级 E2E 未实测。
- **原始执行结果**：部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成
- **Phase37 状态原文**：PARTIAL（基线 NOT_IMPLEMENTED / 总账 FIX_IN_PHASE36）



---

## 5. 补入项（初版漏收，本版新增）

### STORE-006 SEO 与搜索 — PARTIAL（补入）

- **分类依据**：B（内部功能缺口，可在冻结边界内补齐）——待 frontend/w3 行号级实证确认
- **缺口摘要**：矩阵标注「部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成」；初版生成脚本因证据列格式差异漏收此项。
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）
- **来源**：PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md 最终状态列
- **实证状态**：待 frontend-lead / w3-lead 补齐真实源码路径、API、前端页面、测试证据与行号；当前不冒充已实证。

### STORE-007 品牌主题 — PARTIAL（补入）

- **分类依据**：B（内部功能缺口，可在冻结边界内补齐）——待 frontend/w3 行号级实证确认
- **缺口摘要**：矩阵标注「部分实现有源码/测试证据，剩余缺口按证据如实标注；不冒认完成」；初版生成脚本因证据列格式差异漏收此项。
- **Phase37 状态原文**：PARTIAL（基线 PARTIAL / 总账 FIX_IN_PHASE37）
- **来源**：PHASE37_PRODUCT_ACCEPTANCE_MATRIX.md 最终状态列
- **实证状态**：待 frontend-lead / w3-lead 补齐真实源码路径、API、前端页面、测试证据与行号；当前不冒充已实证。

> 补入后：本文件收录 54（初版）+ 2（STORE-006/007）= **56 项**，与 Phase37 官方 PARTIAL 56 对账闭合。详见 PARTIAL_56_RECONCILIATION.md。
