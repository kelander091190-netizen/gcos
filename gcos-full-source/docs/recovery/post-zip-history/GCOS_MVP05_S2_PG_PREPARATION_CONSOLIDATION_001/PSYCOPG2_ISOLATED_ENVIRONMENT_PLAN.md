# psycopg2 隔离依赖准备方案

- 任务编号：`GCOS-MVP05-S2-CREDGEN-PG-PREPARATION-CONSOLIDATION-001`
- 方案性质：**PLAN ONLY — NO INSTALLATION**
- 对应后续专项任务：**A. 隔离 Python 环境与 psycopg2 依赖准备**
- 结论：当前 `psycopg2` 缺失为真实阻塞；本方案只定义可复现、可回滚的隔离环境准备方式，本轮不安装、不修改任何现有 Python 环境。

---

## §1 当前环境事实（只读核对）

| 环境 | 解释器 | Python | pip | psycopg2 | 本轮动作 |
|---|---|---|---|---|---|
| 当前工作区 Python | `C:\Users\Administrator\.workbuddy\binaries\python\versions\3.13.12\python.exe` | `3.13.14` | `26.1.2` | MISSING | 不修改 |
| 备用 Python | `C:\Users\Administrator\AppData\Local\Programs\Python\Python312\python.exe` | `3.12.10` | `25.0.1` | MISSING | 作为优先隔离环境基座 |

证据来源：

- 上一任务 `ENVIRONMENT_PROBE.txt`：两环境 `psycopg2_spec=MISSING`。
- 本轮只读复核：两环境均可执行 `python -m pip --version`，未执行安装。

---

## §2 目标与选型

### 2.1 必须匹配的源码约束

`scripts/credgen/production_adapter.py` 静态使用：

```python
import psycopg2
conn = psycopg2.connect(
    host=host,
    port=port,
    dbname=database,
    user=user,
    password=password,
    application_name=application_name,
)
```

因此隔离环境必须提供 **psycopg2 2.x 的 `psycopg2` 模块**。不得用 `psycopg` v3 冒充；不得改源码适配 v3。

### 2.2 版本选择

| 项 | 选择 | 理由 |
|---|---|---|
| Python | **3.12.10** | 备用解释器可用；wheel 成熟；避免触碰 WorkBuddy 内置 3.13 环境 |
| 包 | `psycopg2-binary==2.9.13` | PyPI 当前 2.9.13；提供预编译 wheel；适合隔离验证环境 |
| 生产提示 | 官方文档建议生产使用源码构建 | 本环境仅为验证；如未来转生产，另做源码构建专项评估 |
| 禁止 | 安装到全局 Python / 修改 WorkBuddy 内置 Python | 保持可回滚与隔离 |

### 2.3 官方来源与可复现性（本次只记录，不下载）

PyPI 页面：`https://pypi.org/project/psycopg2-binary/`

当前版本：`2.9.13`（PyPI 标记发布时间 `2026-09-10`）。

Python 3.12 / Windows 64 位 wheel：

```text
psycopg2_binary-2.9.13-cp312-cp312-win_amd64.whl
SHA256=376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008
URL=https://files.pythonhosted.org/packages/27/64/6e3a96699770af2d0d49a2002f722c69b656fc27623ff89281cf2b109644/psycopg2_binary-2.9.13-cp312-cp312-win_amd64.whl
```

Python 3.13 / Windows 64 位备用 wheel（仅记录，不优先使用）：

```text
psycopg2_binary-2.9.13-cp313-cp313-win_amd64.whl
SHA256=691da68ae5dd7c3ac77514357d35ece7b1ba8b5f3e6c92735198aa6159c355c8
```

可复现性控制：

- 固定 Python 小版本 `3.12.10`；
- 固定包版本 `2.9.13`；
- 固定 wheel 文件名与 SHA-256；
- 使用 `--require-hashes`；
- 使用 `--no-cache-dir`，避免旧缓存污染；
- 保存 `pip freeze`、Python 路径、wheel 哈希和所有命令输出。

---

## §3 隔离环境目录建议

建议使用短路径，避免 Windows `MAX_PATH` 问题：

```text
I:/.gcos_venvs/credgen_py312
```

该目录：

- 不在 `I:/GCOS` 备份仓库内；
- 不在现有 Python 安装目录内；
- 不修改现有环境变量；
- 后续 A 任务授权后才创建；
- 回滚时只禁用该目录，不影响系统 Python。

---

## §4 授权后的安装命令（本轮不执行）

### 4.1 创建隔离环境

```bash
"/c/Users/Administrator/AppData/Local/Programs/Python/Python312/python.exe" -m venv "I:/.gcos_venvs/credgen_py312"
```

### 4.2 固定依赖文件

在隔离环境目录或 A 任务证据目录生成 `requirements-psycopg2.txt`：

```text
psycopg2-binary==2.9.13 --hash=sha256:376ebf7d8aee4b7386b2bac31fdc27911e7e57cd0a88f1e038b8b149398ac008
```

### 4.3 安装（仅 A 任务授权后）

```bash
"I:/.gcos_venvs/credgen_py312/Scripts/python.exe" -m pip install --no-cache-dir --only-binary=:all: --require-hashes -r "I:/.gcos_venvs/credgen_py312/requirements-psycopg2.txt"
```

失败处理：

- SHA 不匹配：STOP，保留日志，不用 `--trusted-host`、不跳过 hash；
- 找不到 cp312 wheel：STOP，不使用源码编译兜底，除非另行授权；
- 安装到全局解释器：立即 STOP，记录路径并按回滚方案处理；
- 任何连接尝试：STOP，本任务只装依赖。

---

## §5 验证方式（不连接数据库）

安装后只做静态/导入验证：

```bash
"I:/.gcos_venvs/credgen_py312/Scripts/python.exe" -c "import sys, psycopg2; print('python=' + sys.executable); print('psycopg2=' + psycopg2.__version__); print('libpq=' + str(psycopg2.extensions.libpq_version()))"
```

预期：

- 输出路径为 `I:/.gcos_venvs/credgen_py312/Scripts/python.exe`；
- `psycopg2.__version__` 为 `2.9.13`；
- 无 `connect()`、无 DSN、无口令、无数据库访问。

源码兼容性验证：

```bash
"I:/.gcos_venvs/credgen_py312/Scripts/python.exe" -c "import importlib.util; spec=importlib.util.spec_from_file_location('pa', r'E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/scripts/credgen/production_adapter.py'); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m); print('GCOS_LOCK_DB=' + m.GCOS_LOCK_DB)"
```

预期：`GCOS_LOCK_DB=gcos_mvp05_s2_test`；不调用 `Adapter.connect()`。

离线测试建议在同一隔离环境重跑：

```bash
"I:/.gcos_venvs/credgen_py312/Scripts/python.exe" -m unittest discover -s "E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127/tests/credgen" -p "test_*.py" -v
```

预期：与 PIR005 基线一致 `118/118 OK`；如数量变化，必须先解释来源，不得直接判 PASS。

---

## §6 回滚方案

推荐“禁用而非删除”：

1. 将 `I:/.gcos_venvs/credgen_py312` 重命名为 `I:/.gcos_venvs/credgen_py312.disabled.<timestamp>`；
2. 记录重命名前后路径、SHA 清单与命令输出；
3. 不修改系统 Python、不修改 PATH；
4. 只有在创始人明确授权删除时才清理禁用目录；
5. 若验证阶段发现任何真实连接或秘密输出，立即停止并禁用该 venv。

---

## §7 A 任务完成判据

```text
A-TASK PASS 条件：
1. 隔离 venv 路径与 Python 3.12.10 记录完整；
2. psycopg2 2.9.13 导入成功且版本输出正确；
3. wheel SHA-256 与 PyPI 官方记录一致；
4. 未发生数据库连接；
5. 未修改任何现有 Python 环境；
6. requirements、pip freeze、命令输出、SHA 清单齐备；
7. 回滚路径可执行但未执行。
```

本方案状态：

```text
PLAN READY — INSTALLATION NOT AUTHORIZED IN THIS ROUND
```
