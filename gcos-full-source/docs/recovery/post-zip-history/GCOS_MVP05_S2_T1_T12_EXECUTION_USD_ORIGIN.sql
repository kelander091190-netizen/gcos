\set ON_ERROR_STOP on
SELECT code, created_by, (created_by ~ '^[0-9A-HJKMNP-TV-Z]{26}$') AS created_by_is_ulid FROM approved_currency WHERE code='USD';
