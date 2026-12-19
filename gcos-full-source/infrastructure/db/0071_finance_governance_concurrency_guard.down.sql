-- GCOS internal-closure CONSOLIDATED-REMEDIATION-001 / P0-03 - guard (Down).
-- Strict reverse of 0071 Up. Isolated PG16 scratch databases only.

BEGIN;

REVOKE SELECT, INSERT ON TABLE public.finance_governance_decision_guard FROM gcos_app;
REVOKE SELECT, INSERT ON TABLE public.finance_governance_period_guard FROM gcos_app;
DO $revoke$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'gcos_test_app') THEN
    REVOKE SELECT, INSERT ON TABLE public.finance_governance_decision_guard FROM gcos_test_app;
    REVOKE SELECT, INSERT ON TABLE public.finance_governance_period_guard FROM gcos_test_app;
  END IF;
END
$revoke$;

DROP TABLE IF EXISTS public.finance_governance_period_guard;
DROP TABLE IF EXISTS public.finance_governance_decision_guard;

COMMIT;
