# MEDIA DRAFT HTTP 证据补齐（team-lead 亲自执行）

- 背景：media-backend 在 `MEDIA_FAULT_INJECTION_AND_RETRY_REPORT.md` 中把 DRAFT HTTP 标为 NOT_RUN（脚本被工具层取消）。本文件记录**随后由 team-lead 亲自真实执行**的结果，不覆盖、不删除原报告的失败历史。
- 脚本：`scripts/next_media_draft_http_verify.sh`（我修正了 2 处脚本夹具问题：① UNKNOWN_RESULT 夹具 ID 由 25 字符改为合法 26 字符；② 清理上次运行残留的 `idempotency_key='fi-unknown'` 行，避免 `ON CONFLICT DO NOTHING` 静默跳过）。
- 最终原始日志：`evidence/db/media_draft_http_20261217T112844Z.log`（脚本 exit 0）
- 环境：scratch DB `gcos_media_fi_001`（0001..0066 已应用），API 由脚本启动于 3119，`PLATFORM_DATABASE_URL=gcos_platform_app`，商户会话通过 `app_session` + `gcos_session` Cookie 注入。

## 真实 HTTP 断言（全部通过）
| # | 请求 | 实测 |
|---|---|---|
| D1 | `POST /api/v1/media/distributions`（body 含 caption、asset_id、channel_account_id） | **201/200**，响应 `status='DRAFT'`，DB 查询 `initial=DRAFT`；稳定幂等键 `media-pub:<id>:publish` |
| D2 | `POST /media/distributions/:id/queue` | **200**，`status='QUEUED'`，DB `after_queue=QUEUED` |
| D3 | 再次 `POST /:id/queue` | **409 `MEDIA_STATE_CONFLICT`**，“Only DRAFT distributions can be queued (current status=QUEUED)” |
| D4 | `POST /:id/reconcile` note 仅 2 字符 | **400 `VALIDATION_ERROR`**，`details: note must be longer than or equal to 3 characters` |
| D5 | 对 `UNKNOWN_RESULT` 行 `POST retry` / `POST cancel` | 均 **409 `MEDIA_STATE_CONFLICT`**（“Distribution outcome is unknown; reconcile it before retrying/cancelling”），无状态变更 |

## 结论
Media DRAFT 生命周期的 HTTP 级关键行为（创建固定 DRAFT、queue 门禁、重复 queue 409、reconcile note 校验、未知结果禁止 retry/cancel）已由真实进程 + 真实 PG16 验证通过。此项由 NOT_RUN 升级为 **PASS**；Media 故障注入 3 场景的真 PG16 结果见 `MEDIA_FAULT_INJECTION_AND_RETRY_REPORT.md`（3/3 PASS）。Mock Adapter 成功仍不等于真实社交平台发布成功。
