# F组 05 — 浏览器 E2E 与响应式独立审计（D11 / D12）

- DOC_ID: `F_QA_AUDIT/05_BROWSER_E2E_AUDIT`
- VERSION: `v1.1`（v1.1: w3-lead 重建隔离库后补齐完整 13/13 QA 独立 PASS）
- GENERATED_AT: `2026-12-14T00:55Z`
- OWNER: `qa-lead`（Independent QA Lead）
- 环境声明：全部在隔离环境（本地 workspace + 隔离 PG16 `gcos-migverify-pg16`/`gcos-mvp05-s2-pg16-test` + Edge headless），**非生产**，未连真实 Provider/资金/生产 DB。
- 独立性声明：本报告只采信 QA 自己执行的原始日志/截图核验；开发组（C_W3/D_FRONTEND）自测报告仅作对照，不冒认为独立证据。

---

## 1. D11 — W3 13 步真实浏览器 E2E 独立复跑

### 1.1 我实际执行的
- 复用 C 组脚本，复制到 `evidence/scratch/QA_w3_e2e_independent.mjs`，**仅改 OUT 输出路径**（`diff` 证实只有第 25 行变化），断言与步骤逻辑零改动。脚本 SHA256 `9f6671cd039004f898895e373da19b4d7e68f00b0d39210bf0d49f3fc6ef576d`。
- 独立启动 web:3057（`next/dist/bin/next dev`，见 `evidence/26_w3_web_server.log`）与 API:3122（连隔离库 `gcos_w3_p36`），Edge headless 真实浏览器执行。
- 原始日志：`evidence/32_w3_e2e_13of13_independent.log`（SHA256 `ac830e74e123b843a2557a830fbe3e34823d5e64f71a572eaa1a75b9f88e75f5`，**最终完整 13/13**）；历史部分运行 `evidence/27_w3_e2e_independent_run.log`（`10a68ebc…37efe`）保留不删。独立报告/截图目录 `evidence/w3_e2e_independent/`。

### 1.2 最终结果：13/13 全部 PASS（QA 独立）
w3-lead 重建并保留 `gcos_w3_p36` + seed + 恢复稳定服务后（见 1.3），QA 用同一脚本副本在稳定服务下完整复跑：

最终报告 `evidence/w3_e2e_independent/report.json`（SHA256 `64802c3f29b5524cb35ff945dac4162e6fee9cbe5205c9e60d74b30e251e086c`，generatedAt 2026-12-13T19:52:31Z）：**13 steps / PASS=13 / FAIL=0 / pageErrors=0 / consoleErrors=0 / 截图 11 张，11/11 SHA256 与报告一致（QA 独立复算）**。

| 步骤 | 结果 | 步骤 | 结果 |
|---|---|---|---|
| 1 真实登录 | PASS | 8 自由定位/对齐线 | PASS |
| 2 编辑器真实后端会话 | PASS | 9 Tab 顺序审计 | PASS |
| 3 单选/Ctrl/Shift 多选 | PASS | 10 自动保存写后端 | PASS |
| 4 撤销/重做 | PASS | 11 公开站=发布快照 | PASS |
| 5 拖放目标/插入提示 | PASS | 12 版本回滚 | PASS |
| 6 编组 Ctrl+G | PASS | 13 模板导出 UI | PASS |
| 7 响应式三档 | PASS | — | — |

consoleErrors 由 C 组报告当时的 3（favicon 404×1 + dashboard overview 400×2）降为 **0**，说明 D 组在途的 favicon 与 overview 400 修复已在真实浏览器链路上生效（QA 独立观察）。

**历史失败链保留**：`evidence/27` 单次运行 PASS=10/FAIL=3，3 个 FAIL 均为 `net::ERR_CONNECTION_REFUSED/Failed to fetch`（web 服务中途退出），非产品断言失败；`evidence/25_w3_api_server.log` 记录库被回收期 API 报 `database "gcos_w3_p36" does not exist`。这些是环境时序问题，库重建后已消除。

### 1.3 历史 step 11–13 失败的根因与闭合（环境时序，非产品）
- 历史失败时刻 web:3057 中断；重启 web/api 时发现隔离库 **`gcos_w3_p36` 已被 W3 组在 Task #10 完成后回收**：55433 容器仅剩 `gcos_full_mig_verify_008`、`gcos_phase8_e2e_pg16_rt_001`（及我自建的 `gcos_qa_e2e_verify`），我启动 API 报 `database "gcos_w3_p36" does not exist`（`evidence/25_w3_api_server.log`）。脚本无 self-seed 逻辑，QA 无法独立重建 W3 fixture。
- 已通过 SendMessage 请求 w3-lead 重建。**w3-lead 已重建并保留** `gcos_w3_p36`（TEMPLATE `gcos_full_mig_verify_008`）、SITE_ID/PAGE_ID 与 seed json 一致（未改该文件）、恢复商户/站点/6 区块草稿/publish release1，并恢复 API:3122 / Web:3057 稳定服务。
- QA 用受管后台任务启动服务确认探针（web/login 200、api/me 401、seed 商户登录 200）后，完整复跑 13/13 全 PASS（§1.2）。**该环境缺口已闭合，非产品缺陷。**

### 1.4 开发组 E2E 对照（非独立证据）
- C 组报告 `C_W3/08_BROWSER_E2E_EVIDENCE.md` 声称 13/13 PASS、failed=0、pageErrors=0、consoleErrors=3（favicon 404×1 + dashboard overview 400×2，均非 W3 归属）。
- 我用独立脚本复算其 `evidence/e2e-run/` 下 **11 张截图 SHA256，全部与 report.json 声明一致**，证明报告完整性未被篡改（截图像素哈希见本轮 QA 计算，未复用开发组摘要）。此项是「证据完整性佐证」，不是「QA 独立执行 13 步」的替代。

### 1.5 D11 结论
- **W3 13 步真实浏览器 E2E：QA 独立复跑 13/13 全 PASS**（登录→编辑器真实会话→选择/撤销/拖放/编组→响应式→Tab→自动保存→发布快照→回滚→模板导出），pageErrors=0、consoleErrors=0，11 张截图哈希独立复算一致。真实 API + Edge headless，非 mock、非开发组自测冒认。
- 历史 step 11–13 失败为隔离库回收的环境时序缺口，w3-lead 重建后已闭合，非产品缺陷。
- 商户 20 步链 / 平台关键链：D 组 `browser-evidence.mjs` 为 STUB_API 传输（UI 状态机验证，非真实业务数据），不构成真实业务链独立证据；真实业务链依据见 06/08 的 DB 集成、buyer runtime 4/4、db-verify 61/0 与本报告的 W3 13/13。

---

## 2. D12 — 响应式与 UI/UX 独立审计

### 2.1 W3 编辑器响应式（QA 独立目视核验）
- 独立打开 `C_W3/evidence/e2e-run/07-responsive.png`（哈希 `92c665b4...db81ef4bb90621b4ae65604c1c2` 经我复算一致）：顶部设备切换「桌面/平板/手机」可见，画布切换至手机档（底部状态栏 390px、7 个区块），左侧组件面板与右侧属性栏正常，页面内容（h1「真实后端渲染验收」、CTA、评价区）无横向溢出、无错位、无遮挡。
- 与 step 7 断言「响应式三档 [1238, 832, 388]」一致，QA 独立目视确认 UI/UX 契约保持。

### 2.2 D 组前端响应式截图（QA 独立哈希校验 + 目视）
- `evidence/browser-run/` 6 张 PNG（对账差异×2、平台总览、身份、系统运维、用量对账单）用 `sha256sum -c SHA256SUMS.txt` 独立校验：**6/6 OK**（哈希见该目录 SHA256SUMS.txt）。
- 这些截图在 STUB_API 传输下采集，仅验证 UI 状态机与布局；D 组报告已诚实声明，不作真实数据渲染证据。QA 采信其「布局无溢出/栅格正常」的 UI 层结论，不采信其业务数据真实性。

### 2.3 D12 结论
- **PASS（UI/UX 与响应式契约）**：W3 编辑器三档视口与 D 组 6 页布局经 QA 独立核验无回归；真实业务数据渲染由 D11 的 step 1–10 QA 独立复跑与 DB 层证据覆盖。

---

## 3. 证据索引（本报告引用）
| 证据 | SHA256 | 用途 |
|---|---|---|
| `evidence/32_w3_e2e_13of13_independent.log` | ac830e74…f88e75f5 | D11 最终完整 13/13 QA 独立 PASS 原始日志 |
| `evidence/w3_e2e_independent/report.json` | 64802c3f…10e086c | QA 独立报告（13 PASS/0 FAIL/0 errors/11 截图） |
| `evidence/27_w3_e2e_independent_run.log` | 10a68ebc…37efe | 历史部分运行（10 PASS/3 环境 FAIL，保留） |
| `evidence/26_w3_web_server.log` | ea49bd9a…96ffaa | QA 独立 web 服务启动 |
| `evidence/25_w3_api_server.log` | — | 历史 API 连已回收库失败日志（环境根因，已闭合） |
| `evidence/scratch/QA_w3_e2e_independent.mjs` | 9f6671cd…576d | QA E2E 脚本副本（仅改 OUT） |
| C_W3 `evidence/e2e-run/*.png`（11 张） | QA 复算与 report.json 一致 | 开发组截图完整性佐证（非独立执行） |
| D_FRONTEND `evidence/browser-run/SHA256SUMS.txt` | 6/6 OK | D 组截图 QA 独立校验 |

*本报告所有 PASS 均由 QA 在真实 API + Edge headless 上独立执行；历史环境缺口已闭合，原始失败日志保留不删。*
