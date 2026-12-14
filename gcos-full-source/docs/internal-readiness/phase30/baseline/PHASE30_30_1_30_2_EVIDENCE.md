# Phase30 30.1/30.2 阶段性实施证据

- TASK_ID: `GCOS-PHASE30-W3-CREATOR-BUILDER-FULL-PRODUCTIZATION-001`
- 记录口径：实施过程中的阶段性快照；最终交付以 `docs/internal-readiness/phase30/` 下正式报告与最终哈希清单为准。
- 授权边界：用户已授权 Phase30 完整正式实施；本记录不表示商业发布授权。

## 30.1 历史版本与发布闭环

已完成的代码工作：

1. `apps/web/src/lib/api-endpoints.ts`：新增 `GET /website/releases/:releaseId/preview` 端点映射与 operation 描述。
2. `apps/web/src/lib/w3/release-view.ts`：新增 `ReleasePreview` / `ReleasePreviewPage` 与不可变 Release 快照解析器，从 `website_version` 快照读取 blocks，不回退到 Draft。
3. `apps/web/src/lib/w3/api.ts`：新增 `getReleasePreview()`；`rollbackSite()` 支持指定 `releaseId`；公开站读取删除 `draftBlocks/content` 回退，公开站只读当前不可变 Release 快照。
4. `apps/web/src/app/dashboard/website/editor/[pageId]/versions/page.tsx`：由 redirect 改为真实历史版本中心，支持 Release 列表、指定版本预览、三断点切换、回滚前快照读取、回滚后 publish 指针与公开站 blocks 一致性校验，错误 fail-closed 显示 code/message/request_id。
5. `apps/web/src/components/w3/TopBar.tsx`：修复“版本与发布”错误跳转至编辑器根目录，增加“历史版本中心”入口。
6. `apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx`：修正旧契约文案，快速回滚传入目标 Release ID，增加历史版本中心入口。

阶段性文件哈希（SHA-256，按实施中途快照采集，仅用于追踪修改入口）：

| 文件 | SHA-256 |
|---|---|
| `apps/web/src/lib/api-endpoints.ts` | `0917a8732856d1d0aa0ac5dee9a207104f038b1cce36872730c9b739f8425794` |
| `apps/web/src/lib/w3/release-view.ts` | `8ad0159dd114738b31b10de833209d50381838c7c33f41ca6c8e516006fda73b` |
| `apps/web/src/lib/w3/api.ts` | `8bc51c1e8beac429951eda2653420f5732105828b31f397b49e3ee301375c9c3` |
| `apps/web/src/app/dashboard/website/editor/[pageId]/versions/page.tsx` | `70bd28f96f6820052b1fe9592e7a148f1cb7698434fbbe156887f5e2125c49c6` |
| `apps/web/src/components/w3/TopBar.tsx` | `18108b7d9f6ad306f0794598fca8d37f8426006eb8fba0d6164d3fc10683eeb9` |
| `apps/web/src/app/dashboard/website/editor/[pageId]/publish/page.tsx` | `902759e391452e3bd2b97e525c3e9bdff62b4f7678697a7970981f21461ee213` |

已知后续影响：30.4/30.5 会继续修改 TopBar、api.ts 等文件，因此上述哈希不是最终交付哈希。

## 30.2 54 Block 运行时矩阵

新增文件：

- `apps/web/src/lib/w3/__tests__/phase30-block-runtime.test.ts`

覆盖点：

- `BLOCK_SCHEMAS` 54/54；
- `RENDERED_BLOCK_TYPES` 无缺失；
- 每个 Schema 在 desktop / tablet / mobile 三断点通过 `renderToStaticMarkup` 真实渲染，断言 `data-block-type` 与 `data-w3-device`；
- responsive 可见性覆盖生效；
- 非法 props 不导致渲染崩溃；
- `parseReleasePreview()` 回读 54 个不可变 Release blocks 后渲染一致。

阶段性哈希：

| 文件 | SHA-256 |
|---|---|
| `apps/web/src/lib/w3/__tests__/phase30-block-runtime.test.ts` | `eab88e1485e93ed828e998645c963a4e2e1d3eb6596c427c11edfee8163f9d19` |

已执行结果（实施中途）：

```text
pnpm --filter @gcos/web test -- phase30-block-runtime
Test Files  5 passed (5)
     Tests  29 passed (29)
```

`pnpm --filter @gcos/web typecheck` 在修复 `Device` 类型导入后通过。最终全量回归、浏览器 E2E 与隔离 PG16 验证属于后续 30.3/30.6 范围，不在本阶段性记录中宣称完成。
