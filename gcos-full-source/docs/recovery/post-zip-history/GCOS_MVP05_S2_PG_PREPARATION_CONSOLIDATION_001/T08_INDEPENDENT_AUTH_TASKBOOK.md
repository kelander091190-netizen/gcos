# T-08 独立认证执行方案（专项 C）

- 任务编号建议：`GCOS-MVP05-S2-CREDGEN-T08-REAL-INDEPENDENT-AUTH-001`
- 任务性质：**FOUNDER-AUTHORIZED REAL INDEPENDENT PROCESS AUTHENTICATION**
- 决策依据：D-21 Option A、D-24 `FOUNDER APPROVED`、SEC-14、PIR005 PASS
- 前置条件：专项 A PASS；专项 B PASS；只读核验确认 R-43 / R-44 / 直连 / 四元组 / SSL 无 BLOCKED
- 本轮状态：**PLAN ONLY — NOT EXECUTED**
- 结论目标：证明发布前候选凭证检查与发布后独立进程 T-08 是两次真实、独立、可计数、Fail-Closed 的认证。

---

## §1 现有静态事实

- `scripts/credgen/credgen.py` SHA `688E71A5928847DE3ADA5BDEEBCD55B2D7EFFC2896ED6E01A19E74F29C028D6B`；
- `scripts/credgen/t08_auth_gate.py` SHA `135275BBD51DD90BD8AA995A547F4778DCD937CF9257BFB33909BD5B30AC894B`；
- `credgen.py::run_t08()` 通过 `subprocess.run([sys.executable, t08_auth_gate.py, ...])` 启动独立进程；
- `t08_auth_gate.py` 独立读取已发布目标文件并完成认证；
- PIR005 已确认离线侧 `precheck 1→1→1`、`T-08 0→0→0` 与硬崩溃恢复正确，但**真实认证未执行**。

静态存在不等于真实执行；本方案要求以后用真实进程、真实 psycopg2、真实数据库路径验证。

---

## §2 硬边界

### 2.1 允许（专项 C 授权后）

- 在隔离 Python 环境中使用 psycopg2 2.9.13；
- 使用测试/受控角色口令完成认证；
- 由 credgen 通过 `subprocess` 启动 T-08 独立 Python 进程；
- 读取发布后目标凭证文件；
- 记录认证账本、进程边界、退出码和安全输出；
- 在受控环境内做认证失败负向测试。

### 2.2 禁止

```text
由 credgen 直接 import t08_auth_gate 并调用其函数冒充独立进程
把 T-08 逻辑合并到 credgen 进程内
打印口令、SCRAM verifier、DSN、conn.info.password、repr(conn) 或完整命令行秘密
真实生产凭证发布（除非另有明确授权）
自动重试认证、自动 resume、自动接管
在认证失败后删除已发布文件或临时文件
使用 str(exc) / repr(exc) / traceback 作为对外输出
```

---

## §3 认证结构与两次认证

### 3.1 第一次：发布前候选凭证认证检查

位置：`credgen` 进程内，发布前，`os.replace` 之前。

输入：

- 候选口令来自受控内存/临时受保护文件；
- host/port/role 来自 D-21 四元组；
- database 固定 `GCOS_LOCK_DB='gcos_mvp05_s2_test'`。

预期：

- 新连接成功；
- `current_user=ROLE-A`（`gcos_app`）；
- 账本记录一次 `precheck`；
- 输出不含秘密。

失败处理：

- `28P01`：候选口令与当前凭证不匹配 → `Fail-Closed`，不发布、不删除、不重试；
- `28000`：pg_hba 判据不可得 → `Fail-Closed`，归为 R-43 环境失败，不误判为口令错误；
- `53300`：连接额度不足 → `Fail-Closed`，归为 R-44 环境失败；
- 其他异常：仅输出安全 pgcode；未知 pgcode → 安全 fallback，Stop。

### 3.2 第二次：发布后独立进程 T-08 正式认证

位置：目标文件发布成功且恢复证据进入可验证状态后。

启动方式：

```text
credgen 进程
  └─ subprocess.run([sys.executable, t08_auth_gate.py, --host, --port, --role, --target, --op, --ledger, --nonce])
       └─ 独立 OS 进程：读取已发布目标文件 → psycopg2.connect(password=...) → auth_probe
```

预期：

- 子进程 PID 与 credgen PID 不同；
- 子进程可执行路径为隔离环境 Python；
- 子进程入口为 `t08_auth_gate.py`；
- 子进程输出只含安全字段：`auth_ok`、`pgcode`、`current_user`、`transaction_read_only`；
- 账本记录一次 `t08`，且绑定同一 `op` 与 `nonce`。

失败处理：

- 子进程退出码非 0：读取 stderr 首行并归一化为安全 pgcode；禁止输出完整 traceback；
- `auth_ok != true`：`Fail-Closed`，exit 6；
- 账本重复/缺失/op 不匹配：`Fail-Closed`；
- 输出含额外字段或秘密标记：`Fail-Closed`，STOP。

---

## §4 进程边界证明

必须保存以下证据：

| 证据 | 获取方式 | 预期 |
|---|---|---|
| `credgen_pid` | credgen 启动时写入 meta | 整数 |
| `t08_pid` | 子进程启动后记录 | 整数且不等于 `credgen_pid` |
| `t08_executable` | `sys.executable` | 隔离 venv 的 python.exe |
| `t08_script` | 命令行参数 | `.../scripts/credgen/t08_auth_gate.py` |
| `parent_child_relation` | 进程创建记录/测试钩子 | child 由 credgen 启动 |
| `import_check` | 静态扫描 | `credgen.py` 不 import `t08_auth_gate` 模块 |

禁止用“输出看起来像独立进程”替代 PID 与启动命令证据。

---

## §5 两次认证计数

账本文件要求：

- 按 `op` 绑定；
- 绑定 `precheck_nonce` 与 `t08_nonce`；
- `precheck` 恰好一次；
- `t08` 恰好一次；
- 重复记录、缺失记录、nonce 不匹配、op 不匹配 → `Fail-Closed`。

预期计数：

```text
CRASH FREE PATH:
precheck_attempts = 1
precheck_successes = 1
t08_attempts = 1
t08_successes = 1

RESUME / CRASH PATH:
原发布阶段已有计数保持不变
恢复阶段不得新增 COMMIT / precheck / t08
PIR005 基线：commit 1→0→0，precheck 1→1→1，T-08 0→0→0
```

---

## §6 Fail-Closed 行为矩阵

| 失败场景 | 必须行为 | 禁止行为 |
|---|---|---|
| precheck 28P01 | 不发布、不删除、exit 6 | 改口令重试 |
| precheck 28000 | 判据不可得、不发布 | 当作口令错误 |
| precheck 53300 | 判据不可得、不发布 | 提权或排队重试 |
| T-08 28P01 | 不宣布成功、不删除目标、exit 6 | 回滚覆盖或重发 |
| T-08 输出泄露 | STOP、秘密扫描、证据隔离 | 把输出贴进普通日志 |
| T-08 子进程未启动 | exit 6 | 内部函数替代 |
| 账本重复 | exit 6 | 自动清理账本 |
| 目标文件 SHA 不匹配 | exit 6 | 自动修复或重发布 |
| SEC-14 命中 | STOP | 以“测试环境”为由放宽 |

---

## §7 秘密隔离与输出边界

允许输出字段：

```text
auth_ok: boolean
pgcode: safe SQLSTATE / approved fallback
current_user: role name
transaction_read_only: boolean
```

禁止输出：

```text
password / verifier / DSN / conn.info.password / repr(conn)
str(exc) / repr(exc) / traceback
完整命令行（如含秘密参数）
任意环境变量秘密
```

所有 stdout/stderr 在归档前运行秘密扫描。命中即隔离证据目录，不在报告中引用命中内容。

---

## §8 证据目录与验收

建议目录：

```text
docs/recovery/post-zip-history/GCOS_MVP05_S2_CREDGEN_T08_REAL_INDEPENDENT_AUTH_<timestamp>/
```

证据文件：

```text
C01_PRECHECK.stdout.txt / stderr / meta
C02_COMMIT_AND_PUBLISH.evidence.json
C03_T08_PROCESS.meta.json
C03_T08.stdout.txt / stderr.txt
C04_AUTH_LEDGER.snapshot.json
C05_SECRET_SCAN_RESULT.txt
C06_SOURCE_SHA256.csv
FINAL_REPORT.md
```

验收结论：

```text
T08 REAL AUTH PASS 条件：
1. 两次认证均真实发生且各自恰好一次；
2. T-08 为独立 OS 进程，边界证据完整；
3. 所有输出符合 SEC-14；
4. 负向探针全部 Fail-Closed；
5. 秘密扫描零命中；
6. PIR005 恢复计数基线未被破坏。
```

---

## §9 本任务书状态

```text
TASKBOOK READY — NOT EXECUTED
REAL AUTHENTICATION IN THIS ROUND: NO
REAL CREDENTIAL PUBLICATION IN THIS ROUND: NO
```
