# GCOS 全站前端重构证据索引与归档清单

- 交付物：13 / 13
- 正式交付目录：`docs/internal-readiness/full-redesign/deliverables/`
- 运行与审计目录：`docs/internal-readiness/full-redesign/audit/`、`runtime/`、`evidence/`、`screenshots/`

---

## 1. 十三项正式交付物

| # | 文件 | 状态 |
|---:|---|---|
| 1 | `01_FULL_SITE_ROUTE_MATRIX.json` | 75 路由 |
| 2 | `02_PAGE_API_SERVICE_PERMISSION_MAP.json` / `.md` | 225 API 端点映射 |
| 3 | `03_BUSINESS_FLOW_MATRIX.md` | 买家 11 / 商户 15 / 平台 17 步骤 |
| 4 | `04_OFFICIAL_REPLICA_COMPARISON_REPORT.md` | 逐像素对照 + 合规差异 |
| 5 | `05_DESIGN_SYSTEM.md` | 引用 Phase 1 权威 Design System |
| 6 | `06_CONSOLE_INFORMATION_ARCHITECTURE.md` | 商户 18 / 平台 17 模块 |
| 7 | `07_IMPLEMENTATION_MANIFEST.md` | 源码与桌面同步清单 |
| 8 | `08_BUSINESS_E2E_REPORT.md` | 41/41 checks PASS |
| 9 | `09_SECURITY_AND_TENANT_ISOLATION.md` | RBAC / CSRF / 租户隔离 |
| 10 | `10_VISUAL_EVIDENCE.md` | 61 页 + 30 原型 + 12 W3 |
| 11 | `11_ENGINEERING_REGRESSION_REPORT.md` | 全部门禁 PASS |
| 12 | `12_REMAINING_GAPS_AND_EXTERNAL_BLOCKERS.md` | 如实登记 |
| 13 | `13_EVIDENCE_INDEX_AND_ARCHIVE_MANIFEST.md` | 本文件 |

---

## 2. 审计与运行证据

| 类别 | 路径 |
|---|---|
| 路由扫描 | `audit/ROUTE_MAP.json`、`audit/scan_routes.py` |
| 页面权限映射 | `audit/PAGE_API_PERMISSION_MAP.json/.md`、`audit/build_page_api_map.py` |
| 官网原版截图 | `audit/CAPTURE_BASELINE.mjs`、`audit/BASELINE_CAPTURE.json`、`audit/screenshots/ref-*.png` |
| 原版模板 | `audit/build_official_template.py`、`audit/official-template.html` |
| 复刻验证 | `audit/CAPTURE_REPLICA.mjs`、`audit/screenshots/replica-new-1440x900.png` |
| 工程门禁 | `audit/GATE_TYPECHECK.log`、`GATE_LINT.log`、`GATE_FORMAT_RERUN.log`、`GATE_TEST.log`、`GATE_BUILD_RERUN.log`、`GATE_BASELINE.log`、`GATE_LEDGER.log` |
| 演示配置 | 已按创始人约束从正式工作区移除；仅桌面预览副本保留，不在本交付包内 |
| 买方 E2E | `runtime/FR_DEMO_BUYER_E2E.mjs`、`evidence/FR_DEMO_buyer*.evidence.json` |
| 三端 E2E | `evidence/FR_DEMO_merchant.evidence.json`、`FR_DEMO_platform.evidence.json` |
| 全站截图 | `runtime/FR_AFTER_ALL_PAGES_CAPTURE.mjs`、`runtime/FR_AFTER_ALL_PAGES.evidence.json`、`screenshots/AFTER/*.png` |

---

## 3. 隔离数据配置证据

- 演示数据配置脚本与其证据已从正式工作区移除（仅桌面预览保留），不在此交付包内。
- `FR_DEMO_buyer.evidence.json` 与两次重跑：3 笔真实 Mock 订单、3 条履约权益（仅隔离库，非生产）。
- 数据库目标始终为 `gcos_phase8_e2e_pg16_rt_001`；未写生产。

---

## 4. 备份与同步

- 变更前：`GCOS_BACKUP_20261208_035534`（CRC PASS / 12/12 恢复样本 / NON_DESTRUCTIVE）
- 收尾备份：`GCOS_BACKUP_20261208_043928`（41,794 文件 / 5,744,149,257 B / CRC PASS / 恢复样本 12/12 / CURRENT 更新 / NON_DESTRUCTIVE / PRUNE_SKIPPED）。
- 桌面预览：9 个差异源码 + `public/official/` 已同步；API dist 重建；服务健康 200。

---

## 5. 边界声明

- 本目录所有证据均来自隔离环境或静态源码扫描。
- 未包含真实身份、真实资金、生产凭据或生产部署信息。
- `COMMERCIAL_RELEASE: NOT_READY` 未被本轮改变。

`EVIDENCE_INDEX: PASS`
`ARCHIVE_MANIFEST: PASS`
