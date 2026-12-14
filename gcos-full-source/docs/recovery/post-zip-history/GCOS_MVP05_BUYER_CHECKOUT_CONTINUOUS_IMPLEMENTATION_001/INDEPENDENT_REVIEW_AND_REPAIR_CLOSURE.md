# 独立复审与修复闭环 — Buyer Checkout Continuous Implementation

**任务编号：** `GCOS-MVP05-BUYER-CHECKOUT-CONTINUOUS-IMPLEMENTATION-001`
**复审性质：** 独立只读源码/SQL/测试/证据复核（未连 DB/Redis，未执行 Migration，复审阶段未改文件）
**复审初判：** `FAIL`（2×P1 + 4×P2）
**修复后判定：** `PASS WITH NON-BLOCKING FINDINGS`（P1 全部关闭；P2 文档/静态细节关闭或如实保留）

---

## 1. 复审发现与处置

| ID | 级别 | 发现 | 处置 | 状态 |
|---|---|---|---|---|
| F-01 | P1 | `POST /buyer/orders` 中 `BuyerSessionGuard` 清空 `req.auth` 且无 `SessionGuard`，已绑定账户下单分支恒为死代码 | 修正为直接透传服务端派生的 `buyer.appUserId`（源自 `bindIdentityOnClient` 验证后写入 DB）；不引入 Merchant Session，保持 Buyer 路由隔离与匿名 Guest 结账；新增 HTTP 回归测试 | CLOSED |
| F-02 | P1 | PHASE_E 证据称 D-7 同事务编排“已接线”，但完整 finalize→anchor→item→access→bridge→attempt 链无生产入口 | 更正 PHASE_E_EVIDENCE.md：区分“公开 Buyer 订单路径已同事务写 anchor 链”与“Quote Checkout 端到端编排未接线，属后续授权”；不宣告 D-7 端到端完成 | CLOSED |
| F-03 | P2 | `confirmClaim()` 复核锚点不重验 email digest | 设计事实：email_digest 由 0020 不可变触发器锁定，claim token 已绑定同一二元组，复核仅验 ACTIVE 锚点即可；无安全风险，保留并说明 | NON-BLOCKING（已说明） |
| F-04 | P2 | `pendingTimeoutMs` 仅校验正数，无法保证来自冻结配置 | 当前无默认值 + 缺配置 fail-closed，合规；集成装配时须注入书面冻结值（已在 DECISION_REQUEST 与状态机注释明确） | NON-BLOCKING（集成注意项） |
| F-05 | P2 | 0018 触发器 search_path 与 0020 不一致；TRUNCATE 注释不准确 | 0018 `SET search_path` 改为 `pg_catalog, public, pg_temp`；注释改为“TRUNCATE 靠表级权限撤销控制” | CLOSED |
| F-06 | P2 | PHASE_C_SHA256.txt 为 0 字节空文件 | 填入 Phase C 六个文件真实 SHA 清单；`sha256sum -c` 6/6 OK | CLOSED |

## 2. 逐项复核结论（复审原判定 → 修复后）

- 冻结边界：PASS。0006/0013/0014/0015/postgres_security_acceptance.sql 与实施前基线逐字节一致；finalize 10 参数签名与 CONSUME/HISTORY_READ 白名单未改。
- Phase A/B（S1/S2）：复审 PARTIAL（F-01）→ 修复后 PASS。`assertClaimable` 双调用（发码前 L243 / 绑定前 L342）、fail-closed、normalizeEmail 属实；`createOrder` 同事务顺序与 buyerRef/appUserId 来源正确。
- Phase C（S3）：PASS。canonical JSON 键排序/整数/items 按 lineNo 排序/字段全覆盖；服务端重算 + 空 cart/重复/混币种 fail-closed；0018 约束/RLS/INVOKER 触发/最小 GRANT。
- Phase D（S4）：PASS。pending 无冻结窗口 fail-closed；任意状态异指纹 CONFLICT；succeeded 重放无 token；决策请求 PENDING；0019 无默认超时/无 DELETE/RLS FORCE。
- Phase E（S5）：PASS。复合 FK MATCH FULL；3 DEFINER owner/search_path/ACL；触发器 prosecdef=false；gcos_app 无表 DML；DEF-30 独立脚本；无回填无硬删。
- 测试真实性：PASS。新增测试均有真实断言，无空壳。

## 3. 修复后验证证据

| 项目 | 结果 | 日志 |
|---|---|---|
| API typecheck | PASS | 本轮命令输出 |
| F-01 定向 HTTP 测试 | 8/8 PASS（含新 bound 用例） | 本轮命令输出 |
| Phase C SHA 清单 | 6/6 OK | 本轮 sha256sum -c |
| API 全量离线测试 | 350 passed / 155 skipped / 0 failed（505 总） | I:/cont_full_suite_final.log |
| 冻结文件 SHA | 5/5 UNCHANGED | 本轮核验 |

## 4. 硬性边界遵守确认

```text
REAL POSTGRESQL / REDIS: NOT RUN
SQL / MIGRATION UP/DOWN: NOT EXECUTED
D-4 PENDING TIMEOUT: PENDING FOUNDER DECISION — 源码无默认值，缺配置 fail-closed
0016–0020 账本登记/执行: NOT AUTHORIZED
PRODUCTION / PAYMENT PROVIDER / S6–S8: NOT AUTHORIZED
S1 FINAL PASS: NOT CLAIMED（仍需以本连续实施交付包整体提交创始人）
COMMERCIAL RELEASE: NOT READY
```

## 5. 关闭声明

独立复审发现的 2 项 P1 已全部关闭并留证；4 项 P2 中 3 项关闭、1 项（F-03）经设计事实说明为非阻断、1 项（F-04）为集成注意项。冻结边界、安全基线、D-4 未冻结、REAL DB NOT RUN 均得到遵守。本连续实施源码/Migration 文件层面达到可交付状态；运行态验收仍整体 NOT RUN，不构成商业发布就绪。
