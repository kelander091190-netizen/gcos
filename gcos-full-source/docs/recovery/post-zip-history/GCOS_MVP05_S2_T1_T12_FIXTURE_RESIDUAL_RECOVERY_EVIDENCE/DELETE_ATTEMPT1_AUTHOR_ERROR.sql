\set ON_ERROR_STOP on
\echo '=== AUTHORIZED SINGLE-ROW DELETE (transaction with row-count guard) ==='
BEGIN;
DELETE FROM approved_currency
WHERE code = 'USD'
  AND created_by = '01M8KAXYZATZKY25RVVVQJRM26'
RETURNING code, created_by;
\gset deleted_
\if :{?deleted_code}
  \echo GUARD_RESULT=ONE_ROW_DELETED
  COMMIT;
\else
  \echo GUARD_RESULT=ZERO_ROWS_DELETED
  ROLLBACK;
\endif
\echo '=== GUARD COMPLETE ==='
