import { all, get } from './db'
import { getRules, getTargets, type KpiTarget } from './rules'
import { addDays, fmtDate, todayStr } from './dates'
import { ACCEPTED_STATUSES, MODULES, type ModuleKey } from './constants'
import { recentPeriods, type Period } from './period'

export type KpiStatus = 'good' | 'warning' | 'critical' | 'none'
export type HealthStatus = 'healthy' | 'attention' | 'critical' | 'insufficient'

export type Kpi = {
  key: string
  label: string
  value: number | null
  display: string
  target: number | null
  targetDisplay: string | null
  unit: string
  direction: 'higher' | 'lower'
  status: KpiStatus
  hint: string
  sample: number
  minSample: number
}

export type ExceptionItem = {
  key: string
  count: number
  label: string
  note: string
  severity: 'info' | 'warning' | 'critical'
  href: string
}

export type SuggestedAction = {
  title: string
  description: string
  module: ModuleKey
  source: string
  priority: 'Low' | 'Medium' | 'High' | 'Critical'
}

export type Insight = {
  severity: 'info' | 'warning' | 'critical'
  module: ModuleKey
  title: string
  body: string
  evidence: string
  kpiKey?: string
  href?: string
  suggestedAction?: SuggestedAction
}

export type TrendPoint = { short: string; label: string; value: number | null; display: string; status: KpiStatus; start: string; end: string }

export type ModuleResult = {
  module: ModuleKey
  label: string
  headline: Kpi
  kpis: Kpi[]
  status: HealthStatus
  statusLabel: string
  statusReason: string
  exceptions: ExceptionItem[]
  trend: TrendPoint[]
  breakdown: { label: string; value: number; tone?: 'good' | 'warning' | 'critical' | 'neutral' }[]
  facts: Record<string, number>
  insights: Insight[]
}

export type Scope = { practiceId: string; branchIds: string[] }
type Ctx = { rules: Record<string, number>; targets: Record<string, KpiTarget>; today: string; minSample: number }

const num = new Intl.NumberFormat('en-US')
const naira = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 })
const nairaCompact = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', notation: 'compact', maximumFractionDigits: 1 })

export function fmtCount(v: number | null | undefined) {
  return v == null ? '—' : num.format(v)
}
export function fmtValue(v: number | null | undefined) {
  return v == null ? '—' : naira.format(v)
}
export function fmtValueCompact(v: number | null | undefined) {
  return v == null ? '—' : nairaCompact.format(v)
}
export function fmtPct(v: number | null | undefined) {
  return v == null ? '—' : `${(Math.round(v * 10) / 10).toFixed(1)}%`
}

export function statusLabelOf(status: HealthStatus) {
  return status === 'healthy' ? 'Healthy' : status === 'attention' ? 'Needs attention' : status === 'critical' ? 'Action required' : 'Insufficient data'
}

export function evaluateStatus(value: number | null, sample: number, target: KpiTarget | undefined, minSample: number): KpiStatus {
  if (value == null || !target) return 'none'
  if (sample < minSample) return 'none'
  if (target.direction === 'higher') {
    if (value >= target.target) return 'good'
    const band = Math.max(4, target.target * 0.12)
    return value >= target.target - band ? 'warning' : 'critical'
  }
  if (value <= target.target) return 'good'
  if (value <= target.target * 1.4 + 1) return 'warning'
  return 'critical'
}

function kpi(key: string, label: string, value: number | null, opts: {
  sample: number; hint: string; minSample?: number; unit?: string; display?: string; targetOverride?: number; directionOverride?: 'higher' | 'lower'; statusOverride?: KpiStatus; noTarget?: boolean
}, ctx: Ctx): Kpi {
  const target = ctx.targets[key]
  const unit = opts.unit ?? target?.unit ?? 'count'
  const direction = opts.directionOverride ?? target?.direction ?? 'higher'
  const display = opts.display ?? (value == null ? '—' : unit === '%' ? fmtPct(value) : fmtCount(Math.round(value * 10) / 10))
  const targetValue = opts.targetOverride ?? target?.target ?? null
  const effectiveTarget: KpiTarget | undefined = targetValue == null ? undefined : { target: targetValue, direction, unit, label: target?.label ?? label }
  const status = opts.statusOverride ?? (opts.noTarget ? 'none' : evaluateStatus(value, opts.sample, effectiveTarget, opts.minSample ?? ctx.minSample))
  return {
    key, label, value, display, target: effectiveTarget?.target ?? null,
    targetDisplay: effectiveTarget ? (unit === '%' ? `${effectiveTarget.target}%` : fmtCount(effectiveTarget.target)) : null,
    unit, direction, status, hint: opts.hint, sample: opts.sample, minSample: opts.minSample ?? ctx.minSample,
  }
}

function countOf(rows: { status?: string; c: number }[], statuses: string[]) {
  return rows.filter((r) => statuses.includes(r.status ?? '')).reduce((s, r) => s + r.c, 0)
}

function branchClause(column: string, branchIds: string[]) {
  if (branchIds.length === 0) return { sql: '1 = 0', params: [] as string[] }
  return { sql: `${column} IN (${branchIds.map(() => '?').join(', ')})`, params: branchIds }
}

function count(sql: string, ...params: (string | number | null)[]) {
  const row = get<{ c: number }>(`SELECT COUNT(*) AS c FROM (${sql})`, ...params)
  return row?.c ?? 0
}

const OPEN_FOLLOWUP = "('Open','In progress')"
const OPEN_COMPLAINT = "('New','Under review','Assigned','Investigation','Awaiting resolution')"
const OVERDUE_RECALL = "('Due','Contacted','Overdue')"
const OPEN_ACTION = "('Open','Assigned','In progress','Overdue')"

export function computeModule(scope: Scope, period: Period, module: ModuleKey, ctx: Ctx, opts?: { light?: boolean }): Omit<ModuleResult, 'trend' | 'insights'> {
  const light = opts?.light ?? false
  if (module === 'treatment') return treatmentModule(scope, period, ctx, light)
  if (module === 'appointments') return appointmentsModule(scope, period, ctx, light)
  if (module === 'recall') return recallModule(scope, period, ctx, light)
  if (module === 'experience') return experienceModule(scope, period, ctx, light)
  return safetyModule(scope, period, ctx, light)
}

/* ------------------------------------------------------------------ TREATMENT */

function treatmentModule(scope: Scope, period: Period, ctx: Ctx, light: boolean) {
  const b = branchClause('branch_id', scope.branchIds)
  const rules = ctx.rules
  const today = ctx.today
  const rows = all<{ status: string; c: number; v: number }>(
    `SELECT status, COUNT(*) AS c, COALESCE(SUM(value),0) AS v FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND plan_date BETWEEN ? AND ? GROUP BY status`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const presented = rows.reduce((s, r) => s + r.c, 0)
  const accepted = countOf(rows, [...ACCEPTED_STATUSES])
  const declined = countOf(rows, ['Declined'])
  const deferred = countOf(rows, ['Deferred'])
  const pendingInPeriod = countOf(rows, ['Presented'])
  const decided = accepted + declined + deferred
  const acceptanceRate = decided > 0 ? (accepted / decided) * 100 : null

  const acceptedValue = rows.filter((r) => ACCEPTED_STATUSES.includes(r.status as never)).reduce((s, r) => s + r.v, 0)

  const backlog = all<{ status: string; c: number; v: number }>(
    `SELECT status, COUNT(*) AS c, COALESCE(SUM(value),0) AS v FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND status IN ('Presented','Accepted','Partially accepted','Scheduled','Started') GROUP BY status`,
    scope.practiceId, ...b.params,
  )
  const pendingCount = countOf(backlog, ['Presented'])
  const pendingValue = backlog.filter((r) => r.status === 'Presented').reduce((s, r) => s + r.v, 0)
  const unscheduledCount = countOf(backlog, ['Accepted', 'Partially accepted'])
  const unscheduledValue = backlog.filter((r) => r.status === 'Accepted' || r.status === 'Partially accepted').reduce((s, r) => s + r.v, 0)
  const scheduledCount = countOf(backlog, ['Scheduled'])

  const pendingThreshold = addDays(today, -rules.pending_plan_overdue_days)
  const overduePending = get<{ c: number; v: number }>(
    `SELECT COUNT(*) AS c, COALESCE(SUM(value),0) AS v FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND status = 'Presented' AND plan_date <= ?`,
    scope.practiceId, ...b.params, pendingThreshold,
  ) ?? { c: 0, v: 0 }
  const pendingPatients = get<{ c: number }>(
    `SELECT COUNT(DISTINCT patient_ref) AS c FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND status = 'Presented'`,
    scope.practiceId, ...b.params,
  )?.c ?? 0
  const unscheduleThreshold = addDays(today, -rules.accepted_unscheduled_days)
  const escalateThreshold = addDays(today, -rules.accepted_unscheduled_escalate_days)
  const overdueUnscheduled = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND status IN ('Accepted','Partially accepted') AND accepted_at IS NOT NULL AND substr(accepted_at,1,10) <= ?`,
    scope.practiceId, ...b.params, unscheduleThreshold,
  )
  const escalateUnscheduled = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND status IN ('Accepted','Partially accepted') AND accepted_at IS NOT NULL AND substr(accepted_at,1,10) <= ?`,
    scope.practiceId, ...b.params, escalateThreshold,
  )
  const stalled = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND status IN ('Scheduled','Started') AND substr(last_status_change_at,1,10) <= ?`,
    scope.practiceId, ...b.params, addDays(today, -rules.stalled_treatment_days),
  )
  const started = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND started_at IS NOT NULL AND substr(started_at,1,10) BETWEEN ? AND ?`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const completed = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND completed_at IS NOT NULL AND substr(completed_at,1,10) BETWEEN ? AND ?`,
    scope.practiceId, ...b.params, period.start, period.end,
  )

  const windowStart = addDays(today, -90)
  const acceptedWindow = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND accepted_at IS NOT NULL AND substr(accepted_at,1,10) >= ? AND status IN ('Accepted','Partially accepted','Scheduled','Started','Completed')`,
    scope.practiceId, ...b.params, windowStart,
  )
  const unscheduledWindow = count(
    `SELECT 1 FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND accepted_at IS NOT NULL AND substr(accepted_at,1,10) >= ? AND status IN ('Accepted','Partially accepted')`,
    scope.practiceId, ...b.params, windowStart,
  )
  const unscheduledRate = acceptedWindow > 0 ? (unscheduledWindow / acceptedWindow) * 100 : null

  const kpis: Kpi[] = [
    kpi('treatment_acceptance_rate', 'Treatment acceptance rate', acceptanceRate, { sample: decided, hint: `${accepted} of ${decided} decided plans accepted (${deferred} deferred, ${presented} presented)` }, ctx),
    kpi('treatment_unscheduled_rate', 'Accepted treatment awaiting scheduling', unscheduledRate, { sample: acceptedWindow, hint: `${unscheduledWindow} of ${acceptedWindow} treatments accepted in the last 90 days have no booked appointment` }, ctx),
    kpi('treatment_pending_value', 'Pending treatment value', pendingValue, {
      sample: pendingCount, unit: 'value', display: fmtValueCompact(pendingValue), noTarget: true,
      statusOverride: pendingCount === 0 ? 'good' : overduePending.c > 0 ? 'warning' : 'good',
      hint: `${pendingCount} plans awaiting a patient decision across ${pendingPatients} patients`,
    }, ctx),
    kpi('treatment_unscheduled_value', 'Accepted treatment not yet booked', unscheduledValue, {
      sample: unscheduledCount, unit: 'value', display: fmtValueCompact(unscheduledValue), noTarget: true,
      statusOverride: unscheduledCount === 0 ? 'good' : overdueUnscheduled > 0 ? 'warning' : 'good',
      hint: `${unscheduledCount} accepted plans awaiting an appointment`,
    }, ctx),
    kpi('treatment_started', 'Treatment started', started, { sample: started, noTarget: true, statusOverride: 'none', hint: `Started in ${period.label}` }, ctx),
    kpi('treatment_completed', 'Treatment completed', completed, { sample: completed, noTarget: true, statusOverride: 'none', hint: `Completed in ${period.label}` }, ctx),
  ]
  const headline = kpis[0]

  const exceptions: ExceptionItem[] = []
  if (overduePending.c > 0) exceptions.push({
    key: 'pending_overdue', count: overduePending.c, severity: 'warning', label: 'Pending plans past decision window',
    note: `${overduePending.c} plans worth ${fmtValue(overduePending.v)} have waited more than ${rules.pending_plan_overdue_days} days for a decision`,
    href: '/treatment-plans?filter=pending_overdue',
  })
  if (overdueUnscheduled > 0) exceptions.push({
    key: 'unscheduled', count: overdueUnscheduled, severity: escalateUnscheduled > 0 ? 'critical' : 'warning', label: 'Accepted treatment awaiting scheduling',
    note: `${overdueUnscheduled} accepted plans have no appointment after ${rules.accepted_unscheduled_days} days${escalateUnscheduled > 0 ? ` — ${escalateUnscheduled} passed the ${rules.accepted_unscheduled_escalate_days}-day escalation threshold` : ''}`,
    href: '/treatment-plans?filter=unscheduled',
  })
  if (stalled > 0) exceptions.push({
    key: 'stalled', count: stalled, severity: 'warning', label: 'Stalled treatment',
    note: `${stalled} scheduled or started treatments have not progressed for ${rules.stalled_treatment_days}+ days`,
    href: '/treatment-plans?filter=stalled',
  })

  const status: HealthStatus = exceptions.some((e) => e.severity === 'critical') ? 'critical'
    : exceptions.some((e) => e.severity === 'warning') || headline.status === 'warning' || headline.status === 'critical' ? 'attention'
      : headline.status === 'none' && presented === 0 ? 'insufficient' : 'healthy'
  const statusReason = exceptions[0]?.note ?? (headline.status === 'good' ? `Acceptance is at ${fmtPct(acceptanceRate)} against a ${headline.targetDisplay} target.` : headline.status === 'none' ? `Only ${decided} decided plans in ${period.label} — below the minimum sample of ${ctx.minSample}.` : `Acceptance is ${fmtPct(acceptanceRate)} against a ${headline.targetDisplay} target.`)

  return {
    module: 'treatment' as const, label: 'Treatment Performance', headline, kpis, status, statusLabel: statusLabelOf(status), statusReason,
    exceptions: light ? [] : exceptions,
    breakdown: [
      { label: 'Accepted', value: accepted, tone: 'good' as const },
      { label: 'Declined', value: declined, tone: 'neutral' as const },
      { label: 'Deferred', value: deferred, tone: 'warning' as const },
      { label: 'Awaiting decision', value: pendingInPeriod, tone: 'neutral' as const },
    ],
    facts: {
      presented, accepted, declined, deferred, decided, scheduled_window: scheduledCount, accepted_window: acceptedWindow, unscheduled_window: unscheduledWindow,
      pending_count: pendingCount, pending_value: pendingValue,
      overdue_pending: overduePending.c, overdue_pending_value: overduePending.v, pending_patients: pendingPatients,
      unscheduled_count: unscheduledCount, unscheduled_value: unscheduledValue, overdue_unscheduled: overdueUnscheduled,
      escalate_unscheduled: escalateUnscheduled, stalled, started, completed, accepted_value: acceptedValue,
    },
    insights: [],
  }
}

/* --------------------------------------------------------------- APPOINTMENTS */

function appointmentsModule(scope: Scope, period: Period, ctx: Ctx, light: boolean) {
  const b = branchClause('branch_id', scope.branchIds)
  const rules = ctx.rules
  const today = ctx.today
  const rows = all<{ status: string; c: number }>(
    `SELECT status, COUNT(*) AS c FROM appointments WHERE practice_id = ? AND ${b.sql} AND scheduled_date BETWEEN ? AND ? GROUP BY status`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const total = rows.reduce((s, r) => s + r.c, 0)
  const attended = countOf(rows, ['Attended'])
  const noShow = countOf(rows, ['No-show'])
  const cancelled = countOf(rows, ['Cancelled'])
  const rescheduled = countOf(rows, ['Rescheduled'])
  const upcoming = countOf(rows, ['Scheduled', 'Reminder sent', 'Confirmed', 'Unconfirmed'])
  const due = attended + noShow + cancelled + rescheduled
  const attendanceRate = due > 0 ? (attended / due) * 100 : null
  const noShowRate = due > 0 ? (noShow / due) * 100 : null
  const cancelRate = due > 0 ? ((cancelled + rescheduled) / due) * 100 : null

  const missed = noShow + cancelled + rescheduled
  const rebooked = missed > 0 ? count(
    `SELECT 1 FROM appointments m WHERE m.practice_id = ? AND m.${b.sql.replace('branch_id', 'branch_id')} AND m.scheduled_date BETWEEN ? AND ? AND m.status IN ('No-show','Cancelled','Rescheduled')
     AND EXISTS (SELECT 1 FROM appointments a WHERE a.practice_id = m.practice_id AND a.patient_ref = m.patient_ref AND a.scheduled_date > m.scheduled_date AND a.id <> m.id)`,
    scope.practiceId, ...b.params, period.start, period.end,
  ) : 0
  const rebookingRate = missed > 0 ? (rebooked / missed) * 100 : null

  const openFollowUps = count(`SELECT 1 FROM follow_ups WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_FOLLOWUP}`, scope.practiceId, ...b.params)
  const overdueFollowUps = count(`SELECT 1 FROM follow_ups WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_FOLLOWUP} AND due_date < ?`, scope.practiceId, ...b.params, today)
  const escalatedFollowUps = count(`SELECT 1 FROM follow_ups WHERE practice_id = ? AND ${b.sql} AND status = 'Escalated'`, scope.practiceId, ...b.params)
  const overdueNoShow = count(
    `SELECT 1 FROM follow_ups WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_FOLLOWUP} AND type = 'No-show follow-up' AND due_date <= ?`,
    scope.practiceId, ...b.params, addDays(today, -rules.noshow_escalate_days),
  )
  const completedFollowUps = count(
    `SELECT 1 FROM follow_ups WHERE practice_id = ? AND ${b.sql} AND completed_at IS NOT NULL AND substr(completed_at,1,10) BETWEEN ? AND ?`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const unconfirmedSoon = count(
    `SELECT 1 FROM appointments WHERE practice_id = ? AND ${b.sql} AND scheduled_date >= ? AND scheduled_date <= ? AND confirmed_at IS NULL AND status IN ('Scheduled','Reminder sent','Unconfirmed')`,
    scope.practiceId, ...b.params, today, addDays(today, rules.appointment_unconfirmed_days),
  )
  const remindersDue = count(
    `SELECT 1 FROM appointments WHERE practice_id = ? AND ${b.sql} AND scheduled_date >= ? AND scheduled_date <= ? AND reminder_sent_at IS NULL AND status IN ('Scheduled','Reminder sent','Unconfirmed')`,
    scope.practiceId, ...b.params, today, addDays(today, rules.reminder_lead_days),
  )

  const kpis: Kpi[] = [
    kpi('appointment_no_show_rate', 'No-show rate', noShowRate, { sample: due, hint: `${noShow} no-shows out of ${due} appointments due in ${period.label}` }, ctx),
    kpi('appointment_attendance_rate', 'Appointment attendance rate', attendanceRate, { sample: due, hint: `${attended} attended out of ${due} appointments due` }, ctx),
    kpi('appointment_cancellation_rate', 'Cancellation rate', cancelRate, { sample: due, hint: `${cancelled + rescheduled} cancelled or rescheduled` }, ctx),
    kpi('appointment_rebooking_rate', 'Rebooking after missed appointment', rebookingRate, { sample: missed, hint: `${rebooked} of ${missed} missed appointments have a later booking`, minSample: 3 }, ctx),
    kpi('followups_overdue', 'Follow-ups overdue', overdueFollowUps, {
      sample: openFollowUps, noTarget: true,
      statusOverride: overdueFollowUps === 0 ? 'good' : overdueFollowUps >= 3 || escalatedFollowUps > 0 ? 'critical' : 'warning',
      hint: `${openFollowUps} open follow-ups in scope`,
    }, ctx),
    kpi('followups_completed', 'Follow-ups completed', completedFollowUps, { sample: completedFollowUps, noTarget: true, statusOverride: 'none', hint: `Completed in ${period.label}` }, ctx),
  ]
  const headline = kpis[0]

  const exceptions: ExceptionItem[] = []
  if (overdueFollowUps > 0) exceptions.push({
    key: 'followups_overdue', count: overdueFollowUps, severity: overdueNoShow > 0 || escalatedFollowUps > 0 ? 'critical' : 'warning', label: 'Overdue follow-ups',
    note: `${overdueFollowUps} follow-ups are past their due date${escalatedFollowUps > 0 ? `; ${escalatedFollowUps} escalated to the Practice Manager` : ''}${overdueNoShow > 0 ? `; ${overdueNoShow} no-show follow-ups are past the ${rules.noshow_escalate_days}-day escalation threshold` : ''}`,
    href: '/follow-ups?view=overdue',
  })
  if (unconfirmedSoon > 0) exceptions.push({
    key: 'unconfirmed', count: unconfirmedSoon, severity: 'warning', label: 'Appointments not confirmed',
    note: `${unconfirmedSoon} appointments in the next ${rules.appointment_unconfirmed_days} days are not confirmed`,
    href: '/appointments?view=unconfirmed',
  })
  if (remindersDue > 0) exceptions.push({
    key: 'reminders', count: remindersDue, severity: 'info', label: 'Reminders to send',
    note: `${remindersDue} appointments in the next ${rules.reminder_lead_days} days have no reminder sent`,
    href: '/appointments?view=reminders',
  })

  const status: HealthStatus = exceptions.some((e) => e.severity === 'critical') ? 'critical'
    : exceptions.some((e) => e.severity === 'warning') || headline.status === 'warning' || headline.status === 'critical' ? 'attention'
      : headline.status === 'none' ? 'insufficient' : 'healthy'
  const statusReason = exceptions[0]?.note ?? (headline.status === 'good' ? `No-show rate is ${fmtPct(noShowRate)} against a ${headline.targetDisplay} target.` : headline.status === 'none' ? `Only ${due} appointments due in ${period.label} — below the minimum sample of ${ctx.minSample}.` : `No-show rate is ${fmtPct(noShowRate)} against a ${headline.targetDisplay} target.`)

  return {
    module: 'appointments' as const, label: 'Follow-up & Appointments', headline, kpis, status, statusLabel: statusLabelOf(status), statusReason,
    exceptions: light ? [] : exceptions,
    breakdown: [
      { label: 'Attended', value: attended, tone: 'good' as const },
      { label: 'No-show', value: noShow, tone: 'critical' as const },
      { label: 'Cancelled', value: cancelled, tone: 'warning' as const },
      { label: 'Rescheduled', value: rescheduled, tone: 'neutral' as const },
      { label: 'Upcoming', value: upcoming, tone: 'neutral' as const },
    ],
    facts: {
      total, attended, no_show: noShow, cancelled, rescheduled, upcoming, due, missed, rebooked,
      open_followups: openFollowUps, overdue_followups: overdueFollowUps, escalated_followups: escalatedFollowUps,
      overdue_noshow: overdueNoShow, completed_followups: completedFollowUps, unconfirmed_soon: unconfirmedSoon, reminders_due: remindersDue,
    },
    insights: [],
  }
}

/* ------------------------------------------------------------------- RECALL */

function recallModule(scope: Scope, period: Period, ctx: Ctx, light: boolean) {
  const b = branchClause('branch_id', scope.branchIds)
  const rules = ctx.rules
  const today = ctx.today
  const rows = all<{ status: string; c: number }>(
    `SELECT status, COUNT(*) AS c FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date BETWEEN ? AND ? GROUP BY status`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const dueCount = rows.reduce((s, r) => s + r.c, 0)
  const completed = countOf(rows, ['Completed'])
  const booked = countOf(rows, ['Booked'])
  const contacted = countOf(rows, ['Contacted'])
  const noResponse = countOf(rows, ['No response'])
  const deferred = countOf(rows, ['Deferred'])
  const declined = countOf(rows, ['Declined'])
  const untouched = countOf(rows, ['Due', 'Overdue'])
  const completionRate = dueCount > 0 ? (completed / dueCount) * 100 : null
  const conversionRate = dueCount > 0 ? ((completed + booked) / dueCount) * 100 : null

  const overdue = count(`SELECT 1 FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date < ? AND status IN ${OVERDUE_RECALL}`, scope.practiceId, ...b.params, today)
  const overdueEscalated = count(`SELECT 1 FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date <= ? AND status IN ${OVERDUE_RECALL}`, scope.practiceId, ...b.params, addDays(today, -rules.recall_overdue_escalate_days))
  const dueSoon = count(`SELECT 1 FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date >= ? AND due_date <= ? AND status = 'Due'`, scope.practiceId, ...b.params, today, addDays(today, 7))
  const dueToday = count(`SELECT 1 FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date <= ? AND status = 'Due'`, scope.practiceId, ...b.params, today)
  const avgAttempts = get<{ a: number | null }>(
    `SELECT AVG(contact_attempts) AS a FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date BETWEEN ? AND ? AND status NOT IN ('Due')`,
    scope.practiceId, ...b.params, period.start, period.end,
  )?.a ?? 0

  const kpis: Kpi[] = [
    kpi('recall_completion_rate', 'Recall completion rate', completionRate, { sample: dueCount, hint: `${completed} of ${dueCount} recalls due in ${period.label} were completed` }, ctx),
    kpi('recall_conversion_rate', 'Recall conversion rate', conversionRate, { sample: dueCount, hint: `${completed + booked} of ${dueCount} due recalls booked or attended` }, ctx),
    kpi('recalls_overdue', 'Overdue recalls', overdue, {
      sample: overdue, noTarget: true, statusOverride: overdue === 0 ? 'good' : overdueEscalated > 0 ? 'critical' : 'warning',
      hint: `${overdueEscalated} past the ${rules.recall_overdue_escalate_days}-day escalation threshold`,
    }, ctx),
    kpi('recalls_untouched', 'Recalls with no contact', untouched, {
      sample: dueCount, noTarget: true, statusOverride: untouched === 0 ? 'good' : 'warning',
      hint: `Due in ${period.label} and never contacted`,
    }, ctx),
    kpi('recalls_due_soon', 'Recalls due in the next 7 days', dueSoon, { sample: dueSoon, noTarget: true, statusOverride: 'none', hint: `${dueToday} due today or earlier` }, ctx),
    kpi('recall_avg_attempts', 'Average contact attempts', Math.round(avgAttempts * 10) / 10, { sample: dueCount, noTarget: true, statusOverride: 'none', hint: 'Across recalls with at least one contact outcome' }, ctx),
  ]
  const headline = kpis[0]

  const exceptions: ExceptionItem[] = []
  if (overdue > 0) exceptions.push({
    key: 'overdue', count: overdue, severity: overdueEscalated > 0 ? 'critical' : 'warning', label: 'Overdue recalls',
    note: `${overdue} recalls are overdue${overdueEscalated > 0 ? `; ${overdueEscalated} are more than ${rules.recall_overdue_escalate_days} days overdue and escalated` : ''}`,
    href: '/recalls?view=overdue',
  })
  if (dueSoon > 0) exceptions.push({
    key: 'due_soon', count: dueSoon, severity: 'info', label: 'Recalls due this week', note: `${dueSoon} recalls fall due in the next 7 days`, href: '/recalls?view=due',
  })

  const status: HealthStatus = exceptions.some((e) => e.severity === 'critical') ? 'critical'
    : exceptions.some((e) => e.severity === 'warning') || headline.status === 'warning' || headline.status === 'critical' ? 'attention'
      : headline.status === 'none' ? 'insufficient' : 'healthy'
  const statusReason = exceptions[0]?.note ?? (headline.status === 'good' ? `Recall completion is ${fmtPct(completionRate)} against a ${headline.targetDisplay} target.` : headline.status === 'none' ? `Only ${dueCount} recalls were due in ${period.label} — below the minimum sample of ${ctx.minSample}.` : `Recall completion is ${fmtPct(completionRate)} against a ${headline.targetDisplay} target.`)

  return {
    module: 'recall' as const, label: 'Recall Performance', headline, kpis, status, statusLabel: statusLabelOf(status), statusReason,
    exceptions: light ? [] : exceptions,
    breakdown: [
      { label: 'Completed', value: completed, tone: 'good' as const },
      { label: 'Booked', value: booked, tone: 'good' as const },
      { label: 'Contacted', value: contacted, tone: 'neutral' as const },
      { label: 'No response', value: noResponse, tone: 'warning' as const },
      { label: 'Deferred', value: deferred, tone: 'warning' as const },
      { label: 'Declined', value: declined, tone: 'neutral' as const },
      { label: 'Not contacted', value: untouched, tone: 'critical' as const },
    ],
    facts: { due_count: dueCount, completed, booked, contacted, no_response: noResponse, deferred, declined, untouched, overdue, overdue_escalated: overdueEscalated, due_soon: dueSoon, due_today: dueToday },
    insights: [],
  }
}

/* --------------------------------------------------------------- EXPERIENCE */

function experienceModule(scope: Scope, period: Period, ctx: Ctx, light: boolean) {
  const b = branchClause('branch_id', scope.branchIds)
  const rules = ctx.rules
  const today = ctx.today
  const fb = all<{ sentiment: string; c: number; r: number | null }>(
    `SELECT sentiment, COUNT(*) AS c, AVG(rating) AS r FROM feedback WHERE practice_id = ? AND ${b.sql} AND received_date BETWEEN ? AND ? GROUP BY sentiment`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const feedbackCount = fb.reduce((s, r) => s + r.c, 0)
  const sumSentiment = (sentiment: string) => fb.filter((r) => r.sentiment === sentiment).reduce((s, r) => s + r.c, 0)
  const positive = sumSentiment('positive')
  const negative = sumSentiment('negative')
  const neutral = sumSentiment('neutral')
  const positiveRate = feedbackCount > 0 ? (positive / feedbackCount) * 100 : null

  const cmp = all<{ status: string; c: number }>(
    `SELECT status, COUNT(*) AS c FROM complaints WHERE practice_id = ? AND ${b.sql} AND received_date BETWEEN ? AND ? GROUP BY status`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const complaintsReceived = cmp.reduce((s, r) => s + r.c, 0)
  const resolvedInCohort = countOf(cmp, ['Resolved', 'Closed'])
  const resolutionRate = complaintsReceived > 0 ? (resolvedInCohort / complaintsReceived) * 100 : null

  const open = count(`SELECT 1 FROM complaints WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_COMPLAINT}`, scope.practiceId, ...b.params)
  const overdueOpen = count(`SELECT 1 FROM complaints WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_COMPLAINT} AND target_date < ?`, scope.practiceId, ...b.params, today)
  const overdueEscalated = count(`SELECT 1 FROM complaints WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_COMPLAINT} AND target_date <= ?`, scope.practiceId, ...b.params, addDays(today, -rules.complaint_escalate_days))
  const escalatedOpen = count(`SELECT 1 FROM complaints WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_COMPLAINT} AND escalated = 1`, scope.practiceId, ...b.params)
  const unassignedOpen = count(`SELECT 1 FROM complaints WHERE practice_id = ? AND ${b.sql} AND status IN ${OPEN_COMPLAINT} AND owner_id IS NULL`, scope.practiceId, ...b.params)

  const avgResolution = get<{ a: number | null }>(
    `SELECT AVG(julianday(resolved_at) - julianday(received_date)) AS a FROM complaints WHERE practice_id = ? AND ${b.sql} AND resolved_at IS NOT NULL AND substr(resolved_at,1,10) BETWEEN ? AND ?`,
    scope.practiceId, ...b.params, period.start, period.end,
  )?.a
  const avgResolutionDays = avgResolution == null ? null : Math.round(avgResolution * 10) / 10

  const recurringRows = all<{ category: string; c: number }>(
    `SELECT category, COUNT(*) AS c FROM complaints WHERE practice_id = ? AND ${b.sql} AND received_date >= ? GROUP BY category HAVING COUNT(*) >= ? ORDER BY c DESC`,
    scope.practiceId, ...b.params, addDays(today, -90), rules.complaint_recurring_count,
  )
  const recurringThemes = recurringRows.length
  const recurringTop = recurringRows[0]?.category ?? null
  const recurringTopCount = recurringRows[0]?.c ?? 0
  const openCorrective = count(
    `SELECT 1 FROM management_actions WHERE practice_id = ? AND kind = 'corrective' AND source IN ('Complaint','IPC finding','Quarterly audit','Safety incident') AND status NOT IN ('Completed','Closed') AND (branch_id IS NULL OR ${b.sql})`,
    scope.practiceId, ...b.params,
  )

  const kpis: Kpi[] = [
    kpi('experience_positive_rate', 'Positive feedback rate', positiveRate, { sample: feedbackCount, hint: `${positive} positive of ${feedbackCount} feedback responses in ${period.label}` }, ctx),
    kpi('experience_negative_feedback', 'Negative feedback responses', negative, { sample: feedbackCount, noTarget: true, statusOverride: negative === 0 ? 'good' : 'none', hint: `${neutral} neutral responses; average rating ${feedbackCount > 0 ? (fb.reduce((s, r) => s + (r.r ?? 0) * r.c, 0) / feedbackCount).toFixed(1) : '—'}` }, ctx),
    kpi('complaint_resolution_rate', 'Complaint resolution rate', resolutionRate, { sample: complaintsReceived, minSample: 3, hint: `${resolvedInCohort} of ${complaintsReceived} complaints received in ${period.label} resolved` }, ctx),
    kpi('complaints_open', 'Open complaints', open, { sample: open, noTarget: true, statusOverride: open === 0 ? 'good' : overdueOpen > 0 || escalatedOpen > 0 ? 'critical' : open >= 3 ? 'warning' : 'warning', hint: `${overdueOpen} past target date` }, ctx),
    kpi('complaint_avg_resolution_days', 'Average resolution time', avgResolutionDays, { sample: complaintsReceived, minSample: 1, unit: 'days', directionOverride: 'lower', targetOverride: rules.complaint_target_days, display: avgResolutionDays == null ? '—' : `${avgResolutionDays} days`, hint: `Target is ${rules.complaint_target_days} days` }, ctx),
    kpi('experience_recurring_themes', 'Recurring complaint themes', recurringThemes, { sample: complaintsReceived, noTarget: true, statusOverride: recurringThemes === 0 ? 'good' : 'warning', hint: recurringThemes === 0 ? 'No category reached the recurring threshold' : `${recurringTop} — ${recurringTopCount} complaints in 90 days` }, ctx),
  ]
  const headline = kpis[0]

  const exceptions: ExceptionItem[] = []
  if (overdueOpen > 0) exceptions.push({
    key: 'complaint_overdue', count: overdueOpen, severity: overdueEscalated > 0 || escalatedOpen > 0 ? 'critical' : 'warning', label: 'Complaints past resolution target',
    note: `${overdueOpen} open complaints are past their ${rules.complaint_target_days}-day target${overdueEscalated > 0 ? `; ${overdueEscalated} past the escalation threshold` : ''}`,
    href: '/experience?view=overdue',
  })
  if (escalatedOpen > 0) exceptions.push({ key: 'complaint_escalated', count: escalatedOpen, severity: 'critical', label: 'Escalated complaints', note: `${escalatedOpen} complaints escalated for management attention`, href: '/experience?view=open' })
  if (unassignedOpen > 0) exceptions.push({ key: 'complaint_unassigned', count: unassignedOpen, severity: 'warning', label: 'Complaints without an owner', note: `${unassignedOpen} complaints have no assigned owner`, href: '/experience?view=unassigned' })
  if (recurringThemes > 0) exceptions.push({ key: 'complaint_recurring', count: recurringTopCount, severity: 'warning', label: 'Recurring complaint theme', note: `${recurringTop} reached ${recurringTopCount} complaints in 90 days (threshold ${rules.complaint_recurring_count})`, href: '/experience' })

  const status: HealthStatus = exceptions.some((e) => e.severity === 'critical') ? 'critical'
    : exceptions.some((e) => e.severity === 'warning') || headline.status === 'warning' || headline.status === 'critical' ? 'attention'
      : headline.status === 'none' ? 'insufficient' : 'healthy'
  const statusReason = exceptions[0]?.note ?? (headline.status === 'good' ? `Positive feedback is ${fmtPct(positiveRate)} against a ${headline.targetDisplay} target.` : headline.status === 'none' ? `Only ${feedbackCount} feedback responses in ${period.label} — below the minimum sample of ${ctx.minSample}.` : `Positive feedback is ${fmtPct(positiveRate)} against a ${headline.targetDisplay} target.`)

  return {
    module: 'experience' as const, label: 'Patient Experience', headline, kpis, status, statusLabel: statusLabelOf(status), statusReason,
    exceptions: light ? [] : exceptions,
    breakdown: [
      { label: 'Positive feedback', value: positive, tone: 'good' as const },
      { label: 'Neutral feedback', value: neutral, tone: 'neutral' as const },
      { label: 'Negative feedback', value: negative, tone: 'warning' as const },
      { label: 'Complaints received', value: complaintsReceived, tone: 'critical' as const },
    ],
    facts: {
      feedback_count: feedbackCount, positive, neutral, negative, complaints_received: complaintsReceived, resolved_in_cohort: resolvedInCohort,
      open_complaints: open, overdue_open: overdueOpen, escalated_open: escalatedOpen, unassigned_open: unassignedOpen,
      recurring_themes: recurringThemes, recurring_top_count: recurringTopCount, avg_resolution_days: avgResolutionDays ?? -1, open_corrective: openCorrective,
    },
    insights: [],
  }
}

/* ------------------------------------------------------------------- SAFETY */

function safetyModule(scope: Scope, period: Period, ctx: Ctx, light: boolean) {
  const b = branchClause('branch_id', scope.branchIds)
  const rules = ctx.rules
  const today = ctx.today
  const inc = all<{ status: string; severity: string; investigation_status: string; c: number }>(
    `SELECT status, severity, investigation_status, COUNT(*) AS c FROM safety_incidents WHERE practice_id = ? AND ${b.sql} AND substr(occurred_at,1,10) BETWEEN ? AND ? GROUP BY status, severity, investigation_status`,
    scope.practiceId, ...b.params, period.start, period.end,
  )
  const reported = inc.reduce((s, r) => s + r.c, 0)
  const requiring = inc.filter((r) => r.severity === 'High' || r.severity === 'Serious').reduce((s, r) => s + r.c, 0)
  const completedInv = inc.filter((r) => (r.severity === 'High' || r.severity === 'Serious') && r.investigation_status === 'Completed').reduce((s, r) => s + r.c, 0)
  const investigationRate = requiring > 0 ? (completedInv / requiring) * 100 : null
  const seriousInPeriod = inc.filter((r) => r.severity === 'Serious').reduce((s, r) => s + r.c, 0)

  const openIncidents = count(`SELECT 1 FROM safety_incidents WHERE practice_id = ? AND ${b.sql} AND status <> 'Closed'`, scope.practiceId, ...b.params)
  const seriousOpen = count(`SELECT 1 FROM safety_incidents WHERE practice_id = ? AND ${b.sql} AND status <> 'Closed' AND severity = 'Serious'`, scope.practiceId, ...b.params)
  const investigationOverdue = count(
    `SELECT 1 FROM safety_incidents WHERE practice_id = ? AND ${b.sql} AND status <> 'Closed' AND severity IN ('High','Serious') AND investigation_status <> 'Completed' AND substr(occurred_at,1,10) <= ?`,
    scope.practiceId, ...b.params, addDays(today, -rules.noshow_escalate_days),
  )
  const unassignedIncidents = count(`SELECT 1 FROM safety_incidents WHERE practice_id = ? AND ${b.sql} AND status <> 'Closed' AND assigned_investigator IS NULL`, scope.practiceId, ...b.params)

  // latest completed IPC audit at or before period end (practice-wide)
  const ipcAudit = get<{ id: string; audit_date: string; period_label: string }>(
    `SELECT id, audit_date, period_label FROM ipc_audits WHERE practice_id = ? AND status = 'Completed' AND audit_date <= ? ORDER BY audit_date DESC, completed_at DESC LIMIT 1`,
    scope.practiceId, period.end,
  )
  let complianceRate: number | null = null
  let assessedItems = 0
  let compliantItems = 0
  if (ipcAudit) {
    const items = all<{ result: string; c: number }>(`SELECT result, COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND result IS NOT NULL GROUP BY result`, ipcAudit.id)
    compliantItems = items.filter((r) => r.result === 'Compliant').reduce((s, r) => s + r.c, 0)
    assessedItems = items.reduce((s, r) => s + r.c, 0)
    complianceRate = assessedItems > 0 ? (compliantItems / assessedItems) * 100 : null
  }

  const openFindings = all<{ id: string; result: string; risk_level: string | null; assessed_at: string | null; audit_date: string; finding: string | null; has_action: number }>(
    `SELECT i.id, i.result, i.risk_level, i.assessed_at, a.audit_date, i.finding,
       (SELECT COUNT(*) FROM management_actions m WHERE m.source = 'IPC finding' AND m.source_ref = i.id) AS has_action
     FROM ipc_audit_items i JOIN ipc_audits a ON a.id = i.ipc_audit_id
     WHERE a.practice_id = ? AND i.result IN ('Non-compliant','Partially compliant')
       AND NOT EXISTS (SELECT 1 FROM management_actions m WHERE m.source = 'IPC finding' AND m.source_ref = i.id AND m.status IN ('Completed','Closed'))`,
    scope.practiceId,
  )
  const openFindingsCount = openFindings.length
  const highRiskOpen = openFindings.filter((f) => f.risk_level === 'High').length
  const highRiskAged = openFindings.filter((f) => f.risk_level === 'High' && (f.assessed_at ?? f.audit_date) <= addDays(today, -rules.high_risk_ipc_days)).length
  const unactionedFindings = openFindings.filter((f) => f.has_action === 0).length

  const overdueCorrective = count(
    `SELECT 1 FROM management_actions WHERE practice_id = ? AND kind = 'corrective' AND due_date < ? AND status IN ${OPEN_ACTION} AND (branch_id IS NULL OR ${b.sql})`,
    scope.practiceId, today, ...b.params,
  )
  const overdueCorrectiveAged = count(
    `SELECT 1 FROM management_actions WHERE practice_id = ? AND kind = 'corrective' AND due_date <= ? AND status IN ${OPEN_ACTION} AND (branch_id IS NULL OR ${b.sql})`,
    scope.practiceId, addDays(today, -rules.corrective_escalate_days), ...b.params,
  )
  const openCorrective = count(
    `SELECT 1 FROM management_actions WHERE practice_id = ? AND kind = 'corrective' AND status NOT IN ('Completed','Closed') AND (branch_id IS NULL OR ${b.sql})`,
    scope.practiceId, ...b.params,
  )

  const kpis: Kpi[] = [
    kpi('ipc_compliance_rate', 'IPC compliance rate', complianceRate, { sample: assessedItems, hint: ipcAudit ? `${compliantItems} of ${assessedItems} checklist items compliant in ${ipcAudit.period_label} IPC audit` : 'No completed IPC audit yet' }, ctx),
    kpi('incident_investigation_rate', 'Incident investigation completion', investigationRate, { sample: requiring, minSample: 1, hint: `${completedInv} of ${requiring} high or serious incidents investigated in ${period.label}` }, ctx),
    kpi('incidents_reported', 'Incidents reported', reported, { sample: reported, noTarget: true, statusOverride: 'none', hint: `${seriousInPeriod} serious in ${period.label}` }, ctx),
    kpi('incidents_open', 'Open incidents', openIncidents, { sample: openIncidents, noTarget: true, statusOverride: openIncidents === 0 ? 'good' : seriousOpen > 0 ? 'critical' : 'warning', hint: `${seriousOpen} serious still open` }, ctx),
    kpi('ipc_open_findings', 'Open IPC findings', openFindingsCount, { sample: openFindingsCount, noTarget: true, statusOverride: openFindingsCount === 0 ? 'good' : highRiskOpen > 0 ? 'critical' : 'warning', hint: `${highRiskOpen} high risk; ${unactionedFindings} without a corrective action` }, ctx),
    kpi('corrective_actions_overdue', 'Corrective actions overdue', overdueCorrective, { sample: overdueCorrective, noTarget: true, statusOverride: overdueCorrective === 0 ? 'good' : overdueCorrectiveAged > 0 ? 'critical' : 'warning', hint: `${openCorrective} corrective actions open` }, ctx),
  ]
  const headline = kpis[0]

  const exceptions: ExceptionItem[] = []
  if (seriousOpen > 0) exceptions.push({ key: 'serious_incident', count: seriousOpen, severity: 'critical', label: 'Serious incident open', note: `${seriousOpen} serious patient safety incident${seriousOpen === 1 ? ' is' : 's are'} not yet closed`, href: '/incidents?view=open' })
  if (highRiskOpen > 0) exceptions.push({ key: 'high_risk_ipc', count: highRiskOpen, severity: highRiskAged > 0 ? 'critical' : 'warning', label: 'High-risk IPC gap', note: `${highRiskOpen} high-risk IPC findings remain open${highRiskAged > 0 ? `, ${highRiskAged} for more than ${rules.high_risk_ipc_days} days` : ''}`, href: '/ipc/findings' })
  if (overdueCorrective > 0) exceptions.push({ key: 'corrective_overdue', count: overdueCorrective, severity: overdueCorrectiveAged > 0 ? 'critical' : 'warning', label: 'Corrective actions overdue', note: `${overdueCorrective} corrective actions are past their due date${overdueCorrectiveAged > 0 ? `; ${overdueCorrectiveAged} past the ${rules.corrective_escalate_days}-day escalation threshold` : ''}`, href: '/actions?kind=corrective&status=overdue' })
  if (investigationOverdue > 0) exceptions.push({ key: 'investigation_overdue', count: investigationOverdue, severity: 'warning', label: 'Investigations overdue', note: `${investigationOverdue} high or serious incidents are awaiting investigation completion`, href: '/incidents?view=open' })
  if (unassignedIncidents > 0) exceptions.push({ key: 'incident_unassigned', count: unassignedIncidents, severity: 'warning', label: 'Incidents without an investigator', note: `${unassignedIncidents} open incidents have no assigned investigator`, href: '/incidents?view=open' })
  if (unactionedFindings > 0) exceptions.push({ key: 'ipc_unactioned', count: unactionedFindings, severity: 'warning', label: 'IPC findings without corrective action', note: `${unactionedFindings} open findings have no corrective action yet`, href: '/ipc/findings' })

  const status: HealthStatus = exceptions.some((e) => e.severity === 'critical') ? 'critical'
    : exceptions.some((e) => e.severity === 'warning') || headline.status === 'warning' || headline.status === 'critical' ? 'attention'
      : headline.status === 'none' ? 'insufficient' : 'healthy'
  const statusReason = exceptions[0]?.note ?? (headline.status === 'good' ? `IPC compliance is ${fmtPct(complianceRate)} against a ${headline.targetDisplay} target.` : headline.status === 'none' ? 'No completed IPC audit with assessed items yet.' : `IPC compliance is ${fmtPct(complianceRate)} against a ${headline.targetDisplay} target.`)

  return {
    module: 'safety' as const, label: 'Patient Safety & IPC', headline, kpis, status, statusLabel: statusLabelOf(status), statusReason,
    exceptions: light ? [] : exceptions,
    breakdown: [
      { label: 'Incidents reported', value: reported, tone: 'neutral' as const },
      { label: 'Open incidents', value: openIncidents, tone: openIncidents > 0 ? 'warning' as const : 'good' as const },
      { label: 'Open IPC findings', value: openFindingsCount, tone: openFindingsCount > 0 ? 'warning' as const : 'good' as const },
      { label: 'Overdue corrective actions', value: overdueCorrective, tone: overdueCorrective > 0 ? 'critical' as const : 'good' as const },
    ],
    facts: {
      reported, serious_in_period: seriousInPeriod, requiring_investigation: requiring, investigation_completed: completedInv,
      open_incidents: openIncidents, serious_open: seriousOpen, investigation_overdue: investigationOverdue, unassigned_incidents: unassignedIncidents,
      compliance_rate: complianceRate ?? -1, assessed_items: assessedItems, compliant_items: compliantItems,
      open_findings: openFindingsCount, high_risk_open: highRiskOpen, high_risk_aged: highRiskAged, unactioned_findings: unactionedFindings,
      overdue_corrective: overdueCorrective, overdue_corrective_aged: overdueCorrectiveAged, open_corrective: openCorrective,
    },
    insights: [],
  }
}

/* ------------------------------------------------------------- ALL MODULES */

function makeCtx(practiceId: string): Ctx {
  const rules = getRules(practiceId)
  return { rules, targets: getTargets(practiceId), today: todayStr(), minSample: rules.min_sample_size }
}

export function computeAllModules(scope: Scope, period: Period, opts?: { trendCount?: number }): Record<ModuleKey, ModuleResult> {
  const ctx = makeCtx(scope.practiceId)
  const trendCount = opts?.trendCount ?? 6
  const periods = recentPeriods(period, trendCount)
  const out = {} as Record<ModuleKey, ModuleResult>
  for (const mod of MODULES) {
    const current = computeModule(scope, period, mod.key, ctx)
    const trend: TrendPoint[] = periods.map((p) => {
      const res = p.start === period.start ? current : computeModule(scope, p, mod.key, ctx, { light: true })
      return {
        short: p.short, label: p.label, value: res.headline.value, display: res.headline.display, status: res.headline.status,
        start: p.start, end: p.end,
      }
    })
    out[mod.key] = { ...current, trend, insights: [] }
  }
  for (const mod of MODULES) {
    out[mod.key].insights = buildModuleInsights(scope, period, out[mod.key], mod.key, ctx)
  }
  return out
}

/* ---------------------------------------------------------------- INSIGHTS */

function closedActionFor(practiceId: string, module: ModuleKey, branchIds: string[]) {
  const b = branchClause('branch_id', branchIds)
  return get<{ id: string; title: string; closed_at: string | null }>(
    `SELECT id, title, closed_at FROM management_actions WHERE practice_id = ? AND module = ? AND status IN ('Closed','Completed')
      AND (branch_id IS NULL OR ${b.sql}) ORDER BY COALESCE(closed_at, completed_at) DESC LIMIT 1`,
    practiceId, module, ...b.params,
  )
}

function buildModuleInsights(scope: Scope, period: Period, result: ModuleResult, module: ModuleKey, ctx: Ctx): Insight[] {
  const insights: Insight[] = []
  const target = ctx.targets[result.headline.key]
  const persistent = ctx.rules.persistent_periods
  const trend = result.trend

  if (target && trend.length >= persistent) {
    const window = trend.slice(-persistent)
    const below = window.every((p) => p.value != null && (p.status === 'warning' || p.status === 'critical'))
    const healthyStreak = window.every((p) => p.value != null && p.status === 'good')
    const earlierBelow = trend.slice(0, Math.max(1, trend.length - persistent)).some((p) => p.status === 'critical' || p.status === 'warning')
    const first = trend[0]
    const fmtSeries = window.map((p) => p.display).join(' → ')

    if (below && result.headline.status !== 'none') {
      insights.push({
        severity: module === 'safety' || result.status === 'critical' ? 'warning' : 'warning',
        module,
        title: `${result.headline.label} below target for ${persistent} consecutive periods`,
        body: `${result.headline.label} has been below the ${result.headline.targetDisplay} target in ${window.map((p) => p.label).join(', ')}. This is a persistent performance issue that calls for a structured improvement action.`,
        evidence: `Trend: ${fmtSeries} (target ${result.headline.targetDisplay}). Current value ${result.headline.display}.`,
        kpiKey: result.headline.key,
        href: `/intelligence/${module}#performance`,
        suggestedAction: {
          title: `Improvement plan: ${result.headline.label.toLowerCase()} below target for ${persistent} periods`,
          description: `${result.headline.label} has remained below target (${fmtSeries}; target ${result.headline.targetDisplay}). Agree a measurable improvement action with the responsible lead and review progress each period.`,
          module, source: 'Persistent performance issue', priority: result.status === 'critical' ? 'High' : 'Medium',
        },
      })
    } else if (healthyStreak && earlierBelow && first.value != null && result.headline.value != null) {
      const action = closedActionFor(scope.practiceId, module, scope.branchIds)
      insights.push({
        severity: 'info',
        module,
        title: `${result.headline.label} is now within target`,
        body: `${result.headline.label} moved from ${first.display} in ${first.label} to ${result.headline.display} in ${period.label} and has stayed at or above the ${result.headline.targetDisplay} target for ${persistent} consecutive periods.`,
        evidence: `Trend: ${trend.map((p) => p.display).join(' → ')}.${action ? ` Related management action: “${action.title}” closed ${action.closed_at ? fmtDate(action.closed_at) : ''}. This is an association, not proof of cause.` : ''}`,
        kpiKey: result.headline.key,
        href: `/intelligence/${module}#performance`,
      })
    }
  }

  if (target && result.headline.status !== 'good' && result.headline.status !== 'none' && !insights.some((i) => i.kpiKey === result.headline.key)) {
    insights.push({
      severity: result.headline.status === 'critical' ? 'warning' : 'warning',
      module,
      title: `${result.headline.label} is below target this period`,
      body: `${result.headline.label} is ${result.headline.display} for ${period.label} against a ${result.headline.targetDisplay} target.`,
      evidence: result.headline.hint,
      kpiKey: result.headline.key,
      href: `/intelligence/${module}#performance`,
    })
  }

  const f = result.facts
  if (module === 'treatment') {
    if (f.pending_count > 0) insights.push({
      severity: f.overdue_pending > 0 ? 'warning' : 'info',
      module,
      title: `Treatment plans worth ${fmtValueCompact(f.pending_value)} are waiting for a decision`,
      body: `${f.pending_count} pending treatment plans across ${f.pending_patients} patients have no recorded acceptance, decline or deferral.${f.overdue_pending > 0 ? ` ${f.overdue_pending} plans worth ${fmtValueCompact(f.overdue_pending_value)} are past the ${ctx.rules.pending_plan_overdue_days}-day decision window.` : ''}`,
      evidence: `Pending value ${fmtValue(f.pending_value)} · ${f.overdue_pending} past decision window`,
      href: '/intelligence/treatment#records',
    })
    if (f.overdue_unscheduled > 0) insights.push({
      severity: f.escalate_unscheduled > 0 ? 'critical' : 'warning',
      module,
      title: `${f.overdue_unscheduled} accepted treatment plans are still not scheduled`,
      body: `${f.overdue_unscheduled} accepted plans worth ${fmtValueCompact(f.unscheduled_value)} have no appointment after ${ctx.rules.accepted_unscheduled_days} days${f.escalate_unscheduled > 0 ? `, and ${f.escalate_unscheduled} have passed the ${ctx.rules.accepted_unscheduled_escalate_days}-day escalation threshold` : ''}.`,
      evidence: `Accepted awaiting scheduling: ${f.unscheduled_count} plans · overdue ${f.overdue_unscheduled}`,
      href: '/intelligence/treatment#exceptions',
    })
    if (f.stalled > 0) insights.push({
      severity: 'warning', module,
      title: `${f.stalled} treatments have stalled`,
      body: `${f.stalled} scheduled or started treatments have had no status change for ${ctx.rules.stalled_treatment_days}+ days.`,
      evidence: 'Assigned clinicians have been notified through their task list.',
      href: '/intelligence/treatment#records',
    })
    if (f.deferred > 0) insights.push({
      severity: 'info', module,
      title: `${f.deferred} patients deferred treatment in ${period.label}`,
      body: `${f.deferred} treatment plans were deferred this period. Each needs a recorded re-engagement follow-up so deferred value is not lost.`,
      evidence: `Deferred plans: ${f.deferred}`, href: '/intelligence/treatment#records',
    })
  }

  if (module === 'appointments') {
    if (f.overdue_followups > 0) insights.push({
      severity: f.escalated_followups > 0 || f.overdue_noshow > 0 ? 'critical' : 'warning',
      module,
      title: `${f.overdue_followups} patient follow-ups are overdue`,
      body: `${f.overdue_followups} follow-up tasks are past their due date${f.escalated_followups > 0 ? ` and ${f.escalated_followups} have escalated to the Practice Manager` : ''}. ${f.open_followups} follow-ups are open in total.`,
      evidence: f.overdue_noshow > 0 ? `${f.overdue_noshow} no-show follow-ups are past the ${ctx.rules.noshow_escalate_days}-day escalation threshold.` : 'Overdue follow-ups are visible to responsible coordinators and the Practice Manager.',
      href: '/intelligence/appointments#exceptions',
    })
    if (f.unconfirmed_soon > 0) insights.push({
      severity: 'warning', module,
      title: `${f.unconfirmed_soon} appointments in the next ${ctx.rules.appointment_unconfirmed_days} days are unconfirmed`,
      body: `${f.unconfirmed_soon} upcoming appointments have not been confirmed by the patient yet.`,
      evidence: `${f.reminders_due} upcoming appointments also have no reminder sent.`,
      href: '/appointments?view=unconfirmed',
    })
  }

  if (module === 'recall') {
    if (f.overdue > 0) insights.push({
      severity: f.overdue_escalated > 0 ? 'critical' : 'warning',
      module,
      title: `${f.overdue} recalls are overdue`,
      body: `${f.overdue} recall records are past their due date${f.overdue_escalated > 0 ? `, of which ${f.overdue_escalated} are more than ${ctx.rules.recall_overdue_escalate_days} days overdue` : ''}. Recall work is assigned to Front Office.`,
      evidence: `Recall completion for ${period.label}: ${fmtPct(result.headline.value)} against target ${result.headline.targetDisplay}.`,
      href: '/intelligence/recall#exceptions',
    })
    if (f.untouched > 0) insights.push({
      severity: 'info', module,
      title: `${f.untouched} recalls fell due with no contact attempt`,
      body: `${f.untouched} recalls due in ${period.label} have no recorded contact attempt.`,
      evidence: `Average contact attempts: ${result.kpis.find((k) => k.key === 'recall_avg_attempts')?.display ?? '—'}.`,
      href: '/recalls?view=due',
    })
  }

  if (module === 'experience') {
    if (f.escalated_open > 0 || f.overdue_open > 0) insights.push({
      severity: f.escalated_open > 0 ? 'critical' : 'warning',
      module,
      title: `${f.overdue_open} complaints are past their resolution target`,
      body: `${f.overdue_open} open complaints have passed the ${ctx.rules.complaint_target_days}-day resolution target${f.escalated_open > 0 ? `; ${f.escalated_open} are escalated` : ''}. ${f.open_complaints} complaints remain open in total.`,
      evidence: f.unassigned_open > 0 ? `${f.unassigned_open} complaints have no assigned owner.` : 'Complaints are owned by the Practice Manager.',
      href: '/experience?view=overdue',
    })
    if (f.recurring_themes > 0) insights.push({
      severity: 'warning', module,
      title: 'A complaint theme is recurring',
      body: `${f.recurring_top_count} complaints in the same category were recorded in the last 90 days, reaching the recurring threshold of ${ctx.rules.complaint_recurring_count}. Recurring themes indicate a system issue rather than isolated events.`,
      evidence: `Recurring categories: ${f.recurring_themes} · complaints opened: ${f.open_complaints}`,
      href: '/experience',
      suggestedAction: {
        title: 'Investigate recurring complaint theme', description: 'A complaint category reached the recurring threshold in the last 90 days. Review the underlying process and agree a corrective action.', module: 'experience', source: 'Complaint', priority: 'High',
      },
    })
    if (f.negative > 0 && f.feedback_count >= ctx.minSample) insights.push({
      severity: 'info', module,
      title: `${f.negative} negative feedback responses in ${period.label}`,
      body: `${f.negative} of ${f.feedback_count} feedback responses were negative; ${f.positive} were positive.`,
      evidence: `Complaints received this period: ${f.complaints_received}.`,
      href: '/experience',
    })
  }

  if (module === 'safety') {
    if (f.serious_open > 0) insights.push({
      severity: 'critical', module,
      title: `${f.serious_open} serious patient safety incident${f.serious_open === 1 ? '' : 's'} still open`,
      body: 'Serious incidents carry the highest weight in practice health. The investigation must be completed, logged and closed before the incident is resolved.',
      evidence: `${f.investigation_overdue} high or serious incidents are awaiting investigation completion.`,
      href: '/incidents?view=open', kpiKey: 'incidents_open',
    })
    if (f.high_risk_open > 0) insights.push({
      severity: f.high_risk_aged > 0 ? 'critical' : 'warning',
      module,
      title: `${f.high_risk_open} high-risk IPC gap${f.high_risk_open === 1 ? '' : 's'} open`,
      body: `High-risk IPC findings remain open${f.high_risk_aged > 0 ? `, and ${f.high_risk_aged} have been open for more than ${ctx.rules.high_risk_ipc_days} days` : ''}.`,
      evidence: `${f.open_findings} IPC findings are open in total; ${f.unactioned_findings} have no corrective action.`,
      href: '/ipc/findings', kpiKey: 'ipc_open_findings',
    })
    if (f.overdue_corrective > 0) insights.push({
      severity: f.overdue_corrective_aged > 0 ? 'critical' : 'warning',
      module,
      title: `${f.overdue_corrective} corrective action${f.overdue_corrective === 1 ? '' : 's'} overdue`,
      body: `${f.overdue_corrective} corrective actions are past their due date${f.overdue_corrective_aged > 0 ? `; ${f.overdue_corrective_aged} passed the ${ctx.rules.corrective_escalate_days}-day escalation threshold` : ''}.`,
      evidence: `${f.open_corrective} corrective actions are open.`,
      href: '/actions?kind=corrective&status=overdue', kpiKey: 'corrective_actions_overdue',
    })
    if (f.investigation_overdue > 0) insights.push({
      severity: 'warning', module,
      title: `${f.investigation_overdue} incident investigations are overdue`,
      body: `${f.investigation_overdue} high or serious incidents have not completed investigation.`,
      evidence: `${f.open_incidents} incidents are open; ${f.unassigned_incidents} have no investigator.`,
      href: '/incidents?view=open',
    })
  }

  return insights
}

/* ------------------------------------------------------------ PRACTICE HEALTH */

export type PracticeHealth = {
  status: HealthStatus
  label: string
  reason: string
  drivers: { text: string; severity: 'info' | 'warning' | 'critical'; href?: string }[]
  score: number
}

export function computePracticeHealth(modules: Record<ModuleKey, Pick<ModuleResult, 'headline' | 'exceptions' | 'insights'>>): PracticeHealth {
  let score = 0
  let safetyCritical = false
  const drivers: PracticeHealth['drivers'] = []
  for (const mod of MODULES) {
    const m = modules[mod.key]
    for (const ex of m.exceptions) {
      if (ex.severity === 'critical') {
        score += 8
        if (mod.key === 'safety') safetyCritical = true
        drivers.push({ text: ex.note, severity: 'critical', href: ex.href })
      } else if (ex.severity === 'warning') {
        score += 2.5
        drivers.push({ text: ex.note, severity: 'warning', href: ex.href })
      }
    }
    if (m.headline.status === 'critical' && !m.exceptions.some((e) => e.severity === 'critical')) {
      score += 4
      drivers.push({ text: `${m.headline.label} is ${m.headline.display} against a ${m.headline.targetDisplay} target.`, severity: 'critical', href: `/intelligence/${mod.key}` })
    } else if (m.headline.status === 'warning' && !m.exceptions.some((e) => e.severity !== 'info')) {
      score += 1.5
      drivers.push({ text: `${m.headline.label} is ${m.headline.display} against a ${m.headline.targetDisplay} target.`, severity: 'warning', href: `/intelligence/${mod.key}` })
    }
    for (const ins of m.insights) {
      if (ins.severity === 'critical') { score += 4; drivers.push({ text: ins.title, severity: 'critical', href: ins.href }) }
      else if (ins.severity === 'warning' && ins.title.includes('consecutive periods')) { score += 2; drivers.push({ text: ins.title, severity: 'warning', href: ins.href }) }
    }
  }
  drivers.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'critical' ? -1 : 1))
  const status: HealthStatus = safetyCritical || score >= 9 ? 'critical' : score >= 2.5 ? 'attention' : 'healthy'
  const topDrivers = drivers.slice(0, 2).map((d) => d.text.replace(/\.$/, ''))
  const reason = topDrivers.length > 0
    ? `${topDrivers.join('. ')}.`
    : 'All five intelligence cards are within target for the selected period.'
  return { status, label: status === 'healthy' ? 'Practice Healthy' : status === 'attention' ? 'Practice Needs Attention' : 'Action Required', reason, drivers: drivers.slice(0, 6), score: Math.round(score * 10) / 10 }
}

export function getModuleCtx(practiceId: string) {
  return makeCtx(practiceId)
}

export type { Ctx as IntelligenceCtx }
