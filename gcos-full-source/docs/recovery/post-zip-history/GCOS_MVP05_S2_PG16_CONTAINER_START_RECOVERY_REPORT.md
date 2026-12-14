# GCOS PostgreSQL 16 原容器启动与自动 Crash Recovery 报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_START_RECOVERY_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-PG16-CONTAINER-START-RECOVERY-001`
- 任务类型：AUTHORIZED ORIGINAL CONTAINER START + AUTOMATIC CRASH RECOVERY
- 授权状态：APPROVED
- 授权人：GCOS 创始人
- 授权日期：2026-11-29
- 执行时间：2026-11-29 16:06:52 – 16:07:42 +0800
- 最终状态：**PASS — ORIGINAL POSTGRESQL CONTAINER STARTED AND HEALTHY**

> 本报告只证明原容器已启动、PostgreSQL 自动 Crash Recovery 完成且既有 Healthcheck 为 healthy。不证明数据库内容完整性、Migration 状态、G12 结果或应用集成状态。

---

## 一、目标资源身份核验

| 项目 | 基线 | 实测 | 结果 |
|---|---|---|---|
| Container | `gcos-mvp05-s2-pg16-test` | `/gcos-mvp05-s2-pg16-test` | PASS |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 完全一致 | PASS |
| Image | `postgres:16.6` | `postgres:16.6` | PASS |
| Image ID | `sha256:557fea37…` | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | PASS |
| Volume | `gcos-mvp05-s2-pg16-test-data` | 存在，Driver=local，Scope=local | PASS |
| Database | `gcos_mvp05_s2_test` | 未连接数据库，未验证运行态 | NOT CHECKED — 超出授权 |
| Port | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | PASS |

资源身份全部匹配，未触发 BLOCKED 条件，未启动其他容器。

---

## 二、启动前状态

| 字段 | 值 |
|---|---|
| 核验时间 | 2026-11-29 16:06:52 +0800 |
| Docker Engine | Client 29.9.3 / Server 29.9.3 / Docker Desktop 4.99.0 (245822) |
| Engine 概览 | Containers=1，Running=0，Stopped=1，Images=1 |
| 容器状态 | `exited` |
| ExitCode | 255 |
| Health | `starting` |
| StartedAt（旧） | `2026-11-28T05:08:53.101153968Z` |
| FinishedAt（旧） | `2026-11-29T07:45:35.159087778Z` |
| OOMKilled | false |
| RestartCount | 0 |
| Mounts | 原卷挂载 `/var/lib/postgresql/data`，RW=true；`.gcos_pg16_env` 只读 bind 至 `/docker-entrypoint-initdb.d` |

---

## 三、启动命令与退出码

| 项目 | 值 |
|---|---|
| 命令 | `docker start gcos-mvp05-s2-pg16-test` |
| 执行次数 | **1 次** |
| 命令前时间 | 2026-11-29 16:07:05 +0800 |
| 命令后时间 | 2026-11-29 16:07:09 +0800 |
| stdout | `gcos-mvp05-s2-pg16-test` |
| ExitCode | 0 |

未重试、未使用 Compose、未创建替代容器。

---

## 四、Crash Recovery 日志与结果

日志脱敏计数为 **0**；未发现需要脱敏的密码、Token 或连接串。完整脱敏日志见证据文件。

本次启动新增日志（UTC）：

```text
2026-11-29T08:07:09.730Z PostgreSQL Database directory appears to contain a database; Skipping initialization
2026-11-29T08:07:09.838Z starting PostgreSQL 16.6 ...
2026-11-29T08:07:09.838Z listening on IPv4 address "0.0.0.0", port 5432
2026-11-29T08:07:09.847Z listening on Unix socket "/var/run/postgresql/.s.PGSQL.5432"
2026-11-29T08:07:09.852Z database system was interrupted; last known up at 2026-11-28 08:48:59 UTC
2026-11-29T08:07:10.102Z database system was not properly shut down; automatic recovery in progress
2026-11-29T08:07:10.104Z redo starts at 0/1BFBE28
2026-11-29T08:07:10.104Z invalid record length at 0/1BFBF10: expected at least 24, got 0
2026-11-29T08:07:10.104Z redo done at 0/1BFBED8 ... elapsed: 0.00 s
2026-11-29T08:07:10.108Z checkpoint starting: end-of-recovery immediate wait
2026-11-29T08:07:10.119Z checkpoint complete: wrote 3 buffers ... lsn=0/1BFBF10
2026-11-29T08:07:10.122Z database system is ready to accept connections
```

判定：

- `Skipping initialization`：识别到既有数据目录，未重新初始化。
- `automatic recovery in progress` → `redo starts` → `redo done`：PostgreSQL 自动 Crash Recovery 完成。
- `invalid record length ... expected at least 24, got 0` 是 WAL 末端正常边界标记，随后立即 `redo done`，不是 WAL 损坏错误。
- `checkpoint complete` 后 `database system is ready to accept connections`：数据库正常开放连接。
- 本次启动日志中未出现 `FATAL`、`PANIC`、`checksum failure`、corrupt 或数据目录损坏错误。
- 日志中更早的 2026-11-28 历史 ERROR（包括 G12-3 断言失败）属于历史客户端查询错误，不是本次启动错误。

---

## 五、启动后容器状态与 Health

| 检查时间 | 结果 |
|---|---|
| 2026-11-29 16:07:22 +0800 | `STATUS=running`，`RUNNING=true`，`EXITCODE=0`，`HEALTH=healthy`，`PID=386`，`RestartCount=0` |
| 2026-11-29 16:07:42 +0800 | 仍为 `running` / `healthy`，`docker ps` 显示 `Up 33 seconds (healthy)` |

- 使用容器既有 Healthcheck 结果，未修改 Healthcheck 配置。
- 未仅凭 Running 判定健康；同时确认 `HEALTH=healthy` 且 PostgreSQL 日志明确 `database system is ready to accept connections`。
- Engine 概览：Containers=1，Running=1，Stopped=0。

---

## 六、数据卷与挂载关系核验

| 项目 | 结果 |
|---|---|
| 卷存在性 | PASS |
| Name / Driver / Scope | `gcos-mvp05-s2-pg16-test-data` / `local` / `local` |
| Mountpoint | `/var/lib/docker/volumes/gcos-mvp05-s2-pg16-test-data/_data` |
| 容器挂载 | `/var/lib/postgresql/data`，RW=true，Driver=local，Mode=z |
| 初始化脚本挂载 | `.gcos_pg16_env` → `/docker-entrypoint-initdb.d`，ro |
| 端口 | `127.0.0.1:55432 -> 5432/tcp` |

未删除、替换、清理或手动修改数据卷。

---

## 七、异常与风险分析

| 项目 | 结论 |
|---|---|
| 启动命令 | 成功，退出码 0 |
| 自动 Crash Recovery | 完成，redo done 并 checkpoint complete |
| PostgreSQL 就绪 | 日志明确 ready to accept connections |
| 容器稳定性 | 两次检查均 Running，Health healthy |
| FATAL/PANIC/WAL/checksum | 本次启动未出现 |
| 历史错误 | 2026-11-28 的历史 ERROR 不作为本次启动错误 |
| 数据内容完整性 | **未验证**；本任务禁止连接数据库与执行 SQL |
| Migration / G12 / 应用集成 | **未验证**；须按各自授权执行 |

风险：容器已运行且健康，但不等于数据库内容、Migration 账本或应用数据完整性已经验收。

---

## 八、实际执行与未执行操作

### 已执行

- 启动前只读核验：Engine、容器、镜像、数据卷、挂载、状态；
- 一次 `docker start gcos-mvp05-s2-pg16-test`；
- 启动后只读检查：`docker inspect`、`docker ps`、`docker logs`、`docker version/info`；
- 日志脱敏后落盘。

### 未执行

- 未第二次启动；未停止、重启、删除或重建容器；
- 未进入容器，未执行 `docker exec`；
- 未连接 PostgreSQL，未执行 SQL；
- 未执行 Migration、G12、T1–T12 或其他测试；
- 未修改 PostgreSQL 配置、角色、权限、密码或环境变量；
- 未执行 `initdb`、`pg_resetwal` 或人工修复；
- 未修改 Docker Engine、系统服务、网络或安全策略；
- 未执行 prune、清理或恢复脚本；
- 未连接生产环境。

---

## 九、证据文件与 SHA-256 清单

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_START_RECOVERY_REPORT.md` |
| 原始只读与启动证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_START_RECOVERY_RAW_EVIDENCE.log` |
| 脱敏容器日志 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_START_RECOVERY_LOGS_REDACTED.log` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_START_RECOVERY_SHA256.csv` |

---

最终状态：**PASS — ORIGINAL POSTGRESQL CONTAINER STARTED AND HEALTHY**

任务完成后立即停止。后续数据库只读核验、G12、T1–T12 与应用集成测试均须另行授权。
