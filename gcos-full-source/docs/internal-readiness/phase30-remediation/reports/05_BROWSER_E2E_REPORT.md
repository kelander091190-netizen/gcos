# 浏览器 E2E 报告

- Harness：`scripts/phase30-browser-e2e.mjs`
- 结果文件：`evidence/e2e-run/E2E_RESULTS.json`
- SHA256：`ae8a89e5f11a720bb18953d3d72dcc0cceb2a2c60c02ec05d5d4837fb4282899`
- 汇总：24 PASS / 0 FAIL / 0 BLOCKED / 0 console error / 279 network responses
- 截图：24 张，逐张 SHA256 见 `evidence/e2e-run/MANIFEST.sha256`

## 新增步骤

| ID | 场景 | 关键断言 |
|---|---|---|
| 18A | CAS 双会话 | 新版本 2xx、stale token 409、缺版本 400 |
| 18B | 自由定位/缩放/Inspector/刷新恢复 | 8px 吸附、10% 宽度、undo/redo、保存回读、刷新恢复 |
| 18C | 54 Block 浏览器矩阵 | 54 个真实区块 × desktop/tablet/mobile，无横向溢出 |
| 18D | 模板边界 | 非法/跨租户 ID 拒绝、越权网站拒绝、Release 指针未变（仅写草稿） |
| 18E | 响应式全量 | 编辑器/Inspector/图层/模板/公开站/54 Block 三断点 |

## 模板中心独立截图

- `14-template-detail.png`：`9f303eb1554d5eaff6c2ca2ec0ffdd68c20ca9d174636d92224bb9cb56a4d639`
- `15-import-precheck.png`：`bafd90fb4379acc7f2911b69b498cccc0b00d3c3a2c71d135fb169ccc7b00169`
- 两张 SHA256 不同，不再重复。
