# 04 — 需求矩阵状态（136 PRD + 7 NEW_GAP）

> 唯一矩阵：`docs/internal-readiness/final-internal-completion/GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.csv`（143 行数据 + 1 表头，21 列）与配套 `.md`。两份文件只读呈现实测，不在本交接中修改。
> 唯一 PRD：`GCOS_全球創作者商業作業系統_完整整合版生產級PRD_v2.2.docx`，SHA-256 `771f4cd711d13868645b787e0607fc5b5ad3578b93d7c0a130556557c2c132fd`；v2.2 控制章 0.1–0.6 + 附录 F–N 优先；禁删 Requirement ID、禁 MUST→SHOULD。

## 1. 八状态统计（PRD136 与 NEW_GAP 分列，不混算完成率）

| 状态 | 全部(143) | PRD136(136) | NEW_GAP(7) |
|---|---:|---:|---:|
| DONE | 55 | 52 | 3 |
| IMPLEMENTED_UNVERIFIED | 5 | 5 | 0 |
| PARTIAL | 64 | 60 | 4 |
| NOT_IMPLEMENTED | 2 | 2 | 0 |
| BLOCKED_EXTERNAL | 8 | 8 | 0 |
| BLOCKED_AUTH | 9 | 9 | 0 |
| DEFECT | 0 | 0 | 0 |
| DEPRECATED | 0 | 0 | 0 |
| **合计** | **143** | **136** | **7** |

- 源矩阵 `new_status` 136 项 DONE 57 = 本表 PRD136 DONE 52 + IMPLEMENTED_UNVERIFIED 5，一一对应、未丢项。
- PRD136 内部完成率（DONE/136）= **38.2%**；5 项已实现未实测单列，不并入完成率。
- NEW_GAP DONE 3/7 = 42.9%；DONE 的 3 项是 005/006/007（本轮真实 PG16/HTTP E2E 支撑）；001–004 仍 PARTIAL。
- 状态映射口径：DONE 必须源码+测试实证；仅 MANUAL_PATH 的 5 项（TEN-005/STORE-002/ORD-004/PAY-007/ADM-007）降为 IMPLEMENTED_UNVERIFIED；无证据支持标 DEFECT/DEPRECATED，诚实留 0。

## 2. 可内部完成的 63 项缺口（状态 ∈ PARTIAL/IMPL_UNVERIFIED/NOT_IMPL 且非外部、非决策阻断）

| 分组 | 项数 | 代表 ID |
|---|---:|---|
| 交易 | 9 | CAT-005、BUY-010、ORD-004/007/010、FEE-007、PAY-003/007/014 |
| W3 | 2 | STORE-002、STORE-007 |
| SaaS | 7 | SUB-001/002/003/004、USAGE-001/002/003 |
| 后台 | 12 | TEN-003/004/005/007、ONB-001/004/005、ADM-002/003/005/007、GEO-006 |
| 账户 | 6 | AUTH-001/002/004/006/007/008 |
| 运营 | 8 | NOT-001/002/003、SUP-002/003、AN-001/002/003 |
| 数据库 | 5 | FIN-003/004/005/006、NEW_GAP-004 |
| 隐私 | 8 | FILE-003/006、SEC-001/003/004/005/006/007 |
| 灾备 | 6 | OPS-001/002/003/004/005/006 |

每项的建议责任文件与最小实施范围见 `GCOS_FINAL_INTERNAL_COMPLETION_MATRIX.md` §4.1–§4.9；均基于现有源码落点，不重写已通过验收模块。注意：矩阵基于任务开始时的磁盘源码只读核验，部分 ID 在当前 HEAD 可能已部分推进（例如 W2 模板复制已在最终提交实现，但矩阵中 STORE-002 仍作 IMPL_UNVERIFIED）——下一轮须先逐项复核再动工，禁止照抄矩阵状态当作当前事实。

## 3. 明确不在"可内部完成"范围（不得伪装）

- **BLOCKED_EXTERNAL 8**：ONB-003 / PAY-006 / PAY-009 / ADM-004 / GEO-001 / GEO-003 / GEO-004 / GEO-005 —— 依赖真实 Provider / Corridor / KYC / 法律 / Sandbox。
- **BLOCKED_AUTH 9**：STORE-003 / CAT-006 / CAT-007 / CAT-008 / PAY-013 / CMS-001/002/003 / GEO-002 —— 需创始人授权或 PRD 0.3 降级解锁。
- **NEW_GAP-001/002/003**：需 team-lead / ChatGPT 架构决策（0067/0068 归属、平台/租户 GUC 与 `USING true` 收紧范围），标 `是否需ChatGPT决策=YES`。NEW_GAP-004 已列入数据库组内部可完成。
- 任何 Mock / Sandbox / InMemory / NOOP / INTERNAL_SIMULATION 能力不得标为真实生产或真实资金；SKIP / NOT_RUN / BLOCKED 不计 PASS。

## 4. 下一轮使用矩阵的正确姿势

1. 重新读取当前 HEAD `bc1244df…` 的实际源码与测试，逐项复核 63 项的真实状态（矩阵是快照，不是实时事实）。
2. 每次更新状态必须有源码路径 + 测试名 / HTTP 响应 / DB 断言作为证据；不得仅改 CSV 单元格。
3. 136 base 与 7 NEW_GAP 分开统计；完成率分母固定 136，禁止把 NEW_GAP 或未授权项并入分子虚增 DONE。
4. 决策项（DEC-01…DEC-07）与授权项（EXT-01…EXT-12）在收到明确决策前保持原状态，不擅自实施。
