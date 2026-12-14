# GCOS-MVP05-S2-CREDGEN-INDEPENDENT-POST-REPAIR-AUDIT-001 审计日志

时间：2026-11-30T20:36:21+08:00

$ C:\Users\Administrator\.workbuddy\binaries\python\versions\3.13.12\python.exe GCOS_WORKSPACE_20261127/tests/credgen/test_fencing.py -v

[stderr]
test_6a_k01_to_k12_offline_equivalents (__main__.TestKCases.test_6a_k01_to_k12_offline_equivalents) ... ok
test_auth_ledger_exact_counts_and_order (__main__.TestRecoveryFlow.test_auth_ledger_exact_counts_and_order) ... ok
test_five_way_equal_fail_closed_cases (__main__.TestRecoveryFlow.test_five_way_equal_fail_closed_cases) ... ok
test_five_way_equal_wrong_journal_db (__main__.TestRecoveryFlow.test_five_way_equal_wrong_journal_db) ... ok
test_journal_is_read_exactly_once_during_resume (__main__.TestRecoveryFlow.test_journal_is_read_exactly_once_during_resume) ... ok
test_no_op_resume_rejected (__main__.TestRecoveryFlow.test_no_op_resume_rejected) ... ok
test_target_exists_without_recovery_evidence_rejected (__main__.TestRecoveryFlow.test_target_exists_without_recovery_evidence_rejected) ... ok
test_tmp_ownership_rules (__main__.TestRecoveryFlow.test_tmp_ownership_rules) ... ok
test_baseline_read_after_lock_and_generation (__main__.TestRotateFlow.test_baseline_read_after_lock_and_generation) ... ok
test_commit_failures_map_to_recovery_state (__main__.TestRotateFlow.test_commit_failures_map_to_recovery_state) ... ok
test_full_rotate_writes_db_target_generation_and_ledger (__main__.TestRotateFlow.test_full_rotate_writes_db_target_generation_and_ledger) ... ok
test_password_parameter_and_no_secret_output (__main__.TestRotateFlow.test_password_parameter_and_no_secret_output) ... ok
test_precheck_connection_objects_are_independent (__main__.TestRotateFlow.test_precheck_connection_objects_are_independent) ... ok
test_precheck_failure_does_not_publish (__main__.TestRotateFlow.test_precheck_failure_does_not_publish) ... ok
test_resume_after_published_failure_skips_republish (__main__.TestRotateFlow.test_resume_after_published_failure_skips_republish) ... ok
test_t08_failure_enters_manual_recovery_after_publish (__main__.TestRotateFlow.test_t08_failure_enters_manual_recovery_after_publish) ... ok
test_pgcode_whitelist_maps_arbitrary_text (__main__.TestSec14.test_pgcode_whitelist_maps_arbitrary_text) ... ok
test_subprocess_stderr_arbitrary_text_mapped_to_p0001 (__main__.TestSec14.test_subprocess_stderr_arbitrary_text_mapped_to_p0001) ... ok
test_t08_argparse_failure_has_no_usage_output (__main__.TestSec14.test_t08_argparse_failure_has_no_usage_output) ... ok
test_t08_rejects_non_whitelisted_adapter_path (__main__.TestSec14.test_t08_rejects_non_whitelisted_adapter_path) ... ok
test_cli_adapter_injection_rejected (__main__.TestStaticSecurity.test_cli_adapter_injection_rejected) ... ok
test_no_auto_recovery_or_takeover (__main__.TestStaticSecurity.test_no_auto_recovery_or_takeover) ... ok
test_no_secret_output_primitives (__main__.TestStaticSecurity.test_no_secret_output_primitives) ... ok
test_only_safe_output_fields (__main__.TestStaticSecurity.test_only_safe_output_fields) ... ok
test_production_adapter_source_and_wrong_db_fail_before_import (__main__.TestStaticSecurity.test_production_adapter_source_and_wrong_db_fail_before_import) ... ok
test_t08_is_independent_process (__main__.TestStaticSecurity.test_t08_is_independent_process) ... ok

----------------------------------------------------------------------
Ran 26 tests in 4.968s

OK
EXIT=0

$ C:\Users\Administrator\.workbuddy\binaries\python\versions\3.13.12\python.exe GCOS_WORKSPACE_20261127/tests/credgen/test_lock_semantics.py -v

[stderr]
test_two_processes_cannot_both_enter_l1 (__main__.TestCrossProcessL1.test_two_processes_cannot_both_enter_l1) ... ok
test_connect_direct_does_not_pass_pool_options (__main__.TestDirectConnection.test_connect_direct_does_not_pass_pool_options) ... ok
test_not_direct_connection_rejected (__main__.TestDirectConnection.test_not_direct_connection_rejected) ... ok
test_pooled_connection_rejected (__main__.TestDirectConnection.test_pooled_connection_rejected) ... ok
test_wrong_current_database_rejected (__main__.TestDirectConnection.test_wrong_current_database_rejected) ... ok
test_cli_env_config_override_rejected (__main__.TestFixedConstants.test_cli_env_config_override_rejected) ... ok
test_four_tuple_validation (__main__.TestFixedConstants.test_four_tuple_validation) ... ok
test_l1_uses_named_os_mutex_not_process_local_lock (__main__.TestFixedConstants.test_l1_uses_named_os_mutex_not_process_local_lock) ... ok
test_lock_constants_are_compile_time_values (__main__.TestFixedConstants.test_lock_constants_are_compile_time_values) ... ok
test_acquire_exactly_once (__main__.TestLockProtocol.test_acquire_exactly_once) ... ok
test_bounded_wait_rejects_unbounded_and_timeout (__main__.TestLockProtocol.test_bounded_wait_rejects_unbounded_and_timeout) ... ok
test_l2_contention_returns_false_and_no_lock (__main__.TestLockProtocol.test_l2_contention_returns_false_and_no_lock) ... ok
test_no_lock_takeover_calls (__main__.TestLockProtocol.test_no_lock_takeover_calls) ... ok
test_no_reconnect_after_lock_loss (__main__.TestLockProtocol.test_no_reconnect_after_lock_loss) ... ok
test_pg_locks_full_assertion_all_fields (__main__.TestLockProtocol.test_pg_locks_full_assertion_all_fields) ... ok
test_pid_change_after_acquire_fails_closed (__main__.TestLockProtocol.test_pid_change_after_acquire_fails_closed) ... ok
test_release_exactly_once_and_zero_remaining (__main__.TestLockProtocol.test_release_exactly_once_and_zero_remaining) ... ok
test_unlock_false_and_leftover_lock_fail_closed (__main__.TestLockProtocol.test_unlock_false_and_leftover_lock_fail_closed) ... ok
test_valid_pg_locks_row_passes (__main__.TestLockProtocol.test_valid_pg_locks_row_passes) ... ok

----------------------------------------------------------------------
Ran 19 tests in 1.496s

OK
EXIT=0
