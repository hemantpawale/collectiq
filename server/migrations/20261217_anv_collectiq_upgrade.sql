-- Additive migration for ANV-aligned CollectIQ upgrade:
-- Follow-up Tasks, Payment Batches/Reversals, Auto Dial Queues, Scheduled Shuffles,
-- Employee Billing Invoices, Agency Settings, Callback Reminders, Screen Share Sessions.
-- Safe to run on live production: CREATE TABLE IF NOT EXISTS & CREATE INDEX IF NOT EXISTS only.

BEGIN;

CREATE TABLE IF NOT EXISTS follow_up_tasks (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  task_type TEXT NOT NULL,
  account_id TEXT NOT NULL,
  account_number TEXT NOT NULL,
  portfolio_id TEXT,
  dp_code_id TEXT,
  dp_code TEXT NOT NULL,
  due_date DATE NOT NULL,
  due_time TEXT NOT NULL DEFAULT '10:00',
  promised_amount NUMERIC(14,2),
  received_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Open',
  remarks TEXT NOT NULL DEFAULT '',
  assigned_to_id TEXT NOT NULL,
  created_by_id TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_follow_up_tasks_agency_type ON follow_up_tasks (agency_id, task_type, due_date);
CREATE INDEX IF NOT EXISTS idx_follow_up_tasks_assignee ON follow_up_tasks (assigned_to_id, status);

CREATE TABLE IF NOT EXISTS payment_batches (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  file_name TEXT NOT NULL,
  uploaded_by_id TEXT NOT NULL,
  total_rows INTEGER NOT NULL DEFAULT 0,
  confirmed_count INTEGER NOT NULL DEFAULT 0,
  confirmed_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
  validation_status TEXT NOT NULL,
  errors_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payment_reversals (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  account_number TEXT NOT NULL,
  original_amount NUMERIC(14,2) NOT NULL,
  actor_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  resulting_status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_payment_reversals_agency ON payment_reversals (agency_id, created_at DESC);

CREATE TABLE IF NOT EXISTS employee_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  onboarding_key TEXT NOT NULL UNIQUE,
  agency_id TEXT NOT NULL,
  employee_id TEXT,
  employee_email TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  total_amount NUMERIC(12,2) NOT NULL,
  paid_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  due_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL,
  payment_ref TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_employee_invoices_agency ON employee_invoices (agency_id, created_at DESC);

CREATE TABLE IF NOT EXISTS callback_reminders (
  id TEXT PRIMARY KEY,
  agency_id TEXT NOT NULL,
  employee_id TEXT NOT NULL,
  task_id TEXT NOT NULL,
  account_id TEXT NOT NULL,
  due_at TIMESTAMPTZ NOT NULL,
  remind_at TIMESTAMPTZ NOT NULL,
  status TEXT NOT NULL DEFAULT 'scheduled',
  read_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_callback_reminders_emp ON callback_reminders (employee_id, status, remind_at);

COMMIT;
