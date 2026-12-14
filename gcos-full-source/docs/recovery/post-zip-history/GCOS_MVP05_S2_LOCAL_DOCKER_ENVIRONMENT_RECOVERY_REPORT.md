# GCOS 本地 Docker 环境恢复与只读核验报告

- 报告文件：`GCOS_MVP05_S2_LOCAL_DOCKER_ENVIRONMENT_RECOVERY_REPORT.md`
- 任务编号：`GCOS-MVP05-S2-LOCAL-DOCKER-ENVIRONMENT-RECOVERY-001`
- 任务类型：AUTHORIZED LOCAL ENVIRONMENT RECOVERY + READ-ONLY VERIFICATION
- 授权状态：APPROVED
- 授权人：GCOS 创始人
- 日期：2026-11-29
- 核验时间：2026-11-29 15:47:38 – 15:48:07 +0800
- 最终状态：**PASS — DOCKER ENGINE RESTORED; ORIGINAL ISOLATED ENVIRONMENT VERIFIED**

> 结论范围：Docker Engine 已可被 Docker CLI 管理，原容器、镜像、数据卷、挂载关系与端口映射均与基线一致。容器当前状态为 `Exited (255)`，本报告**不启动容器**，因为任务书明确禁止启动 PostgreSQL 容器。未连接数据库、未执行 SQL、未重跑 G12。

---

## 一、时间线与恢复动作

| 时间 | 事件 |
|---|---|
| 2026-11-29 15:33:28 +0800 | 上一任务 G12-002 观察到 Docker Engine 不可连接，`com.docker.service` Stopped，G12 执行阻断。 |
| 2026-11-29 15:45:31 +0800 | 本机 Docker Desktop 相关进程启动（由进程 StartTime 显示，非本任务手动启动）。 |
| 2026-11-29 15:47:38 +0800 | 本任务开始只读检查：`docker version` 同时返回 Client 与 Server，Engine 已可用。 |
| 2026-11-29 15:47:46 +0800 | PowerShell 只读检查确认 Docker Desktop 安装存在、进程运行、数据目录存在；`com.docker.service` 仍为 Stopped。 |
| 2026-11-29 15:48:07 +0800 | 完成只读 Docker 核验：原容器、镜像 Digest、数据卷、挂载、端口映射与网络均确认。 |

本任务未执行手动启动服务或 Docker Desktop 的命令；恢复前检查显示 Engine 已可用，因此无需启动。未重装、重置或修改 Docker 配置。

---

## 二、Docker Desktop / Engine 恢复前后状态

| 项目 | 恢复前（上一任务观察） | 本任务开始/恢复后 | 结果 |
|---|---|---|---|
| Docker Desktop 安装 | 已安装 | `C:\Program Files\Docker\Docker\Docker Desktop.exe` 存在 | PASS |
| Docker CLI | 29.9.3 | 29.9.3 | PASS |
| Docker Desktop 进程 | 未运行 | 多个 Docker Desktop / backend / build / agent 进程运行，StartTime 15:45:31 | PASS |
| Docker Engine | 不可连接 | Docker Desktop 4.99.0 (245822)，Engine 29.9.3 | PASS |
| `docker version` | 仅 Client | Client + Server 均返回，退出码 0 | PASS |
| `docker info` | 失败 | Server 信息返回，Containers=1，Images=1，退出码 0 | PASS |
| Docker context | 无法使用 | `desktop-linux *` 当前，Endpoint `npipe:////./pipe/dockerDesktopLinuxEngine` | PASS |

---

## 三、Windows 服务与安装状态

| 项目 | 状态 |
|---|---|
| `com.docker.service` | Stopped / Manual |
| `HvHost` | Running / Manual |
| `vmcompute` | Running / Manual |
| `Winmgmt` | Running / Automatic |
| Docker Desktop 可执行文件 | 存在 |
| Docker CLI 可执行文件 | 存在 |
| `%APPDATA%\Docker` | 存在 |
| `%LOCALAPPDATA%\Docker` | 存在 |
| `C:\ProgramData\Docker` | 不存在 |

说明：`com.docker.service` 本任务期间仍为 Stopped，但 Docker Desktop backend 与 Linux Engine 已运行，Docker CLI 管理功能正常。该服务状态未阻碍本任务核验，未擅自启动或修改其启动类型。

---

## 四、原隔离环境只读核验

| 核验项 | 基线要求 | 实测 | 结果 |
|---|---|---|---|
| 容器名称 | `gcos-mvp05-s2-pg16-test` | `gcos-mvp05-s2-pg16-test` | PASS |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | PASS |
| 镜像 tag | `postgres:16.6` | `postgres:16.6` | PASS |
| 镜像 ID | `sha256:557fea…` | `sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | PASS |
| 镜像 Digest | `postgres@sha256:557fea…` | `postgres@sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36` | PASS |
| 容器状态 | Running / Exited / 其他，需记录 | `Exited (255) 2 minutes ago`；`docker inspect` 中 `STATUS=exited`，`HEALTH=starting` | PASS — 已记录 |
| 数据卷 | `gcos-mvp05-s2-pg16-test-data` | 存在，Driver=`local` | PASS |
| 数据卷挂载 | 应挂载至原容器 | `/var/lib/postgresql/data`，RW=true，Name=`gcos-mvp05-s2-pg16-test-data` | PASS |
| 其他挂载 | 元数据记录 | `/docker-entrypoint-initdb.d`，只读 bind mount | PASS — 已记录 |
| 端口映射 | `127.0.0.1:55432` | `5432/tcp -> 127.0.0.1:55432` | PASS |
| `docker port` | 记录原始输出 | 容器退出状态下无输出；端口映射由 `docker inspect` 确认 | PASS — 已记录 |
| 网络 | 无异常 | `bridge`、`host`、`none` 默认网络存在；容器接入 `bridge` | PASS |
| 其他容器 | 应无异常干扰 | `docker ps -a` 仅显示目标容器 | PASS |
| 其他卷 | 应无异常干扰 | `docker volume ls` 仅显示目标卷 | PASS |

### 4.1 关键容器元数据

```text
ID=7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273
NAME=/gcos-mvp05-s2-pg16-test
IMAGE=postgres:16.6
IMAGE_ID=sha256:557fea37a744d5f4c8faab304b0a90858b53ab119735a88c131fd19dab802f36
STATUS=exited
HEALTH=starting
PORTS={"5432/tcp":[{"HostIp":"127.0.0.1","HostPort":"55432"}]}
MOUNTS=[{"Destination":"/docker-entrypoint-initdb.d","Mode":"ro","RW":false,"Type":"bind"},{"Destination":"/var/lib/postgresql/data","Driver":"local","Mode":"z","Name":"gcos-mvp05-s2-pg16-test-data","RW":true,"Type":"volume"}]
```

---

## 五、停止条件检查

| 停止条件 | 是否触发 | 说明 |
|---|---|---|
| Docker Desktop 无法正常启动 | 否 | 进程已运行，Engine 可用 |
| 需要 Factory Reset | 否 | 未执行、未要求 |
| 原容器不存在 | 否 | 存在且 ID 一致 |
| 原容器 ID 不匹配 | 否 | 完全一致 |
| 原数据卷不存在 | 否 | 存在 |
| 容器挂载关系不匹配 | 否 | `/var/lib/postgresql/data` 挂载目标卷一致 |
| 镜像 Digest 不匹配 | 否 | Digest 完全一致 |
| 疑似数据损坏或状态不一致 | 否 | 未发现；容器 Exited 为已记录状态，不等同于数据损坏 |
| 需要未授权的容器/卷操作才能继续 | 否 | 本任务核验已完成，不继续操作容器 |

未触发停止条件。

---

## 六、禁止事项遵守情况

| 禁止事项 | 遵守情况 |
|---|---|
| 删除/重建容器 | 未执行 |
| 删除/重建/清理数据卷 | 未执行 |
| `docker compose down` / prune 类命令 | 未执行 |
| Docker Desktop Factory Reset / 卸载 / 重装 | 未执行 |
| 修改 Docker daemon 配置 / Compose 文件 / 容器环境变量 | 未执行 |
| 修改数据库配置或密码 | 未执行 |
| 启动、停止、重启 PostgreSQL 容器 | 未执行 |
| 进入容器 | 未执行 |
| 数据库连接、SQL、Migration、G12、T1–T12 | 未执行 |
| 修改应用源码 | 未执行 |
| 输出明文密码 | 未发生 |

---

## 七、证据文件

| 类型 | 路径 |
|---|---|
| 本报告 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_LOCAL_DOCKER_ENVIRONMENT_RECOVERY_REPORT.md` |
| 原始命令输出日志 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_LOCAL_DOCKER_ENVIRONMENT_RECOVERY_RAW.log` |
| SHA-256 证据清单 | `docs/recovery/post-zip-history/GCOS_MVP05_S2_LOCAL_DOCKER_ENVIRONMENT_RECOVERY_SHA256.csv` |

---

## 八、未解决问题

1. PostgreSQL 容器当前为 `Exited (255)`；本任务授权明确禁止启动容器，因此未启动。数据库尚不可通过 `127.0.0.1:55432` 使用，需要创始人另行授权。
2. `com.docker.service` 仍为 Stopped / Manual；当前 Docker Desktop backend 与 Engine 已可用，未手动修改服务状态。
3. `docker port` 对已退出容器无输出，端口映射通过 `docker inspect` 的 HostConfig.PortBindings 确认。
4. 本报告不证明数据库内容一致、Migration 状态或 G12 结果；这些需要另行授权并连接数据库核验。

---

## 九、与首次尝试的关系

同一任务曾有首次尝试，因本地安全策略阻断 Docker Desktop / 服务启动而 FAIL。首次尝试的原始报告在本轮重试时被同名文件覆盖；为保持审计连续性，已依据工作日志重建首次失败记录：

`docs/recovery/post-zip-history/GCOS_MVP05_S2_LOCAL_DOCKER_ENVIRONMENT_RECOVERY_REPORT_ATTEMPT1_FAIL_RECONSTRUCTED.md`

本轮重试开始时 Docker Desktop 进程已运行、Engine 已可用；本轮未执行任何手动启动命令，只做只读核验。因此本轮 PASS 不改写首次尝试 FAIL 的历史事实。

---

最终状态：**PASS — DOCKER ENGINE RESTORED; ORIGINAL ISOLATED ENVIRONMENT VERIFIED**

提交报告和 SHA-256 证据清单后立即停止，等待创始人下一步授权。
