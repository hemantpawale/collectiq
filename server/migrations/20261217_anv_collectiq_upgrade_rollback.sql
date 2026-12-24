-- Rollback script for 20261217_anv_collectiq_upgrade.sql
-- Only drops the newly added tables; preserves all pre-existing agencies, users, accounts, and calls.

BEGIN;

DROP TABLE IF EXISTS callback_reminders;
DROP TABLE IF EXISTS employee_invoices;
DROP TABLE IF EXISTS payment_reversals;
DROP TABLE IF EXISTS payment_batches;
DROP TABLE IF EXISTS follow_up_tasks;

COMMIT;
