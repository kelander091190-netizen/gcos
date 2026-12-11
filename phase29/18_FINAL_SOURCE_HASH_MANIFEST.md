# 18 · 修改文件完整 SHA256 清单

生成：2026-12-12T02:20+08:00

| 仓库路径（副本 `evidence/source/`） | 工作区路径 | SHA256（修改后） |
|---|---|---|
- `evidence/source/apps/api/src/website/website.dto.ts` — `apps/api/src/website/website.dto.ts` — `2b7273fc8795d00cc6458f88b3d020379bff44e0cc914924eede8e2995954aad`
- `evidence/source/apps/api/src/website/website.service.ts` — `apps/api/src/website/website.service.ts` — `1e14c68f48f588d4e19c224b3e5303390101549148c1438686cd22b348239ba7`
- `evidence/source/apps/api/src/website/website.service.test.ts` — `apps/api/src/website/website.service.test.ts` — `9afd66c91e5a2e374d044340ac6b54eee932457af0377626d0212fc9000679bd`
- `evidence/source/apps/api/src/website/phase29-audit-closure.integration.test.ts` — `apps/api/src/website/phase29-audit-closure.integration.test.ts` — `19bfc361512af06244f5168db1f6a1da15e47b7a71ac00171e8d583c25a3f6cf`
- `evidence/source/apps/api/src/website/phase29-final-remediation.integration.test.ts` — `apps/api/src/website/phase29-final-remediation.integration.test.ts` — `ffe01c8a077e54ba419f3f76cdfdc4aab569d0d930d096be055048294a6c0d5f`
- `evidence/source/apps/api/src/website/public-website.service.test.ts` — `apps/api/src/website/public-website.service.test.ts` — `b811dec8550b60b8b00fd87ff6d304b10e9a876377b2851fd7e07262ffd2d8d2`
- `evidence/source/apps/api/src/website/website-w2.service.test.ts` — `apps/api/src/website/website-w2.service.test.ts` — `23651d4d5886213de3d22a45c41dcfe3e912256aa3799e543b0428e5e52f9f91`
- `evidence/source/apps/web/src/lib/w3/session.ts` — `apps/web/src/lib/w3/session.ts` — `6dadc2e7e4afae069dcf64f7edaed518730697eb1727336c89eb2779000f90fc`

修改前基线取自完整备份 `GCOS_BACKUP_20261212_005258/source_code/`（见 `evidence/fr_before/`）。
逐文件差异：`evidence/fr_diffs/`（已规范化换行，去除 CRLF/LF 噪音）。
新增文件：`phase29-final-remediation.integration.test.ts`（备份中不存在，diff 为整文件新增）。

冻结边界（未变）：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、payment-state-machine `b2eb4b06…`（`FR_integrity.log`）。
所有修改均在安全边界内，无 Migration、无生产、无真实 Provider。

## 独立审查补正更新（CORRECTION-003, 2026-12-12T02:38+08:00）
本轮修改文件最新 SHA256（工作区与交付副本一致）：

- `apps/web/src/lib/w3/api.ts` — `bcc7f8b9be6a01b0081c0ea62781e6d0f2b0f666a216342edb9db98333c2acb4`
- `apps/web/src/lib/w3/session.ts` — `6773b18ff3b266ec444e64336ef275644d78f19fd9b0fc4bb9e091561dc5e98f`
- `apps/api/src/website/website.dto.ts` — `2d35431db3736c4abdcaf105938ab35cbdfb433dd8a89778ae026d23ea052aa6`
- `apps/api/src/website/phase29-final-remediation.integration.test.ts` — `a3d84a17ea92816f104095f3c40e14fb597e8cda990d57a6a3316ea22829656d`
- `apps/api/src/website/website.service.test.ts` — `dd8e2dfc1fb29882acf42d3b961601f4745ab342a0adc53cb011a0c3f5595527`

旧哈希已被本轮正当修改取代；三方比对详见 `24_FINAL_SHA256_RECONCILIATION.md`。
