import { all, get, inClause } from './db'
import { computeAllModules, computeModule, computePracticeHealth, getModuleCtx, statusLabelOf, type ModuleResult } from './intelligence'
import { MODULES, type ModuleKey } from './constants'
import { shiftPeriod, type Period } from './period'
import { fmtDate, fmtDateTime, todayStr } from './dates'
import { getAuditSummary, ipcAuditCompliance } from './audits'

export const REPORTS = [
  { key: 'treatment', label: 'Treatment Performance', group: 'Intelligence cards' },
  { key: 'appointments', label: 'Follow-up & Appointments', group: 'Intelligence cards' },
  { key: 'recall', label: 'Recall Performance', group: 'Intelligence cards' },
  { key: 'experience', label: 'Patient Experience', group: 'Intelligence cards' },
  { key: 'safety', label: 'Patient Safety & IPC', group: 'Intelligence cards' },
  { key: 'actions', label: 'Management Actions', group: 'Management' },
  { key: 'audits', label: 'Quarterly Audits', group: 'Management' },
  { key: 'practice', label: 'Practice & Branch Summary', group: 'Management' },
] as const

export type ReportKey = (typeof REPORTS)[number]['key']

export function isReportKey(value: string | undefined): value is ReportKey {
  return REPORTS.some((r) => r.key === value)
}

export type ReportData = {
  key: ReportKey
  title: string
  description: string
  periodLabel: string
  previousLabel: string
  branchLabel: string
  generatedAt: string
  generatedBy: string
  kpis: { label: string; current: string; previous: string; target: string; status: string }[]
  trend: { label: string; value: number | null; display: string }[]
  trendUnit: string
  trendTarget: number | null
  trendTitle: string
  breakdown: { label: string; value: number }[]
  insights: { severity: string; title: string; body: string }[]
  actions: { id: string; title: string; status: string; responsible: string; due: string }[]
  table: { head: string[]; rows: string[][] }
  notes: string[]
}

const NOTES: Record<string, string[]> = {
  treatment: [
    'Treatment acceptance rate = accepted plans (accepted, partially accepted, scheduled, started or completed) ÷ all decided plans (accepted + declined + deferred) presented in the period.',
    'Accepted treatment awaiting scheduling = treatments accepted in the last 90 days with no booked appointment, as a share of all accepted treatment in that window.',
    'Pending treatment value = total value of plans still in the Presented state. Overdue pending plans are those past the configured decision window.',
  ],
  appointments: [
    'No-show, attendance and cancellation rates use appointments due in the period (attended + no-show + cancelled + rescheduled).',
    'Rebooking rate = missed appointments with a later appointment ÷ all missed appointments in the period.',
    'Overdue follow-ups are open, in-progress or escalated follow-up tasks past their due date. Escalated follow-ups exceeded the configured escalation threshold.',
  ],
  recall: [
    'Recall completion rate = recalls due in the period with status Completed ÷ all recalls due in the period.',
    'Recall conversion rate = recalls due in the period that were booked or completed ÷ all recalls due in the period.',
    'Overdue recalls = recalls past their due date with status Due, Contacted or Overdue. Recalls overdue beyond the configured escalation threshold are escalated to the Practice Manager.',
  ],
  experience: [
    'Positive feedback rate = positive feedback responses ÷ all feedback responses received in the period.',
    'Complaint resolution rate = complaints received in the period that are resolved or closed ÷ all complaints received in the period.',
    'Recurring themes are complaint categories reaching the configured number of complaints in 90 days.',
  ],
  safety: [
    'Incident investigation completion = high or serious incidents in the period with investigation completed ÷ high or serious incidents in the period.',
    'IPC compliance rate = compliant checklist items ÷ assessed checklist items in the most recent completed IPC audit.',
    'Open IPC findings are non-compliant or partially compliant items without a completed or closed corrective action. Overdue corrective actions are past their due date.',
  ],
  actions: [
    'Actions follow: assigned → in progress → pending verification → completed → closed. The responsible person marks completion with evidence; the Practice Manager verifies; the Facility Owner closes.',
    'Overdue actions are past their due date and not completed or closed. Corrective actions overdue past the escalation threshold are escalated to the Facility Owner.',
  ],
  audits: [
    'Each quarter a practice audit is created automatically covering the five intelligence cards.',
    'For cards 1–4 the Practice Manager samples existing records and assesses each against configurable criteria (followed / not followed / not applicable). Card 5 is the quarterly IPC checklist.',
    'Non-compliant samples create findings; corrective actions generated from findings are tracked to closure.',
  ],
  practice: [
    'Branch comparison uses the same intelligence cards for the selected period, computed separately for each branch.',
    'Practice health is weighted by severity: critical issues carry greater weight than routine KPI variance.',
  ],
}

function statusText(status: string) {
  return status === 'good' ? 'On target' : status === 'warning' ? 'Needs attention' : status === 'critical' ? 'Action required' : 'Insufficient data'
}

function moduleRows(module: ModuleKey, practiceId: string, branchIds: string[], period: Period): { head: string[]; rows: string[][] } {
  const b = inClause('branch_id', branchIds)
  if (module === 'treatment') {
    const rows = all<{ patient_ref: string; plan_date: string; category: string; value: number; priority: string; status: string; clinician: string | null; branch: string }>(
      `SELECT tp.patient_ref, tp.plan_date, tp.category, tp.value, tp.priority, tp.status, u.full_name AS clinician, b.name AS branch FROM treatment_plans tp JOIN branches b ON b.id = tp.branch_id LEFT JOIN users u ON u.id = tp.assigned_clinician_id
       WHERE tp.practice_id = ? AND ${inClause('tp.branch_id', branchIds).sql} AND tp.plan_date BETWEEN ? AND ? ORDER BY tp.plan_date DESC LIMIT 1000`, practiceId, ...inClause('tp.branch_id', branchIds).params, period.start, period.end,
    )
    return { head: ['Patient ref', 'Plan date', 'Category', 'Value', 'Priority', 'Status', 'Clinician', 'Branch'], rows: rows.map((r) => [r.patient_ref, r.plan_date, r.category, String(r.value), r.priority, r.status, r.clinician ?? '', r.branch]) }
  }
  if (module === 'appointments') {
    const rows = all<{ patient_ref: string; scheduled_date: string; scheduled_time: string; status: string; branch: string; clinician: string | null; reminder: string | null; confirmed: string | null }>(
      `SELECT a.patient_ref, a.scheduled_date, a.scheduled_time, a.status, b.name AS branch, u.full_name AS clinician, a.reminder_sent_at AS reminder, a.confirmed_at AS confirmed FROM appointments a JOIN branches b ON b.id = a.branch_id LEFT JOIN users u ON u.id = a.assigned_staff_id
       WHERE a.practice_id = ? AND ${inClause('a.branch_id', branchIds).sql} AND a.scheduled_date BETWEEN ? AND ? ORDER BY a.scheduled_date DESC, a.scheduled_time DESC LIMIT 1000`, practiceId, ...inClause('a.branch_id', branchIds).params, period.start, period.end,
    )
    return { head: ['Patient ref', 'Date', 'Time', 'Status', 'Reminder sent', 'Confirmed', 'Clinician', 'Branch'], rows: rows.map((r) => [r.patient_ref, r.scheduled_date, r.scheduled_time, r.status, r.reminder ? 'Yes' : 'No', r.confirmed ? 'Yes' : 'No', r.clinician ?? '', r.branch]) }
  }
  if (module === 'recall') {
    const rows = all<{ patient_ref: string; recall_type: string; due_date: string; status: string; contact_attempts: number; last_contact_at: string | null; branch: string }>(
      `SELECT r.patient_ref, r.recall_type, r.due_date, r.status, r.contact_attempts, r.last_contact_at, b.name AS branch FROM recalls r JOIN branches b ON b.id = r.branch_id
       WHERE r.practice_id = ? AND ${inClause('r.branch_id', branchIds).sql} AND r.due_date BETWEEN ? AND ? ORDER BY r.due_date DESC LIMIT 1000`, practiceId, ...inClause('r.branch_id', branchIds).params, period.start, period.end,
    )
    return { head: ['Patient ref', 'Recall type', 'Due date', 'Status', 'Contact attempts', 'Last contact', 'Branch'], rows: rows.map((r) => [r.patient_ref, r.recall_type, r.due_date, r.status, String(r.contact_attempts), r.last_contact_at ?? '', r.branch]) }
  }
  if (module === 'experience') {
    const rows = all<{ patient_ref: string; received_date: string; category: string; status: string; owner: string | null; target_date: string | null; resolved_at: string | null; branch: string }>(
      `SELECT c.patient_ref, c.received_date, c.category, c.status, u.full_name AS owner, c.target_date, c.resolved_at, b.name AS branch FROM complaints c JOIN branches b ON b.id = c.branch_id LEFT JOIN users u ON u.id = c.owner_id
       WHERE c.practice_id = ? AND ${inClause('c.branch_id', branchIds).sql} AND c.received_date BETWEEN ? AND ? ORDER BY c.received_date DESC LIMIT 1000`, practiceId, ...inClause('c.branch_id', branchIds).params, period.start, period.end,
    )
    return { head: ['Patient ref', 'Received', 'Category', 'Status', 'Owner', 'Target date', 'Resolved', 'Branch'], rows: rows.map((r) => [r.patient_ref, r.received_date, r.category, r.status, r.owner ?? '', r.target_date ?? '', r.resolved_at ? r.resolved_at.slice(0, 10) : '', r.branch]) }
  }
  const rows = all<{ reference: string; occurred_at: string; category: string; severity: string; status: string; investigation_status: string; investigator: string | null; branch: string }>(
    `SELECT i.reference, i.occurred_at, i.category, i.severity, i.status, i.investigation_status, u.full_name AS investigator, b.name AS branch FROM safety_incidents i JOIN branches b ON b.id = i.branch_id LEFT JOIN users u ON u.id = i.assigned_investigator
     WHERE i.practice_id = ? AND ${inClause('i.branch_id', branchIds).sql} AND substr(i.occurred_at,1,10) BETWEEN ? AND ? ORDER BY i.occurred_at DESC LIMIT 1000`, practiceId, ...inClause('i.branch_id', branchIds).params, period.start, period.end,
  )
  void b
  return { head: ['Reference', 'Occurred', 'Category', 'Severity', 'Status', 'Investigation', 'Investigator', 'Branch'], rows: rows.map((r) => [r.reference, r.occurred_at.slice(0, 10), r.category, r.severity, r.status, r.investigation_status, r.investigator ?? '', r.branch]) }
}

function actionsFor(practiceId: string, branchIds: string[], module?: string) {
  const b = inClause('branch_id', branchIds)
  const rows = all<{ id: string; title: string; status: string; responsible: string | null; due_date: string | null }>(
    `SELECT m.id, m.title, m.status, m.due_date, u.full_name AS responsible FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
     WHERE m.practice_id = ? AND (m.branch_id IS NULL OR ${b.sql})${module ? ' AND m.module = ?' : ''} ORDER BY m.created_date DESC LIMIT 40`,
    practiceId, ...b.params, ...(module ? [module] : []),
  )
  return rows.map((r) => ({ id: r.id, title: r.title, status: r.status, responsible: r.responsible ?? 'Unassigned', due: r.due_date ?? '' }))
}

function moduleReport(key: ModuleKey, practiceId: string, branchIds: string[], period: Period, generatedBy: string, branchLabel: string): ReportData {
  const scope = { practiceId, branchIds }
  const current = computeAllModules(scope, period, { trendCount: 6 })[key]
  const prev = computeAllModules(scope, shiftPeriod(period, 1), { trendCount: 1 })[key]
  const prevByKey = new Map(prev.kpis.map((k) => [k.key, k]))
  return {
    key, title: `${current.label} report`.replace(/^./, (c) => c.toUpperCase()),
    description: `Detailed ${current.label.toLowerCase()} report for ${period.label}. Current period is compared with ${shiftPeriod(period, 1).label}.`,
    periodLabel: period.label, previousLabel: shiftPeriod(period, 1).label, branchLabel, generatedAt: fmtDateTime(new Date().toISOString()), generatedBy,
    kpis: current.kpis.map((k) => ({ label: k.label, current: k.display, previous: prevByKey.get(k.key)?.display ?? '—', target: k.targetDisplay ?? '—', status: statusText(k.status) })),
    trend: current.trend.map((t) => ({ label: t.label, value: t.value, display: t.display })),
    trendUnit: current.headline.unit, trendTarget: current.headline.target, trendTitle: current.headline.label,
    breakdown: current.breakdown.filter((b) => b.value > 0).map((b) => ({ label: b.label, value: b.value })),
    insights: current.insights.map((i) => ({ severity: i.severity, title: i.title, body: `${i.body} ${i.evidence}`.trim() })),
    actions: actionsFor(practiceId, branchIds, key),
    table: moduleRows(key, practiceId, branchIds, period),
    notes: NOTES[key] ?? [],
  }
}

export function buildReport(input: { key: ReportKey; practiceId: string; branchIds: string[]; branchLabel: string; period: Period; generatedBy: string }): ReportData {
  const { key, practiceId, branchIds, branchLabel, period, generatedBy } = input
  if (key !== 'actions' && key !== 'audits' && key !== 'practice') {
    return moduleReport(key, practiceId, branchIds, period, generatedBy, branchLabel)
  }
  const prev = shiftPeriod(period, 1)
  if (key === 'actions') {
    const b = inClause('branch_id', branchIds)
    const stats = (from: string, to: string) => get<{ total: number; closed: number; overdue: number; corrective: number }>(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN status IN ('Completed','Closed') THEN 1 ELSE 0 END) AS closed, SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue, SUM(CASE WHEN kind = 'corrective' THEN 1 ELSE 0 END) AS corrective
       FROM management_actions WHERE practice_id = ? AND (branch_id IS NULL OR ${b.sql}) AND substr(created_date,1,10) BETWEEN ? AND ?`, practiceId, ...b.params, from, to,
    ) ?? { total: 0, closed: 0, overdue: 0, corrective: 0 }
    const cur = stats(period.start, period.end)
    const old = stats(prev.start, prev.end)
    const rows = all<{ title: string; kind: string; source: string; module: string | null; status: string; priority: string; responsible: string | null; created_date: string; due_date: string | null }>(
      `SELECT m.title, m.kind, m.source, m.module, m.status, m.priority, m.created_date, m.due_date, u.full_name AS responsible FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
       WHERE m.practice_id = ? AND (m.branch_id IS NULL OR ${b.sql}) ORDER BY m.created_date DESC LIMIT 1000`, practiceId, ...b.params,
    )
    const openActions = actionsFor(practiceId, branchIds)
    return {
      key, title: 'Management Actions report', description: `Management and corrective actions created in ${period.label} with current status and ownership.`,
      periodLabel: period.label, previousLabel: prev.label, branchLabel, generatedAt: fmtDateTime(new Date().toISOString()), generatedBy,
      kpis: [
        { label: 'Actions created', current: String(cur.total), previous: String(old.total), target: '—', status: '—' },
        { label: 'Completed or closed', current: String(cur.closed), previous: String(old.closed), target: '—', status: '—' },
        { label: 'Corrective actions created', current: String(cur.corrective), previous: String(old.corrective), target: '—', status: '—' },
        { label: 'Overdue (created in period)', current: String(cur.overdue), previous: String(old.overdue), target: '0', status: cur.overdue === 0 ? 'On target' : 'Action required' },
      ],
      trend: [], trendUnit: 'count', trendTarget: null, trendTitle: '', breakdown: [],
      insights: [], actions: openActions,
      table: { head: ['Action', 'Type', 'Source', 'Card', 'Responsible', 'Created', 'Due', 'Status', 'Priority'], rows: rows.map((r) => [r.title, r.kind === 'corrective' ? 'Corrective' : 'Management', r.source, r.module ?? '', r.responsible ?? 'Unassigned', r.created_date.slice(0, 10), r.due_date ?? '', r.status, r.priority]) },
      notes: NOTES.actions,
    }
  }
  if (key === 'audits') {
    const audits = all<{ id: string; period_label: string; status: string; audit_date: string; completed_at: string | null }>(`SELECT id, period_label, status, audit_date, completed_at FROM audits WHERE practice_id = ? ORDER BY period_start DESC`, practiceId)
    const summaries = audits.map((a) => getAuditSummary(a.id))
    const rows = summaries.filter(Boolean).map((s) => {
      const ipc = s!.audit.ipc_audit_id ? ipcAuditCompliance(s!.audit.ipc_audit_id) : null
      return [s!.audit.period_label, s!.audit.status, String(s!.samples), String(s!.compliant), String(s!.nonCompliant), String(s!.findings), ipc?.rate == null ? '' : `${(Math.round(ipc.rate * 10) / 10).toFixed(1)}%`, s!.audit.completed_at ?? '']
    })
    const completed = summaries.filter((s) => s && s.audit.status === 'Completed')
    const last = completed[0]
    const prevCompleted = completed[1]
    return {
      key, title: 'Quarterly Audits report', description: 'Quarterly practice audits covering the five intelligence cards, with sample results, findings and corrective actions.',
      periodLabel: period.label, previousLabel: prev.label, branchLabel, generatedAt: fmtDateTime(new Date().toISOString()), generatedBy,
      kpis: [
        { label: 'Audits on record', current: String(audits.length), previous: String(audits.length), target: '—', status: '—' },
        { label: 'Last completed audit', current: last?.audit.period_label ?? '—', previous: prevCompleted?.audit.period_label ?? '—', target: '—', status: '—' },
        { label: 'Non-compliant samples (last completed)', current: last ? `${last.nonCompliant} / ${last.samples}` : '—', previous: prevCompleted ? `${prevCompleted.nonCompliant} / ${prevCompleted.samples}` : '—', target: '—', status: '—' },
        { label: 'Findings (last completed)', current: last ? String(last.findings) : '—', previous: prevCompleted ? String(prevCompleted.findings) : '—', target: '—', status: '—' },
      ],
      trend: [], trendUnit: 'count', trendTarget: null, trendTitle: '', breakdown: [], insights: [], actions: [],
      table: { head: ['Quarter', 'Status', 'Samples', 'Compliant', 'Non-compliant', 'Findings', 'IPC compliance', 'Completed'], rows },
      notes: NOTES.audits,
    }
  }
  // practice summary
  const allActive = all<{ id: string; name: string }>('SELECT id, name FROM branches WHERE practice_id = ? AND is_active = 1 ORDER BY created_at, name', practiceId).filter((br) => branchIds.includes(br.id))
  const targets = computePracticeHealth(computeAllModules({ practiceId, branchIds }, period, { trendCount: 1 }))
  const prevTargets = computePracticeHealth(computeAllModules({ practiceId, branchIds }, prev, { trendCount: 1 }))
  const ctx = getModuleCtx(practiceId)
  const branchData = allActive.map((br) => {
    const mods = {} as Record<ModuleKey, ModuleResult>
    for (const m of MODULES) {
      const res = computeModule({ practiceId, branchIds: [br.id] }, period, m.key, ctx, { light: true })
      mods[m.key] = { ...res, trend: [], insights: [] }
    }
    const health = computePracticeHealth(mods)
    return {
      branch: br.name,
      health: health.label,
      acceptance: mods.treatment.headline.display,
      noShow: mods.appointments.headline.display,
      recall: mods.recall.headline.display,
      positive: mods.experience.headline.display,
      compliance: mods.safety.headline.display,
      openExceptions: MODULES.reduce((s, m) => s + mods[m.key].exceptions.filter((e) => e.severity !== 'info').reduce((x, e) => x + e.count, 0), 0),
    }
  })
  const practiceRow = (() => {
    const mods = {} as Record<ModuleKey, ModuleResult>
    for (const m of MODULES) {
      const res = computeModule({ practiceId, branchIds }, period, m.key, ctx, { light: true })
      mods[m.key] = { ...res, trend: [], insights: [] }
    }
    return {
      branch: 'All branches',
      health: computePracticeHealth(mods).label,
      acceptance: mods.treatment.headline.display,
      noShow: mods.appointments.headline.display,
      recall: mods.recall.headline.display,
      positive: mods.experience.headline.display,
      compliance: mods.safety.headline.display,
      openExceptions: MODULES.reduce((s, m) => s + mods[m.key].exceptions.filter((e) => e.severity !== 'info').reduce((x, e) => x + e.count, 0), 0),
    }
  })()
  return {
    key, title: 'Practice & Branch Summary report', description: `Practice health and branch comparison for ${period.label}.`,
    periodLabel: period.label, previousLabel: prev.label, branchLabel: 'All branches', generatedAt: fmtDateTime(new Date().toISOString()), generatedBy,
    kpis: [
      { label: 'Overall practice health', current: targets.label, previous: prevTargets.label, target: 'Healthy', status: statusLabelOf(targets.status) },
      { label: 'Open exceptions', current: String(practiceRow.openExceptions), previous: '—', target: '0', status: practiceRow.openExceptions === 0 ? 'On target' : 'Needs attention' },
      { label: 'Treatment acceptance', current: practiceRow.acceptance, previous: '—', target: '70%', status: '—' },
      { label: 'Recall completion', current: practiceRow.recall, previous: '—', target: '75%', status: '—' },
      { label: 'IPC compliance', current: practiceRow.compliance, previous: '—', target: '90%', status: '—' },
    ],
    trend: [], trendUnit: 'count', trendTarget: null, trendTitle: '', breakdown: [], insights: [], actions: [],
    table: { head: ['Branch', 'Health', 'Acceptance', 'No-show rate', 'Recall completion', 'Positive feedback', 'IPC compliance', 'Open exceptions'], rows: [...branchData, practiceRow].map((r) => [r.branch, r.health, r.acceptance, r.noShow, r.recall, r.positive, r.compliance, String(r.openExceptions)]) },
    notes: NOTES.practice,
  }
}

export function reportToCsv(report: ReportData): string {
  const esc = (v: string) => `"${String(v ?? '').replace(/"/g, '""')}"`
  const lines: string[] = []
  lines.push(esc(report.title))
  lines.push(`Period,${esc(report.periodLabel)},Branch,${esc(report.branchLabel)},Generated,${esc(report.generatedAt)},By,${esc(report.generatedBy)}`)
  lines.push('')
  lines.push('Measure,Current period,Previous period,Target,Status')
  for (const k of report.kpis) lines.push([k.label, k.current, k.previous, k.target, k.status].map(esc).join(','))
  lines.push('')
  lines.push(report.table.head.map(esc).join(','))
  for (const row of report.table.rows) lines.push(row.map(esc).join(','))
  return lines.join('\n')
}

export function fmtReportDate(value?: string | null) {
  return value ? fmtDate(value) : '—'
}

export function reportToday() {
  return todayStr()
}
