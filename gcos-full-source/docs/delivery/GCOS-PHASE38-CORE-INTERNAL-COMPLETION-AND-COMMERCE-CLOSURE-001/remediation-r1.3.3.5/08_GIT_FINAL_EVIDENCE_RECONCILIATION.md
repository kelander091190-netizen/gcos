# 08 Git 最终交付证据一致性（P1-02）

## 问题

R1.3.3.4 的 `remediation-r1.3.3.4/evidence/22_git_final_check.log` 记录的是**首次推送**状态：

- delivery HEAD：`61d3989e140d57cc50cc16b45c8291e07c8f6525`
- manifest：51 行、SHA256 `87767c13c5a1bb250214b1fd3baff03b1cceca305ca71f2c643b5dd8e49e64f0`
-  tracked 日志：24 个

而 R1.3.3.4 的**最终** HEAD 是 `5403c81d41ae62a03368ac0e26d00e4ffbe7e0f4`，其 manifest 为 52 行、SHA256 `28dd0b8c01d7e6cad215c51ff064b5213083c731a23ff73b0dc2d94df430b636`、25 个日志。原 22 日志不能继续描述为 5403c81d 的最终核验结果。

## 处置

1. **保留原始记录**：`22_git_final_check.log` 原样保留，不删除、不改写历史失败/旧版本证据（含代理 502、直连超时原始记录）。它的性质在 `15_GIT_DELIVERY.md` 中已明确标注为"首次推送核验记录"。
2. **补充最终核验**：新增 `evidence/00_git_baseline_final_check_r1334.log`，针对最终 HEAD `5403c81d` 独立核验 R1.3.3.4 manifest 与日志跟踪状态。

## 最终核验结果（evidence/00）

```
HEAD=5403c81d41ae62a03368ac0e26d00e4ffbe7e0f4
MANIFEST_ROWS=52
BLOB_MISMATCHES=0
MANIFEST_SHA_ACTUAL=28dd0b8c01d7e6cad215c51ff064b5213083c731a23ff73b0dc2d94df430b636
MANIFEST_SHA_DECLARED=28dd0b8c01d7e6cad215c51ff064b5213083c731a23ff73b0dc2d94df430b636
MANIFEST_SHA_MATCH=True
TRACKED_LOG_FILES=25
git status: ## delivery/internal-closure-full-source-20261219 (clean)
```

- 最终 HEAD、main、工作区在 preflight 与本轮均独立核验（git ls-remote + GitHub connector 双通道）：
  - delivery=`5403c81d41ae62a03368ac0e26d00e4ffbe7e0f4`
  - main=`aeeb3afde795c2aa420bf9b8df99c031f2bffa6c`（未变）

## Manifest 自引用规则

R1.3.3.4 的 `14_SOURCE_CHANGE_MANIFEST.csv` 采用：manifest 自身与其 `.sha256` 文件不列入清单（自引用），`.sha256` 文件记录 CSV 本体的 SHA256。本轮 R1.3.3.5 manifest 沿用同一规则。

## 结论

P1-02 闭环：旧日志如实标注为首次推送记录，最终 HEAD 的核验有独立原始日志支撑，manifest 52/52 与最终 Git blob 一致。
