# GCOS PostgreSQL 16 容器 Exited (255) 只读诊断报告

- 报告文件：`docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_EXIT_DIAGNOSTIC_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-PG16-CONTAINER-EXIT-DIAGNOSTIC-001`
- 任务类型：AUTHORIZED READ-ONLY CONTAINER DIAGNOSTIC
- 授权状态：APPROVED
- 授权人：GCOS 创始人
- 授权日期：2026-11-29
- 诊断时间：2026-11-29 15:55:58 – 15:58:50 +0800
- 最终状态：**PASS — EXIT DIAGNOSTIC COMPLETED**

> 本报告只完成只读诊断。容器未恢复、未启动；数据库未被连接，不能据此声称数据库可用。

---

## 一、目标容器身份核验

| 项目 | 基线 | 实测 | 结果 |
|---|---|---|---|
| Container | `gcos-mvp05-s2-pg16-test` | `/gcos-mvp05-s2-pg16-test` | PASS |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 完全一致 | PASS |
| Image | `postgres:16.6` | `postgres:16.6` | PASS |
| Image ID | `sha256:557fea37…` | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | PASS |
| Image Digest | `postgres@sha256:557fea…` | `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | PASS |
| Volume | `gcos-mvp05-s2-pg16-test-data` | 存在，Driver=`local` | PASS |
| Database | `gcos_mvp05_s2_test` | 未连接数据库，未验证运行态 | NOT CHECKED — 超出授权 |

资源身份全部匹配，未触发身份不匹配停止条件。

---

## 二、Docker Engine 当前状态

| 项目 | 实测 |
|---|---|
| Docker Client | 29.9.3 |
| Docker Server / Engine | 29.9.3 |
| Docker Desktop | 4.99.0 (245822) |
| Context | `desktop-linux *`，`npipe:////./pipe/dockerDesktopLinuxEngine` |
| Containers | 1，Running=0，Stopped=1 |
| Images | 1 |
| Storage Driver | overlayfs |
| Kernel | 6.18.58.1-microsoft-standard-WSL2 |
| OSType | linux |
| `com.docker.service` | Stopped / Manual |

Docker Engine 当前可管理原容器元数据；服务 `com.docker.service` 虽为 Stopped，但 Desktop backend/Engine 已运行。

---

## 三、容器 State / 配置元数据

| 字段 | 值 |
|---|---|
| Status | `exited` |
| ExitCode | `255` |
| Error | 空字符串 |
| StartedAt | `2026-11-28T05:08:53.101153968Z` |
| FinishedAt | `2026-11-29T07:45:35.159087778Z`（本地时间 15:45:35 +0800） |
| OOMKilled | `false` |
| RestartCount | `0` |
| Pid | `0` |
| Health | `starting` |
| RestartPolicy | `{"Name":"no","MaximumRetryCount":0}` |
| Entrypoint | `["docker-entrypoint.sh"]` |
| Cmd | `["postgres"]` |
| PortBindings | `5432/tcp -> 127.0.0.1:55432` |
| Mounts | `gcos-mvp05-s2-pg16-test-data` → `/var/lib/postgresql/data`，RW=true；bind mount `.gcos_pg16_env` → `/docker-entrypoint-initdb.d`，ro |

`Error` 为空、`OOMKilled=false`、无自动重启记录；`ExitCode=255` 是容器 PID 1 的非零通用退出码，本身不能定位具体根因。

---

## 四、容器日志关键错误（已脱敏）

脱敏处理结果：`REDACTION_COUNT=0`，未发现需要脱敏的密码/Token/连接串模式；原始敏感日志未复制到普通报告目录。完整脱敏日志见证据文件。

关键日志事实：

| 时间（UTC） | 日志内容 | 性质 |
|---|---|---|
| 2026-11-28 05:08:53 | `database system is ready to accept connections` | 初始化后正常启动 |
| 2026-11-28 05:08:54 | `received fast shutdown request` / `database system is shut down` | 初始化流程中的临时关闭与重启，随后再次 ready |
| 2026-11-28 05:22–08:45 | 多条历史 ERROR：SQL 表达式/对象不存在/参数超限时历史诊断查询错误 | 早期调试/核验过程中的查询错误 |
| 2026-11-28 08:52:29 | `ERROR: FAIL: gcos_test_admin has MEMBER/USAGE on a high-privilege Owner` | 历史 G12-3 断言失败，SQLSTATE 55000 |
| 日志末尾 | 最后一条为 2026-11-28T08:52:29Z 的 G12-3 断言错误文本 | 没有 2026-11-29 07:45:35Z 退出时刻的日志 |

重要观察：**日志中没有在 FinishedAt 时刻出现 PostgreSQL 的 `received fast shutdown request`、`FATAL`、`PANIC`、OOM 或数据目录损坏类日志**。日志末尾早于容器结束时间约 23 小时。

---

## 五、Docker Engine 事件

只读查询窗口：

- `2026-11-28T00:00:00Z` → `2026-11-29T07:57:00Z`，按目标 Container ID 过滤；
- `2026-11-29T07:40:00Z` → `2026-11-29T07:50:00Z`，不过滤。

两次查询均无输出，退出码 0。

解释：Docker events 通常不跨 Engine 重启持久化。由于目标容器结束时间落在 Docker Desktop 重启窗口附近，历史事件可能已随 Engine 重启丢失。因此“未查询到事件”不能证明没有发生过 stop/kill/shutdown 操作，只能说明当前 Engine 中无可用事件记录。

---

## 六、数据卷与挂载核验

| 项目 | 结果 |
|---|---|
| 卷存在性 | PASS — `gcos-mvp05-s2-pg16-test-data` |
| Driver / Scope | `local` / `local` |
| CreatedAt | `2026-11-28T05:08:52Z` |
| Mountpoint | `/var/lib/docker/volumes/gcos-mvp05-s2-pg16-test-data/_data` |
| 挂载到容器 | `/var/lib/postgresql/data`，RW=true，Driver=local，Mode=z |
| Labels / Options | null / null |

元数据层面未发现卷缺失、错挂、只读误挂或被替换迹象。

---

## 七、退出原因分析

### 7.1 已证实事实

1. 容器在 `2026-11-29T07:45:35.159087778Z` 结束，退出码 255。
2. Docker Desktop 相关进程启动时间为 `2026-11-29 15:45:31 +0800`，即 `2026-11-29T07:45:31Z`，比容器 FinishedAt 早约 4 秒。
3. 容器日志末尾停在 `2026-11-28T08:52:29Z`，退出时刻没有 PostgreSQL 正常关闭或崩溃日志。
4. `OOMKilled=false`、`Error` 为空、`RestartCount=0`、RestartPolicy 为 `no`。
5. 容器、镜像、镜像 Digest、数据卷和挂载关系均与基线一致。
6. Docker events 当前无历史记录可用。

### 7.2 高置信度推断（非最终证明）

容器退出最可能与 Docker Desktop / Docker Engine 重启有关，而不是 PostgreSQL 内部崩溃或数据卷配置错误。时间是强关联证据：Desktop 进程启动比容器 FinishedAt 仅早约 4 秒；同时日志中没有数据库自身的 FATAL/PANIC/OOM 或关闭记录。

退出码 255 可能来自 Docker Desktop 重启时对运行中容器的终止/信号传播，但缺少持久化 events 与退出时刻日志，无法证明具体信号或由哪个组件发出。

### 7.3 可排除或低可能方向

- **OOM 杀进程**：`OOMKilled=false`，无 OOM 日志，可能性低。
- **数据卷错挂/只读**：卷存在且 RW=true，挂载路径正确，可能性低。
- **镜像变更**：镜像 ID 与 Digest 完全一致，排除。
- **历史 G12-3 断言导致容器退出**：该断言错误发生在 2026-11-28 08:52:29Z，早于退出约 23 小时，且之后无退出日志；它是历史客户端查询错误，不是容器 PID 1 退出事件。

---

## 八、数据卷损坏迹象判断

- 卷元数据存在且未发现异常；
- 挂载关系正确，非只读误挂；
- 日志中未发现数据目录损坏、WAL 损坏、checksum failure、PANIC 或 recovery failure 类记录；
- 但本任务禁止连接数据库、禁止进入容器，无法读取数据库内部状态或执行一致性检查。

结论：**无法判断数据卷内容是否损坏**。只能说明未发现元数据或日志层面的损坏迹象，不能证明数据内容完整。

---

## 九、本轮实际执行与未执行操作

### 已执行（只读）

- `docker inspect`（目标容器、镜像、数据卷）；
- `docker logs`（完整输出，经脱敏器处理后落盘）；
- `docker events`（限定过去时间窗口，只读查询）；
- `docker version` / `docker info` / `docker context ls`；
- Docker Desktop 进程启动时间与 `com.docker.service` 状态读取。

### 未执行

- 未启动、停止、重启、删除或重建容器；
- 未进入容器，未执行 `docker exec`；
- 未连接 PostgreSQL，未执行 SQL/Migration；
- 未重跑 G12、T1–T12 或其他测试；
- 未修改容器、镜像、数据卷、Docker 配置、系统服务、网络或安全策略；
- 未修改应用源码、环境变量或密码文件；
- 未执行 prune、清理、恢复或修复操作；
- 未输出明文密码、Token 或敏感环境变量。

---

## 十、证据文件与 SHA-256 清单

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_EXIT_DIAGNOSTIC_REPORT.md` |
| 原始只读证据 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_EXIT_DIAGNOSTIC_RAW_EVIDENCE.log` |
| 脱敏容器日志 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_EXIT_DIAGNOSTIC_LOGS_REDACTED.log` |
| 脱敏器脚本 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_EXIT_DIAGNOSTIC_REDACTOR.py` |
| SHA-256 清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_PG16_CONTAINER_EXIT_DIAGNOSTIC_SHA256.csv` |

---

最终状态：**PASS — EXIT DIAGNOSTIC COMPLETED**

完成后立即停止。容器仍为 `Exited (255)`；任何启动容器、数据恢复、数据库连接或后续测试均须另行取得创始人明确授权。
