# 浏览器 E2E 总报告

- 正式脚本：`scripts/phase30-final-evidence-closure-e2e.mjs`
- 正式证据：`evidence/e2e-run/E2E_RESULTS.json`、`E2E_TRACE.json`、`E2E_NETWORK.json`、`E2E_CONSOLE.json`、`MANIFEST.sha256`
- 命令：Edge headless + CDP，Web `http://127.0.0.1:3000`，API `http://127.0.0.1:3102`
- 结果：31 步，31 PASS，0 FAIL，0 BLOCKED
- Console error：0
- Network response：590
- 截图：37 张，清单 43/43 本地匹配，重复路径 0、重复哈希 0
- 运行覆盖：公开首页、登录、建站、编辑器、保存/发布、版本历史、指定 Release 预览和回滚、公开站快照、模板中心、三断点响应式、CAS、自由定位、54 Block 矩阵、模板边界、三环境矩阵、独立会话 CAS、Inspector、图层 DnD、Release A/B、视觉编辑、模板非法结构、撤销/重做与权限。
- 本轮登录步骤增加 React 水合后字段值断言，避免空邮箱提交导致伪失败；真实 API 登录仍为 2xx，`/auth/me` 为 200。
- `BLOCKED` 计数为 0；没有跳过项计入 PASS。
