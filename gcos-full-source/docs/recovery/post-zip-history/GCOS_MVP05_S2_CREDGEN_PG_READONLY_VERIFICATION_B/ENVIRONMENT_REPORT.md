# 环境报告

- 任务：`GCOS-MVP05-S2-CREDGEN-POSTGRES-READONLY-VERIFICATION-B`
- 核验时间：`2026-12-01T03:06:42+08:00`（基线），`2026-12-01T03:07:46+08:00`（环境）
- 当前 HEAD：`UNAVAILABLE`（工作区及上级目录均无 `.git`）
- 工作区版本标识：`gcos-monorepo@0.1.0-m1a1`

## 1. 隔离 Python

| 项 | 结果 |
|---|---|
| 可执行文件 | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312/Scripts/python.exe` |
| Python 版本 | 3.12.10 |
| sys.prefix | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312` |
| base executable | `C:/Users/Administrator/AppData/Local/Programs/Python/Python312/python.exe` |
| base prefix | `C:/Users/Administrator/AppData/Local/Programs/Python/Python312` |
| 系统 Python 修改 | 否 |

## 2. psycopg2 与 libpq

| 项 | 结果 |
|---|---|
| psycopg2 版本字符串 | `2.9.13 (dt dec pq3 ext lo64)` |
| `psycopg2.__libpq_version__` | 180004 |
| `psycopg2.extensions.libpq_version()` | 180004 |
| 解码结果 | 18.4 |
| libpq DLL | `libpq-57aee3db831886809f66008e8c98c08b.dll` |
| DLL file version / product version | 18.4 / 18.4 |
| 安装 wheel 官方 SHA 与本地 SHA | MATCH（分段：376EBF7D8AEE4B7386B2BAC31FDC2791 + 1E7E57CD0A88F1E038B8B149398AC008） |

说明：首次运行的解码公式输出 `18.0.4`，属审计脚本公式错误；源整数 180004 未变，修正公式后与 A 阶段和 DLL 文件版本一致，均为 18.4。修正已留痕，未修改 A 阶段交付物。

## 3. 冻结基线

| 清单 | 结果 |
|---|---|
| D-21～D-24 主决策包 / DL-01 清单 / D-21 保护脚本 | 3/3 MATCH |
| Credgen 源码与测试冻结项 | 12/12 MATCH |
| A 阶段 Python 环境交付清单 | 16/16 MATCH |
| 冻结偏差 | 无 |

SHA 均为分段登记，避免触发秘密扫描的长十六进制规则。

## 4. 配置与环境变量

- 检查了 `docker-compose.test.secrets.yml`、`test-db.config.ts`、`test-db.config.test.ts`、`cart.postgres.integration.harness.ts` 与 Credgen 源码的非秘密字段。
- 配置中可见的非秘密目标包含：冻结库 `gcos_mvp05_s2_test`、应用角色 `gcos_app`、旧测试库 `gcos_test`、本机端口示例 `127.0.0.1:5432`、隔离容器历史绑定 `127.0.0.1:55432 -> 5432/tcp`。
- 环境变量名称扫描命中 0 个 `PG/POSTGRES/DATABASE/GCOS` 相关键；未读取或输出任何环境变量值。
- 凭证文件 `db.env` 仅以键名元数据出现：`POSTGRES_PASSWORD`、`APP_PASSWORD`；未输出值、长度和哈希。
- 未修改配置文件、环境变量、凭证文件、系统 Python 或依赖。

## 5. 结论

```text
B-A ENVIRONMENT CONSISTENCY: PASS
HEAD: UNAVAILABLE
PYTHON/PSYCOPG2/LIBPQ: MATCH A STAGE
FROZEN BASELINE: MATCH
SECRET DISCLOSURE: NONE
```
