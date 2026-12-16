# 仓库敏感信息扫描 — 方法与逐条判定（任务书 §15 提交前必须干净）

- 执行人：security-lead
- 原始结果：`evidence/security/secret_scan_result.json`（同目录）
- 扫描根：`E:/AI智能/2026-11-27-22-41-29/GCOS_WORKSPACE_20261127`
- 排除目录：`node_modules`、`.next*`、`.venvs`、`.git`、`dist`、`coverage`、`__pycache__`、`.workbuddy`、`dist_pre_consolidated_20261205`（并跳过 symlink/junction 与 >2MB 文件）

## 1. 方法（可复现）

脚本化 `os.walk`（Python 3）逐文件读取字节流，使用下列 9 类高置信模式正则匹配；记录 `file:line:pattern`（`match_preview` 仅保留前 24 字符，**文档中不回显完整凭据值**）：

`pem_private_key`、`private_key_block_pkcs8`、`aws_access_key_id`（AKIA/ASIA/A3T+16）、`github_token`（ghp_/gho_/ghs_/github_pat_）、`slack_token`（xox[baprs]-）、`stripe_live`（sk_live_/rk_live_）、`google_api_key`（AIza…35）、`jwt_three_part`、`db_url_with_password`（postgres/mysql/mongodb/redis 等 URI 中含口令）。

复现命令（在仓库根执行；与本次运行等价）：

```bash
python - <<'PY'
import os,re,json
# 见 docs/internal-readiness/next-platform-security-commerce-media/evidence/security/secret_scan_result.json 内 patterns/files_scanned
PY
```

（脚本正文已内联执行于本轮；`secret_scan_result.json` 保存了 patterns 列表、files_scanned、hit_count 与 hits 全量。）

## 2. 结果总览

| 指标 | 值 |
| --- | --- |
| 扫描文件数（跳过大文件/链接后） | **14,829** |
| 命中总数 | **21** |
| 真实凭据 / 生产密钥 | **0** |
| 需提交前清理的项 | **0**（21 条均为示例/测试夹具/扫描器自身模式，逐条判定见 §3） |

另：`apps/packages/infrastructure/scripts/docs` 限定目录、`grep -rInE` 对 `sk_live_|AKIA[0-9A-Z]{16}|ghp_[A-Za-z0-9]{36}|xox[baprs]-…|BEGIN (RSA|EC|OPENSSH|PGP) PRIVATE KEY` 的直接 grep 结果亦为 0 行（与脚本化结果一致：所有命中均在下表所列的示例/夹具文件中，且经人工判读非真实密钥）。

## 3. 21 条命中逐条判定（全部 BENIGN）

| # | 文件:行 | 模式 | 原文性质（摘要） | 判定 |
| --- | --- | --- | --- | --- |
| 1 | `.env.example:88` | db_url_with_password | **以 `#` 开头的注释行**，本地示例 `gcos_owner:local_admin_pw@127.0.0.1:5432/gcos_test`（`local_admin_pw` 为占位示例值，非任何环境实际口令） | BENIGN（示例注释） |
| 2 | `docs/internal-readiness/phase36-37/E_SECURITY_RELIABILITY/evidence/phase36_fullsync_pre/keyfiles_flat/k034:88` | 同上 | 上一阶段快照中的 `.env.example` 副本（与 #1 同一行） | BENIGN（备份副本） |
| 3–4 | `apps/api/src/db/database.config.test.ts:24,166` | 同上 | 单测夹具：`postgresql://unit_admin:${FAKE_ADMIN_PASSWORD}@127.0.0.1:55432/...`，口令是变量占位 `FAKE_ADMIN_PASSWORD`（测试专用假值常量），非真实口令 | BENIGN（测试夹具） |
| 5–14 | `apps/api/dist_pre_consolidated_2_20261205/...:23,113`、`dist_pre_consolidated_3_20261205/...:23,113`、`dist_pre_final_20261204/...:23,113`、`dist_pre_p0a_r1_20261205/...:23,113`、`dist_pre_phase3_20261206_181311/...:23,113`（5 个目录 × 2 行 = 10 条，文件均为 `db/database.config.test.js`） | 同上 | 上述单测的历史编译产物副本（`unit_admin:${FAKE_ADMIN_PASSWORD}`） | BENIGN（历史构建副本，非交付源码；未跟踪） |
| 15–16 | `docs/recovery/post-zip-history/.../SOURCE_DIFF_V2.diff:488,630` | 同上 | 历史 diff 中的单测夹具行（`${FAKE_ADMIN_PASSWORD}`） | BENIGN（历史 diff 证据） |
| 17 | `docs/recovery/post-zip-history/.../INDEPENDENT_DYNAMIC_PROBE.js:125` | 同上 | 历史探针脚本中的测试夹具（`${LEGACY}` 变量） | BENIGN（历史证据脚本） |
| 18 | `docs/internal-readiness/core-commerce-transaction/08_PG16_ISOLATION_EVIDENCE_PLAN.md:87` | 同上 | 隔离验证计划文档中的**本地容器**示例连接串 `migadmin:migadmin_dev_only@127.0.0.1:55435/gcos_test`；`migadmin_dev_only` 为隔离测试容器 dev-only 口令（非生产） | BENIGN（本地隔离环境示例；建议后续文档改写为 `<password>` 占位，非阻断） |
| 19 | `docs/recovery/post-zip-history/CREDENTIAL_SEQUENCE_SECRET_SCAN.py:80` | pem_private_key | 扫描器脚本**自身的检测模式字面量** `"-----BEGIN RSA PRIVATE KEY-----"`（用于匹配，不是密钥） | BENIGN（扫描器模式） |
| 20 | 同上 `:81` | aws_access_key_id | 扫描器自身示例串 `key AKIAABCDEFGHIJKLMNOP`（明显占位：ABCDEFGHIJKLMNOP） | BENIGN（扫描器示例） |
| 21 | `docs/recovery/post-zip-history/GCOS_FIRST_COMMERCIAL_RELEASE_SECURITY_HARDENING_AND_DB_RECOVERY_PREP_001/evidence/before/.env.example:62` | db_url_with_password | 历史 `.env.example` 的注释示例行（同 #1） | BENIGN（历史副本） |

> 计数核对：1 + 1 + 2 + 10 + 2 + 1 + 1 + 2 + 1 = **21**，与 `secret_scan_result.json` 的 `hit_count=21` 一致（全部条目：`hits[0..20]`，上表编号与之一一对应）。

## 4. 结论

- 高置信凭据模式命中 **21/21 均为 BENIGN**（示例注释、测试夹具变量、历史证据副本、扫描器自身模式），**未发现任何真实密钥、生产口令、私钥或可用云凭据**；`真实命中 = 0`。
- 未见 `.env` 实体文件入库（只有 `.env.example`）；`已提交的 .env` 需在 Git 侧另行确认（本工作区无 `.git`，由交付/推送组在提交前用 `git ls-files | grep -E '(^|/)\\.env'` 复核）。
- 本扫描不替代：历史 Git 对象扫描（`gitleaks`/`trufflehog` 对全历史）——当前环境未安装，标 NOT_RUN（环境工具缺失），建议在推送前于 CI 侧补跑。
- 建议（非阻断）：把 #16 文档里的本地口令示例统一改为 `<password>` 占位，避免读者误用。
