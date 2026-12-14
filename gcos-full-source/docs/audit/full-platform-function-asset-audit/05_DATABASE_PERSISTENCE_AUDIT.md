# 05 数据库与持久化审计

本节严格区分：SQL 文件存在、Repository 源码存在、运行库已应用、默认运行模式已切流。四者互不等价。

## 1. 汇总

| 项目 | 数量 | 说明 |
|---|---:|---|
| 编号 Up Migration | 44 | 含 0013 patch 与 0014a |
| 编号 Down Migration | 44 | 与 Up 成对 |
| CREATE TABLE 实体 | 113 | 静态提取，已排除正则误判 |
| CREATE FUNCTION | 120 | 含 DEFINER helper |
| CREATE POLICY | 74 | 静态提取 |
| FORCE ROW LEVEL SECURITY | 74 | 静态提取 |
| Repository/Adapter/Port 相关源码文件 | 76 | 文件名与目录特征扫描 |

## 2. Migration 清单与结构对象

| 编号 | Up 文件 | Down 文件 | 新建表数 | 主要对象 |
|---|---|---|---:|---|
| 0001 | `0001_auth_tenant.sql` | `0001_auth_tenant.down.sql` | 5 | tables: app_session, app_user, membership, merchant_profile, tenant; functions: gcos_tenant_id, gcos_user_id |
| 0002 | `0002_store.sql` | `0002_store.down.sql` | 1 | tables: store |
| 0003 | `0003_file_object.sql` | `0003_file_object.down.sql` | 1 | tables: file_object |
| 0004 | `0004_product.sql` | `0004_product.down.sql` | 1 | tables: product |
| 0005 | `0005_file_scan_security.sql` | `0005_file_scan_security.down.sql` | 1 | tables: scan_result |
| 0006 | `0006_orders_delivery.sql` | `0006_orders_delivery.down.sql` | 5 | tables: customer_order, delivery_entitlement, order_access, order_item, public_store_index; functions: gcos_sync_public_store_index |
| 0007 | `0007_platform_admin.sql` | `0007_platform_admin.down.sql` | 3 | tables: platform_audit_log, platform_role, platform_session; functions: gcos_platform_audit_list, gcos_platform_create_session, gcos_platform_dashboard, gcos_platform_merchant_detail, gcos_platform_merchants… |
| 0008 | `0008_platform_owner_uniqueness.sql` | `0008_platform_owner_uniqueness.down.sql` | 0 | policy/alter/index/grant only |
| 0009 | `0009_platform_owner_lifecycle.sql` | `0009_platform_owner_lifecycle.down.sql` | 0 | functions: gcos_platform_owner_bootstrap, gcos_platform_owner_revoke |
| 0010 | `0010_platform_owner_audit_identity.sql` | `0010_platform_owner_audit_identity.down.sql` | 0 | functions: gcos_platform_owner_bootstrap, gcos_platform_owner_revoke |
| 0011 | `0011_website_builder.sql` | `0011_website_builder.down.sql` | 7 | tables: public_website_index, website, website_page, website_publish, website_release, website_theme, website_version; functions: gcos_sync_public_website_index, gcos_website_immutable_guard |
| 0012 | `0012_website_public_index_acl.sql` | `0012_website_public_index_acl.down.sql` | 0 | policy/alter/index/grant only |
| 0013 | `0013_quote_access_write.patch.sql` | `0013_quote_access_write.patch.down.sql` | 0 | functions: gcos_quote_access_create, gcos_quote_access_revoke, gcos_quote_consume, gcos_quote_order_bind, gcos_quote_order_finalize |
| 0013 | `0013_quote_fee.sql` | `0013_quote_fee.down.sql` | 7 | tables: approved_currency, fee_line, fee_policy_global, fee_policy_region, quote, quote_access, quote_order_binding; functions: gcos_fee_line_build, gcos_fee_policy_guard, gcos_fee_policy_require, gcos_quote_access_lookup, gcos_quote_cancel… |
| 0014 | `0014_cart.sql` | `0014_cart.down.sql` | 2 | tables: cart, cart_item |
| 0014 | `0014a_cart_guard_fix.sql` | `0014a_cart_guard_fix.down.sql` | 0 | policy/alter/index/grant only |
| 0015 | `0015_security_definer_owner_hardening.sql` | `0015_security_definer_owner_hardening.down.sql` | 0 | policy/alter/index/grant only |
| 0016 | `0016_buyer_session.sql` | `0016_buyer_session.down.sql` | 3 | tables: buyer_audit_log, buyer_claim_rate, buyer_session |
| 0017 | `0017_buyer_identity.sql` | `0017_buyer_identity.down.sql` | 2 | tables: buyer_identity_link, claim_token |
| 0018 | `0018_quote_line.sql` | `0018_quote_line.down.sql` | 1 | tables: quote_line; functions: gcos_quote_line_immutable |
| 0019 | `0019_checkout_attempt.sql` | `0019_checkout_attempt.down.sql` | 1 | tables: checkout_attempt |
| 0020 | `0020_guest_order_trust_anchor.sql` | `0020_guest_order_trust_anchor.down.sql` | 1 | tables: guest_order_trust_anchor; functions: gcos_guest_order_trust_anchor_create, gcos_guest_order_trust_anchor_immutable_guard, gcos_guest_order_trust_anchor_lookup, gcos_guest_order_trust_anchor_revoke |
| 0021 | `0021_order_fulfillment_bridge.sql` | `0021_order_fulfillment_bridge.down.sql` | 1 | tables: order_fulfillment_bridge |
| 0022 | `0022_bridge_quote_optional.sql` | `0022_bridge_quote_optional.down.sql` | 0 | policy/alter/index/grant only |
| 0023 | `0023_payment_event_intake.sql` | `0023_payment_event_intake.down.sql` | 10 | tables: alert_outbox, event_conflict_record, operation_attempt, operation_control, payment_operation, payment_state, payment_state_transition_audit, provider_event_inbox…; functions: gcos_pay_ei_append_only_guard, gcos_pay_ei_claim_alert, gcos_pay_ei_claim_task, gcos_pay_ei_complete_task, gcos_pay_ei_fail_task… |
| 0024 | `0024_financial_ledger.sql` | `0024_financial_ledger.down.sql` | 14 | tables: account_mapping_policy, financial_account, financial_audit_log, financial_event, financial_event_state_transition, financial_idempotency, financial_observation, financial_operation…; functions: gcos_financial_assert_owner_scope, gcos_financial_assert_tenant, gcos_financial_get_event, gcos_financial_get_journal, gcos_financial_get_reversal_state… |
| 0025 | `0025_refund_lifecycle.sql` | `0025_refund_lifecycle.down.sql` | 6 | tables: entitlement_revoke_task, refund_allowed_transition, refund_audit_log, refund_evidence_identity, refund_request, refund_status_transition; functions: gcos_refund_append_audit, gcos_refund_assert_tenant, gcos_refund_assert_ulid, gcos_refund_claim_revoke_task, gcos_refund_ensure_revoke_task… |
| 0026 | `0026_commercial_v1_operations.sql` | `0026_commercial_v1_operations.down.sql` | 1 | tables: merchant_review; functions: gcos_commercial_v1_write_audit, gcos_financial_platform_list_events, gcos_financial_platform_list_journals, gcos_platform_merchant_review_decide, gcos_platform_merchant_review_list… |
| 0027 | `0027_mock_order_binding.sql` | `0027_mock_order_binding.down.sql` | 1 | tables: order_settlement_evidence_binding; functions: gcos_order_binding_get_v1, gcos_order_binding_insert_v1, gcos_order_binding_reject_mutation, gcos_order_binding_verify_v1, gcos_refund_insert_request_v2… |
| 0028 | `0028_identity_persistence.sql` | `0028_identity_persistence.down.sql` | 10 | tables: identity_access_audit, identity_case, identity_decision, identity_encrypted_object, identity_entity, identity_evidence, identity_kyb_submission, identity_person…; functions: gcos_identity_append_only_guard, gcos_identity_platform_review_visible |
| 0029 | `0029_buyer_order_list.sql` | `0029_buyer_order_list.down.sql` | 0 | functions: gcos_buyer_order_list |
| 0030 | `0030_auth_onboarding_security.sql` | `0030_auth_onboarding_security.down.sql` | 9 | tables: auth_security_event, email_verification_token, merchant_onboarding, merchant_onboarding_event, mfa_enrollment, mfa_recovery_code, password_reset_token, product_category_policy…; functions: gcos_phase1_append_only_guard |
| 0031 | `0031_ops_outbox_persistence.sql` | `0031_ops_outbox_persistence.down.sql` | 1 | tables: ops_outbox_entry; functions: gcos_ops_outbox_claim, gcos_ops_outbox_mark |
| 0032 | `0032_phase7_ops_lifecycle_persistence.sql` | `0032_phase7_ops_lifecycle_persistence.down.sql` | 8 | tables: account_lifecycle, account_lifecycle_audit, ops_audit_entry, ops_dispute, ops_dispute_evidence, ops_notification, ops_ticket, ops_ticket_reply |
| 0033 | `0033_phase9_legal_hold_permission.sql` | `0033_phase9_legal_hold_permission.down.sql` | 0 | functions: gcos_platform_role_permissions |
| 0034 | `0034_phase9_mfa_recovery_request.sql` | `0034_phase9_mfa_recovery_request.down.sql` | 1 | tables: mfa_recovery_request |
| 0035 | `0035_ops_idempotency.sql` | `0035_ops_idempotency.down.sql` | 1 | tables: ops_idempotency_request |
| 0036 | `0036_phase11_provider_foundation.sql` | `0036_phase11_provider_foundation.down.sql` | 4 | tables: merchant_provider_binding, provider_merchant_account, provider_transaction_binding, provider_webhook_event; functions: gcos_provider_account_tenant |
| 0037 | `0037_phase13_merchant_rbac_settlement.sql` | `0037_phase13_merchant_rbac_settlement.down.sql` | 2 | tables: merchant_permission_audit, settlement_application |
| 0038 | `0038_phase13_reporting_governance.sql` | `0038_phase13_reporting_governance.down.sql` | 1 | tables: reporting_metric_snapshot |
| 0039 | `0039_phase13_w3_template_registry.sql` | `0039_phase13_w3_template_registry.down.sql` | 1 | tables: website_template; functions: gcos_website_template_immutable_guard |
| 0040 | `0040_phase14_ops_mutation_idempotency.sql` | `0040_phase14_ops_mutation_idempotency.down.sql` | 0 | functions: gcos_platform_report_aggregates |
| 0041 | `0041_phase14_mfa_recovery_tenant_isolation.sql` | `0041_phase14_mfa_recovery_tenant_isolation.down.sql` | 0 | functions: gcos_user_primary_tenant_id |
| 0042 | `0042_phase17_buyer_cart_access.sql` | `0042_phase17_buyer_cart_access.down.sql` | 1 | tables: buyer_cart_access; functions: gcos_financial_observation_list_by_tenant, gcos_reconciliation_case_list_v2 |

## 3. 持久化模式与实际切流

| 能力 | Repository/Adapter 现状 | 默认运行模式 | 是否可视为已切流 | 证据 |
|---|---|---|---|---|
| Ops Ticket/Dispute/Audit | `postgres-ops-store.ts` / `postgres-ops-read.store.ts` 已实现，6 类非 create mutation 同事务、数据库级幂等 | `OPS_PERSISTENCE_MODE=memory` | 否；在线 cutover 需新授权 | Phase 14/15 报告 |
| Ops Outbox | `postgres-outbox-writer.ts` + Worker claim/fencing/dead-letter 已实现 | `OPS_OUTBOX_MODE` / `OPS_OUTBOX_PERSISTENCE` 需显式设置；投递 sink 仍 NOOP | 否；队列可 PG，投递未真实 | Phase 8/14 报告 |
| Account Lifecycle | `postgres-account-lifecycle.store.ts` 已实现，legal hold/export token hash/永久删除禁用 | `ACCOUNT_LIFECYCLE_PERSISTENCE_MODE=memory` | 否；隔离验证通过不等于切流 | Phase 7/9/14/15 |
| Cart | `cart.postgres.ts` + 0014/0014a + 0042 buyer cart access | 生产绑定有 fail-closed；隔离 PG16 已验收 | 内部真库路径已实现；生产未授权 | Cart integration reports |
| Payment Intake | `postgres-payment-intake.store.ts` + 0023 | 已实现；真实 Provider 未接 | 仅内部事件摄入 | PAY-EI reports |
| Financial Ledger | `postgres-ledger.store.ts` + 0024 append-only | 已实现且 observation-only | 账本记录不等于真实资金 | Phase 8/11 |
| Refund | `postgres-refund.repository.ts` + `postgres-entitlement-revocation.adapter.ts` + 0025 | 退款状态机已实现；真实 Provider 退款阻断 | 部分 | R1/R2 |
| Provider Binding | `postgres-provider-binding.store.ts` + 0036 | 能力矩阵十项待 Provider 确认 | 否 | Phase 11 |
| Identity/KYB | `postgres-identity.repository.ts` + 0028/0030 | 内部模拟审核；真实 KYC/KYB 未接 | 部分 | Phase 3.1/E |
| Fulfillment | 主要为内存仓储 | memory | 否；需 Migration 与切流授权 | Phase 19 final |
| MerchantEntityBinding | 内存实现 | memory | 否 | Phase 19 final |
| Reporting Snapshots | `reporting-sql.ts` + 0038 | 已实现报表快照与 DEFINER 聚合 | 内部报表已实现，事实口径 MOCK_ONLY | Phase 13/14 |

## 4. 控制表与账本一致性

- Legacy ledger `postgres_migration_ledger_control.sql` 历史口径：0001–0022 共 17 lifecycle-applied / 7 NOT_APPLIED / 0 NOT_VERIFIED。
- 权威 migration ledger：`infrastructure/db/postgres_migration_ledger_control_v2.sql`。
- Phase 15 只读差异：24 REGISTERED_AND_APPLIED / 4 APPLIED_CURRENT_BASELINE_MISSING / 15 FILE_ONLY_CONTROL_ABSENT。Phase 18 只读 V2 控制检查 11/11，但未写回控制表。
- 0042 仅登记派生 MD；权威 control SQL/V2 未写，属保留缺口。本审计未修改控制表。

## 5. 判定

```text
DATABASE_SCHEMA_PRESENT: YES
POSTGRES_REPOSITORIES_PRESENT: YES
DEFAULT_CUTOVER_TO_POSTGRES: NO
PRODUCTION_DB_MIGRATION_AUTHORIZED: NO
V2_CONTROL_TABLE_FULLY_RECONCILED: NO
BUSINESS_STATE_CHANGED_BY_AUDIT: NO
```