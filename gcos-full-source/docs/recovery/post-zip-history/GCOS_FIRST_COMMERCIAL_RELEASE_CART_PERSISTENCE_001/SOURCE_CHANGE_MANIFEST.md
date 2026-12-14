# 源码变更清单

- 任务：`GCOS-FIRST-COMMERCIAL-RELEASE-CART-PERSISTENCE-001`
- 修改前基线：`GCOS_BACKUP_20261201_032028` 与 `BASELINE_SOURCE_SHA256.csv`
- 基线核验：备份快照 4/4 SHA 与修改前 CSV 一致
- 变更后差异：`SOURCE_CHANGE_DIFF.txt`
- 逐文件 SHA：`SOURCE_CHANGE_SHA256.csv`

## 1. 生产/测试源码变更

| 文件 | before SHA-256 | after SHA-256 | 状态 |
|---|---|---|---|
| `apps/api/src/cart/cart.module.ts` | `15058bf9df4348334c47bc4c22959cdb27d405196db7c9bfe2294f9cb9152d10` | `1435112e3e7ed8b962041e8909cf5b44c88baba983e229f47fbeea7a46419b35` | CHANGED |
| `apps/api/src/cart/cart.postgres.ts` | `0f411613ad1a6e1fcdaa6a5a524436ec2689998217ee55accd84704fd8cafae6` | `fde13a9cbb0fb3675c38542de73e030803ae99b8f59f0778e3b66cd318d05b40` | CHANGED |
| `apps/api/src/cart/cart.domain.check.mjs` | `69532249e9a75acf5d3ddd3538ddf013853fb92d16441f3d960c27a5d12091dc` | `25c5a0534a1d2b7493b65c7b46ff0a57f205444a36b7f814022eb77624937e70` | CHANGED |
| `apps/api/src/cart/cart.postgres.test.ts` | `c69d25114fa12fc18d6b68d3dde862f59f4f7b22a972620783a6f7f4418b151b` | `f65f6c5fb278fad8b1d151a3260b101a2225007390facbe3cc8fbb40290c530a` | CHANGED |

```text
SOURCE FILES CHECKED: 4
CHANGED: 4
UNCHANGED: 0
```

## 2. 变更摘要

- `cart.module.ts`：生产 provider 从三个 InMemory 适配器切换为 `PostgresCartCatalog`、`PostgresCartQuotes`、`PostgresCartRepository`。
- `cart.postgres.ts`：新增 DB Catalog/Quote 适配器、租户行断言与金额安全映射；修正读取适配器空结果判定；不创建/修改 schema。
- `cart.domain.check.mjs`：新增生产模块不使用 InMemory provider 的静态断言（场景 23）。
- `cart.postgres.test.ts`：新增 4 个 Fake Pool 测试，覆盖 DB 读取适配器映射、租户绑定、空结果与跨租户 Fail-Closed。

## 3. 明确未修改

```text
MIGRATION 0014 / 0014a: UNCHANGED
OTHER MIGRATIONS: UNCHANGED
CREDGEN / D-21 / D-22 / D-23 / D-24 / DL-01: UNCHANGED
FEELINES / LEDGER / REFUND / CHECKOUT BUSINESS IMPLEMENTATION: UNCHANGED
PAYMENT PROVIDER: UNCHANGED
DATABASE HISTORY / CONTROL TABLES: UNCHANGED
```

## 4. 任务目录新增证据

本任务目录还新增只读 DB 核对脚本、测试输出、类型检查输出、Migration 账本输出、差异生成脚本和差异文本；这些不是业务生产源码，不参与 `CartModule` 运行时。最终 `SHA256SUMS.txt` 是权威文件清单。
