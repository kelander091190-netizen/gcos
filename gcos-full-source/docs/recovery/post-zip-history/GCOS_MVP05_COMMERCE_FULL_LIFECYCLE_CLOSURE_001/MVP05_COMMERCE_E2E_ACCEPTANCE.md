# MVP05 Commerce E2E Acceptance — GCOS-MVP05-COMMERCE-FULL-LIFECYCLE-CLOSURE-001

生成时间：2026-12-03
结果：**20/20 PASS** — `COMMERCE_FULL_LIFECYCLE_RESULTS.json`

## 运行环境与真实性声明

| 项 | 值 |
|----|----|
| 数据库 | `gcos_fl_pg16_rt_001`（真实 PostgreSQL 16，`127.0.0.1:55432`） |
| 容器 | `gcos-mvp05-s2-pg16-test`，`postgres:16.6` |
| 构建产物 | `I:/.gcos_api_nest_build_commerce_full`（隔离 tsconfig 编译，非 dist、未绕过 safe-delete 守卫） |
| 驱动方式 | 真实编译后生产服务类，直接连 PG；非 Fake Pool、非 Mock API、非静态页 |
| 对象存储 | 本地 loopback presigned-URL fetch stub，仅让生产代码签发的 URL 可被实际 GET；授权与 URL 生成均为生产代码 |
| Provider | Mock（无真实 Provider API、无真实资金） |
| E2E 前备份 | `COMMERCE_PRE_E2E.dump`（`pg_dump -Fc` 逻辑备份） |

真实服务：StoreService / ProductService / FileService / QuoteService / CartService(Postgres) / BuyerSessionService / GuestOrderTrustAnchorService / BuyerCheckoutService / OrderService / PaymentIntakeService / PostgresPaymentIntakeStore / OrderExpectedEvidenceProvider / OrderSettlementLedgerAdapter / FinancialLedgerPostingService / PostgresLedgerStore。

## 20 场景结果

| 场景 | 状态 | 关键证据（detail 摘要） |
|------|------|------------------------|
| E01 商户建店+建品 | PASS | tenant/store/product ULID 生成，金额 12345，USD |
| E02 买家公开浏览 | PASS | slug 店铺返回 1 件商品，含 digital_file |
| E03 由 Quote 建购物车 | PASS | cartId/quoteId，version=1，subtotal=12345 |
| E04 Quote 冻结快照 | PASS | amount=12345/USD，expiresAt=now+30min（quote_ttl_chk 成立） |
| E05 Quote 与商品快照一致 | PASS | productId/amount/currency 与商品一致 |
| E06 Buyer Checkout 建单 | PASS | orderNo=GC-20261202-E54E45D6，status=pending_payment |
| E07 Checkout 幂等回放 | PASS | 两次 orderId 相同，idempotent=true |
| E08 Mock 支付成功 | PASS | intent=APPLIED，success=APPLIED，state=succeeded，settlement=FULFILLED |
| E09 订单已支付+履约桥 | PASS | order.status=paid；entitlement=1，bridge=1，events=1，audits=1 |
| E10 财务 Event/审计 | PASS | events=1，audits=1，observations=0，journals=0；语义 PAY_CAPTURE_EVENT_AUDIT_NO_OBSERVATION_NO_JOURNAL |
| E11 买家订单查询 | PASS | orderNo/status=paid/can_download=true |
| E12 Presigned 下载授权 | PASS | filename/contentType/sizeBytes=46，expiresIn=900，sha256 一致 |
| E13 实际下载 GET | PASS | HTTP 200，46 字节，SHA256=388708c0...，X-Amz-Expires=900 |
| E14 重复事件不重复交付 | PASS | duplicate=DUPLICATE_NOOP，settlement=NOT_ATTEMPTED，entitlement/events 仍为 1 |
| E15 支付失败不交付 | PASS | settlement=NOT_ATTEMPTED，order=pending_payment，entitlement=0/bridge=0/events=0 |
| E16 UNKNOWN 不误履约 | PASS | kind=EVIDENCE_MISMATCH_QUARANTINE，state=unknown_review，settlement=NOT_ATTEMPTED，无副作用 |
| E17 租户隔离 | PASS | 跨租户商品不可见，跨租户订单查询被拒 |
| E18 未确认退款仅 observation | PASS | kind=OBSERVED_ONLY，journals=0，observations=1 |
| E19 确认退款冲回+上限 | PASS | journal 平衡 debit=credit=90，reversalState rcum=600/generation=2，cap=REVERSAL_LIMIT_EXCEEDED |
| E20 已支付状态不一致 fail-closed | PASS | first=FULFILLED，second=REJECTED，写 inconsistency audit=1 |

## 复跑注意

- 脚本默认 `BUILD=I:/.gcos_api_nest_build_pg16_e2e_fix`（旧构建）；本轮结果记录的实际构建为 `I:/.gcos_api_nest_build_commerce_full`。**复跑必须显式设置** `GCOS_E2E_BUILD=I:/.gcos_api_nest_build_commerce_full`，否则加载旧构建会得出不同结论。
- 脚本设置 `NODE_PATH=apps/api/node_modules` 并调用 `Module._initPaths()` 以解析 `@gcos/contracts` 等依赖。
- 可用 `GCOS_COMMERCE_E2E_ONLY=<场景名>` 单场景定向复跑。

## 场景设计覆盖的异常路径

- 重复请求：E07 Checkout 幂等；E14 支付事件重复投递。
- 金额/币种一致性：E04/E05 Quote 冻结金额与商品快照一致，USD 贯穿。
- 越权访问：E17 跨租户商品与订单。
- 失败/UNKNOWN：E15 失败、E16 非权威事件隔离。
- 退款：E18 未确认、E19 已确认+累计上限。
- 支付后状态保护：E20 ALREADY_PAID 一致性校验，不一致 fail-closed。

## 已知非阻断边界

- E2E 直接驱动服务层与 SQL 函数，不经过 HTTP controller；退款 HTTP 申请/确认路由、退款单状态表、退款→entitlement revoke 联动未在本 E2E 覆盖（源码不存在，见 GAP 报告）。
- 未验证：真实 Provider Webhook 签名、真实资金结算/退款、生产部署。
- Migration 0023/0024 在 V2 Ledger 的注册不在本任务授权内，本 E2E 不宣称其已注册。

## E2E 验收结论

`MVP-05 COMMERCE LIFECYCLE E2E: 20/20 PASS`。真实编译生产服务 + 真实 PG16 的商业闭环全链路（建品→浏览→Quote→购物车→Checkout→支付→履约→下载→财务→退款→隔离）运行态验证通过。
