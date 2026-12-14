# GCOS M1-A.1 — Progress Report

> 狀態：**M1-A.1 COMPLETED**（創始人已於結案指令中正式批准：15 項驗收條件均已實際執行並回報通過，狀態由 IN PROGRESS 變更為 COMPLETED。詳見 `M1A1_CLOSURE_RECORD.md`）。本階段未編寫任何業務程式碼、未建立正式業務 migration、未連接 Provider、未部署 Production、未修改凍結基線。結案**不代表**批准 M1-A.2 / M1-A.3 / M1-B / 真實 Provider / Production。

## 1. 已完成項目

1. Git 倉庫初始化（原本非 Git repo），分支 `main`，node_modules/.env/秘密檔已忽略。
2. pnpm workspace monorepo：`apps/web`（Next.js 15）、`apps/api`（NestJS 10）、`apps/worker`（BullMQ 5 + ioredis 5）、`packages/shared`、`packages/contracts`、`infrastructure/docker`、`scripts`、`tests`。
3. Next.js 前端：App Router、首頁/Layout、API Client（僅呼叫 NestJS）、統一錯誤介面、環境變數、`/health` 版本展示；前端無商業規則、不直連 DB。
4. NestJS 唯一業務 API：模組化、全域 ValidationPipe、Exception Filter（統一 Error envelope）、Request ID、健康檢查、API 前綴 `api/v1`、Swagger/OpenAPI、環境變數驗證。僅啟用 health 端點，無第二套業務 API / BFF。
5. Worker：BullMQ/Redis 連接、生命週期、錯誤處理、日誌、健康 starters；僅註冊 probe job，無訂單/支付/退款/通知/財務工作流。
6. Docker Compose：PostgreSQL 16.6-alpine + Redis 7.4-alpine，明確版本、healthcheck、持久化 Volume、綁定 127.0.0.1、`.env.example`。
7. OpenAPI 3.1 靜態契約（`packages/contracts/openapi.m1a1.yaml`）：統一 Response/Error、health API、版本規則；無未批准業務 API。
8. CI workflow：typecheck/lint/format/test/build/baseline/secret-scan。
9. 工程文件：README.md、DEVELOPMENT_SETUP、PROJECT_STRUCTURE、ENVIRONMENT_VARIABLES、LOCAL_DATABASE、TESTING_GUIDE、本報告。

## 2. 未完成 / 不在範圍（明確）

- M1-A.2（Mock Provider）、M1-A.3、M1-B、Production：未授權，未實作。
- 業務資料表與正式 migration：M1-A.1 不建立（readiness 如實回報 `skipped`）。
- 完整商戶准入/建店/上架/結帳/支付/退款/交付/財務帳本/Connected Account/真實 Provider：全部禁止，未實作。
- DR-M1A-001：保持 OPEN，不影響 M1-A.1 範圍。

## 3. 實際執行命令與測試結果（15 項驗收）

| # | 驗收條件 | 實際命令 | 結果 |
| --- | --- | --- | --- |
| 1 | pnpm install 成功 | `pnpm install` | **PASS**（618 包，12.6s） |
| 2 | Next.js 可啟動 | `cd apps/web && next start -p 3000` | **PASS**（Ready in 201ms；`/` 與 `/health` 回 200） |
| 3 | NestJS API 可啟動 | `node apps/api/dist/main.js` | **PASS**（Nest started；`/api/v1/health/live` 200） |
| 4 | Worker 可啟動 | `node apps/worker/dist/main.js` | **PASS**（health queue only） |
| 5 | PostgreSQL Container 健康 | `docker inspect ... gcos-m1a1-postgres` | **PASS**（healthy；pg_isready accepting） |
| 6 | Redis Container 健康 | `docker inspect ... gcos-m1a1-redis` | **PASS**（healthy；PONG） |
| 7 | API Health Check 成功 | `curl /api/v1/health/live` | **PASS**（`{"ok":true,"status":"live",...}`） |
| 8 | OpenAPI 文件可產生 | `curl /api/v1/docs-json` | **PASS**（paths=healthLive/healthReady） |
| 9 | TypeScript Type Check | `pnpm typecheck` | **PASS**（5 projects） |
| 10 | ESLint | `pnpm lint` | **PASS**（api/web/worker） |
| 11 | Unit Test | `pnpm test` | **PASS**（9 tests / 4 suites） |
| 12 | Build Test | `pnpm build` | **PASS**（Next 15.5.29 / Nest / Worker / packages） |
| 13 | Docker Compose 啟停 | `up -d` → `down` → `up -d` | **PASS**（重啟後兩容器恢復 healthy，音量持久化） |
| 14 | 無真實 Provider Secret | `git grep -nE 'AKIA…\|sk_live_\|whsec_\|PRIVATE KEY'` | **PASS**（0 hit；無 .env） |
| 15 | Git 完整可追溯 Commit | `git log --oneline` | **PASS**（baseline + engineering commits） |

補充整合驗證：BullMQ probe job 入隊（id=1）後 `bull:m1a1-health:completed` zcard=1，證明 Worker 與 Redis 真實連通；format:check PASS；verify:baseline PASS（21 檔）。

## 4. Git Commit

| Commit | 說明 |
| --- | --- |
| `0591a49` | chore(baseline): 提交凍結 PRD v2.2、docs/01–19、M0 Manifest 與 M1-A 已接受申請文件 |
| `a1f8e53` | feat(m1a1): monorepo 工程底座 — Next.js/NestJS/Worker/packages/docker/CI/OpenAPI（65 檔） |

## 5. 技術決策

- **套件引用走 workspace dist**：apps 不改 `paths` 指向源碼（避免 TS rootDir 衝突），由 `build:packages` 先建 shared/contracts 的 dist；typecheck/test/build 皆先執行 `build:packages`。
- **ESLint 8 + @typescript-eslint 8**：相容性穩定。
- **health readiness 標 `skipped`**：M1-A.1 無業務 migration，不謊報 DB/Redis 已連業務態。
- **registry mirror**：沙箱內 Docker Hub TLS 超時，daemon 配置 `mirror.ccs.tencentyun.com` 拉取後打官方標籤；compose 檔仍用官方鏡像名（可攜）。
- **format 範圍**：format:check 僅比對工程碼（apps/packages/scripts/infrastructure/*.json），不触碰凍結基線 md/yaml（避免竄改）。

## 6. 阻塞事項

- **無阻塞**。所有 15 項驗收本輪皆實際通過。
- 已知非阻塞差異見 §7（OpenAPI 3.0 vs 3.1；registry mirror）。

## 7. 與基線的差異

| 項 | 差異 | 處理 |
| --- | --- | --- |
| 指令檔名 vs 實際檔名 | 指令列 `05_API_CONTRACTS.md`/`06_SECURITY_MODEL.md`/`07_OPENAPI_SPEC.yaml`/`15_DEPLOYMENT.md`；實際為 `05_RBAC_MATRIX.md`/`06_STATE_MACHINES.md`/`07_OPENAPI_P0.yaml`/`15_ENVIRONMENT_AND_DEPLOYMENT_PLAN.md` | 視為引用簡寫差異、非內容衝突；按實際檔案讀取，未修改基線 |
| Swagger OpenAPI 版本 | `@nestjs/swagger` 執行期產生 3.0.0；基線契約為 3.1.0 | 以靜態 `packages/contracts/openapi.m1a1.yaml`（3.1.0）為權威；如實記錄，非 M1-A.1 缺陷 |
| health readiness DB/Redis | 開源基线 07 定義 DB/Redis/file store；M1-A.1 回 `skipped` | 因無業務 migration，避免謊報；如實記錄 |
| 凍結基線 | SHA-256 21 檔 verify:baseline PASS | 未修改任何凍結檔 |

## 8. 結論

M1-A.1 非支付工程底座已建立並通過全部 15 項可重現驗收。**狀態：COMPLETED（創始人已批准結案）**。結案紀錄見 `M1A1_CLOSURE_RECORD.md`。下一步（M1-A.2 Mock Provider 等）**未獲批准**，需另行授權；本階段已完成即停止。
