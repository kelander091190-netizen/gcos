# 08 — B-01 订阅枚举放宽核对 + D10 只读支持

TASK_ID: `GCOS-P36P37-A-DB-08`  |  责任: db-lead  |  日期: 2026-12-13

## 1. B-01 结论：无需新增 migration，0053 已完整覆盖
backend-lead 请求"新增 Phase36 migration 放宽 subscription.state/event 的 CHECK"。实读确认 `infrastructure/db/0053_phase33_subscription_lifecycle.sql`（已存在于权威工作区、全链验证通过）**已经完成全部要求**，故不新增重复迁移（禁止第二套）：

| backend-lead 需求 | 0053 实现 | 证据行 |
|---|---|---|
| 新增状态 RENEWING/PAST_DUE/GRACE_PERIOD | `merchant_subscription_state_phase33_chk` 8 态 | 0053:76-77 |
| 新增 8 事件（RENEW_START/SUCCEEDED/FAILED/ENTER_GRACE/SUSPEND/RESUME_FROM_GRACE/UPGRADE/DOWNGRADE） | `...event_phase33_chk` 14 事件（含 CREATE） | 0053:88-91 |
| from_state/to_state 同步放宽 | from/to_state_phase33_chk | 0053:100-118 |
| billing_period_key TEXT | ADD COLUMN + CHECK | 0053:122-134 |
| applied_renewal_keys JSONB NOT NULL DEFAULT '[]' | ADD COLUMN + jsonb array CHECK | 0053:124/137-141 |
| (tenant_id,event_key) UNIQUE | `merchant_subscription_event_tenant_event_key_uq` | 0053:159-161 |

隔离 PG16 逐值验证（`evidence/02_PG16_ISOLATED_VERIFY.log` §12b）：3 个新状态 + 8 个新事件全部 INSERT/UPDATE 成功，4 项结构约束存在，全部 PASS。已回执 backend-lead：领域层 `subscription.ts` 可直接依赖 0053，无需新迁移。

## 2. D10 只读支持：0030 product_category_policy 最小依赖与执行顺序
team-lead 要求仅只读确认，不改历史迁移、不动 gcos_buyer_rt_006。

- 表定义：`0030_auth_onboarding_security.sql:220-227`。列 `category_code TEXT PK, status CHECK(allowed/restricted/review_required/prohibited), policy_version TEXT, reason TEXT, updated_by CHAR(26), updated_at TIMESTAMPTZ DEFAULT now()`。
- **最小依赖表：无**。`updated_by CHAR(26)` 为裸列，无 `REFERENCES`；该表不引用任何其它表。0030 内其它表（mfa_enrollment 等）引用 `app_user`（0030:78/90/104/116），但 product_category_policy 自身与它们无 FK 关联。
- 执行顺序：位于 0030 §8（第 220 行），在 §0 guards、§1-7 各表之后、§9 grants 之前；仅依赖 `gcos_app` 角色存在（GRANT 行 250）与 `public` schema。可单独执行该 CREATE TABLE + REVOKE/GRANT，不要求先建 0030 其它表。
- 精确最小 SQL 片段（供 qa-lead 白名单隔离库夹具只读参考，本组不执行）：
  ```sql
  CREATE TABLE IF NOT EXISTS public.product_category_policy (
    category_code TEXT PRIMARY KEY,
    status TEXT NOT NULL CHECK (status IN ('allowed','restricted','review_required','prohibited')),
    policy_version TEXT NOT NULL,
    reason TEXT,
    updated_by CHAR(26) NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
  );
  REVOKE ALL ON public.product_category_policy FROM PUBLIC;
  GRANT SELECT, INSERT, UPDATE ON public.product_category_policy TO gcos_app;
  ```
- 该表**无 RLS**（平台全局读，ONB-004），无 UPDATE/DELETE guard；非租户数据。

## 3. 边界
- 只读支持；未改 0030、未动 gcos_buyer_rt_006、未连生产。
- B-01 未新增迁移、未注册账本、未标 APPLIED。
