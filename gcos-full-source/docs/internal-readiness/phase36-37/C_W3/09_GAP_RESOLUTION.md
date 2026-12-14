# C_W3 09 · 缺口（G1-G5）收敛台账

| 缺口 | 原状态 | 本轮处置 | 结论 |
|---|---|---|---|
| G1 写链路无端到端浏览器实测 | BLOCKED_EXTERNAL（无 API/PG） | 起隔离 PG16 库 gcos_w3_p36 + API:3122 + Web:3057，合成商户经真实 API 建站/保存/发布/回滚，E2E step 1,2,10,11,12,13 全通过 | **PASS**（隔离环境，非生产） |
| G2 模板中心导出 UI 未接线 | 实现缺口 | api.ts 新增 exportTemplate + page.tsx 导出按钮 + 2 单测；E2E step 13 GET export 200 | **PASS** |
| G3 服务端陈旧注释 website-blocks.ts | 跨组文件 | 定位在 `apps/api/src/website/block-registry.ts:126`（非 C 组所有权），报 team-lead 协调；未改 | **报协调**（跨组） |
| G4 演示站 404 console error | 待核实 | 定位为浏览器 favicon.ico 请求（全局资源），W3 资源全 200；报 team-lead | **非 W3 缺陷**（已报） |
| G5 编辑器交互浏览器走查未做 | 验证缺口 | E2E step 2-9 逐项真实浏览器操作（DnD/多选/编组/定位/辅助线/键盘/Tab/响应式），13/13 PASS | **PASS** |

## 本轮源码改动（均在 C 组所有权内）
- `apps/web/src/lib/w3/api.ts`（+exportTemplate）
- `apps/web/src/app/dashboard/website/templates/page.tsx`（+导出按钮/处理）
- `apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts`（+2 测试）
- 未触碰任何 D 组普通商户/平台页面；未创建第二套引擎；未改后端冻结边界。

## 硬边界遵守
- 未用静态设计图/源码搜索冒充完成；所有「完成」项有真实浏览器或真实单测证据。
- 未删除测试或放宽断言制造 PASS（E2E step 9/10 初版为弱断言，已主动加强后重跑）。
- 外部依赖（生产 API/DB）未触碰；隔离环境使用本地 test 容器与合成数据。
