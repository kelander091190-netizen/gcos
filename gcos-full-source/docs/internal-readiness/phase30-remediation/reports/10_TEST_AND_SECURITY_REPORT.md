# 集中回归与安全报告

| 项 | 结果 |
|---|---|
| API lint | EXIT=0 |
| API typecheck | EXIT=0 |
| API tests | 1054 passed / 196 skipped / 1250 total |
| API build | EXIT=0 |
| Web typecheck | EXIT=0 |
| Web lint | EXIT=0 |
| Web tests | 44 passed / 8 files |
| Web build | EXIT=0（隔离 NEXT_DIST_DIR） |
| baseline | PASS 21/21 |
| migration ledger | PASS 54/54 |
| E2E console error | 0 |

冻结三文件：

- session.guard：`ae4ce7cd4bcafe66d7ce6d83c09a3f26cab921f66c2795a3f40a00bc7034d7de`
- platform.guard：`1f2cf6c27ef6fe056f58c3d90e1d2c96f6cdf727170be782e8d34a19bcaa2b81`
- payment-state-machine：`b2eb4b063146dd3f9996a42c51c0bed92aa5587ded42eb09417d71625b09b5d9`

未执行 0043/0044/0046；未触生产、真实资金、真实身份资料或真实 Provider。
