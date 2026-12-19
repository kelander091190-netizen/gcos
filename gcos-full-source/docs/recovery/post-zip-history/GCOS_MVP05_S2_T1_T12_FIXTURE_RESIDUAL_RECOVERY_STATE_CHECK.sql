\set ON_ERROR_STOP on
BEGIN READ ONLY;
\echo '=== TARGET ROW STATE AFTER DELETE ATTEMPT ==='
SELECT code, created_at, created_by, revoked_at
FROM approved_currency
WHERE code = 'USD' AND created_by = '01M8KAXYZATZKY25RVVVQJRM26';

\echo '=== ALL CURRENCY ROWS ==='
SELECT code, created_by FROM approved_currency ORDER BY code;

\echo '=== TARGET COUNT ==='
SELECT count(*)::int AS target_count
FROM approved_currency
WHERE code = 'USD' AND created_by = '01M8KAXYZATZKY25RVVVQJRM26';
COMMIT;
