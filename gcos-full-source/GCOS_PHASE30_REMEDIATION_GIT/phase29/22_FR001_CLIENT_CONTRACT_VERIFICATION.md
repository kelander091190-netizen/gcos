# 22 · FR-001 前后端版本保护契约核验

生成：2026-12-12T02:38+08:00

## 修改内容
### 客户端 `apps/web/src/lib/w3/api.ts`
- `saveDraft(pageId, blocks, themeTokens, baseUpdatedAt: string)` — `baseUpdatedAt` 由可选改为**必填**。
- 移除第 5 参数 `requireVersion`; 请求体不再发送该标志。
- 注释改为："所有正式草稿写入都必须携带服务端版本基线；无客户端开关控制 CAS；省略基线被服务端 400 拒绝；token 必须逐字使用 getPage()/上次 saveDraft() 返回值，不得经 Date.toISOString() 重格式化（会截断微秒）"。

### 客户端调用方检索（全部 apps/web/src）
| 调用方 | 修改前 | 修改后 |
|---|---|---|
| `session.ts:1034` 编辑器保存 | `(..., baseUpdatedAt, true)` | `(..., baseUpdatedAt)` |
| `session.ts:1246` duplicatePage | `(..., baseline, true)` | `(..., baseline)` |
| 其余 | 无调用方依赖省略版本基线 | — |

### 服务端 `apps/api/src/website/website.dto.ts`
- `baseUpdatedAt`: `@ApiPropertyOptional` → `@ApiProperty`（OpenAPI required: true）; 移除 `@IsOptional()`; 属性 `?: string` → `!: string`; 增加 `@MinLength(1)`（拒绝空串，与 service 层 trim 检查一致）。
- `requireVersion`: 保留为 `@ApiPropertyOptional` 兼容字段，注释明确"不参与服务端保护判断"。
- `WebsiteService.saveDraft` 的无条件校验 `if (!dto.baseUpdatedAt || dto.baseUpdatedAt.trim().length===0) → 400 DRAFT_VERSION_REQUIRED` 与 CAS `AND updated_at=$4::timestamptz` **保持不变**（不依赖 DTO 验证）。

## 验证结果（真实证据）
- DTO 契约测试（无需 DB，`CORR_fr001_dto-test.log`）：缺基线→baseUpdatedAt 校验错误 PASS；空串→错误 PASS；合法 token→无错 PASS；省略/显式 false 的 requireVersion 均不影响基线校验 PASS（3/3）。
- 真实 PG16（`CORR_DB_FULL_SUITE.log`）：正常基线成功 PASS；缺基线→400 PASS；省略 requireVersion 仍不能绕过 PASS；过期基线→409 且 DB 保留赢家 PASS。
- 全路径：前端两处调用方均提供服务端基线，grep 确认无省略版本基线的正式调用。

结论：FR-001 客户端与服务端契约**完全一致**，CLOSED。
