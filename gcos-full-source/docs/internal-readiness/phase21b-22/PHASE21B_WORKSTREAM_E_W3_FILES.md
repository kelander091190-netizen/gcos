# 工作流 E：W3 高级建站与文件安全

任务：`GCOS-PHASE21B22-CORE-COMMERCE-AND-PLATFORM-COMPLETION-001` · 日期：2026-12-09


## 结论
`WORKSTREAM_E: PASS_WITH_GAPS`

## 真实实施
- 新增 `apps/api/src/website/template-gallery.ts`：`evaluateGalleryCandidate()` 决定租户模板注册行是否有资格进入公开精选目录。公开投影仅含 id/name/slug/schema_version（不含 tenant_id 或原始 body）；hash 格式/匹配、schema 版本、body 存在性、元数据合法性全部 fail-closed。使用精选模板仍走 `TemplateService.importTemplate()` 的租户 RLS + hash 校验，本模块不发布、不暴露他人草稿。
- W3 编辑器现有唯一 kernel/block registry/模板注册（list/save/import）复核存在，未改内核语义。
- 文件安全：现有 `files/clamav-timeout.test.ts` 是真实 socket 超时 fail-closed 测试（clamd stub 吞掉 INSTREAM→超时→verdict=error→隔离库确认 quarantined/error 且拒绝签名 URL）。该测试以 `RUN_DB_TESTS/RUN_S3_TESTS/RUN_SCAN_TESTS` 门控，本会话未开启三开关，故未执行——如实标注 NOT_RUN（非失败）。

## 修改文件
apps/api/src/website/template-gallery.ts、apps/api/src/website/template-gallery.test.ts

## 执行命令与结果
- `pnpm exec vitest run src/website/template-gallery.test.ts` → 4 passed
- `pnpm build` → PASS（团队页/现有 W3 路由均编译）

## 缺口（如实）
- 模板精选为纯领域策略，尚未接公开 gallery API（需产品确认是否开放跨租户目录）。
- ClamAV 真实运行态测试本会话未跑（门控未开）；此前阶段已在隔离环境验证过 fail-closed。
- 未做 W3 浏览器视觉回归截图（本阶段无 seed 商品卡数据新增；沿用 Phase18 基线）。
