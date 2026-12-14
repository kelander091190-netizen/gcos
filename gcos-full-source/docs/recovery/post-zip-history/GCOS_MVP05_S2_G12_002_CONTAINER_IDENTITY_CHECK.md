# G12-002 容器与数据库身份核验记录

- 任务：`GCOS-MVP05-S2-G12-POSTGRES-SECURITY-ACCEPTANCE-002`
- 时间：2026-11-29 15:33:28 +0800
- 结论：**BLOCKED — 无法完成身份核验，未连接数据库，未执行 G12**
- 密码处理：未输出、未复制、未写入任何明文密码。

| 核验项 | 授权要求 | 实际观察 | 结果 |
|---|---|---|---|
| 正式 SQL SHA-256 | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` | `aed3710037d70d5a4e280c0224512b0f1c45c02264ce16fac046191b4d61e344` | PASS |
| Docker 客户端 | 可用 | 29.9.3，context `desktop-linux` | PASS |
| Docker 守护进程 | 可连接 | `npipe:////./pipe/dockerDesktopLinuxEngine` 连接失败 | FAIL |
| Docker 服务状态 | 应运行以支持既有容器 | `com.docker.service`：Stopped / Manual | FAIL |
| Container 名称 | `gcos-mvp05-s2-pg16-test` | 守护进程不可达，无法核验 | BLOCKED |
| Container ID | `7078212b61c2e4aad78d33ab6807ae6e3ce73236500b0b1680f06bec9edf6273` | 无法核验 | BLOCKED |
| Image | `postgres:16.6` | 无法核验 | BLOCKED |
| Database | `gcos_mvp05_s2_test` | 未连接，无法核验 | BLOCKED |
| 管理身份 | `gcos_test_admin` | 未连接，无法核验 | BLOCKED |
| 应用测试身份 | `gcos_test_app` | 未连接，无法核验 | BLOCKED |
| 应用运行身份 | `gcos_app` | 未连接，无法核验 | BLOCKED |
| 本地端口 | `127.0.0.1:55432` | 容器不可达，未尝试连接 | BLOCKED |

## 停止依据

任务书第三节要求：“目标容器、数据库、镜像或身份任一不匹配，立即停止。”当前 Docker 守护进程不可连接，无法证明目标容器、镜像、数据库与身份匹配。为避免误连非授权环境，执行前立即停止。

未启动 Docker 服务；启动该服务不在本任务授权范围内。

未执行 `psql`，未调用任何 SQL，未重跑 G12。
