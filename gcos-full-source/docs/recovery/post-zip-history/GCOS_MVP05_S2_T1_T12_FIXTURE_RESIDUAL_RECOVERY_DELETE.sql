\set ON_ERROR_STOP on
\echo '=== AUTHORIZED SINGLE-ROW DELETE (transaction with row-count guard) ==='
BEGIN;
-- Authorized write, verbatim. \gset attached directly to RETURNING so it
-- captures the single returned row without re-executing the statement.
DELETE FROM approved_currency
WHERE code = 'USD'
  AND created_by = '01M8KAXYZATZKY25RVVVQJRM26'
RETURNING code, created_by \gset del_
\if :{?del_code}
  \echo GUARD_RESULT=ONE_ROW_DELETED
  \echo RETURNED_CODE=:del_code
  \echo RETURNED_CREATED_BY=:del_created_by
  COMMIT;
\else
  \echo GUARD_RESULT=ZERO_ROWS_DELETED
  ROLLBACK;
\endif
\echo '=== GUARD COMPLETE ==='
