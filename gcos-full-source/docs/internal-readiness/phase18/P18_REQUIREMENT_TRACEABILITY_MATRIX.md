# GCOS Phase 18 全量 PRD Requirement Traceability Matrix（136 条）

权威基线：`docs/internal-readiness/phase17/P17_REQUIREMENT_TRACEABILITY_MATRIX.json`。
Phase 18 不新增/删除/重编号 Requirement ID；不把隔离运行、Mock E2E 或 Step-up ticket gate 提升为生产验证或商业运营完成。
本阶段状态变化数：**0**；仅追加证据引用与未升级原因。

全局门禁：P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19

## 状态汇总（与 Phase 17 完全一致）
| 状态 | 数量 | 占比 | 计入完成 |
| --- | ---: | ---: | --- |
| DONE | 51 | 37.5% | 是 |
| PARTIAL | 53 | 39.0% | 否 |
| NOT_IMPLEMENTED | 15 | 11.0% | 否 |
| BLOCKED_EXTERNAL | 8 | 5.9% | 否 |
| BLOCKED_AUTHORIZATION | 9 | 6.6% | 否 |
| **合计** | **136** | **100%** | DONE=51 (37.5%) |

## 逐项矩阵
| Req ID | 需求 | 模块 | 端 | 优先级 | P17 状态 | P18 状态 | P18 证据 | 未升级原因 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AUTH-001 | 邮箱注册与唯一身份 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AUTH-002 | 邮箱验证与滥用防护 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AUTH-003 | 登录、会话和登出 | 身份认证与账户安全 | 三端 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AUTH-004 | 多因素认证 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | PARTIAL | evidence/P18_STEP_UP_SECURITY_REPORT.md; evidence/P18_TARGETED_TESTS.log | 11 项高风险操作全部进入绑定矩阵；7 个真实 handler 加 fail-closed Step-up ticket gate，4 项 NO_REAL_HANDLER 明示。商业 MFA enforce 未授权，维持 PARTIAL。 |
| AUTH-005 | 密码重置与账户恢复 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AUTH-006 | 账户资料与联系方式变更 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AUTH-007 | 账号限制与申诉 | 身份认证与账户安全 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AUTH-008 | 数据导出与账户关闭 | 身份认证与账户安全 | 三端 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-001 | Tenant 创建 | 多租户与团队 | 平台/商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-002 | Tenant 上下文解析 | 多租户与团队 | 平台/商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-003 | 团队邀请 | 多租户与团队 | 平台/商户 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-004 | 角色分配和撤销 | 多租户与团队 | 平台/商户 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-005 | 组织状态 | 多租户与团队 | 平台/商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-006 | 多租户隔离 | 多租户与团队 | 平台/商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| TEN-007 | 租户导出与关闭 | 多租户与团队 | 平台/商户 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ONB-001 | 商户资料表单 | 商户准入 | 商户/平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ONB-002 | 平台审核工作流 | 商户准入 | 商户/平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ONB-003 | Provider onboarding 独立状态 | 商户准入 | 商户/平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ONB-004 | 商品类别准入 | 商户准入 | 商户/平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ONB-005 | 复审与申诉 | 商户准入 | 商户/平台 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| STORE-001 | 店铺创建和标识 | 店铺与建站 | 商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| STORE-002 | GCOS 子域名 | 店铺与建站 | 商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| STORE-003 | 自定义域名 | 店铺与建站 | 商户 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| STORE-004 | 模板和区块编辑 | 店铺与建站 | 商户 | P0 | DONE | DONE | evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md; P18_W3_12_VISUAL_REPORT.md | 多选、树序范围、组合/取消组合、递归层级与有界自由定位全部落在唯一 W3 kernel 与同一 commit()；12/12 视觉捕获 PASS。状态原为 DONE，未改动。 |
| STORE-005 | 页面发布和回滚 | 店铺与建站 | 商户 | P0 | DONE | DONE | evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md; runtime/P18_W3_HUMAN_REVIEW.json | 五个弹窗统一焦点陷阱；发布、版本历史、商品/图片选择与预览均具备 dialog 语义。完整人工 tab-order 仍为 Gap，状态原为 DONE 未改动。 |
| STORE-006 | SEO 与搜索 | 店铺与建站 | 商户 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| STORE-007 | 品牌主题 | 店铺与建站 | 商户 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| STORE-008 | 店铺暂停 | 店铺与建站 | 商户 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-001 | 商品类型与分类 | 商品目录 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-002 | 商品草稿与发布 | 商品目录 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-003 | 价格与可售范围 | 商品目录 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-004 | 数字商品文件关联 | 商品目录 | 商户/买家 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-005 | 委托服务需求表单 | 商品目录 | 商户/买家 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-006 | 委托套餐与加购项 | 商品目录 | 商户/买家 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-007 | 商品库存与购买限制 | 商品目录 | 商户/买家 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-008 | 折扣与优惠码 | 商品目录 | 商户/买家 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CAT-009 | 商品版本与审计 | 商品目录 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-001 | 公开店铺浏览 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-002 | 买家账户与订单归属 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-003 | 购物车范围 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-004 | 结账前报价 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-005 | 强制费用主价展示 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-006 | 结账身份、条款与确认 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-007 | 订单创建与防重复提交 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-008 | 结账异常及过期 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-009 | 买家订单中心 | 买家结账 | 买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| BUY-010 | 本地化显示 | 买家结账 | 买家 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-001 | 订单主数据与快照 | 订单履约 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-002 | 订单与付款状态分离 | 订单履约 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-003 | 订单状态机 | 订单履约 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-004 | 商户工作队列 | 订单履约 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-005 | 委托履约阶段 | 订单履约 | 商户/买家 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-006 | 数字交付 | 订单履约 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-007 | 验收与自动完成 | 订单履约 | 商户/买家 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-008 | 取消与过期 | 订单履约 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-009 | 退款申请与售后入口 | 订单履约 | 商户/买家 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ORD-010 | 订单沟通与争议 | 订单履约 | 商户/买家 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-001 | 四类收入独立建模 | 费率引擎 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-002 | 买家端平台服务费 | 费率引擎 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-003 | 商户订单抽成 | 费率引擎 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-004 | 计价与精度 | 费率引擎 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-005 | 费率优先级与政策命中 | 费率引擎 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-006 | 退款、取消与费用冲回 | 费率引擎 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FEE-007 | 费率模拟与审计 | 费率引擎 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-001 | Provider Adapter 标准接口 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-002 | Mock Provider | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-003 | 商户支付资格闸门 | 支付退款 | 买家/平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-004 | Payment Intent 生命周期 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-005 | 支付创建幂等与金额校验 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-006 | Webhook 验签与重放保护 | 支付退款 | 买家/平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-007 | 买家支付返回页 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-008 | 部分退款与全额退款 | 支付退款 | 买家/平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-009 | 拒付／争议 | 支付退款 | 买家/平台 | P1 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-010 | Provider settlement 状态展示 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-011 | 付款方式开关 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-012 | 支付超时与迟到结果 | 支付退款 | 买家/平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-013 | 真实 Provider 上线审批 | 支付退款 | 买家/平台 | P0 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| PAY-014 | 支付密钥和环境隔离 | 支付退款 | 买家/平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FIN-001 | 不可变事件账本 | 财务账本 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FIN-002 | GCOS 收入确认记录 | 财务账本 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FIN-003 | 三方对账 | 财务账本 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FIN-004 | 财务审批与职责分离 | 财务账本 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FIN-005 | 财务导出与期间锁定 | 财务账本 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FIN-006 | 差异工单与升级 | 财务账本 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUB-001 | 套餐与功能 entitlement | 订阅套餐 | 平台 | P0 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUB-002 | 订阅生命周期与账单 | 订阅套餐 | 平台 | P0 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUB-003 | 套餐升级／降级／取消 | 订阅套餐 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUB-004 | 套餐权限执行 | 订阅套餐 | 平台 | P0 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| USAGE-001 | 资源事件计量 | 用量计量 | 平台 | P0 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| USAGE-002 | 额度、警告与超额 | 用量计量 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| USAGE-003 | 资源费用账单 | 用量计量 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-001 | 私有对象存储 | 文件与数字交付 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-002 | 上传授权与预签名 | 文件与数字交付 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-003 | 隔离区与恶意软件扫描 | 文件与数字交付 | 商户/买家 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-004 | 安全下载授权 | 文件与数字交付 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-005 | 文件版本与交付固定 | 文件与数字交付 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-006 | 容量与滥用保护 | 文件与数字交付 | 商户/买家 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| FILE-007 | 保留、删除与法律保全 | 文件与数字交付 | 商户/买家 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| NOT-001 | 通知模板和渠道 | 通知消息 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| NOT-002 | 通知队列与送达日志 | 通知消息 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| NOT-003 | 通知偏好与退订 | 通知消息 | 三端 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUP-001 | 支持工单 | 客服支持 | 三端 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUP-002 | 客服角色和受控访问 | 客服支持 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SUP-003 | 工单 SLA 与升级 | 客服支持 | 三端 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CMS-001 | 官方内容管理 | 官方内容 | 平台 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CMS-002 | 多语言内容回退 | 官方内容 | 平台 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| CMS-003 | 公告与维护页面 | 官方内容 | 平台 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ADM-001 | 平台管理权限 | 平台管理 | 平台 | P0 | DONE | DONE | evidence/P18_STEP_UP_SECURITY_REPORT.md; evidence/P18_TARGETED_TESTS.log | 平台角色变更挂 privilege_elevation Step-up ticket，保留 last-owner 约束；RBAC 负向测试通过。状态原为 DONE 未改动。 |
| ADM-002 | 商户与账户管理 | 平台管理 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ADM-003 | 国家与费率政策台 | 平台管理 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ADM-004 | Provider Capability 管理 | 平台管理 | 平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ADM-005 | 运营看板和风险队列 | 平台管理 | 平台 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ADM-006 | 功能开关与紧急关闭 | 平台管理 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| ADM-007 | 审计搜索与导出 | 平台管理 | 平台 | P0 | DONE | DONE | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| GEO-001 | 国家／地区准入对象 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| GEO-002 | 亚洲优先扩张计划 | 地区与合规 | 平台 | P1 | BLOCKED_AUTHORIZATION | BLOCKED_AUTHORIZATION | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| GEO-003 | 商户准入与市场资格 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| GEO-004 | 价格展示与费用披露政策 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| GEO-005 | 税费与税务职责 | 地区与合规 | 平台 | P0 | BLOCKED_EXTERNAL | BLOCKED_EXTERNAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| GEO-006 | 语言、币种与时间本地化 | 地区与合规 | 平台 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SEC-001 | 安全开发生命周期 | 安全隐私 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SEC-002 | 认证和授权防护 | 安全隐私 | 三端 | P0 | PARTIAL | PARTIAL | evidence/P18_STEP_UP_SECURITY_REPORT.md; evidence/P18_TARGETED_TESTS.log | 7/7 真实高风险 handler 完成 Step-up 覆盖；无真实 handler 的 4 项未伪造端点。RBAC/租户负向测试通过，但生产授权缺口仍在，维持 PARTIAL。 |
| SEC-003 | 输入、输出与网络安全 | 安全隐私 | 三端 | P0 | PARTIAL | PARTIAL | evidence/P18_W3_ADVANCED_EDITING_A11Y_REPORT.md; evidence/P18_TARGETED_TESTS.log | 自由定位只允许白名单 breakpoint、布尔和 [-100,100] 数字；注入/越界/任意键均被后端拒绝，renderer 不接收 raw CSS。维持 PARTIAL 因整体输入安全面未全量收敛。 |
| SEC-004 | 密钥、加密与敏感资料 | 安全隐私 | 三端 | P0 | PARTIAL | PARTIAL | evidence/P18_SENSITIVE_SCAN.log; evidence/P18_RISK_GAP_REGISTER.md | 敏感信息扫描 802 个源码文件、0 hit；未输出任何密码/token/连接串。密钥轮换仍无真实端点，维持 PARTIAL。 |
| SEC-005 | 审计、防篡改与安全监控 | 安全隐私 | 三端 | P0 | PARTIAL | PARTIAL | evidence/P18_BASELINE_LEDGER_FROZEN.log | baseline 21/21、legacy ledger 54/54、V2 静态 11/11、冻结守卫 3/3 哈希未变。维持 PARTIAL 因生产监控/告警未闭合。 |
| SEC-006 | 隐私与数据主体权利 | 安全隐私 | 三端 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| SEC-007 | 风险管理与滥用防护 | 安全隐私 | 三端 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| OPS-001 | 应用与基础设施监控 | 运维可靠性 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| OPS-002 | 关键业务告警 | 运维可靠性 | 平台 | P0 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| OPS-003 | 事故管理 | 运维可靠性 | 平台 | P0 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| OPS-004 | 备份和恢复演练 | 运维可靠性 | 平台 | P0 | PARTIAL | PARTIAL | evidence/P18_BACKUP_RESTORE_REPORT.md; runtime/P18_PRECHANGE_BACKUP.log; runtime/P18_FINAL_BACKUP.log | 代码变更前与收尾各一次完整非破坏性备份，CRC 与 12/12 恢复样本 PASS；灾备/生产演练仍未授权，维持 PARTIAL。 |
| OPS-005 | 灾备与服务连续性 | 运维可靠性 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| OPS-006 | 容量与成本管理 | 运维可靠性 | 平台 | P1 | NOT_IMPLEMENTED | NOT_IMPLEMENTED | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AN-001 | 业务事件分析 | 分析报表 | 商户/平台 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AN-002 | 商户经营报表 | 分析报表 | 商户/平台 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
| AN-003 | 平台运营报表 | 分析报表 | 商户/平台 | P1 | PARTIAL | PARTIAL | P18_FINAL_GATES.log: apps/api 957 passed/171 skipped, apps/web 251 passed, shared 53, contracts 76, worker 19 | 本阶段只追加全局门禁证据，不提升该条状态。 |
