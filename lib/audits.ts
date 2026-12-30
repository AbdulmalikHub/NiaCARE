import { all, get, run } from './db'
import { newId } from './ids'
import { fmtDate, nowISO, quarterOf, quarterRange, todayStr } from './dates'

export const AUDIT_MODULES = ['treatment', 'appointments', 'recall', 'experience'] as const
export type AuditModule = (typeof AUDIT_MODULES)[number]

export type AuditRow = {
  id: string
  practice_id: string
  branch_id: string | null
  title: string
  period_label: string
  period_start: string
  period_end: string
  audit_date: string
  responsible_manager_id: string | null
  status: string
  notes: string | null
  total_samples: number
  compliant_records: number
  non_compliant_records: number
  findings_count: number
  ipc_audit_id: string | null
  created_at: string
  completed_at: string | null
}

export type IpcAuditRow = {
  id: string
  practice_id: string
  branch_id: string | null
  title: string
  period_label: string
  audit_date: string
  status: string
  performed_by: string | null
  created_at: string
  completed_at: string | null
}

function findUserByRole(practiceId: string, role: string) {
  return get<{ id: string }>('SELECT id FROM users WHERE practice_id = ? AND role = ? AND is_active = 1 ORDER BY created_at LIMIT 1', practiceId, role)?.id ?? null
}

export function getOrCreateIpcAudit(practiceId: string, year: number, quarter: number): IpcAuditRow {
  const label = `${year}-Q${quarter}`
  const existing = get<IpcAuditRow>('SELECT * FROM ipc_audits WHERE practice_id = ? AND period_label = ?', practiceId, label)
  if (existing) {
    ensureIpcAuditItems(existing.id, practiceId)
    return existing
  }
  const id = newId('ipca')
  const range = quarterRange(year, quarter)
  run(
    `INSERT INTO ipc_audits (id, practice_id, branch_id, title, period_label, audit_date, status, performed_by, created_at) VALUES (?, ?, NULL, ?, ?, ?, 'Scheduled', ?, ?)`,
    id, practiceId, `${label} IPC Audit`, label, todayStr(), findUserByRole(practiceId, 'ipc'), nowISO(),
  )
  void range
  ensureIpcAuditItems(id, practiceId)
  return get<IpcAuditRow>('SELECT * FROM ipc_audits WHERE id = ?', id)!
}

export function ensureIpcAuditItems(ipcAuditId: string, practiceId: string) {
  const items = all<{ id: string }>('SELECT id FROM ipc_checklist_items WHERE practice_id = ? AND active = 1 ORDER BY sort_order', practiceId)
  for (const item of items) {
    const exists = get<{ id: string }>('SELECT id FROM ipc_audit_items WHERE ipc_audit_id = ? AND checklist_item_id = ?', ipcAuditId, item.id)
    if (!exists) run('INSERT INTO ipc_audit_items (id, ipc_audit_id, checklist_item_id) VALUES (?, ?, ?)', newId('ipcitem'), ipcAuditId, item.id)
  }
}

export function getOrCreatePracticeAudit(practiceId: string, year: number, quarter: number): AuditRow {
  const label = `${year}-Q${quarter}`
  const existing = get<AuditRow>('SELECT * FROM audits WHERE practice_id = ? AND period_label = ?', practiceId, label)
  if (existing) return existing
  const ipc = getOrCreateIpcAudit(practiceId, year, quarter)
  const id = newId('aud')
  const range = quarterRange(year, quarter)
  run(
    `INSERT INTO audits (id, practice_id, branch_id, title, period_label, period_start, period_end, audit_date, responsible_manager_id, status, ipc_audit_id, created_at)
     VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?)`,
    id, practiceId, `${label} Practice Operations Audit`, label, range.start, range.end, todayStr(),
    findUserByRole(practiceId, 'manager'), ipc.id, nowISO(),
  )
  return get<AuditRow>('SELECT * FROM audits WHERE id = ?', id)!
}

/** Ensures the current quarter has a scheduled practice audit and IPC audit. Returns the quarter label. */
export function ensureQuarterRecords(practiceId: string, date: Date = new Date()) {
  const year = date.getUTCFullYear()
  const quarter = quarterOf(date)
  getOrCreatePracticeAudit(practiceId, year, quarter)
  return `${year}-Q${quarter}`
}

export function quarterFromLabel(label: string) {
  const [y, q] = label.split('-Q')
  return { year: Number(y), quarter: Number(q) }
}

function samplePool(practiceId: string, module: AuditModule, start: string, end: string) {
  if (module === 'treatment') {
    return all<{ id: string; label: string; date: string; status: string }>(
      `SELECT id, patient_ref || ' · ' || category || ' · ' || CAST(ROUND(value/1000) AS TEXT) || 'k value' AS label, plan_date AS date, status
       FROM treatment_plans WHERE practice_id = ? AND plan_date BETWEEN ? AND ? ORDER BY RANDOM()`,
      practiceId, start, end,
    )
  }
  if (module === 'appointments') {
    return all<{ id: string; label: string; date: string; status: string }>(
      `SELECT id, patient_ref || ' · ' || scheduled_date || ' ' || scheduled_time AS label, scheduled_date AS date, status
       FROM appointments WHERE practice_id = ? AND scheduled_date BETWEEN ? AND ? ORDER BY RANDOM()`,
      practiceId, start, end,
    )
  }
  if (module === 'recall') {
    return all<{ id: string; label: string; date: string; status: string }>(
      `SELECT id, patient_ref || ' · ' || recall_type || ' · due ' || due_date AS label, due_date AS date, status
       FROM recalls WHERE practice_id = ? AND due_date BETWEEN ? AND ? ORDER BY RANDOM()`,
      practiceId, start, end,
    )
  }
  return all<{ id: string; label: string; date: string; status: string }>(
    `SELECT id, patient_ref || ' · ' || category AS label, received_date AS date, status
     FROM complaints WHERE practice_id = ? AND received_date BETWEEN ? AND ? ORDER BY RANDOM()`,
    practiceId, start, end,
  )
}

function samplePoolFeedback(practiceId: string, start: string, end: string) {
  return all<{ id: string; label: string; date: string; status: string }>(
    `SELECT id, patient_ref || ' · ' || sentiment || ' feedback · ' || received_date AS label, received_date AS date, sentiment AS status
     FROM feedback WHERE practice_id = ? AND received_date BETWEEN ? AND ? ORDER BY RANDOM()`,
    practiceId, start, end,
  )
}

export function sampleRecords(auditId: string, module: AuditModule, limit = 5): number {
  const audit = get<AuditRow>('SELECT * FROM audits WHERE id = ?', auditId)
  if (!audit) return 0
  const existing = all<{ record_id: string }>('SELECT record_id FROM audit_samples WHERE audit_id = ? AND module = ?', auditId, module)
  const taken = new Set(existing.map((e) => e.record_id))
  const pool = module === 'experience'
    ? [...samplePool(audit.practice_id, 'experience', audit.period_start, audit.period_end), ...samplePoolFeedback(audit.practice_id, audit.period_start, audit.period_end)]
    : samplePool(audit.practice_id, module, audit.period_start, audit.period_end)
  const candidates = pool.filter((r) => !taken.has(r.id)).slice(0, Math.max(0, limit - existing.length))
  if (candidates.length === 0) return 0
  const criteria = all<{ id: string }>('SELECT id FROM audit_criteria WHERE practice_id = ? AND module = ? ORDER BY sort_order', audit.practice_id, module)
  for (const candidate of candidates) {
    const recordType = module === 'treatment' ? 'treatment_plan' : module === 'appointments' ? 'appointment' : module === 'recall' ? 'recall' : candidate.label.includes('feedback') ? 'feedback' : 'complaint'
    const sampleId = newId('smp')
    run(
      `INSERT OR IGNORE INTO audit_samples (id, audit_id, module, record_type, record_id, record_label, record_date, record_status, sampled_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      sampleId, auditId, module, recordType, candidate.id, candidate.label, candidate.date, candidate.status, nowISO(),
    )
    const stored = get<{ id: string }>('SELECT id FROM audit_samples WHERE audit_id = ? AND module = ? AND record_type = ? AND record_id = ?', auditId, module, recordType, candidate.id)
    if (!stored) continue
    for (const c of criteria) {
      run('INSERT OR IGNORE INTO audit_sample_checks (id, sample_id, criterion_id) VALUES (?, ?, ?)', newId('chk'), stored.id, c.id)
    }
  }
  if (audit.status === 'Scheduled') run(`UPDATE audits SET status = 'In progress' WHERE id = ?`, auditId)
  recalcAudit(auditId)
  return candidates.length
}

/** Keeps the audit_findings table in sync with the assessment of a single check row. */
export function syncFindingFromCheck(checkId: string) {
  const row = get<{ id: string; sample_id: string; criterion_id: string; result: string | null; finding: string | null; risk_level: string | null; audit_id: string; module: string; label: string }>(
    `SELECT c.id, c.sample_id, c.criterion_id, c.result, c.finding, c.risk_level, s.audit_id, s.module, k.label
     FROM audit_sample_checks c JOIN audit_samples s ON s.id = c.sample_id JOIN audit_criteria k ON k.id = c.criterion_id WHERE c.id = ?`, checkId,
  )
  if (!row) return
  if (row.result === 'not_followed') {
    const description = (row.finding && row.finding.trim()) || `Not met: ${row.label}`
    run(
      `INSERT INTO audit_findings (id, audit_id, module, sample_id, criterion_id, description, risk_level, source_check_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(sample_id, criterion_id) DO UPDATE SET description = excluded.description, risk_level = excluded.risk_level, created_at = excluded.created_at`,
      newId('fnd'), row.audit_id, row.module, row.sample_id, row.criterion_id, description, row.risk_level || 'Medium', checkId, nowISO(),
    )
  } else {
    run('DELETE FROM audit_findings WHERE sample_id = ? AND criterion_id = ?', row.sample_id, row.criterion_id)
  }
  recalcAudit(row.audit_id)
}

export function recalcAudit(auditId: string) {
  const audit = get<AuditRow>('SELECT * FROM audits WHERE id = ?', auditId)
  if (!audit) return
  const totalSamples = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_samples WHERE audit_id = ?', auditId)?.c ?? 0
  const nonCompliant = get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM audit_samples s WHERE s.audit_id = ? AND EXISTS (SELECT 1 FROM audit_sample_checks c WHERE c.sample_id = s.id AND c.result = 'not_followed')`, auditId,
  )?.c ?? 0
  const compliant = get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM audit_samples s WHERE s.audit_id = ? AND EXISTS (SELECT 1 FROM audit_sample_checks c WHERE c.sample_id = s.id AND c.result = 'followed')
       AND NOT EXISTS (SELECT 1 FROM audit_sample_checks c WHERE c.sample_id = s.id AND c.result = 'not_followed')`, auditId,
  )?.c ?? 0
  const findings = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_findings WHERE audit_id = ?', auditId)?.c ?? 0
  run('UPDATE audits SET total_samples = ?, compliant_records = ?, non_compliant_records = ?, findings_count = ? WHERE id = ?', totalSamples, compliant, nonCompliant, findings, auditId)
}

export type AuditSummary = {
  audit: AuditRow
  samples: number
  assessedSamples: number
  compliant: number
  nonCompliant: number
  findings: number
  findingsByRisk: { High: number; Medium: number; Low: number }
  ipcCompliant: number
  ipcAssessed: number
  ipcFindings: number
  ipcHighRisk: number
  actionsOpen: number
  actionsClosed: number
  actionsOverdue: number
}

export function getAuditSummary(auditId: string): AuditSummary | null {
  const audit = get<AuditRow>('SELECT * FROM audits WHERE id = ?', auditId)
  if (!audit) return null
  recalcAudit(auditId)
  const fresh = get<AuditRow>('SELECT * FROM audits WHERE id = ?', auditId)!
  const samples = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_samples WHERE audit_id = ?', auditId)?.c ?? 0
  const assessedSamples = get<{ c: number }>(
    'SELECT COUNT(*) AS c FROM audit_samples s WHERE s.audit_id = ? AND EXISTS (SELECT 1 FROM audit_sample_checks c WHERE c.sample_id = s.id AND c.result IS NOT NULL)', auditId,
  )?.c ?? 0
  const findings = all<{ risk_level: string; c: number }>('SELECT risk_level, COUNT(*) AS c FROM audit_findings WHERE audit_id = ? GROUP BY risk_level', auditId)
  const findingsByRisk = { High: 0, Medium: 0, Low: 0 }
  for (const f of findings) {
    if (f.risk_level === 'High') findingsByRisk.High = f.c
    else if (f.risk_level === 'Low') findingsByRisk.Low = f.c
    else findingsByRisk.Medium = f.c
  }
  let ipcCompliant = 0
  let ipcAssessed = 0
  let ipcFindings = 0
  let ipcHighRisk = 0
  if (audit.ipc_audit_id) {
    const rows = all<{ result: string; risk_level: string | null; c: number }>('SELECT result, risk_level, COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND result IS NOT NULL GROUP BY result, risk_level', audit.ipc_audit_id)
    for (const r of rows) {
      ipcAssessed += r.c
      if (r.result === 'Compliant') ipcCompliant += r.c
      if (r.result === 'Non-compliant' || r.result === 'Partially compliant') {
        ipcFindings += r.c
        if (r.risk_level === 'High') ipcHighRisk += r.c
      }
    }
  }
  const actionRows = all<{ status: string; c: number }>(
    `SELECT status, COUNT(*) AS c FROM management_actions WHERE practice_id = ? AND source = 'Quarterly audit' AND source_ref LIKE ? GROUP BY status`,
    audit.practice_id, `${audit.id}:%`,
  )
  const statusCount = (list: string[]) => actionRows.filter((a) => list.includes(a.status)).reduce((s, a) => s + a.c, 0)
  return {
    audit: fresh, samples,
    compliant: fresh.compliant_records, nonCompliant: fresh.non_compliant_records,
    assessedSamples, findings: fresh.findings_count, findingsByRisk,
    ipcCompliant, ipcAssessed, ipcFindings, ipcHighRisk,
    actionsOpen: statusCount(['Open', 'Assigned', 'In progress', 'Pending verification']),
    actionsClosed: statusCount(['Completed', 'Closed']),
    actionsOverdue: statusCount(['Overdue']),
  }
}

export function completeAudit(auditId: string) {
  const audit = get<AuditRow>('SELECT * FROM audits WHERE id = ?', auditId)
  if (!audit) return
  recalcAudit(auditId)
  run(`UPDATE audits SET status = 'Completed', completed_at = ?, audit_date = ? WHERE id = ? AND status <> 'Completed'`, nowISO(), todayStr(), auditId)
}

export function completeIpcAudit(ipcAuditId: string, performedBy: string | null) {
  const audit = get<IpcAuditRow>('SELECT * FROM ipc_audits WHERE id = ?', ipcAuditId)
  if (!audit || audit.status === 'Completed') return
  run(`UPDATE ipc_audits SET status = 'Completed', completed_at = ?, audit_date = ?, performed_by = COALESCE(?, performed_by) WHERE id = ?`, nowISO(), todayStr(), performedBy, ipcAuditId)
}

export function ipcAuditCompliance(ipcAuditId: string) {
  const rows = all<{ result: string; c: number }>('SELECT result, COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND result IS NOT NULL GROUP BY result', ipcAuditId)
  const assessed = rows.reduce((s, r) => s + r.c, 0)
  const compliant = rows.filter((r) => r.result === 'Compliant').reduce((s, r) => s + r.c, 0)
  return { assessed, compliant, rate: assessed > 0 ? (compliant / assessed) * 100 : null }
}

export function auditDateLabel(value: string | null) {
  return value ? fmtDate(value) : '—'
}
