# 54 Block 运行时矩阵

- 静态层：`phase30-block-runtime.test.ts` 断言 `BLOCK_SCHEMAS` 54 项、`RENDERED_BLOCK_TYPES` 无缺失，并对每个类型执行 `renderToStaticMarkup`。
- 浏览器层：E2E step 18C 将 54 个真实区块写入隔离草稿，再在 Edge 中逐类型读取 `data-block-type`，并在三断点检查数量与溢出。
- 夹具：`evidence/block-matrix-fixture.json`，由 `BLOCK_SCHEMAS` 直接生成。
- 商品绑定：真实商品 ID 动态填充，所有 productId/productIds 必须解析到隔离库真实数据。

判定：PASS（静态 + 真实浏览器双层）。
