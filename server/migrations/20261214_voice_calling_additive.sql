-- Additive migration for Agency Voice Calling, 3-role number governance,
-- multi-provider routing (VoBiz + JioBusiness SIP), controlled test verification,
-- and call/cost ledger.
-- Safe to run on production: preserves all existing agencies, users, VoBiz DIDs, and call logs.

BEGIN;

CREATE TABLE IF NOT EXISTS agency_voice_configs (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL UNIQUE,
  callback_number TEXT,
  callback_verification_status TEXT NOT NULL DEFAULT 'unverified',
  callback_verification_method TEXT,
  callback_verification_evidence TEXT,
  callback_verified_at TIMESTAMPTZ,
  callback_verified_by TEXT,
  transfer_destination TEXT,
  transfer_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  transfer_require_policy BOOLEAN NOT NULL DEFAULT TRUE,
  provider_route TEXT NOT NULL DEFAULT 'vobiz',
  outbound_caller_id TEXT,
  outbound_identity_state TEXT NOT NULL DEFAULT 'pending_provider_setup',
  carrier_approval_doc_ref TEXT,
  outbound_identity_provider_reported TEXT,
  outbound_identity_verified_at TIMESTAMPTZ,
  outbound_identity_verified_by TEXT,
  inbound_forwarding JSONB NOT NULL DEFAULT '{}'::jsonb,
  jio_sip JSONB NOT NULL DEFAULT '{}'::jsonb,
  lender_policies JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_agency_voice_configs_agency
  ON agency_voice_configs (agency_id);

CREATE TABLE IF NOT EXISTS voice_controlled_tests (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  provider_route TEXT NOT NULL,
  outbound_caller_id TEXT NOT NULL,
  test_target_number TEXT NOT NULL,
  call_attempt_id TEXT NOT NULL,
  provider_call_id TEXT,
  provider_reported_caller_id TEXT,
  caller_id_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  admin_confirmed_displayed_caller_id TEXT,
  confirmed_by TEXT,
  confirmed_at TIMESTAMPTZ,
  error_reason TEXT,
  created_by TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_controlled_tests_agency
  ON voice_controlled_tests (agency_id, created_at DESC);

CREATE TABLE IF NOT EXISTS voice_cost_ledger (
  id TEXT PRIMARY KEY,
  call_attempt_id TEXT NOT NULL UNIQUE,
  call_uuid TEXT NOT NULL,
  parent_call_uuid TEXT,
  agency_id TEXT NOT NULL,
  lender_id TEXT,
  call_purpose TEXT NOT NULL,
  provider_route TEXT NOT NULL,
  leg_type TEXT NOT NULL,
  selected_outbound_identity TEXT,
  provider_call_id TEXT,
  provider_reported_caller_id TEXT,
  caller_id_verified BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL,
  started_at TIMESTAMPTZ NOT NULL,
  answered_at TIMESTAMPTZ,
  ended_at TIMESTAMPTZ,
  connected_seconds INTEGER NOT NULL DEFAULT 0,
  billed_seconds INTEGER NOT NULL DEFAULT 0,
  telecom_cost_inr NUMERIC(12,4),
  ai_voice_cost_inr NUMERIC(12,4),
  number_rental_cost_inr NUMERIC(12,4),
  transfer_cost_inr NUMERIC(12,4),
  total_cost_inr NUMERIC(12,4),
  cost_source TEXT NOT NULL DEFAULT 'unavailable',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_voice_cost_ledger_agency_route
  ON voice_cost_ledger (agency_id, provider_route, started_at DESC);

CREATE INDEX IF NOT EXISTS idx_voice_cost_ledger_call_uuid
  ON voice_cost_ledger (call_uuid);

COMMIT;
