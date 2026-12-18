# W2 一键复制模板 API + 版本兼容矩阵 — 实施证据

- 授权：team-lead（工作流 3，只读限制解除，仅 W3 模板相关文件与测试）
- 范围：后端 DTO→Controller→Service→DB + 审计；前端 api-endpoints / API client / 模板中心页面；2 个测试文件。未改冻结内核、未碰 apps/web/tsconfig.json（构建后已按基线 SHA 恢复）、未做 Git/I 盘/生产。

## 1. 后端

| 文件:行号 | 变更 |
|---|---|
| `apps/api/src/website/website.dto.ts:281` | 新增 `DuplicateTemplateDto{name,slug,version?}`；slug 走 SLUG_RE，version 可选正整数；无 tenant_id/id/hash 字段 |
| `apps/api/src/website/website.controller.ts:376-397` | `POST /website/templates/:templateId/duplicate`，`@RequireMerchantPermission(CREATE)` + `MerchantRoleGuard`，`operationId=websiteDuplicateTemplate`；templateId 取自 URL，tenant/user 取自 req.auth |
| `apps/api/src/website/template.service.ts:254-330` | `duplicateTemplate`：(1) ULID 校验 templateId，(2) 租户 RLS 读取源行 `(tenant_id=$1 AND id=$2)`，(3) hash 校验失败 400，(4) `validateTemplate` 复制合法 body，(5) 新 ULID + 新 slug/name/version 写入 `website_template`（append-only，schema_version 沿用源行），(6) `ops_audit_entry` 追加 `TEMPLATE_DUPLICATE` MERCHANT 审计，(7) 23505 → 409 `VALIDATION_ERROR` |

- 无需 Migration：`website_template`（0039）已含 `id/tenant_id/name/slug/version/schema_version/site_template/immutable_hash/created_at`，复制只 INSERT 新行，不改表结构。`ops_audit_entry`（0032 + 0066）已存在且 gcos_app 有 INSERT 授权、MERCHANT scope 通过 0066 RLS insert policy。
- 安全：源行 tenant-scoped RLS；客户端不能传 tenant/id/hash；源 hash 不匹配 fail-closed；slug 冲突 409；副本不触碰 draft/publish/public。

## 2. 前端

| 文件:行号 | 变更 |
|---|---|
| `apps/web/src/lib/api-endpoints.ts:398,2274-2277` | `API_PATHS.website.website_templates_templateId_duplicate_post` + API_OPERATIONS 条目 |
| `apps/web/src/lib/w3/api-endpoints.ts:14-16` | `W3_TEMPLATE_ENDPOINTS.duplicate(templateId)` |
| `apps/web/src/lib/w3/api.ts:479` | `duplicateTemplate(templateId, {name,slug,version?})`，URL 权威 templateId，body 仅 name/slug/可选 version |
| `apps/web/src/app/dashboard/website/templates/page.tsx:31-32,143-165,388-397,424-463` | 每卡"复制"按钮 + 副本 Modal（name/slug 输入、loading/error/取消/确认），成功后 `await load()` 刷新；无假按钮 |

## 3. 测试

| 文件 | 新增 |
|---|---|
| `apps/api/src/website/template.service.test.ts` | 4 项：复制写新行且 tenant/id/hash 服务端推导+审计 INSERT；非法 slug/id 零 DB 调用；源 hash 篡改 fail-closed 不写副本；23505→409 |
| `apps/api/src/website/template-compat-matrix.test.ts` | 5 项：支持/低/高版本；边界版本(0/-1/1.5/MAX_SAFE_INTEGER/NaN) fail-closed；版本门禁优先于 body/hash；GALLERY_SCHEMA_VERSION=TEMPLATE_SCHEMA_VERSION 跨模块对齐；canonical hash 键序稳定 |
| `apps/web/src/lib/w3/__tests__/phase30-template-center.test.ts` | 1 项：duplicateTemplate URL 权威 + body 仅 name/slug/version（含缺省 version 省略） |

- **未放宽任何既有断言**：`template-gallery.test.ts` 4/4、`template.service.test.ts` 原 8 项全部保留。

## 4. 实跑结果（真实退出码）

| 命令 | 退出码 | 结果 |
|---|---|---|
| `apps/api$ tsc --noEmit -p tsconfig.json` | 0 | 0 error |
| `apps/web$ tsc --noEmit -p tsconfig.json` | 0 | 0 error |
| `apps/api$ vitest run src/website/template.service.test.ts src/website/template-compat-matrix.test.ts src/website/template-gallery.test.ts` | 0 | 3 文件 / 21 tests 全过 |
| `apps/api$ vitest run`（全量） | 0 | 203 passed / 21 skipped 文件；1843 passed / 218 skipped (2061) |
| `apps/web$ vitest run`（全量） | 0 | 21 文件 / 323 tests 全过（原 322 + 新增 1） |
| `apps/web$ next build`（NEXT_DIST_DIR=.next-w3-dup-verify） | 0 | 构建成功，`/dashboard/website/templates` 6.26 kB 输出 |
| `eslint`（10 个改动文件） | 0 | 0 error |

- 冻结三哈希复算 MATCH：session.guard `ae4ce7cd…`、platform.guard `1f2cf6c2…`、payment-state-machine `b2eb4b06…`。
- `apps/web/tsconfig.json` 构建中被 Next 自动追加 `.next-w3-dup-verify/types/**/*.ts`，已按基线 SHA `375a7c34…` 完整恢复并 diff IDENTICAL。

## 5. 改动文件 SHA-256

- website.dto.ts `33a949b573418ecf8d0a5e21b709736a237d92bf7e5d9e6fc295e60c4e7e0bce`
- template.service.ts `cbc7285f0b787404438404bf665678cc8669452f08089d9c44efcff5a583e71d`
- website.controller.ts `56055bc2e48b99f3081af331fd0e162b8b261f2d85568168beaa442ab9f2760c`
- template.service.test.ts `83eb315e5f1e58d35346930c819f5738dd3bf86054b8f62a79c36715901fad5e`
- template-compat-matrix.test.ts `71911734779e5f017dd5360a0ee67b34a4c2ea2f0220c2e8f787b1da78eca4ab`
- api-endpoints.ts `26c7dc151a07e436f4f0ac8dfa2e661b1a79efd53251460d22ac6ca97cbd798e`
- w3/api-endpoints.ts `641ae5d6b5d3310ed449bfbc9127d290ecbc13ff5bb55f91a2c60672d8d70b98`
- w3/api.ts `f0d53560d245d2cc09f97e0af3cbed7c221ee2b3d0706052743f9922ae8603bf`
- templates/page.tsx `28d4efc26b4c9a77d4f795ee874952c0243494d047b87a9d176a5e37e563feef`
- phase30-template-center.test.ts `42ccf21bfaeafadb80af9a1934b5025cd3b3ddfaa580c2eb0f5a69522dee782f`
