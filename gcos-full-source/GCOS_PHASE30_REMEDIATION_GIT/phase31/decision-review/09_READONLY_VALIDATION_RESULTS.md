# 09 只读验证结果（五项决策前置基线）

任务：`GCOS-PHASE31-PRESTART-FIVE-DECISIONS-READONLY-001`
审计员：`p30-auditor`
核验日期：2026-12-13
纪律：本报告只记录**本次实际执行的只读命令及其原始输出**。他人报告的 `PASS` 不自动等于本次独立 PASS；凡未执行者明确写"未运行"。

---

## 1. GitHub 基线与 ls-remote

### 1.1 Git 仓库定位
```
$ cd <workspace> && git rev-parse HEAD
fatal: not a git repository (or any of the parent directories): .git
$ find . -maxdepth 4 -name ".git" -type d
./GCOS_PHASE30_REMEDIATION_GIT/.git
```
结论：工作区根目录**不是 Git 仓库**；Git 证据只能取自交付副本。

### 1.2 本地 HEAD / remote / 干净度
```
$ cd GCOS_PHASE30_REMEDIATION_GIT
$ git remote -v
origin  https://github.com/kelander091190-netizen/gcos.git (fetch)
origin  https://github.com/kelander091190-netizen/gcos.git (push)
$ git rev-parse HEAD
2c65f7bc41d21551c1d9fe04b79ce10f044dd532
$ git branch --show-current
main
$ git status --short | wc -l
0
```
**原始结果**：HEAD = `2c65f7b…`，分支 `main`，工作区 0 处变更（干净）。

### 1.3 ls-remote
```
$ git ls-remote origin HEAD refs/heads/main
2c65f7bc41d21551c1d9fe04b79ce10f044dd532        HEAD
2c65f7bc41d21551c1d9fe04b79ce10f044dd532        refs/heads/main
```
**原始结果**：远端 HEAD 与 `refs/heads/main` 均为基线 SHA，与本地 HEAD 一致。

### 1.4 GitHub MCP 交叉核验
- `get_commit(owner=kelander091190-netizen, repo=gcos, sha="2c65f7bc…", detail=none)` → 返回同一 SHA，message `GCOS Phase30 delivery gate final wording`，author/committer `GCOS Delivery <gcos-delivery@local.invalid>`，date `2026-12-12T21:45:49Z`。
- `get_commit(sha="main")` → 返回同一 SHA `2c65f7bc…`。
- **结论**：本地 HEAD、ls-remote、GitHub API 三方一致，基线 `2c65f7bc…` 成立。

---

## 2. 本地 / GitHub 差异（关键披露）

### 2.1 GitHub main 根目录实际内容（MCP `get_file_contents(path="/", ref="main")`）
```
00_AUDIT_README.md, 01_SAVE_STATE_MACHINE.md, 02_BROWSER_TEST_SCRIPT.md,
03_TEST_EVIDENCE.md, 04_SOURCE_CODE_DIFF.md, 05_REMAINING_GAPS.md,
06_INTEGRITY_MANIFEST.txt, evidence/, phase29/, phase30/
```
即 GitHub main **只是审计交付仓库**，不含 `apps/`、`infrastructure/`、`packages/`、`docs/` 业务树。

### 2.2 phase31 文档存在性（必须披露）
```
本地：
  docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md   (4407 bytes)
  docs/internal-readiness/phase31/01_PHASE31_STATUS.md           (2576 bytes)
GitHub MCP get_file_contents(path="docs/internal-readiness/phase31", ref="main")
  → Failed to get file contents. The path does not point to a file or directory,
    or the file does not exist in the repository.
交付副本 git cat-file -e HEAD:docs/internal-readiness/phase31/00_...md
  → NOT_TRACKED
```
**结论**：两份 phase31 文档本地真实存在，**GitHub main 不存在且未被跟踪**。任何把二者当作"已交付到 GitHub"的说法均不成立。

### 2.3 业务源码在 GitHub 的归属
```
git cat-file -e HEAD:<path> 逐项结果：
  infrastructure/db/0044_subscription_usage_and_incident.sql        → NOT_TRACKED
  apps/api/src/unified/subscription.controller.ts                   → NOT_TRACKED
  apps/web/src/app/dashboard/website/editor/page.tsx                → NOT_TRACKED
  phase30/final-entry-closure/00_PHASE30_FINAL_CLOSURE_REPORT.md    → TRACKED
```
```
$ git log -1 --format='%H %s' -- phase30/final-entry-closure/00_PHASE30_FINAL_CLOSURE_REPORT.md
b9a9e19d8f43ee17af3e8eb2e231d90b659bc2e4 GCOS Phase30 final entry integrity closure
```
**结论**：所有业务源码/Migration 无 GitHub commit 可归属；Phase30 最终交付文档可归属于 `b9a9e19d…`。

---

## 3. 0043 / 0044 / 0045 SHA256（本次实跑 sha256sum）

```
fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac  infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql
65df65ef76e4b7871b5887f484d58158679efb39a5ba1ea8e7b4b603d8c8c53d  infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.down.sql
a4424bc005335b14f471cdf8d8d03b359311ce320d016d7841f06188e8b97a24  infrastructure/db/0044_subscription_usage_and_incident.sql
cf4d70c76ec854dea9a83db00afc891e2eb78994d97faf7be6bd8f04cf46e3eb  infrastructure/db/0044_subscription_usage_and_incident.down.sql
a058b868f30a83062e6c527cdd92fac84a418fc8cddc656d3e8fe630e4391a79  infrastructure/db/0045_platform_owner_revoke_session_privilege.sql
502c42ddc028c4558ee77c020ae48e3c64b2575daf64f79ce8acc2670f0971f6  infrastructure/db/0045_platform_owner_revoke_session_privilege.down.sql
```
`ls infrastructure/db/0046*` → `No such file or directory`（0046 NOT_FOUND）。

---

## 4. 冻结四哈希（本次独立核验）

```
$ sha256sum apps/api/src/auth/session.guard.ts \
            apps/api/src/platform/platform.guard.ts \
            packages/contracts/src/payment-state-machine.ts \
            infrastructure/db/0043_phase20_core_persistence_and_buyer_commerce.sql
ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de  apps/api/src/auth/session.guard.ts
1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81  apps/api/src/platform/platform.guard.ts
b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9  packages/contracts/src/payment-state-machine.ts
fec919d2f43b8d409dcdd304412e72b2fa79d71cceb7f3ea8b6e024699f61fac  infrastructure/db/0043_...sql
```
四个哈希与 `docs/internal-readiness/phase24/PHASE24_FROZEN_HASH_REPORT.md` 及 `docs/internal-readiness/phase20/evidence/P20_FROZEN_HASHES.txt` 声称值一致。
**注意**：这是一致性核验，不是对"语义未被修改"的独立证明；本次未做函数级 diff。

---

## 5. 隔离 PG16 只读查询（仅 SELECT，无写操作）

### 5.1 容器与连接
```
$ docker ps --format '{{.Names}}\t{{.Image}}\t{{.Status}}'
gcos-migverify-pg16        postgres:16.6   Up 37 hours
gcos-rt-redis              redis:7-alpine  Up 33 hours
gcos-mvp05-s2-pg16-test    postgres:16.6   Up 33 hours (healthy)
$ docker exec gcos-migverify-pg16 sh -c 'env | grep -E "^POSTGRES_(USER|DB)="'
POSTGRES_USER=migadmin
POSTGRES_DB=postgres
$ command -v psql     # 宿主机
psql NOT_FOUND
```
宿主机无 `psql`，改用容器内 `/usr/bin/psql`（只读路径）。

### 5.2 只读查询结果
```
$ docker exec gcos-migverify-pg16 psql -U migadmin -d postgres -Atc \
  "SELECT datname FROM pg_database WHERE datistemplate=false ORDER BY 1"
gcos_full_mig_verify_008
postgres

$ docker exec gcos-migverify-pg16 psql -U migadmin -d gcos_full_mig_verify_008 -Atc \
  "SELECT table_schema||'.'||table_name FROM information_schema.tables \
   WHERE table_name LIKE 'gcos_%' ORDER BY 1"
(无输出)

$ docker exec gcos-migverify-pg16 psql -U migadmin -d gcos_full_mig_verify_008 -Atc \
  "SELECT count(*) FROM public.gcos_migration_ledger_v2"
ERROR:  relation "public.gcos_migration_ledger_v2" does not exist
LINE 1: SELECT count(*) FROM public.gcos_migration_ledger_v2

$ docker exec gcos-migverify-pg16 psql -U migadmin -d gcos_full_mig_verify_008 -Atc \
  "SELECT count(*) FROM information_schema.tables \
   WHERE table_name IN ('merchant_subscription','merchant_subscription_event',\
   'usage_event','ops_incident','ops_incident_event')"
0

$ docker exec gcos-migverify-pg16 psql -U migadmin -d gcos_full_mig_verify_008 -Atc \
  "SELECT table_schema||'.'||table_name FROM information_schema.tables \
   WHERE table_name ILIKE '%ledger%' OR table_name ILIKE '%migration%' ORDER BY 1"
public.ledger_recovery_task
```
**原始结论**：隔离验证库 `gcos_full_mig_verify_008` 中 **没有 migration ledger 表、没有 0044 的五张目标表、没有 `gcos_%` 前缀控制表**；仅有 `public.ledger_recovery_task`（商业域，非迁移账本）。
**注意**：本次未枚举 `gcos-mvp05-s2-pg16-test` 容器内的 30+ 个历史库逐一查账本；不能据此断言"全部隔离库均无账本表"。

---

## 6. 源码行号只读核验（摘要，详见文件 08）

| 检查项 | 命令要点 | 原始结果 |
|---|---|---|
| unified controllers 存在 | `wc -l` + `grep -n '@Controller\|SessionGuard\|PlatformGuard'` | subscription 136 行、usage 72 行、incident 90 行，均存在 |
| OPS 默认模式 | `cat -n ops-persistence-mode.ts` | `:17` `(env[…] ?? 'memory')`，`:21` 非法值抛 `OPS_PERSISTENCE_MODE_INVALID` |
| ops 默认绑定 | `sed -n '50,80p' ops.module.ts` | 六个 `InMemory*` 提供者 + `useExisting`，`OPS_READ_STORE` useFactory |
| 账本上限 | `grep -n '24\|48' *ledger*.sql` | v2 `:15` UP/DOWN 1..24；v2 `:653` 0001-0022, 48 rows |
| 归档前端 | `find docs/internal-readiness -ipath '*subscription*' -o -ipath '*incident*'` | 3 个文件（subscription page 393 行、incidents page 228 行、subscription-api 199 行） |
| 当前前端路由 | `find apps/web/src/app -ipath '*subscription*' -o -ipath '*incident*' -o -ipath '*usage*'` | 无输出（NOT_FOUND） |

---

## 7. 未执行项目（明确清单）

以下项目**本次一律未执行**，不得由任何报告声称替代：

1. **未实施 Phase31 任何功能**（31.1–31.7 全部未动）。
2. **未执行任何 Migration**（0043/0044/0045/0046 的 Up 或 Down 均未跑；0046 文件本身不存在）。
3. **未做写查询**：所有 PG16 交互均为 `SELECT` / `information_schema` 读取；未 INSERT/UPDATE/DELETE/CREATE/ALTER/DROP。
4. **未切换运行模式**：未设置或改动 `OPS_PERSISTENCE_MODE`，未做 memory→shadow/postgres cutover。
5. **未跑生产**：未连接生产库，未触碰 `<BACKUP_ROOT>\CURRENT`（备份 CURRENT 未更新）。
6. **未 git commit / push**：未改动 Git 交付副本，HEAD 仍为 `2c65f7b…`，工作区仍干净。
7. **未运行 typecheck**：未执行 `pnpm --filter ... typecheck`（未运行）。
8. **未运行测试**：未执行 vitest / e2e / 任何 test（未运行）。
9. **未运行 Phase31 E2E / 浏览器验证**（未运行）。
10. **未做 0044 Down 实跑验证**：仅确认 down 文件存在与哈希固定，**Down 是否正确未验证**。
11. **未做冻结文件函数级 diff**：仅哈希一致，语义未变未独立证明。
12. **未枚举全部隔离库**：`gcos-mvp05-s2-pg16-test` 内 30+ 历史库未逐一查验账本状态（无声明必要，故未做）。

## 8. 失败与阻塞原因

- 工作区根目录无 `.git`：Git 基线改用 `GCOS_PHASE30_REMEDIATION_GIT` 交付副本；该副本只跟踪审计交付物，**不含业务源码**，故所有源码的"所属 GitHub commit"只能记 `NOT_TRACKED_ON_GITHUB_MAIN`。
- 宿主机无 `psql`：改用容器内 psql 只读查询，成功获取隔离库状态。
- 无可用的 DB 连接凭据指向"生产/商业 enforce"库，且任务明令禁止写操作与切模式：因此 0043/0044/0046 的执行条件只能判定为"文件就绪 / 库内未执行"，不能判定为"可执行授权已具备"。
- 会话曾中断，本次为重新落盘；`10_SHA256_MANIFEST.txt` 按 team-lead 指示**由 team-lead 在 12 份齐备后统一重算**，本次未生成。

## 9. 明确的其他说明

- `docs/internal-readiness/phase31/00_PHASE31_AUDIT_SYNTHESIS.md` 与 `01_PHASE31_STATUS.md` 的 `PHASE31_FINAL_RESULT = NOT_STARTED` 属**他人报告声称**，本次未独立验证 Phase31 实施状态（仅验证文档本地存在、GitHub 不存在）。
- Phase30 最终交付目录 `docs/internal-readiness/phase30/final-entry-closure/` 的 PASS 声明属**他人报告声称**；本次只核验了文件存在、Git 跟踪关系与一份文档哈希，未复跑其 E2E。
