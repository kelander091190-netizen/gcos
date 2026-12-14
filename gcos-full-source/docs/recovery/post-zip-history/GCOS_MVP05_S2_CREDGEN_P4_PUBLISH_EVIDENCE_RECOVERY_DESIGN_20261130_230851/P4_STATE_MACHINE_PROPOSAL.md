# P4 状态机提案

任务：`GCOS-MVP05-S2-CREDGEN-PUBLISH-EVIDENCE-RECOVERY-DESIGN-004`

## 1. 现有状态

```text
Journal.phase: S0 → S0.3 → S0.4 → S0.5 → (S1..S5 逻辑阶段) → S6
Journal.commit_status: NOT_STARTED → COMMITTING → COMMITTED / FAILED / UNKNOWN
Evidence.published: false → true
```

P4 异常状态：

```text
Journal.phase = S0.5
Journal.commit_status = COMMITTED
target.exists() = true
Evidence.published = false
ledger.t08_state ∈ {NO_PRECHECK, NOT_ATTEMPTED}
```

## 2. 方案 A 状态机（不新增持久化字段）

### 2.1 状态定义

不引入新 phase；用 `Evidence.published` 与 target 存在性组合表达。

```text
PUBLISH_UNCONFIRMED:
  journal.phase=S0.5
  commit_status=COMMITTED
  target.exists()=true
  evidence.published=false

PUBLISH_CONFIRMED:
  journal.phase=S0.5
  commit_status=COMMITTED
  target.exists()=true
  evidence.published=true
```

### 2.2 转换条件

```text
PUBLISH_UNCONFIRMED
  → RECONCILE_PUBLISH
  → PUBLISH_CONFIRMED

前置条件（全部满足）：
1. 显式 resume --op=<32hex>
2. five_way_equal(op, journal, tmp_path, db_op, db_generation, db_role_oid)
3. evidence 自校验通过，evidence.journal_sha256 == journal_binding_digest(journal)
4. evidence.recovery_id == journal.recovery_id
5. evidence.published == false 且 evidence.target 为空
6. target 文件名为 src5_<op>.cred
7. sha256(target bytes) == sha256(candidate_ref)
8. ledger.t08_state() ∈ {NO_PRECHECK, NOT_ATTEMPTED}
```

### 2.3 幂等重绑定

```text
desired = Evidence(
    op, failed_phase, code,
    published=true,
    target=<target path>,
    journal_sha256=journal_binding_digest(journal),
    recovery_id=evidence.recovery_id,
    note="publish reconciled"
)

if current == desired:
    return  # 不写
elif current 是严格 pre-publish 形态且前置条件全通过:
    temp = evidence_path + ".rebind"
    write temp + flush + fsync
    os.replace(temp, evidence_path)
else:
    fail("P0001")
```

## 3. 方案 B 状态机（推荐）

### 3.1 新增持久化字段

Journal 新增：

```text
target_name: str
target_sha256: str
publish_nonce: str
publish_receipt_path: str
publish_receipt_sha256: str
```

RecoveryEvidence 新增：

```text
publish_state: PENDING | INTENT | RECEIPT
target_sha256: str
publish_nonce: str
```

Receipt 文件 `gcos_publish_<op>.receipt`：

```text
op
target
target_sha256
publish_nonce
journal_sha256
recovery_id
content_sha256  # receipt 自身内容摘要
```

### 3.2 状态转换

```text
S0.5/COMMITTED
  │ 计算 tmp 摘要，写 intent 到 Journal/Evidence
  ▼
S0.6/PUBLISH_INTENT
  │ os.replace(tmp,target)
  │ 原子写 receipt
  ▼
S0.6 + RECEIPT
  │ Journal 写 S0.7，Evidence published=true/publish_state=RECEIPT
  ▼
S0.7/PUBLISHED
  │ 账本状态决定 precheck/T08
  ▼
原有完成路径
```

### 3.3 恢复转换表

| 当前状态 | 条件 | 动作 | 目标状态 |
|---|---|---|---|
| S0.5/COMMITTED | target 不存在、tmp 存在 | 进入 S0.6，写 intent | S0.6/INTENT |
| S0.6/INTENT | target 不存在、tmp 摘要匹配 | `os.replace(tmp,target)`，写 receipt | S0.6/RECEIPT |
| S0.6/INTENT | target 存在、receipt 不存在、target 摘要匹配 | 只写 receipt，不发布 | S0.6/RECEIPT |
| S0.6/RECEIPT | receipt 自校验、journal digest、op、target sha 全部匹配 | 推进 Journal | S0.7/PUBLISHED |
| S0.7/PUBLISHED | Evidence published=false 且 receipt 有效 | 重建 Evidence | S0.7/EVIDENCE_OK |
| 任意状态 | 摘要/账本/op/DB 不一致 | Fail-Closed | 不变或 S6（仅在能安全写入证据时） |

### 3.4 与 COMMIT/UNKNOWN 的交互

- `COMMITTED` 才允许进入发布意图状态。
- `UNKNOWN/FAILED` 不进入发布路径，继续保持既有恢复语义。
- DB 已提交 + Journal UNKNOWN 保持 UNKNOWN，不因发布协议改写。
- DB 未提交时禁止发布；必须先四向一致并成功 COMMIT。

### 3.5 与 A-16 账本的交互

发布协议不得写 AuthLedger；precheck、t08_attempt、t08_success 仍只能在各自现有位置写入。receipt 不是认证证据，不能替代 T-08。

## 4. 幂等性结论

两个方案都可把 Evidence 重绑定定义为“比较 desired state 后原子替换/不写”。方案 B 的 receipt 和 `target_sha256` 提供稳定幂等键；方案 A 的幂等键是 `recovery_id + journal digest + candidate_ref digest + target path`。

## 5. 必须保留的 Fail-Closed 条件

- 显式 op 缺失或与 Journal 不符。
- 五向一致性失败。
- Evidence 自校验、journal digest、recovery_id 任一不符。
- 账本摘要/nonce 不符。
- 目标文件名 op 不符。
- 目标内容摘要与 Journal/candidate_ref 不符。
- receipt 缺失、损坏或 digest 不符。
- 账本处于 ATTEMPTED 或 SUCCEEDED 但发布状态不完整。
- 目标存在但 tmp 也存在且无法判定合法来源。
