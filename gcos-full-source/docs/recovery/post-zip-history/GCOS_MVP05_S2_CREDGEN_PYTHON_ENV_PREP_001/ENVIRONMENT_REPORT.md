# GCOS Credgen Python 环境准备报告

- 任务编号：`GCOS-MVP05-S2-CREDGEN-PYTHON-ENV-PREP-001`
- 任务性质：`AUTHORIZED ENVIRONMENT EXECUTION`
- 授权状态：`APPROVED`
- 工作区：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`

## 1. 环境定位

| 项 | 结果 |
|---|---|
| 正式开发工作区 | `E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127` |
| Python 3.12.10 可执行文件 | `C:/Users/Administrator/AppData/Local/Programs/Python/Python312/python.exe` |
| Python 完整版本 | `3.12.10 (tags/v3.12.10:0cc8128, Apr  8 2025, 12:21:36) [MSC v.1943 64 bit (AMD64)]` |
| 平台 / 架构 | `Windows-11-10.0.26200-SP0` / `AMD64` / 64-bit |
| `sysconfig.get_platform()` | `win-amd64` |
| 原有同名 venv | 未发现，执行前 `VENV_EXISTS=NO` |
| 备份目录内是否创建环境 | 否；未在 `I:/GCOS` 内创建开发环境 |

## 2. 隔离环境

已创建：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312
```

venv Python：

```text
E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312/Scripts/python.exe
```

核验结果：

```text
venv Python version: 3.12.10
venv prefix: E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/.venvs/credgen-pg312
base executable: C:/Users/Administrator/AppData/Local/Programs/Python/Python312/python.exe
base prefix: C:/Users/Administrator/AppData/Local/Programs/Python/Python312
venv pip: 25.0.1
系统 Python 修改: NO
```

### Git 误提交防护

执行前检查显示工作区及其上级目录均不是 Git 仓库，因此当前不存在可提交到 Git 的工作树。为防止未来初始化 Git 后误纳入 venv，已在 `.venvs/` 内创建：

```text
*
!.gitignore
```

该 `.gitignore` 仅忽略 venv 内容，自身保留为防护记录。未修改 Credgen 源码，未修改 D-21/D-22/D-23/D-24/DL-01。

## 3. 官方 wheel 与哈希

官方元数据：

```text
https://pypi.org/pypi/psycopg2-binary/2.9.13/json
```

选定 wheel：

```text
psycopg2_binary-2.9.13-cp312-cp312-win_amd64.whl
python_tag=cp312
abi_tag=cp312
platform_tag=win_amd64
size=2767784
upload_time=2026-09-09T23:55:13.823970Z
```

官方与本地独立计算 SHA-256 完全一致：

```text
376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008
```

未使用未经核验的镜像包，未自行编译，未更换版本。

## 4. 安装方式

安装采用本地已核验 wheel 与 `--require-hashes`，命令要点：

```text
python -m pip install --no-cache-dir --no-index --find-links <artifacts/wheel> --only-binary=:all: --require-hashes -r artifacts/requirements-psycopg2.txt
```

结果：

```text
Successfully installed psycopg2-binary-2.9.13
```

安装包、需求文件、官方元数据摘录、安装日志均保留在 `artifacts/` 下。

## 5. 离线验证

已完成：

- `python --version` → `Python 3.12.10`
- `python -m pip show psycopg2-binary` → `2.9.13`
- `import psycopg2` → 成功
- `psycopg2.__version__` → `2.9.13 (dt dec pq3 ext lo64)`
- `psycopg2.__libpq_version__` → `180004`
- `psycopg2.extensions.libpq_version()` → `180004`
- 解码 libpq 版本 → `18.4`
- 随 wheel 安装的 `libpq-*.dll` 文件版本 / 产品版本 → `18.4`
- venv Python 路径 → 与本报告记录一致
- 安装 wheel SHA-256 → 再次核对一致

未调用 `psycopg2.connect()`，未建立数据库连接。

## 6. 严格边界核验

| 禁止项 | 结果 |
|---|---|
| PostgreSQL 连接 | 未发生 |
| SQL / Migration / G12 / T1–T12 | 未执行 |
| Docker / Compose | 未操作 |
| 数据库角色、权限、密码、配置 | 未修改 |
| 真实凭证读取 / 输出 / 复制 | 未发生 |
| Credgen 源码修改 | 未发生 |
| D-21 / D-22 / D-23 / D-24 / DL-01 修改 | 未发生 |
| 真实 T-08 认证 | 未执行 |
| 真实凭证发布 | 未发生 |
| 系统 Python / 全局 pip | 未修改 |

## 7. 结论

隔离环境、官方 wheel、哈希安装、导入与 libpq 版本核对均完成。本任务仅完成 Python 环境准备与离线验证，不构成 PostgreSQL 连接验证授权，也不自动启动 B 阶段。
