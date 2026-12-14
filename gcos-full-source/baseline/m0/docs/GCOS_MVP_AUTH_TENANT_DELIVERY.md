# GCOS MVP · 商戶端註冊／登入／Tenant 交付說明

> 本輪為**可運行產品交付**（非架構審查）。第一批垂直切片：用戶註冊、登入、身份驗證、Tenant 建立、Membership、商戶工作台、登出。前後端與資料庫真實連通。
>
> 範圍依據：M0 凍結 `docs/04 §2.1`、`docs/05`、`docs/07`；PRD v2.2 `AUTH-001`/`AUTH-003`/`TEN-001`/`TEN-002`/`TEN-006`（均 P0）。**不涉及** M1-A.2 尚未批准的 Payment 七表 Migration、Airwallex、真實收款／退款／分帳／提款。

## 1. 架構與資料流

```
瀏覽器 ──(同源 /api/*)──> Next.js(:3000, rewrites 透明代理) ──> NestJS(:3001) ──pg──> PostgreSQL 16
                                    │                              │
                              httpOnly Cookie              唯一業務 API + RLS
```

- **Next.js**（`apps/web`）：僅 UI 與前端請求；`/api/:path*` 經 `next.config.mjs` rewrites 轉發到 NestJS；**不直連資料庫**，不含業務規則。
- **NestJS**（`apps/api`）：唯一業務 API；`pg` 連線池；身份驗證、Tenant 解析、RLS 上下文皆在服務端。
- **PostgreSQL**：唯一業務資料來源。租戶上下文用 `SET LOCAL`（交易級，`COMMIT`/`ROLLBACK` 後自動還原，連線池復用不洩漏）。

### 資料庫表（5 張，本輪唯一 Migration）

| 表                  | 用途                                 | RLS                |
| ------------------ | ---------------------------------- | ------------------ |
| `app_user`         | 全局身份（email 唯一、scrypt 密碼雜湊）         | 無（無 tenant_id）     |
| `app_session`      | 服務端 session（只存 token 的 SHA-256）    | 無（無 tenant_id）     |
| `tenant`           | 租戶隔離邊界（id / owner / name / status） | **ENABLE + FORCE** |
| `membership`       | 服務端授權根，唯一鍵 `(tenant_id,user_id)`   | **ENABLE + FORCE** |
| `merchant_profile` | 商戶基本資料                             | **ENABLE + FORCE** |

- 主鍵 ULID `CHAR(26)`；RLS 轉型用 `::character(26)`（非 `::char`），不會截斷。
- 執行期角色 `gcos_app`：`NOSUPERUSER` + `NOBYPASSRLS`；RLS 為縱深防禦，主邊界在服務端。
- 租戶 `tenant_id` **永遠由服務端從 session→membership 解析**，忽視客戶端 header/query/body 自報值（PRD TEN-002）。

## 2. 啟動與操作

### 環境

```bash
pnpm install
cp .env.example .env
docker compose -f infrastructure/docker/docker-compose.dev.yml up -d   # PostgreSQL + Redis
```

### 套用資料庫 Migration（冪等，可重複執行）

```bash
docker exec -i gcos-m1a1-postgres psql -U gcos -d gcos_dev -v ON_ERROR_STOP=1 \
  < infrastructure/db/0001_auth_tenant.sql
# 回滾（僅開發/測試庫）：
# docker exec -i gcos-m1a1-postgres psql -U gcos -d gcos_dev \
#   < infrastructure/db/0001_auth_tenant.down.sql
```

### 啟動服務（兩個終端）

```bash
# API：單一業務後端
APP_DB_USER=gcos_app APP_DB_PASSWORD=gcos_app_dev_only \
POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5432 POSTGRES_DB=gcos_dev \
pnpm --filter @gcos/api start        # http://localhost:3001/api/v1

# Web：前端（API_UPSTREAM 指向 NestJS）
API_UPSTREAM=http://localhost:3001 WEB_PORT=3000 \
pnpm --filter @gcos/web start        # http://localhost:3000
```

> 開發模式可用 `pnpm --filter @gcos/api dev` / `pnpm --filter @gcos/web dev` 取代 `start`。

### 操作流程（驗收路徑）

1. 打開 <http://localhost:3000/> → 點「註冊商戶」。
2. 填商戶名稱、郵箱、密碼（≥8 位）→ 提交。系統在**同一交易**建立 `app_user` + `tenant` + `membership(OWNER)` + `merchant_profile` + `session`，並自動登入。
3. 進入 `/dashboard`：顯示商戶名稱、當前登入用戶、聯絡郵箱、租戶 ID、建立時間。
4. 「商品／訂單／設定」導航明確標示「未開放」，不假裝可用。
5. 右上角「登出」→ session 撤銷、Cookie 清除、回到登入頁。

## 3. API 端點

| 方法   | 路徑                          | 驗證 | 說明                          |
| ---- | --------------------------- | -- | --------------------------- |
| POST | `/api/v1/auth/register`     | 否  | 註冊並建立商戶工作區，設 session cookie |
| POST | `/api/v1/auth/login`        | 否  | 帳密登入，設 session cookie       |
| POST | `/api/v1/auth/logout`       | 是  | 撤銷當前 session、清 cookie       |
| GET  | `/api/v1/auth/me`           | 是  | 當前身份與租戶資訊                   |
| GET  | `/api/v1/merchant/overview` | 是  | 商戶工作台資料（RLS 限定所屬租戶）         |

Swagger 文件：`http://localhost:3001/api/v1/docs`。

## 4. 自動化測試（實際執行結果）

```bash
# 建立測試庫並套用 migration（一次）
docker exec gcos-m1a1-postgres psql -U gcos -d postgres -c "CREATE DATABASE gcos_test;"
docker exec -i gcos-m1a1-postgres psql -U gcos -d gcos_test -v ON_ERROR_STOP=1 < infrastructure/db/0001_auth_tenant.sql

# 執行全部測試（含真實 PG RLS 整合測試）
RUN_DB_TESTS=1 APP_DB_USER=gcos_app APP_DB_PASSWORD=gcos_app_dev_only \
POSTGRES_HOST=127.0.0.1 POSTGRES_PORT=5432 POSTGRES_DB=gcos_dev pnpm test
```

**結果：全數通過**（api 14／web 1／worker 1／contracts 全過）。整合測試涵蓋：

- 註冊成功且 Tenant + OWNER Membership + Profile 交易一致。
- 重複郵箱註冊被拒（409），不產生第二個 Tenant。
- 正確密碼登入成功／錯誤密碼拒絕（401）。
- session 只存 token 雜湊、不含明文。
- 登出撤銷 session。
- **RLS 租戶隔離**：A 租戶上下文讀不到 B 租戶資料（0 rows）。
- **fail-closed**：未設租戶上下文時 `gcos_tenant_id()` 為 NULL、查不到任何列。

## 5. 手動／端到端驗證項目（實際通過）

| 項目                                  | 結果              |
| ----------------------------------- | --------------- |
| 註冊成功（真實寫庫）                          | ✅               |
| 重複帳號註冊被拒                            | ✅ 409           |
| 登入成功／錯誤密碼拒絕                         | ✅ / ✅ 401       |
| 未登入訪問 Dashboard                     | ✅ 307 導向登入      |
| 使用者只訪問所屬 Tenant                     | ✅               |
| 偽造 tenant_id（header/query/body）無法越權 | ✅ 仍回自身租戶        |
| 登出後舊 cookie 失效                      | ✅ 401           |
| 註冊→登入→Dashboard 全流程（瀏覽器渲染截圖）        | ✅               |
| Next.js 不直連 DB、不含業務規則               | ✅ 僅 rewrites 代理 |

## 6. 品質與合規

- `pnpm typecheck`、`pnpm lint`、`pnpm format`、`pnpm test`（含 DB 整合）：**全通過**。
- `pnpm verify:baseline`：**PASS（21 baseline files verified OK）**。
- 凍結檔 `docs/04/05/06/07/12/14`、PRD v2.2、M1-A.1 契約 `payment.ts`/`openapi.m1a1.yaml` 雜湊**全部未變**。
- 無真實密鑰進原始碼／Git；`.env` 已 gitignore，僅 `.env.example` 入庫。
- 未建立 SQL/Migration/表/索引以外的 Payment 相關物件；未接入 Airwallex；未改 M0 凍結文件。

## 7. 已知取捨與後續

- **登入時的租戶解析**：bootstrap 階段無租戶上下文，採「兩步解析」（先以 `app.user_id` 讀 membership 得 tenant_id，再設租戶上下文讀 tenant/profile）；未使用 SECURITY DEFINER，保持 FORCE RLS 語義一致。
- **郵箱枚舉**：註冊重複與登入失敗均回籠統訊息，降低枚舉風險；完整郵箱驗證（AUTH-002）與限流為後續切片。
- **Navigation 模組**：商品／訂單／設定僅佔位，明確「未開放」。
- 本輪**未建立 Git commit**（依指示）；HEAD 仍為 `c7e30619a0a124d9cc1e9e253604cdde995f3dbd`。
