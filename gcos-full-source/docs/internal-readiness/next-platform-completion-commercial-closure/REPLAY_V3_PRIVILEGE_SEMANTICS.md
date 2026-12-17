# `gcos_ops_outbox_replay_v3` 判权语义更正（权威口径）

适用范围：`GCOS-NEXT-PLATFORM-COMPLETION-AND-COMMERCIAL-CLOSURE-001`，backend-lead 交付物。
依据：最终落盘的 `infrastructure/db/0066_phase_platform_security_boundary.sql`（`:206-224`）与真实 PG16 实测证据 `evidence/db/OUTBOX_CONCURRENCY_RAW.log` 场景 8。

## 1. 必须区分的两种身份

| 概念 | 在 `SECURITY DEFINER` 函数体内的值 | 用途 |
| --- | --- | --- |
| `current_user` | **函数 owner（迁移执行角色 `migadmin`）**，因为 `SECURITY DEFINER` 会把有效用户切到函数 owner | 不能被用来判断"调用者是谁"；若用它判平台身份，所有调用者（含 `gcos_app`）都会得到 owner 的值 |
| `session_user` | **真实登录/连接角色**（`gcos_app` 或 `gcos_platform_app`），在 `SECURITY DEFINER` 调用期间不变 | 0066 用它判调用者平台身份 |

另外注意 RLS 与函数判权是两个不同的层：

- **RLS 平台分支**用 `current_user = 'gcos_platform_app'::name`（普通查询，`SECURITY INVOKER` 上下文，因此 `current_user` 就是连接角色）。
- **`gcos_ops_outbox_replay_v3` 函数体判权**用 **`session_user <> 'gcos_platform_app'::name` → `OPS_OUTBOX_REPLAY_FORBIDDEN` (SQLSTATE 42501)**（0066 `:215-216`）。这是因为函数声明为 `SECURITY DEFINER`；在函数体内 `current_user` 是 owner，不能代表调用者。

结论：**同一个 SQL 关键字在 RLS 策略里用 `current_user`，在 SECURITY DEFINER 函数里用 `session_user`，不能互换、不能混写为"函数内用 `current_user` 判权"。**

## 2. 0066 最终 SQL 的准确表述

```sql
-- 0066: gcos_ops_outbox_replay_v3 (SECURITY DEFINER, fixed search_path)
DECLARE v_actor TEXT := NULLIF(current_setting('app.platform_actor_id', true), '');
BEGIN
  IF session_user <> 'gcos_platform_app'::name THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_FORBIDDEN' USING ERRCODE = '42501';
  END IF;
  IF p_id IS NULL OR ... OR p_reason IS NULL ... THEN
    RAISE EXCEPTION 'OPS_OUTBOX_REPLAY_INVALID' USING ERRCODE = '22023';
  END IF;
  ...
  INSERT INTO public.ops_audit_entry (..., actor_id, ..., request_id)
  VALUES (..., v_actor, ..., v_req);   -- actor_id/request_id 来自事务本地 GUC，仅审计归因
```

- 连接必须是 `gcos_platform_app` 登录会话（`PLATFORM_DATABASE_URL` → `PLATFORM_DATABASE_POOL`，角色门见 `apps/api/src/db/platform-database.module.ts:69`）。通过 `SET ROLE gcos_platform_app` 从 `gcos_app` 会话切换不可行（无成员关系，`permission denied`）；`session_user` 仍是登录角色。
- `app.platform_actor_id` / `app.platform_actor_role` / `app.request_id` 是**审计归因**输入；`replay_v3` 需要非空 `app.platform_actor_id`（缺失 → `OPS_OUTBOX_REPLAY_INVALID` 22023）。后端实现在 `apps/api/src/ops/outbox-worker.service.ts` 的 `replay()` 中于同一事务依次 set_config 后再调用函数。
- `gcos_app` 的 EXECUTE 已被回收（0066），所以未授权调用通常先报 `permission denied for function`；即使 EXECUTE 存在，`session_user` 判据仍会拒绝。两条防线并存。

## 3. 对既有文档的具体更正（不覆盖他人文件）

以下两处来自其它工作包，**当前表述不准确**，应以本文件为准：

1. `docs/internal-readiness/next-security-boundary-commerce-final/MIGRATION_0066_REPORT.md:15`："`gcos_ops_outbox_replay_v3` 内部以 `current_user` 判权" → 更正为"内部以 **`session_user`** 判权；`current_user` 在 SECURITY DEFINER 体内是 owner"。
2. 同文件 `:25`："函数体内改为校验 `current_user = 'gcos_platform_app'`" → 更正为"函数体内改为校验 `session_user = 'gcos_platform_app'`"。
3. 同文件 `:51`："已由函数 EXECUTE 回收 + `current_user` 判权修复" → 更正为"已由函数 EXECUTE 回收 + **`session_user`** 判权修复"。
4. 同文件 `:40` 的"`current_user=gcos_platform_app` 策略 = 37"描述的是 **RLS 策略**，正确，**不要改**（策略层确实用 `current_user`）。
5. `docs/internal-readiness/next-security-boundary-commerce-final/D001_IMPLEMENTATION_REPORT.md:17,34` 的"`current_user = 'gcos_platform_app'`"用于描述 **RLS 连接角色断言**，正确；但若读者把它延伸到 `replay_v3` 函数判权，即为误读——函数判权见本文件 §1-§2。

## 4. 实测证据

`evidence/db/OUTBOX_CONCURRENCY_RAW.log`（脚本 `scripts/next_outbox_concurrency_verify.sh`，scratch DB + PG16 + 0066）：
- 场景 8：`gcos_app` 调 `gcos_ops_outbox_replay_v3` → SQLSTATE **42501**（`[PASS] gcos_app replay_v3 denied (SQLSTATE 42501)`），条目状态不变；
- 场景 7：`gcos_platform_app` 登录会话 + actor/role/request GUC → replay 成功，审计行 `PLATFORM|platform-owner@example.test|req-outbox-concurrency-001|REPLAY`，reason 正确；
- 场景 9：重复 replay 被拒 22023，审计仍 1 行（幂等/不可重复重放）。
