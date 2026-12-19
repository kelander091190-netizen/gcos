# 审计记录完整性报告

任务编号：GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001

## 1. 总体计数

- 不可变审计文件数：55
- 旧式 `INTEGRITY_AUDIT.ndjson` 遗留记录行数：1
- 审计记录总数：56
- 文件名序号唯一：True
- 序号从 1 连续到 55：True
- 全部 JSON 可解析且必需字段齐全：True

## 2. 任务 ID 分布

| task_id | 记录数 |
|---|---:|
| GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-ANTI-REWRITE-PROTECTION-001 | 35 |
| GCOS-MVP05-S2-GCOS-APP-CREDENTIAL-D21-BASELINE-TRANSITION-EXTENSION-001 | 20 |

## 3. 操作分布

| operation | 记录数 |
|---|---:|
| CANDIDATE_VERIFY | 1 |
| CHECK | 6 |
| PREFLIGHT | 20 |
| PREPARE_CANDIDATE_CHECK | 1 |
| PREPARE_WORK | 1 |
| PUBLISH | 1 |
| PUBLISH_WORK_CHECK | 3 |
| RESTORE | 2 |
| TRANSITION_CANDIDATE_READY | 1 |
| TRANSITION_CANDIDATE_VERIFY | 3 |
| TRANSITION_DIFF_CHECK | 5 |
| TRANSITION_POST_VERIFY | 2 |
| TRANSITION_PREPUBLISH_RECHECK | 2 |
| TRANSITION_RECOVERY_SAVED | 2 |
| TRANSITION_STRUCTURE_CHECK | 5 |

## 4. 本任务关键阶段独立记录

| 阶段 | 审计操作 | 记录数 |
|---|---|---:|
| 差异准入 | TRANSITION_DIFF_CHECK | 5 |
| 结构检查 | TRANSITION_STRUCTURE_CHECK | 5 |
| 候选验证 | TRANSITION_CANDIDATE_VERIFY | 3 |
| 仅候选未发布 | TRANSITION_CANDIDATE_READY | 1 |
| 发布前复核 | TRANSITION_PREPUBLISH_RECHECK | 2 |
| 恢复副本 | TRANSITION_RECOVERY_SAVED | 2 |
| 发布 | TRANSITION_PUBLISH | 0 |
| 发布后核验 | TRANSITION_POST_VERIFY | 2 |
| 恢复演练 | RESTORE | 2 |

## 5. 完整性判定

审计账本采用“每条记录一个独占创建的不可变文件”机制；本轮未覆盖、未清理、未删除任何历史审计。全部记录解析成功且字段齐全：True。
