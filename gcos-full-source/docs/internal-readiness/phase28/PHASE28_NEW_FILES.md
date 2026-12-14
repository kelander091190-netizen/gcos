# Phase28 新增文件总清单

分类依据：Phase28 本轮创建（Phase27 结束时不存在）。源码修改文件见 `PHASE28_CHANGED_FILES.md`。
工作区非 git 仓库，分类基于实施记录与文件存在性核对。

## 新增源码/测试文件
| 文件 | 说明 |
|---|---|
| `apps/web/src/lib/w3/__tests__/phase28-save-reliability.test.ts` | 6 项保存可靠性状态机单测（本轮新建） |

## 新增报告与证据文件（docs/internal-readiness/phase28/）
- `PHASE28_IMPLEMENTATION_REPORT.md` — 实施总报告
- `PHASE28_FINAL_READINESS_DECISION.md` — 5 态判定
- `PHASE28_CHANGED_FILES.md` — 修改文件清单
- `PHASE28_SAVE_RELIABILITY.md` — A 工作流说明
- `PHASE28_BROWSER_GATE.md` — F 工作流说明
- `PHASE28_BLOCKERS.md` — 阻断与保留事项
- `PHASE28_NEXT_PHASE_HANDOFF.md` — 独立审查交接
- `AUDIT_PACKAGE_MANIFEST.md` — 本审计包提取清单
- `PHASE28_NEW_FILES.md` — 本文件
- `gen_reports.py` — 报告生成脚本
- `P28_BROWSER_GATE.mjs` — 严格浏览器门禁脚本
- `P28_API_BUILD.log` / `P28_WEB_BUILD.log` — 实施当时构建原始日志
- `MANIFEST.sha256` — phase28 目录初始清单
- `before_snapshot/` — 11 个修改前文件快照
- `diff/` — 7 份修改前后 diff
- `audit_logs/` — 本次审计重跑/诊断原始日志（7 份）

## 未新增
- 无新增数据库 Migration（迁移 ledger 仍 54/54，哈希未变）
- 无新增生产配置、Provider 接入、真实资金/身份相关文件
