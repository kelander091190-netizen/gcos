# 历史状态兼容方案

**约束：** 不得静默重写历史 Migration 执行记录。  
**阶段 A：** 不连接数据库，不执行导入函数。  

---

## 1. 旧控制文件处置

```text
infrastructure/db/postgres_migration_ledger_control.sql
SHA-256: f2bab4253e85d3d018147bfa5ba44b0bbdc1525bd0a75d938747e64ba3d28621
STATUS: HISTORICAL — NOT AUTHORITATIVE
```

旧文件本体、SHA、历史日志与既有证据均保留。权威状态见 `docs/MIGRATION_LEDGER_AUTHORITY_STATUS.md`。

---

## 2. 旧 APPLIED 状态解释

独立审计显示旧控制文件未实际在数据库中创建库内账本表；历史执行状态主要由外部冻结账本、执行日志和 catalog 快照证明。若某目标库中存在旧 `gcos_migration_applied` 行，V2 只把它们视为待显式导入的历史 UP 状态，不自动改写。

---

## 3. 显式导入函数

V2 提供：

```sql
public.gcos_migration_import_legacy_applied_v2(p_evidence_ref TEXT)
```

行为：

1. 要求证据引用长度至少 8；
2. 旧表不存在时返回 0；
3. 发现旧方向含非 UP 时立即 STOP；
4. 每条旧 UP 行必须在 V2 registry 中存在对应 `migration_id:UP`；
5. SHA 必须与 V2 registry 一致；
6. 以 `generation=1` 写入 V2 history 和 current；
7. 已存在当前状态时 STOP，不覆盖；
8. 不修改旧表、不删除旧行、不改写历史日志。

---

## 4. 无法兼容时的恢复方案要求

若阶段 B 预检发现以下任一情况，必须停止并提交具体恢复方案，不得继续：

```text
LEGACY_DOWN_STATE_UNEXPECTED
MIGRATION_LEGACY_NOT_REGISTERED
MIGRATION_LEGACY_SHA_CONFLICT
MIGRATION_LEGACY_STATE_CONFLICT
```

恢复方案必须逐项列出 migration_id、旧 SHA、V2 期望 SHA、证据来源、建议动作和创始人授权点。

---

## 5. 本轮状态

```text
LEGACY FILE PRESERVED: YES
LEGACY SHA UNCHANGED: YES
LEGACY ROWS MODIFIED: NONE
IMPORT FUNCTION EXECUTED: NO
DATABASE CONNECTION: NONE
```
