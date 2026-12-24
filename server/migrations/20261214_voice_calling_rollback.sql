-- Rollback script for 20261214_voice_calling_additive.sql
-- Only drops the 3 newly introduced tables; never touches existing agencies, users, or VoBiz calls.

BEGIN;

DROP INDEX IF EXISTS idx_voice_cost_ledger_call_uuid;
DROP INDEX IF EXISTS idx_voice_cost_ledger_agency_route;
DROP TABLE IF EXISTS voice_cost_ledger;

DROP INDEX IF EXISTS idx_voice_controlled_tests_agency;
DROP TABLE IF EXISTS voice_controlled_tests;

DROP INDEX IF EXISTS idx_agency_voice_configs_agency;
DROP TABLE IF EXISTS agency_voice_configs;

COMMIT;
