# C_W3 06 · 保存 / 自动保存 / 预览与发布一致 / 版本回滚（G1）

> 端到端基于隔离 PG16 `gcos_w3_p36` + 本地 API:3122 + Web:3057（API_UPSTREAM 指向该 API）+ 合成商户 `w3-p36-isolated@example.test`。全程真实接口，无 demo/本地投影冒充。

## 隔离环境搭建（可复现）
1. 复用本地隔离容器 `gcos-migverify-pg16`（已有全量迁移 0001..0053 与 gcos_app 角色；非生产），`CREATE DATABASE gcos_w3_p36 TEMPLATE gcos_full_mig_verify_008`；`ALTER ROLE gcos_app LOGIN PASSWORD 'gcos_app_dev_only'`（仅本地隔离容器）。
2. API：`GCOS_DB_PROFILE=development POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=55433 POSTGRES_DB=gcos_w3_p36 APP_DB_USER=gcos_app APP_DB_PASSWORD=gcos_app_dev_only REDIS_HOST=127.0.0.1 REDIS_PORT=16379 RATE_LIMIT_KEY_SECRET=... API_PORT=3122 node dist/main.js`。
3. Web：`API_UPSTREAM=http://127.0.0.1:3122 NEXT_DIST_DIR=.next-w3-e2e node next dev -p 3057`。
4. 合成数据全经真实 API：`POST /auth/register` → `POST /store` → `POST /website` → `POST /website/:id/pages`（home）→ `PATCH /website/pages/:id/draft`（CAS）→ `POST /website/:id/publish`。

## 实测（E2E report.json）
- **保存草稿（CAS）**：带 `baseUpdatedAt` 从 getPage 提交，HTTP 200；缺基线返回 400、过期返回 409（单测 phase29 覆盖）。
- **自动保存**（step 10）：内联编辑 heading 写入唯一 marker `AUTOSAVE_<ts>`，约 1.8s 后轮询真实后端 `GET /website/pages/:id`，草稿中确认出现该 marker（`autosavedToBackend=true`）——真写后端，非仅 UI saved 态。
- **预览与发布一致**（step 11）：公开站 `/w/w3-p36-verify` 以 `data-w3-mode="public"` 渲染已发布 Release 快照（h1=真实后端渲染验收），且**不含**草稿态的自动保存 marker —— 证明草稿编辑不泄漏到已发布内容。
- **发布**（seed + step 12）：`POST /publish` 生成不可变 Release（release_no=1、current_release_id 实返），`GET /publish` 状态 published。
- **版本回滚**（step 12）：再发布生成 release2，取 `previous_release_id` 调 `POST /rollback`，复查 `GET /publish.current_release_id` 精确等于回滚目标；公开站只读该 Release。E2E 实测 rollbackTo=currentNow=`01M9R0TC45N32PH7GT2YFAVW0V`。
- **保存失败恢复**：`SAVE_FAIL` 保留不可变快照、`SAVE_CONFIRMED` 只确认服务端接受的快照（session.ts:350-408），单测 phase28/29 覆盖；外部 409 冲突 UI 进入 conflict 态（源码+单测）。

## 结论
写链路端到端真实打通并浏览器验收，G1 由 BLOCKED_EXTERNAL 转为 PASS（隔离环境）。发布/回滚/公开站一致性均实测。
