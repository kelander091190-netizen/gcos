# GCOS-MVP05-S2-CART-POSTGRES-16-6-ISOLATED-ENVIRONMENT-PROVISIONING-001 — EXECUTION REPORT

- 任务编号：`GCOS-LOCAL-POSTGRES-16-6-ISOLATED-ENVIRONMENT-PROVISIONING-001`
- 任务序号：23
- 报告日期：2026-11-28 13:11 +0800
- 执行窗口：2026-11-28 05:08–05:11 UTC（13:08–13:11 +0800）
- 前置状态：21 号 BLOCKED；22 号 BLOCKED；Docker 只读检查 PASS；本任务为一次性隔离测试环境准备
- 任务类型：ONE-TIME ISOLATED TEST ENVIRONMENT PROVISIONING
- 授权范围：允许拉取官方镜像、创建一次性容器/卷/数据库/测试账户并验证连接；禁止 Migration 0014、GCOS 业务 SQL、T1–T12 集成测试、CartModule 切换
- 最终状态：**PASS — POSTGRESQL 16.6 ISOLATED TEST ENVIRONMENT READY**

## A. 执行摘要

本轮已在 Docker Desktop daemon 可连接的前提下，完成一次性 PostgreSQL 16.6 隔离测试环境准备，并证明其身份、版本、网络边界、数据卷、账户权限与本机应用侧连接能力。

结论：

- 官方镜像 `postgres:16.6` 拉取成功，固定 digest 为 `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36`。
- 最终容器 `gcos-mvp05-s2-pg16-test` 处于 `running|healthy`，ID 为 `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273`。
- 端口仅绑定 `127.0.0.1:55432 -> 5432/tcp`，未使用 `0.0.0.0`，无公网暴露。
- 数据卷 `gcos-mvp05-s2-pg16-test-data` 独立挂载至 `/var/lib/postgresql/data`，与 GCOS 工作区、备份仓库、生产/云端数据库无连接路径。
- PostgreSQL 版本经容器内查询为 `16.6 (Debian 16.6-1.pgdg120+1)`。
- 测试库 `gcos_mvp05_s2_test` 已创建，所有者为 `gcos_test_app`。
- 应用测试账户 `gcos_test_app` 权限为 `rolcanlogin=t, rolsuper=f, rolbypassrls=f, rolcreatedb=f, rolcreaterole=f`，符合后续 RLS 验证所需的最小权限边界。
- 从 `apps/api` 使用本机 `pg` 客户端连接成功，返回 `HOST_CONNECT_OK server_version=16.6 (Debian 16.6-1.pgdg120+1)`。
- GCOS 工作区 42 项冻结文件 SHA-256 全部 SAME；敏感信息扫描 `SECRET_LEAK_COUNT=0`。
- 本轮只执行环境准备与引擎级只读系统目录查询；**未执行 Migration 0014 Up/Down，未执行 GCOS 业务表或业务 SQL，未运行 T1–T12，未切换 CartModule，未修改任何 GCOS 业务源码**。

因此，21 号任务所需的“可证明的一次性隔离 PostgreSQL 环境”前置条件现已具备；但 Migration 与集成验证仍须在独立授权任务中重新执行，不得由本报告自动推导为 PASS。

## B. 前置核对与执行前基线

| 项目 | 结果 |
|---|---|
| Docker CLI / daemon | 可连接，`docker info` 返回 `29.9.3|docker-desktop` |
| Docker Context | `desktop-linux` |
| 目标容器是否已存在 | 否 |
| 目标卷是否已存在 | 否 |
| 主机端口 `55432` 是否占用 | 否 |
| GCOS 冻结文件数 | 42 |
| 冻结文件 SHA 结果 | 全部 SAME |
| 预检日志 | `GCOS_BACKUP_SYSTEM/M24_PRECHECK_SUMMARY.json` |

本轮开始前没有复用任何既有容器、卷或数据库；全部资源均按本任务命名新建，命名带有 `gcos-mvp05-s2` / `gcos-mvp05-s2-pg16-test` 标识，便于后续一次性清理。

## C. 镜像来源与完整性

| 项目 | 结果 |
|---|---|
| 官方标签 | `postgres:16.6` |
| 规范来源 | `docker.io/library/postgres:16.6` |
| Pull 退出码 | 0 |
| Digest | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| RepoDigest | `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |
| Image ID | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` |

`docker manifest inspect postgres:16.6` 首次返回退出码 1，原因为 registry 暂时性 `Bad Gateway`；随后 `docker pull postgres:16.6` 成功，且 `docker image inspect` 对 RepoDigest 与 Image ID 给出一致 digest。该暂时性失败已被后续成功拉取和本地镜像检查覆盖，不影响镜像来源可信性。

未使用第三方镜像、未关闭 TLS/证书验证、未使用 `latest` 或未固定 digest 的不可信来源。

## D. 最终资源清单

| 资源 | 值 |
|---|---|
| 容器名 | `gcos-mvp05-s2-pg16-test` |
| 容器 ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` |
| Hostname | `gcos-pg16-test` |
| 状态 | `running` |
| 健康检查 | `healthy` |
| Restart policy | `no` |
| Label | `gcos.project=GCOS` |
| Label | `gcos.purpose=mvp05-s2-cart-pg16-test` |
| Label | `gcos.ephemeral=true` |
| 端口绑定 | `127.0.0.1:55432 -> 5432/tcp` |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` |
| 数据卷挂载 | `/var/lib/postgresql/data` |
| 初始化目录 | `C:/Users/Administrator/.gcos_pg16_env` 只读挂载至 `/docker-entrypoint-initdb.d` |
| 凭证文件 | `C:/Users/Administrator/.gcos_pg16_env/db.env`，通过 `--env-file` 使用；明文不进入日志、报告或工作区 |
| 管理用户 | `gcos_test_admin` |
| 初始数据库 | `postgres` |
| 测试数据库 | `gcos_mvp05_s2_test` |
| 测试数据库所有者 | `gcos_test_app` |
| 应用测试账户 | `gcos_test_app` |
| 时区 | `UTC` |

初始化脚本执行结果来自容器日志：

- `/usr/local/bin/docker-entrypoint.sh: running /docker-entrypoint-initdb.d/01-create-test-role-db.sh`
- `CREATE ROLE`
- `CREATE DATABASE`
- `PostgreSQL init process complete; ready for start up.`

`db.env` 虽被只读挂载到 init 目录，但 Docker entrypoint 日志明确记录 `ignoring /docker-entrypoint-initdb.d/db.env`；凭证通过 `--env-file` 注入容器环境，未在命令行或日志中输出明文密码。

## E. 命令、退出码与关键输出

| 阶段 | 命令（摘要） | 退出码 | 关键结果 |
|---|---|---:|---|
| 预检 | `docker info --format {{.ServerVersion}}\|{{.Name}}` | 0 | `29.9.3|docker-desktop` |
| 预检 | `docker context show` | 0 | `desktop-linux` |
| 镜像 | `docker manifest inspect postgres:16.6` | 1 | registry `Bad Gateway`，后续由成功 pull 覆盖 |
| 镜像 | `docker pull postgres:16.6` | 0 | `Digest: sha256:557fea...f36` |
| 镜像 | `docker image inspect ... {{index .RepoDigests 0}}` | 0 | `postgres@sha256:557fea...f36` |
| 卷 | `docker volume create gcos-mvp05-s2-pg16-test-data` | 0 | 正式卷创建成功（前两次失败卷已清理） |
| 容器 | `docker run -d ... -p 127.0.0.1:55432:5432 ... postgres:16.6` | 0 | 最终容器 ID `7078212b61c2...` |
| 容器 | `docker inspect ... {{.Id}}\|{{.State.Status}}\|{{.State.Health.Status}}` | 0 | `...|running|healthy` |
| 容器 | `docker inspect ... {{json .HostConfig.PortBindings}}` | 0 | `{"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55432"}]}` |
| 容器 | `docker inspect ... {{json .Mounts}}` | 0 | 独立数据卷 + 只读 init 目录 |
| 版本 | `docker exec ... psql -tAc "SHOW server_version;"` | 0 | `16.6 (Debian 16.6-1.pgdg120+1)` |
| 版本 | `docker exec ... psql -tAc "SELECT version();"` | 0 | `PostgreSQL 16.6 (Debian 16.6-1.pgdg120+1) ... 64-bit` |
| 权限 | `docker exec ... SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole ...` | 0 | `gcos_test_app|t|f|f|f|f` |
| 数据库 | `docker exec ... SELECT datname,pg_get_userbyid(datdba) ...` | 0 | `gcos_mvp05_s2_test|gcos_test_app` |
| 本机连接 | `node -e <inline pg client test>`（首次在 workspace root） | 1 | `Cannot find module 'pg'`，属模块解析路径问题 |
| 本机连接 | `node -e <inline pg client test>`（cwd=`apps/api`） | 0 | `HOST_CONNECT_OK server_version=16.6 (Debian 16.6-1.pgdg120+1)` |
| 安全 | 冻结 SHA / secret leak / `docker ps` 联合检查 | 0 | `FROZEN_OK=True`, `FROZEN_COUNT=42`, `SECRET_LEAK_COUNT=0`, `DOCKER_PS_EXIT=0` |

原始命令、stdout、stderr 与退出码保存在 `GCOS_BACKUP_SYSTEM/M24_PROVISION_*.json`、`GCOS_BACKUP_SYSTEM/M24_VERIFY_COMMANDS.json` 及同名 `.log` 文件中。

## F. 失败尝试与修正记录

本轮存在三次非最终态失败，均已被记录并按最小权限、非绕过方式修正：

1. **Secret 文件挂载权限不足**  
   首次容器把 Windows 文件挂载到 `/run/secrets/postgres_password`，容器内报 `/run/secrets/postgres_password: Permission denied`。该容器与卷已清理，未保留失败状态。

2. **初始化脚本 CRLF 导致 shebang 无法执行**  
   第二次容器报 `/docker-entrypoint-initdb.d/01-create-test-role-db.sh: cannot execute: required file not found`。原因是 Windows 换行使 `#!/bin/sh\r` 失效。脚本重写为 LF 后，再次清理容器与卷并重建。

3. **本机 `pg` 模块首次解析失败**  
   从 workspace root 执行 Node 连接脚本时报 `Cannot find module 'pg'`；依赖实际安装在 `apps/api`。改为在 `apps/api` 目录执行后成功，未安装新依赖、未修改锁文件。

上述失败均未导致 PASS 伪造；最终 PASS 仅建立在最终容器的 `running|healthy`、镜像 digest、版本/权限/数据库查询与本机连接重试成功之上。

## G. 连接与隔离验证

| 验证项 | 结果 |
|---|---|
| 容器内版本查询 | PASS |
| 容器内完整版本字符串 | PASS |
| 容器健康检查 | `healthy` |
| 容器网络绑定 | 仅 `127.0.0.1:55432` |
| 本机应用侧连接 | PASS（cwd=`apps/api`） |
| 独立数据卷 | PASS |
| 测试库身份 | `gcos_mvp05_s2_test|gcos_test_app` |
| 应用账户最小权限 | PASS |
| `BYPASSRLS` | 否 |
| `SUPERUSER` | 否 |
| 生产/云端/共享数据库连接 | 无 |
| 公网绑定 | 无 |

initdb 日志包含本地连接 `trust` 警告，这是官方镜像初始化阶段的默认提示；本环境没有 `0.0.0.0` 绑定，且应用侧验证使用测试账户密码与 loopback 地址。该警告不改变本轮隔离结论，但作为风险记录在第九节。

## H. 本轮 SQL 与业务边界审计

本轮**执行过**的 SQL 仅限以下几类引擎级只读查询，用于环境身份与权限验证：

- `SHOW server_version;`
- `SELECT version();`
- `SELECT rolname,rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole FROM pg_roles WHERE rolname='gcos_test_app';`
- `SELECT datname,pg_get_userbyid(datdba) FROM pg_database WHERE datname='gcos_mvp05_s2_test';`

初始化脚本创建了测试角色与测试数据库，属于本任务明确授权范围。除此之外：

| 审计项 | 结果 |
|---|---|
| 是否执行 Migration 0014 Up | **否** |
| 是否执行 Migration 0014 Down | **否** |
| 是否执行任何 GCOS Migration | **否** |
| 是否创建 GCOS 业务表 | **否** |
| 是否执行 GCOS 业务 SQL / DML / 测试数据写入 | **否** |
| 是否运行 T1–T12 集成测试 | **否** |
| 是否解除 `describe.skip` | **否** |
| 是否运行回归测试 | **否** |
| 是否切换 CartModule 到 PostgreSQL Repository | **否** |
| 是否修改 GCOS 业务源码、SQL、Migration、OpenAPI、PRD、ADR | **否** |
| 是否连接生产、云端、共享或真实商户数据库 | **否** |
| 是否使用真实支付 Provider / 密钥 / 交易 | **否** |
| 是否输出数据库密码、Token 或密钥 | **否** |
| 是否绕过安全策略或关闭 TLS 验证 | **否** |
| 是否由本报告自动推导 Migration 或 T1–T12 PASS | **否** |

## I. GCOS 冻结文件与敏感信息核验

| 项目 | 结果 |
|---|---|
| 冻结文件检查项 | 42 |
| `FROZEN_OK` | True |
| 结果 | 全部 SAME |
| `SECRET_LEAK_COUNT` | 0 |
| 最终容器 | `7078212b61c2|gcos-mvp05-s2-pg16-test|Up ... (healthy)|127.0.0.1:55432->5432/tcp` |

GCOS 工作区内的业务源码、Migration 0014 Up/Down、Cart Repository、OpenAPI、支付与治理文件均未修改。本轮新增内容仅为本报告及 `GCOS_BACKUP_SYSTEM/M24_*` 原始证据；测试凭证文件位于工作区之外的 `C:/Users/Administrator/.gcos_pg16_env/`，未进入 ZIP 总包或报告正文。

## J. 风险与维护提示

1. **一次性环境**：容器 `--restart no`。Docker Desktop、宿主机重启或手动停止后不自动恢复；后续使用前必须重新验证 `running|healthy`。
2. **数据卷保留**：容器删除不等于数据删除。`gcos-mvp05-s2-pg16-test-data` 仍保留数据库文件；任何清理都应在后续明确授权任务中执行。
3. **本地 trust 警告**：官方 initdb 对本地 Unix socket 启用 trust；本容器未开放非 loopback TCP，但仍不应将该实例用于生产或共享场景。
4. **凭证文件**：`db.env` 含明文测试密码，仅用于本一次性容器。不要复制到工作区、ZIP、Git 仓库或备份总包。
5. **官方镜像固定**：已按 digest 固定；后续若重新创建，应再次核对 digest，而不是仅凭标签。
6. **环境 PASS 不等于业务 PASS**：本任务仅证明测试环境可用；Migration、RLS、T1–T12、回归与数据清理均未验证。

## K. 下一步建议（需独立授权）

只有在创始人另行明确批准、且重新核对 21 号六项基线文件后，才可进入后续阶段：

1. 在同一已验证的一次性数据库中执行 Migration 0014 Up。
2. 检查运行态对象：表、索引、约束、RLS `ENABLE/FORCE`、策略与权限。
3. 启用并真实执行 19A 的 T1–T12 集成测试。
4. 运行约定回归测试。
5. 按授权决定是否执行 Down、删除容器/卷或保留证据。
6. 在此之前，CartModule 保持现有 InMemory 绑定，不得切换。

本报告完成后立即停止，不进入上述任何步骤。

## L. 证据附件

- `GCOS_BACKUP_SYSTEM/M24_PRECHECK_SUMMARY.json`
- `GCOS_BACKUP_SYSTEM/M24_DOCKER_INFO.log`
- `GCOS_BACKUP_SYSTEM/M24_DOCKER_CONTEXT_SHOW.log`
- `GCOS_BACKUP_SYSTEM/M24_IMAGE_SUMMARY.json`
- `GCOS_BACKUP_SYSTEM/M24_IMAGE_MANIFEST_INSPECT.log`
- `GCOS_BACKUP_SYSTEM/M24_IMAGE_PULL.log`
- `GCOS_BACKUP_SYSTEM/M24_IMAGE_IMAGE_REPO_DIGEST.log`
- `GCOS_BACKUP_SYSTEM/M24_IMAGE_IMAGE_ID.log`
- `GCOS_BACKUP_SYSTEM/M24_PROVISION_COMMANDS.json`
- `GCOS_BACKUP_SYSTEM/M24_PROVISION_RETRY.json`
- `GCOS_BACKUP_SYSTEM/M24_PROVISION_RETRY2.json`
- `GCOS_BACKUP_SYSTEM/M24_CONTAINER_RUN_2.log`
- `GCOS_BACKUP_SYSTEM/M24_CONTAINER_LOGS.log`
- `GCOS_BACKUP_SYSTEM/M24_CONTAINER_LOGS_RETRY.log`
- `GCOS_BACKUP_SYSTEM/M24_CONTAINER_LOGS_RETRY2.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_FINAL_STATE.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_PORTS_FINAL.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_MOUNTS_FINAL.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_SERVER_VERSION.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_PG_VERSION.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_ROLE_CHECK.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_DB_CHECK.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_HOST_CONNECT.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_HOST_CONNECT_RETRY.log`
- `GCOS_BACKUP_SYSTEM/M24_VERIFY_COMMANDS.json`
- `GCOS_BACKUP_SYSTEM/M24_SECURITY_CHECK.log`
- `GCOS_BACKUP_SYSTEM/M24_VOLUME_INSPECT.log`
- `GCOS_BACKUP_SYSTEM/M24_CONTAINER_INSPECT.log`

## M. 最终状态

**PASS — POSTGRESQL 16.6 ISOLATED TEST ENVIRONMENT READY**

该 PASS 只覆盖一次性隔离测试环境准备与连接验证。Migration 0014、GCOS 业务 SQL、T1–T12 集成测试、回归测试、CartModule 切换与数据清理仍为 **NOT RUN / PROHIBITED IN THIS TASK**。
