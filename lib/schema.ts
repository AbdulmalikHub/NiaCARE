// Relational schema for NiaCare. Every operational record is scoped to a practice
// and a branch, carries timestamps, and is linked through foreign keys.
export const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS practices (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  email TEXT,
  phone TEXT,
  address TEXT,
  county TEXT,
  is_demo INTEGER NOT NULL DEFAULT 0,
  is_platform INTEGER NOT NULL DEFAULT 0,
  active_status INTEGER NOT NULL DEFAULT 1,
  deletion_status TEXT,
  onboarded_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscriptions (
  practice_id TEXT PRIMARY KEY REFERENCES practices(id) ON DELETE CASCADE,
  monthly_fee_kes REAL NOT NULL DEFAULT 25000,
  billing_cycle_start TEXT NOT NULL,
  next_due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  grace_started_at TEXT,
  mpesa_number TEXT,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  amount_kes REAL NOT NULL,
  method TEXT NOT NULL,
  reference TEXT,
  paid_at TEXT NOT NULL,
  cycle_start TEXT NOT NULL,
  cycle_end TEXT NOT NULL,
  confirmed_by TEXT,
  confirmed_by_name TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_subpay_practice ON subscription_payments(practice_id, paid_at);

CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  county TEXT,
  email TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  UNIQUE(practice_id, code)
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  title TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_branches (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, branch_id)
);

CREATE TABLE IF NOT EXISTS role_permissions (
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  permission TEXT NOT NULL,
  allowed INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (practice_id, role, permission)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL,
  branch_ids TEXT NOT NULL DEFAULT '[]',
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  expires_at TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  accepted_at TEXT
);

CREATE TABLE IF NOT EXISTS password_resets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS patients (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  reference TEXT NOT NULL,
  first_name TEXT,
  last_name TEXT,
  phone TEXT,
  email TEXT,
  date_of_birth TEXT,
  gender TEXT,
  payment_type TEXT,
  home_branch_id TEXT REFERENCES branches(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(practice_id, reference)
);

CREATE TABLE IF NOT EXISTS root_canal_cases (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  treatment_plan_id TEXT REFERENCES treatment_plans(id) ON DELETE SET NULL,
  tooth_number TEXT NOT NULL,
  planned_sessions INTEGER NOT NULL DEFAULT 3,
  next_session_date TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_rc_cases ON root_canal_cases(practice_id, branch_id, status);

CREATE TABLE IF NOT EXISTS root_canal_sessions (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES root_canal_cases(id) ON DELETE CASCADE,
  provider_id TEXT REFERENCES users(id),
  session_number INTEGER NOT NULL,
  session_date TEXT NOT NULL,
  procedure_done TEXT NOT NULL,
  next_session_date TEXT,
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rc_sessions ON root_canal_sessions(case_id, session_number);

CREATE TABLE IF NOT EXISTS braces_cases (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  treatment_plan_id TEXT REFERENCES treatment_plans(id) ON DELETE SET NULL,
  treatment_start_date TEXT NOT NULL,
  expected_duration_months INTEGER NOT NULL DEFAULT 18,
  current_stage TEXT NOT NULL DEFAULT 'Initial Bonding — Stage 1',
  next_review_date TEXT,
  status TEXT NOT NULL DEFAULT 'Active',
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_braces_cases ON braces_cases(practice_id, branch_id, status);

CREATE TABLE IF NOT EXISTS braces_visits (
  id TEXT PRIMARY KEY,
  case_id TEXT NOT NULL REFERENCES braces_cases(id) ON DELETE CASCADE,
  provider_id TEXT REFERENCES users(id),
  visit_date TEXT NOT NULL,
  adjustment_performed TEXT NOT NULL,
  next_review_date TEXT,
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_braces_visits ON braces_visits(case_id, visit_date);

CREATE TABLE IF NOT EXISTS treatment_plans (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  plan_date TEXT NOT NULL,
  category TEXT NOT NULL,
  value REAL NOT NULL DEFAULT 0,
  priority TEXT NOT NULL DEFAULT 'Medium',
  status TEXT NOT NULL DEFAULT 'Presented',
  expected_next_step TEXT,
  expected_next_step_date TEXT,
  assigned_clinician_id TEXT REFERENCES users(id),
  notes TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  accepted_at TEXT,
  scheduled_at TEXT,
  started_at TEXT,
  completed_at TEXT,
  declined_at TEXT,
  deferred_at TEXT,
  last_status_change_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_tp_practice ON treatment_plans(practice_id, branch_id, plan_date);
CREATE INDEX IF NOT EXISTS idx_tp_status ON treatment_plans(practice_id, status);

CREATE TABLE IF NOT EXISTS treatment_status_history (
  id TEXT PRIMARY KEY,
  treatment_plan_id TEXT NOT NULL REFERENCES treatment_plans(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT REFERENCES users(id),
  changed_at TEXT NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS appointments (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  treatment_plan_id TEXT REFERENCES treatment_plans(id) ON DELETE SET NULL,
  scheduled_date TEXT NOT NULL,
  scheduled_time TEXT NOT NULL DEFAULT '09:00',
  assigned_staff_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'Scheduled',
  reminder_sent_at TEXT,
  confirmed_at TEXT,
  attended_at TEXT,
  cancelled_at TEXT,
  cancellation_reason TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_appt_practice ON appointments(practice_id, branch_id, scheduled_date);
CREATE INDEX IF NOT EXISTS idx_appt_status ON appointments(practice_id, status);

CREATE TABLE IF NOT EXISTS appointment_status_history (
  id TEXT PRIMARY KEY,
  appointment_id TEXT NOT NULL REFERENCES appointments(id) ON DELETE CASCADE,
  from_status TEXT,
  to_status TEXT NOT NULL,
  changed_by TEXT REFERENCES users(id),
  changed_at TEXT NOT NULL,
  note TEXT
);

CREATE TABLE IF NOT EXISTS follow_ups (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  treatment_plan_id TEXT REFERENCES treatment_plans(id) ON DELETE SET NULL,
  appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
  recall_id TEXT REFERENCES recalls(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  reason TEXT,
  source TEXT NOT NULL,
  last_contact_date TEXT,
  required_action TEXT,
  assigned_to TEXT REFERENCES users(id),
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open',
  contact_attempts INTEGER NOT NULL DEFAULT 0,
  outcome TEXT,
  escalation_level INTEGER NOT NULL DEFAULT 0,
  escalated_at TEXT,
  completed_at TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_fu_practice ON follow_ups(practice_id, branch_id, due_date);
CREATE INDEX IF NOT EXISTS idx_fu_assignee ON follow_ups(assigned_to, status);

CREATE TABLE IF NOT EXISTS follow_up_events (
  id TEXT PRIMARY KEY,
  follow_up_id TEXT NOT NULL REFERENCES follow_ups(id) ON DELETE CASCADE,
  contact_status TEXT NOT NULL,
  outcome TEXT NOT NULL,
  note TEXT,
  next_follow_up_date TEXT,
  next_responsible_id TEXT REFERENCES users(id),
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS recalls (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  recall_type TEXT NOT NULL,
  due_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Due',
  contact_attempts INTEGER NOT NULL DEFAULT 0,
  last_contact_at TEXT,
  booked_appointment_id TEXT REFERENCES appointments(id) ON DELETE SET NULL,
  assigned_to TEXT REFERENCES users(id),
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_recall_practice ON recalls(practice_id, branch_id, due_date);
CREATE INDEX IF NOT EXISTS idx_recall_status ON recalls(practice_id, status);

CREATE TABLE IF NOT EXISTS recall_events (
  id TEXT PRIMARY KEY,
  recall_id TEXT NOT NULL REFERENCES recalls(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS feedback (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  received_date TEXT NOT NULL,
  channel TEXT NOT NULL,
  sentiment TEXT NOT NULL,
  rating INTEGER,
  category TEXT,
  comment TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_practice ON feedback(practice_id, branch_id, received_date);

CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  received_date TEXT NOT NULL,
  owner_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'New',
  investigation_status TEXT,
  resolution_summary TEXT,
  target_date TEXT,
  resolved_at TEXT,
  closed_at TEXT,
  escalated INTEGER NOT NULL DEFAULT 0,
  escalated_at TEXT,
  recurring INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_complaint_status ON complaints(practice_id, status);

CREATE TABLE IF NOT EXISTS complaint_events (
  id TEXT PRIMARY KEY,
  complaint_id TEXT NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS safety_incidents (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  reference TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  description TEXT NOT NULL,
  immediate_response TEXT,
  reported_by TEXT REFERENCES users(id),
  assigned_investigator TEXT REFERENCES users(id),
  investigation_status TEXT NOT NULL DEFAULT 'Not started',
  corrective_action_required INTEGER NOT NULL DEFAULT 0,
  closure_date TEXT,
  status TEXT NOT NULL DEFAULT 'Open',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_incident_status ON safety_incidents(practice_id, status);

CREATE TABLE IF NOT EXISTS incident_events (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES safety_incidents(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  note TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS ipc_checklist_items (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  domain TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS ipc_audits (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id),
  title TEXT NOT NULL,
  period_label TEXT NOT NULL,
  audit_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Scheduled',
  performed_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE IF NOT EXISTS ipc_audit_items (
  id TEXT PRIMARY KEY,
  ipc_audit_id TEXT NOT NULL REFERENCES ipc_audits(id) ON DELETE CASCADE,
  checklist_item_id TEXT NOT NULL REFERENCES ipc_checklist_items(id),
  result TEXT,
  finding TEXT,
  risk_level TEXT,
  corrective_action_required INTEGER NOT NULL DEFAULT 0,
  assigned_to TEXT REFERENCES users(id),
  due_date TEXT,
  assessed_by TEXT REFERENCES users(id),
  assessed_at TEXT,
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS audits (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id),
  title TEXT NOT NULL,
  period_label TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  audit_date TEXT NOT NULL,
  responsible_manager_id TEXT REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'Scheduled',
  notes TEXT,
  total_samples INTEGER NOT NULL DEFAULT 0,
  compliant_records INTEGER NOT NULL DEFAULT 0,
  non_compliant_records INTEGER NOT NULL DEFAULT 0,
  findings_count INTEGER NOT NULL DEFAULT 0,
  ipc_audit_id TEXT REFERENCES ipc_audits(id),
  created_at TEXT NOT NULL,
  completed_at TEXT,
  UNIQUE(practice_id, period_label)
);

CREATE TABLE IF NOT EXISTS audit_criteria (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  code TEXT NOT NULL,
  label TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(practice_id, module, code)
);

CREATE TABLE IF NOT EXISTS audit_samples (
  id TEXT PRIMARY KEY,
  audit_id TEXT NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  record_type TEXT NOT NULL,
  record_id TEXT NOT NULL,
  record_label TEXT NOT NULL,
  record_date TEXT,
  record_status TEXT,
  sampled_by TEXT REFERENCES users(id),
  sampled_at TEXT NOT NULL,
  UNIQUE(audit_id, module, record_type, record_id)
);

CREATE TABLE IF NOT EXISTS audit_sample_checks (
  id TEXT PRIMARY KEY,
  sample_id TEXT NOT NULL REFERENCES audit_samples(id) ON DELETE CASCADE,
  criterion_id TEXT NOT NULL REFERENCES audit_criteria(id),
  result TEXT,
  finding TEXT,
  risk_level TEXT,
  assessed_by TEXT REFERENCES users(id),
  assessed_at TEXT,
  UNIQUE(sample_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS audit_findings (
  id TEXT PRIMARY KEY,
  audit_id TEXT NOT NULL REFERENCES audits(id) ON DELETE CASCADE,
  module TEXT NOT NULL,
  sample_id TEXT REFERENCES audit_samples(id) ON DELETE CASCADE,
  criterion_id TEXT REFERENCES audit_criteria(id),
  description TEXT NOT NULL,
  risk_level TEXT NOT NULL DEFAULT 'Medium',
  source_check_id TEXT,
  created_at TEXT NOT NULL,
  UNIQUE(sample_id, criterion_id)
);

CREATE TABLE IF NOT EXISTS management_actions (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id),
  kind TEXT NOT NULL DEFAULT 'action',
  title TEXT NOT NULL,
  description TEXT,
  source TEXT NOT NULL,
  source_ref TEXT,
  module TEXT,
  responsible_id TEXT REFERENCES users(id),
  priority TEXT NOT NULL DEFAULT 'Medium',
  created_date TEXT NOT NULL,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'Open',
  expected_improvement TEXT,
  completion_notes TEXT,
  verification_status TEXT,
  verified_by TEXT REFERENCES users(id),
  verified_at TEXT,
  created_by TEXT REFERENCES users(id),
  completed_at TEXT,
  closed_at TEXT,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_action_status ON management_actions(practice_id, status);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT REFERENCES branches(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_role TEXT,
  level TEXT NOT NULL DEFAULT 'INFORMATION',
  module TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  trigger_key TEXT NOT NULL,
  source_ref TEXT,
  due_date TEXT,
  read_at TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TEXT NOT NULL,
  resolved_at TEXT,
  UNIQUE(trigger_key, source_ref, user_id)
);
CREATE INDEX IF NOT EXISTS idx_notif_user ON notifications(user_id, read_at, created_at);

CREATE TABLE IF NOT EXISTS notification_rules (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  key TEXT NOT NULL,
  label TEXT NOT NULL,
  description TEXT NOT NULL,
  value INTEGER NOT NULL,
  unit TEXT NOT NULL,
  level TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(practice_id, key)
);

CREATE TABLE IF NOT EXISTS kpi_targets (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  kpi_key TEXT NOT NULL,
  label TEXT NOT NULL,
  target REAL NOT NULL,
  direction TEXT NOT NULL,
  unit TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  UNIQUE(practice_id, kpi_key)
);

CREATE TABLE IF NOT EXISTS kpi_snapshots (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_scope TEXT NOT NULL DEFAULT 'all',
  period_type TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  period_label TEXT NOT NULL,
  module TEXT NOT NULL,
  kpi_key TEXT NOT NULL,
  value REAL,
  sample_size INTEGER NOT NULL DEFAULT 0,
  computed_at TEXT NOT NULL,
  UNIQUE(practice_id, branch_scope, period_type, period_start, kpi_key)
);

CREATE TABLE IF NOT EXISTS management_insights (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_scope TEXT NOT NULL DEFAULT 'all',
  period_label TEXT NOT NULL,
  module TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  kpi_key TEXT,
  fingerprint TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(practice_id, fingerprint)
);

CREATE TABLE IF NOT EXISTS patient_payments (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL REFERENCES practices(id) ON DELETE CASCADE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  patient_ref TEXT NOT NULL,
  treatment_plan_id TEXT REFERENCES treatment_plans(id) ON DELETE SET NULL,
  amount_kes REAL NOT NULL,
  method TEXT NOT NULL,
  reference TEXT,
  received_date TEXT NOT NULL,
  received_by TEXT REFERENCES users(id),
  notes TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_ppay_practice ON patient_payments(practice_id, branch_id, received_date);

CREATE TABLE IF NOT EXISTS activity_logs (
  id TEXT PRIMARY KEY,
  practice_id TEXT NOT NULL,
  user_id TEXT,
  actor_name TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activity_practice ON activity_logs(practice_id, created_at);

CREATE TABLE IF NOT EXISTS engine_state (
  practice_id TEXT PRIMARY KEY,
  last_run_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

/** Additive upgrades for databases created before the platform/billing tables or patient demographics existed. */
export function ensureSchemaUpgrades(db: { exec(sql: string): void; prepare(sql: string): { all(): unknown[] } }) {
  const columnsOf = (table: string) => new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name))
  const addColumn = (table: string, columns: Set<string>, name: string, definition: string) => {
    if (!columns.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${definition}`)
  }

  const practiceColumns = columnsOf('practices')
  addColumn('practices', practiceColumns, 'county', 'county TEXT')
  addColumn('practices', practiceColumns, 'is_platform', 'is_platform INTEGER NOT NULL DEFAULT 0')
  addColumn('practices', practiceColumns, 'active_status', 'active_status INTEGER NOT NULL DEFAULT 1')
  addColumn('practices', practiceColumns, 'deletion_status', 'deletion_status TEXT')
  addColumn('practices', practiceColumns, 'onboarded_at', 'onboarded_at TEXT')

  const patientColumns = columnsOf('patients')
  addColumn('patients', patientColumns, 'first_name', 'first_name TEXT')
  addColumn('patients', patientColumns, 'last_name', 'last_name TEXT')
  addColumn('patients', patientColumns, 'phone', 'phone TEXT')
  addColumn('patients', patientColumns, 'email', 'email TEXT')
  addColumn('patients', patientColumns, 'date_of_birth', 'date_of_birth TEXT')
  addColumn('patients', patientColumns, 'gender', 'gender TEXT')
  addColumn('patients', patientColumns, 'payment_type', 'payment_type TEXT')
  db.exec('CREATE INDEX IF NOT EXISTS idx_patients_name ON patients(practice_id, last_name, first_name)')

  const branchColumns = columnsOf('branches')
  addColumn('branches', branchColumns, 'county', 'county TEXT')
  addColumn('branches', branchColumns, 'email', 'email TEXT')

  // Nia bills in Kenyan Shillings: rename legacy USD columns once and convert their values.
  const subColumns = columnsOf('subscriptions')
  if (subColumns.has('monthly_fee_usd') && !subColumns.has('monthly_fee_kes')) {
    db.exec('ALTER TABLE subscriptions RENAME COLUMN monthly_fee_usd TO monthly_fee_kes')
    db.exec('UPDATE subscriptions SET monthly_fee_kes = 25000')
  }
  const payColumns = columnsOf('subscription_payments')
  if (payColumns.has('amount_usd') && !payColumns.has('amount_kes')) {
    db.exec('ALTER TABLE subscription_payments RENAME COLUMN amount_usd TO amount_kes')
    db.exec('UPDATE subscription_payments SET amount_kes = 25000')
  }
  // One-time rename of the original demo account to the Kenyan demo facility names.
  db.exec(`UPDATE practices SET code = 'NIA-DEMO', name = 'Nia Dental Group', email = 'hello@niadental.co.ke', phone = '+254 720 600 000',
    address = 'Kimathi Street, Nairobi CBD', county = COALESCE(county, 'Nairobi') WHERE code = 'NCG-DEMO'`)
  db.exec(`UPDATE branches SET name = 'Nia Dental — Nairobi CBD', code = 'NIA-CBD', address = 'Kimathi Street, Nairobi CBD', phone = '+254 720 600 001' WHERE code = 'BR-CEN'`)
  db.exec(`UPDATE branches SET name = 'Nia Dental — Westlands', code = 'NIA-WST', address = 'Waiyaki Way, Westlands', phone = '+254 720 600 002' WHERE code = 'BR-WST'`)
  db.exec(`UPDATE branches SET name = (SELECT p.name FROM practices p WHERE p.id = branches.practice_id) WHERE code = 'MAIN' AND name = 'Main Branch'`)
  db.exec(`UPDATE patients SET payment_type = CASE payment_type
    WHEN 'Insurance — NHIA' THEN 'SHA / NHIF'
    WHEN 'Insurance — HMO' THEN 'Private insurance'
    ELSE payment_type END`)

  // Staff see the facilities they are assigned to. Give every active non-owner without an
  // assignment the full facility list so no existing member loses access after the change.
  db.exec(`INSERT OR IGNORE INTO user_branches (user_id, branch_id)
    SELECT u.id, b.id FROM users u JOIN branches b ON b.practice_id = u.practice_id
    WHERE u.role <> 'owner' AND u.is_active = 1
      AND NOT EXISTS (SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id)`)
}
