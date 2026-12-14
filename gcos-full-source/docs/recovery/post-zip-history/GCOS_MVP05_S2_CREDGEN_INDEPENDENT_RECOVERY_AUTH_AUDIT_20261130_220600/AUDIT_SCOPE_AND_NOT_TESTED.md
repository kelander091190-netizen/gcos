# 审计范围及未测试事项清单

审计任务：`GCOS-MVP05-S2-CREDGEN-INDEPENDENT-RECOVERY-AUTH-AUDIT-001`

## 1. 已审计范围

| 类别 | 对象 | 方法 |
|---|---|---|
| 源码 | `scripts/credgen/state.py` | 逐行静态审计 + 调用链推导 |
| 源码 | `scripts/credgen/credgen.py` | 逐行静态审计 + 动态探针 |
| 源码 | `scripts/credgen/t08_auth_gate.py` | 逐行静态审计 + 测试复核 |
| 源码 | `scripts/credgen/production_adapter.py` | 静态审计；未导入 psycopg2、未连接 |
| 测试 | `tests/credgen/fake_adapter.py` | 静态审计 |
| 测试 | `test_fencing.py` / `test_lock_semantics.py` / `test_recovery_auth_repair.py` | 独立复跑 66 项 + 真实性评价 |
| 证据 | 上一轮修复报告、Closure、SHA、Diff、失败过程日志 | 只读核对 |
| 冻结 | 主决策包、DL-01、D-21 保护脚本 | 只读重算 SHA |
| 动态 | A-06、A-16、SEC-14 关键路径 | 系统临时目录 + 内存补丁 |

## 2. 明确未执行

- 未连接任何 PostgreSQL 实例。
- 未安装、导入或运行 psycopg2 真实连接路径。
- 未执行任何 SQL、Migration 或数据库写操作。
- 未生成、读取、导出、修改或同步真实凭证。
- 未启动真实 T-08 生产认证进程。
- 未修改业务源码、测试、配置或冻结文档。
- 未执行备份仓库内源码编辑；收尾备份仅由 WorkBuddy 按制度执行。

## 3. NOT TESTED 项目

| 项目 | 状态 | 原因 |
|---|---|---|
| `4d / U-23`：连接池或代理下会话级 advisory lock 语义 | NOT TESTED | 需真实 PostgreSQL/连接池环境授权 |
| `7g`：真实 `repr(conn)` 输出 | NOT TESTED | 需真实连接对象 |
| R-43：`pg_hba` 主机登录 ROLE-A/目标库 | NOT TESTED | 需环境策略验证授权 |
| R-44：ROLE-A 连接配额与维护窗口 | NOT TESTED | 需环境配置验证授权 |
| psycopg2 安装与真实连接 | NOT TESTED | 本任务禁止安装依赖和连接 |
| 真实 SQL / Migration | NOT TESTED | 本任务禁止执行 |
| 真实凭证生成、发布、同步 | NOT TESTED | 本任务禁止凭证操作 |
| 真实并发、真实崩溃恢复 | NOT TESTED | 仅完成离线模拟 |
| 多主机 L1 互斥 | NOT TESTED | 当前实现仅本机 Windows 命名互斥体 |

## 4. 结论适用范围

本审计结论只适用于源码级恢复认证协议与离线测试证据。任何 `PASS` 判定均不得解释为生产环境验证通过、凭证安全通过、上线批准或 D-22/D-23/D-24 的环境验收完成。
