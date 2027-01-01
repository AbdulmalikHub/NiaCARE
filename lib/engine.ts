import { all, get, run } from './db'
import { newId } from './ids'
import { addDays, diffDays, fmtDate, fmtDateTime, nowISO, quarterLabel, todayStr } from './dates'
import { getRules } from './rules'
import { ensureQuarterRecords } from './audits'
import { computeAllModules, fmtValueCompact } from './intelligence'
import { buildPeriod } from './period'
import { MODULES } from './constants'

type NotifyInput = {
  practiceId: string
  branchId?: string | null
  userId: string
  role?: string | null
  level: 'INFORMATION' | 'ATTENTION' | 'WARNING' | 'CRITICAL'
  module: string
  title: string
  message: string
  triggerKey: string
  sourceRef: string
  dueDate?: string | null
}

let createdCount = 0

function notify(input: NotifyInput) {
  const result = run(
    `INSERT OR IGNORE INTO notifications (id, practice_id, branch_id, user_id, recipient_role, level, module, title, message, trigger_key, source_ref, due_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('ntf'), input.practiceId, input.branchId ?? null, input.userId, input.role ?? null, input.level, input.module, input.title, input.message,
    input.triggerKey, input.sourceRef, input.dueDate ?? null, nowISO(),
  )
  createdCount += result.changes
}

function usersByRole(practiceId: string, role: string, branchId?: string | null) {
  if (branchId) {
    return all<{ id: string; role: string }>(
      `SELECT u.id, u.role FROM users u WHERE u.practice_id = ? AND u.role = ? AND u.is_active = 1
       AND (NOT EXISTS (SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id) OR EXISTS (SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id AND ub.branch_id = ?))`,
      practiceId, role, branchId,
    )
  }
  return all<{ id: string; role: string }>('SELECT id, role FROM users WHERE practice_id = ? AND role = ? AND is_active = 1', practiceId, role)
}

function notifyRole(practiceId: string, role: string, branchId: string | null | undefined, data: Omit<NotifyInput, 'practiceId' | 'userId' | 'role'>) {
  for (const u of usersByRole(practiceId, role, branchId)) notify({ ...data, practiceId, userId: u.id, role, branchId: branchId ?? null })
}

function notifyUser(practiceId: string, userId: string | null | undefined, data: Omit<NotifyInput, 'practiceId' | 'userId' | 'role'>) {
  if (!userId) return
  const user = get<{ id: string; role: string }>('SELECT id, role FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', userId, practiceId)
  if (user) notify({ ...data, practiceId, userId: user.id, role: user.role })
}

function resolveKey(practiceId: string, triggerKey: string, whereSql: string, params: (string | number | null)[]) {
  run(`UPDATE notifications SET status = 'resolved', resolved_at = ? WHERE practice_id = ? AND trigger_key = ? AND status <> 'resolved' AND ${whereSql}`,
    nowISO(), practiceId, triggerKey, ...params)
}

export function runEngine(practiceId: string, now: Date = new Date(), opts?: { force?: boolean }): number {
  const state = get<{ last_run_at: string }>('SELECT last_run_at FROM engine_state WHERE practice_id = ?', practiceId)
  if (!opts?.force && state && Date.now() - new Date(state.last_run_at).getTime() < 12_000) return 0
  createdCount = 0
  const rules = getRules(practiceId)
  const today = todayStr()
  const nowStr = now.toISOString()

  /* 1 — Accepted treatment awaiting scheduling */
  const accepted = all<{ id: string; branch_id: string; patient_ref: string; category: string; value: number; accepted_at: string; assigned_clinician_id: string | null; status: string; accepted_date: string }>(
    `SELECT id, branch_id, patient_ref, category, value, accepted_at, assigned_clinician_id, status, substr(accepted_at,1,10) AS accepted_date
     FROM treatment_plans WHERE practice_id = ? AND status IN ('Accepted','Partially accepted') AND accepted_at IS NOT NULL`, practiceId,
  )
  for (const plan of accepted) {
    const days = diffDays(plan.accepted_date, today)
    if (days < rules.accepted_unscheduled_days) {
      resolveKey(practiceId, 'accepted_unscheduled', 'source_ref = ?', [plan.id])
      resolveKey(practiceId, 'accepted_unscheduled:escalate', 'source_ref = ?', [plan.id])
      continue
    }
    const coordinators = usersByRole(practiceId, 'coordinator', plan.branch_id)
    fewFollowUps: {
      const open = get<{ id: string }>(`SELECT id FROM follow_ups WHERE practice_id = ? AND treatment_plan_id = ? AND type = 'Treatment follow-up' AND status IN ('Open','In progress','Escalated')`, practiceId, plan.id)
      if (open) break fewFollowUps
      if (coordinators.length === 0) break fewFollowUps
      run(
        `INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, treatment_plan_id, type, reason, source, required_action, assigned_to, due_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Treatment follow-up', ?, 'Accepted treatment', 'Book the patient for accepted treatment', ?, ?, 'Open', ?, ?)`,
        newId('fu'), practiceId, plan.branch_id, plan.patient_ref, plan.id, `Accepted ${plan.category} treatment awaiting scheduling`, coordinators[0].id, today, nowStr, nowStr,
      )
    }
    notifyRole(practiceId, 'coordinator', plan.branch_id, {
      level: 'ATTENTION', module: 'treatment', triggerKey: 'accepted_unscheduled', sourceRef: plan.id, branchId: plan.branch_id, dueDate: today,
      title: `Accepted treatment awaiting scheduling — ${plan.patient_ref}`,
      message: `${plan.category} worth ${fmtValueCompact(plan.value)} was accepted ${fmtDate(plan.accepted_at)} and has no appointment after ${days} days.`,
    })
    if (days >= rules.accepted_unscheduled_escalate_days) {
      notifyRole(practiceId, 'manager', null, {
        level: 'WARNING', module: 'treatment', triggerKey: 'accepted_unscheduled:escalate', sourceRef: plan.id, branchId: plan.branch_id, dueDate: today,
        title: `Escalated: accepted treatment not scheduled — ${plan.patient_ref}`,
        message: `${plan.category} worth ${fmtValueCompact(plan.value)} has been accepted for ${days} days without an appointment (threshold ${rules.accepted_unscheduled_escalate_days} days).`,
      })
    }
  }

  /* 2 — Pending treatment plans past the decision window */
  const pending = all<{ id: string; branch_id: string; patient_ref: string; category: string; value: number; plan_date: string }>(
    `SELECT id, branch_id, patient_ref, category, value, plan_date FROM treatment_plans WHERE practice_id = ? AND status = 'Presented' AND plan_date <= ?`,
    practiceId, addDays(today, -rules.pending_plan_overdue_days),
  )
  for (const plan of pending) {
    const coordinators = usersByRole(practiceId, 'coordinator', plan.branch_id)
    const open = get<{ id: string }>(`SELECT id FROM follow_ups WHERE practice_id = ? AND treatment_plan_id = ? AND type = 'Treatment follow-up' AND status IN ('Open','In progress','Escalated')`, practiceId, plan.id)
    if (!open && coordinators.length > 0) {
      run(
        `INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, treatment_plan_id, type, reason, source, required_action, assigned_to, due_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Treatment follow-up', ?, 'Pending plan', 'Contact patient for a decision on the treatment plan', ?, ?, 'Open', ?, ?)`,
        newId('fu'), practiceId, plan.branch_id, plan.patient_ref, plan.id, `Treatment plan awaiting decision since ${fmtDate(plan.plan_date)}`, coordinators[0].id, today, nowStr, nowStr,
      )
    }
    notifyRole(practiceId, 'coordinator', plan.branch_id, {
      level: 'ATTENTION', module: 'treatment', triggerKey: 'pending_plan_overdue', sourceRef: plan.id, branchId: plan.branch_id, dueDate: today,
      title: `Treatment plan awaiting decision — ${plan.patient_ref}`,
      message: `${plan.category} worth ${fmtValueCompact(plan.value)} presented ${fmtDate(plan.plan_date)} has no recorded decision after ${diffDays(plan.plan_date, today)} days.`,
    })
  }

  /* 3 — Stalled treatment */
  const stalled = all<{ id: string; branch_id: string; patient_ref: string; category: string; assigned_clinician_id: string | null; last_status_change_at: string }>(
    `SELECT id, branch_id, patient_ref, category, assigned_clinician_id, last_status_change_at FROM treatment_plans
     WHERE practice_id = ? AND status IN ('Scheduled','Started') AND substr(last_status_change_at,1,10) <= ?`,
    practiceId, addDays(today, -rules.stalled_treatment_days),
  )
  for (const plan of stalled) {
    const data = {
      level: 'WARNING' as const, module: 'treatment', triggerKey: 'stalled_treatment', sourceRef: plan.id, branchId: plan.branch_id,
      title: `Stalled treatment — ${plan.patient_ref}`, message: `${plan.category} has not progressed since ${fmtDate(plan.last_status_change_at)} (${rules.stalled_treatment_days}+ days without a status change).`,
    }
    notifyRole(practiceId, 'manager', null, data)
    notifyUser(practiceId, plan.assigned_clinician_id, data)
  }

  /* 4 — Missed appointments without a follow-up task */
  const missed = all<{ id: string; branch_id: string; patient_ref: string; scheduled_date: string }>(
    `SELECT a.id, a.branch_id, a.patient_ref, a.scheduled_date FROM appointments a WHERE a.practice_id = ? AND a.status = 'No-show'
     AND NOT EXISTS (SELECT 1 FROM follow_ups f WHERE f.appointment_id = a.id)`, practiceId,
  )
  for (const appt of missed) {
    const coordinators = usersByRole(practiceId, 'coordinator', appt.branch_id)
    const dueDate = addDays(appt.scheduled_date, rules.noshow_followup_due_days)
    run(
      `INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, appointment_id, type, reason, source, required_action, assigned_to, due_date, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'No-show follow-up', ?, 'No-show appointment', 'Contact the patient, understand the missed appointment and rebook', ?, ?, 'Open', ?, ?)`,
      newId('fu'), practiceId, appt.branch_id, appt.patient_ref, appt.id, `Missed appointment on ${fmtDate(appt.scheduled_date)}`, coordinators[0]?.id ?? null, dueDate, nowStr, nowStr,
    )
    notifyRole(practiceId, 'coordinator', appt.branch_id, {
      level: 'ATTENTION', module: 'appointments', triggerKey: 'noshow_followup_created', sourceRef: appt.id, branchId: appt.branch_id, dueDate,
      title: `Missed appointment — follow-up created for ${appt.patient_ref}`,
      message: `${appt.patient_ref} did not attend the appointment on ${fmtDate(appt.scheduled_date)}. A follow-up is due ${fmtDate(dueDate)}.`,
    })
  }

  /* 5 — Overdue follow-ups and escalation */
  const followUps = all<{ id: string; branch_id: string; patient_ref: string; type: string; due_date: string; assigned_to: string | null; status: string }>(
    `SELECT id, branch_id, patient_ref, type, due_date, assigned_to, status FROM follow_ups WHERE practice_id = ? AND status IN ('Open','In progress') AND due_date < ?`, practiceId, today,
  )
  for (const fu of followUps) {
    const overdueDays = diffDays(fu.due_date, today)
    const threshold = fu.type === 'No-show follow-up' ? rules.noshow_escalate_days : rules.followup_escalate_days
    notifyUser(practiceId, fu.assigned_to, {
      level: 'WARNING', module: 'appointments', triggerKey: 'followup_overdue', sourceRef: fu.id, branchId: fu.branch_id, dueDate: fu.due_date,
      title: `Follow-up overdue — ${fu.patient_ref}`, message: `${fu.type} was due ${fmtDate(fu.due_date)} (${overdueDays} day${overdueDays === 1 ? '' : 's'} overdue).`,
    })
    if (overdueDays > threshold) {
      run(`UPDATE follow_ups SET status = 'Escalated', escalation_level = escalation_level + 1, escalated_at = COALESCE(escalated_at, ?), updated_at = ? WHERE id = ?`, nowStr, nowStr, fu.id)
      notifyRole(practiceId, 'manager', null, {
        level: 'WARNING', module: 'appointments', triggerKey: 'followup_escalated', sourceRef: fu.id, branchId: fu.branch_id, dueDate: fu.due_date,
        title: `Follow-up escalated — ${fu.patient_ref}`,
        message: `${fu.type} is ${overdueDays} days overdue (due ${fmtDate(fu.due_date)}) and has been escalated for management attention.`,
      })
    }
  }
  resolveKey(practiceId, 'followup_overdue', `source_ref IN (SELECT id FROM follow_ups WHERE practice_id = ? AND status NOT IN ('Open','In progress'))`, [practiceId])
  resolveKey(practiceId, 'followup_escalated', `source_ref IN (SELECT id FROM follow_ups WHERE practice_id = ? AND status NOT IN ('Open','In progress','Escalated'))`, [practiceId])

  /* 6 — Upcoming appointments not confirmed */
  const unconfirmed = all<{ id: string; branch_id: string; patient_ref: string; scheduled_date: string; scheduled_time: string }>(
    `SELECT id, branch_id, patient_ref, scheduled_date, scheduled_time FROM appointments WHERE practice_id = ? AND scheduled_date >= ? AND scheduled_date <= ?
     AND confirmed_at IS NULL AND status IN ('Scheduled','Reminder sent','Unconfirmed')`, practiceId, today, addDays(today, rules.appointment_unconfirmed_days),
  )
  for (const appt of unconfirmed) {
    notifyRole(practiceId, 'front_office', appt.branch_id, {
      level: 'ATTENTION', module: 'appointments', triggerKey: 'appointment_unconfirmed', sourceRef: appt.id, branchId: appt.branch_id, dueDate: appt.scheduled_date,
      title: `Appointment not confirmed — ${appt.patient_ref}`,
      message: `Appointment on ${fmtDate(appt.scheduled_date)} at ${appt.scheduled_time} is still unconfirmed (${diffDays(today, appt.scheduled_date)} days away).`,
    })
  }
  resolveKey(practiceId, 'appointment_unconfirmed', `source_ref IN (SELECT id FROM appointments WHERE practice_id = ? AND (confirmed_at IS NOT NULL OR status NOT IN ('Scheduled','Reminder sent','Unconfirmed') OR scheduled_date > ?))`, [practiceId, addDays(today, rules.appointment_unconfirmed_days)])

  /* 7 — Recall overdue, contact tasks and escalation */
  const overdueRecalls = all<{ id: string; branch_id: string; patient_ref: string; recall_type: string; due_date: string; status: string; contact_attempts: number }>(
    `SELECT id, branch_id, patient_ref, recall_type, due_date, status, contact_attempts FROM recalls WHERE practice_id = ? AND due_date < ? AND status IN ('Due','Contacted','Overdue')`, practiceId, today,
  )
  for (const recall of overdueRecalls) {
    if (recall.status === 'Due') run(`UPDATE recalls SET status = 'Overdue', updated_at = ? WHERE id = ?`, nowStr, recall.id)
    const open = get<{ id: string }>(`SELECT id FROM follow_ups WHERE practice_id = ? AND recall_id = ? AND status IN ('Open','In progress','Escalated')`, practiceId, recall.id)
    if (!open) {
      const staff = usersByRole(practiceId, 'front_office', recall.branch_id)
      run(
        `INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, recall_id, type, reason, source, required_action, assigned_to, due_date, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Recall follow-up', ?, 'Recall overdue', 'Contact the patient and book the overdue recall', ?, ?, 'Open', ?, ?)`,
        newId('fu'), practiceId, recall.branch_id, recall.patient_ref, recall.id, `${recall.recall_type} recall was due ${fmtDate(recall.due_date)}`, staff[0]?.id ?? null, today, nowStr, nowStr,
      )
    }
    const overdueDays = diffDays(recall.due_date, today)
    notifyRole(practiceId, 'front_office', recall.branch_id, {
      level: 'WARNING', module: 'recall', triggerKey: 'recall_overdue', sourceRef: recall.id, branchId: recall.branch_id, dueDate: recall.due_date,
      title: `Recall overdue — ${recall.patient_ref}`, message: `${recall.recall_type} recall was due ${fmtDate(recall.due_date)} (${overdueDays} days overdue).`,
    })
    if (overdueDays > rules.recall_overdue_escalate_days) {
      notifyRole(practiceId, 'manager', null, {
        level: 'WARNING', module: 'recall', triggerKey: 'recall_escalated', sourceRef: recall.id, branchId: recall.branch_id, dueDate: recall.due_date,
        title: `Recall escalated — ${recall.patient_ref}`, message: `${recall.recall_type} recall is ${overdueDays} days overdue (threshold ${rules.recall_overdue_escalate_days} days).`,
      })
    }
  }
  resolveKey(practiceId, 'recall_overdue', `source_ref IN (SELECT id FROM recalls WHERE practice_id = ? AND status NOT IN ('Due','Contacted','Overdue'))`, [practiceId])
  resolveKey(practiceId, 'recall_escalated', `source_ref IN (SELECT id FROM recalls WHERE practice_id = ? AND status NOT IN ('Due','Contacted','Overdue'))`, [practiceId])

  /* 8 — Complaints: overdue, unassigned, recurring */
  const complaints = all<{ id: string; branch_id: string; patient_ref: string; category: string; target_date: string; status: string; owner_id: string | null; escalated: number; received_date: string }>(
    `SELECT id, branch_id, patient_ref, category, target_date, status, owner_id, escalated, received_date FROM complaints WHERE practice_id = ? AND status IN ('New','Under review','Assigned','Investigation','Awaiting resolution')`, practiceId,
  )
  for (const complaint of complaints) {
    if (complaint.owner_id === null) {
      notifyRole(practiceId, 'manager', null, {
        level: 'ATTENTION', module: 'experience', triggerKey: 'complaint_unassigned', sourceRef: complaint.id, branchId: complaint.branch_id,
        title: `Complaint awaiting assignment — ${complaint.patient_ref}`, message: `${complaint.category} complaint received ${fmtDate(complaint.received_date)} has no assigned owner.`,
      })
    }
    if (complaint.target_date && complaint.target_date < today) {
      const lateDays = diffDays(complaint.target_date, today)
      notifyRole(practiceId, 'manager', null, {
        level: 'WARNING', module: 'experience', triggerKey: 'complaint_overdue', sourceRef: complaint.id, branchId: complaint.branch_id, dueDate: complaint.target_date,
        title: `Complaint past resolution target — ${complaint.patient_ref}`,
        message: `${complaint.category} complaint received ${fmtDate(complaint.received_date)} passed its target date by ${lateDays} day${lateDays === 1 ? '' : 's'}.`,
      })
      if (lateDays > rules.complaint_escalate_days) {
        if (!complaint.escalated) run('UPDATE complaints SET escalated = 1, escalated_at = ?, updated_at = ? WHERE id = ?', nowStr, nowStr, complaint.id)
        const data = {
          level: 'WARNING' as const, module: 'experience' as const, triggerKey: 'complaint_escalated', sourceRef: complaint.id, branchId: complaint.branch_id, dueDate: complaint.target_date,
          title: `Complaint escalated — ${complaint.patient_ref}`, message: `${complaint.category} complaint is ${lateDays} days past the ${rules.complaint_target_days}-day resolution target.`,
        }
        notifyRole(practiceId, 'manager', null, data)
        notifyRole(practiceId, 'owner', null, data)
      }
    }
  }
  resolveKey(practiceId, 'complaint_unassigned', `source_ref IN (SELECT id FROM complaints WHERE practice_id = ? AND (owner_id IS NOT NULL OR status IN ('Resolved','Closed')))`, [practiceId])
  resolveKey(practiceId, 'complaint_overdue', `source_ref IN (SELECT id FROM complaints WHERE practice_id = ? AND status IN ('Resolved','Closed'))`, [practiceId])
  resolveKey(practiceId, 'complaint_escalated', `source_ref IN (SELECT id FROM complaints WHERE practice_id = ? AND status IN ('Resolved','Closed'))`, [practiceId])

  const recurring = all<{ category: string; c: number }>(
    `SELECT category, COUNT(*) AS c FROM complaints WHERE practice_id = ? AND received_date >= ? GROUP BY category HAVING COUNT(*) >= ?`,
    practiceId, addDays(today, -90), rules.complaint_recurring_count,
  )
  for (const theme of recurring) {
    run(`UPDATE complaints SET recurring = 1 WHERE practice_id = ? AND category = ? AND received_date >= ? AND recurring = 0`, practiceId, theme.category, addDays(today, -90))
    notifyRole(practiceId, 'manager', null, {
      level: 'WARNING', module: 'experience', triggerKey: 'complaint_recurring', sourceRef: `${theme.category}:${quarterLabel(now)}`,
      title: `Recurring complaint theme — ${theme.category}`, message: `${theme.c} ${theme.category} complaints recorded in the last 90 days (threshold ${rules.complaint_recurring_count}).`,
    })
  }

  /* 9 — Safety incidents */
  const openIncidents = all<{ id: string; branch_id: string; reference: string; category: string; severity: string; status: string; investigation_status: string; assigned_investigator: string | null; occurred_at: string }>(
    `SELECT id, branch_id, reference, category, severity, status, investigation_status, assigned_investigator, occurred_at FROM safety_incidents WHERE practice_id = ? AND status <> 'Closed'`, practiceId,
  )
  for (const inc of openIncidents) {
    if (inc.severity === 'Serious') {
      const data = {
        level: 'CRITICAL' as const, module: 'safety' as const, triggerKey: 'incident_serious', sourceRef: inc.id, branchId: inc.branch_id,
        title: `Serious safety incident ${inc.reference} is open`,
        message: `${inc.category} incident reported ${fmtDateTime(inc.occurred_at)} — status ${inc.status}, investigation ${inc.investigation_status.toLowerCase()}.`,
      }
      notifyRole(practiceId, 'owner', null, data)
      notifyRole(practiceId, 'manager', null, data)
      notifyRole(practiceId, 'ipc', null, data)
    }
    if ((inc.severity === 'High' || inc.severity === 'Serious') && inc.investigation_status !== 'Completed' && inc.occurred_at.slice(0, 10) <= addDays(today, -2)) {
      const data = {
        level: 'WARNING' as const, module: 'safety' as const, triggerKey: 'incident_investigation', sourceRef: inc.id, branchId: inc.branch_id,
        title: `Investigation overdue — incident ${inc.reference}`,
        message: `${inc.severity} severity ${inc.category} incident reported ${fmtDate(inc.occurred_at)} is still ${inc.investigation_status.toLowerCase()}.`,
      }
      if (inc.assigned_investigator) notifyUser(practiceId, inc.assigned_investigator, data)
      notifyRole(practiceId, 'ipc', null, data)
      notifyRole(practiceId, 'manager', null, data)
    }
    if (!inc.assigned_investigator && inc.occurred_at.slice(0, 10) < today) {
      notifyRole(practiceId, 'ipc', null, {
        level: 'ATTENTION', module: 'safety', triggerKey: 'incident_unassigned', sourceRef: inc.id, branchId: inc.branch_id,
        title: `Incident ${inc.reference} has no investigator`, message: `${inc.severity} severity ${inc.category} incident reported ${fmtDate(inc.occurred_at)} needs an assigned investigator.`,
      })
    }
  }
  for (const key of ['incident_serious', 'incident_investigation', 'incident_unassigned']) {
    resolveKey(practiceId, key, `source_ref IN (SELECT id FROM safety_incidents WHERE practice_id = ? AND status = 'Closed')`, [practiceId])
  }
  resolveKey(practiceId, 'incident_investigation', `source_ref IN (SELECT id FROM safety_incidents WHERE practice_id = ? AND investigation_status = 'Completed')`, [practiceId])
  resolveKey(practiceId, 'incident_unassigned', `source_ref IN (SELECT id FROM safety_incidents WHERE practice_id = ? AND assigned_investigator IS NOT NULL)`, [practiceId])

  /* 10 — IPC findings */
  const findings = all<{ id: string; result: string; risk_level: string | null; finding: string | null; assessed_at: string | null; audit_date: string; has_action: number; branch_id: string | null }>(
    `SELECT i.id, i.result, i.risk_level, i.finding, i.assessed_at, a.audit_date, a.branch_id,
       (SELECT COUNT(*) FROM management_actions m WHERE m.source = 'IPC finding' AND m.source_ref = i.id) AS has_action
     FROM ipc_audit_items i JOIN ipc_audits a ON a.id = i.ipc_audit_id
     WHERE a.practice_id = ? AND i.result IN ('Non-compliant','Partially compliant')
       AND NOT EXISTS (SELECT 1 FROM management_actions m WHERE m.source = 'IPC finding' AND m.source_ref = i.id AND m.status IN ('Completed','Closed'))`, practiceId,
  )
  for (const f of findings) {
    if (f.risk_level === 'High') {
      const aged = (f.assessed_at ?? f.audit_date).slice(0, 10) <= addDays(today, -rules.high_risk_ipc_days)
      const data = {
        level: aged ? ('CRITICAL' as const) : ('WARNING' as const), module: 'safety' as const, triggerKey: 'ipc_high_risk', sourceRef: f.id, branchId: f.branch_id,
        title: 'High-risk IPC gap requires action',
        message: `${f.finding || 'Non-compliant IPC checklist item'} — ${f.result}${f.assessed_at ? `, assessed ${fmtDate(f.assessed_at)}` : ''}.`,
      }
      notifyRole(practiceId, 'ipc', null, data)
      notifyRole(practiceId, 'manager', null, data)
      if (aged) notifyRole(practiceId, 'owner', null, data)
    }
    if (f.has_action === 0) {
      notifyRole(practiceId, 'ipc', null, {
        level: 'ATTENTION', module: 'safety', triggerKey: 'ipc_finding_unactioned', sourceRef: f.id, branchId: f.branch_id,
        title: 'IPC finding without corrective action', message: `${f.finding || 'Non-compliant IPC checklist item'} has no corrective action assigned yet.`,
      })
    }
  }
  for (const key of ['ipc_high_risk', 'ipc_finding_unactioned']) {
    resolveKey(practiceId, key, `source_ref IN (SELECT i.id FROM ipc_audit_items i WHERE i.result NOT IN ('Non-compliant','Partially compliant') OR EXISTS (SELECT 1 FROM management_actions m WHERE m.source = 'IPC finding' AND m.source_ref = i.id AND m.status IN ('Completed','Closed')))`, [])
  }

  /* 11 — Management actions and corrective actions overdue */
  const overdueActions = all<{ id: string; kind: string; title: string; due_date: string; status: string; responsible_id: string | null; branch_id: string | null }>(
    `SELECT id, kind, title, due_date, status, responsible_id, branch_id FROM management_actions WHERE practice_id = ? AND due_date IS NOT NULL AND due_date < ? AND status IN ('Open','Assigned','In progress','Overdue')`, practiceId, today,
  )
  for (const action of overdueActions) {
    if (action.status !== 'Overdue') run(`UPDATE management_actions SET status = 'Overdue', updated_at = ? WHERE id = ?`, nowStr, action.id)
    const lateDays = diffDays(action.due_date, today)
    const key = action.kind === 'corrective' ? 'corrective_overdue' : 'action_overdue'
    const data = {
      level: 'WARNING' as const, module: 'actions' as const, triggerKey: key, sourceRef: action.id, branchId: action.branch_id, dueDate: action.due_date,
      title: `${action.kind === 'corrective' ? 'Corrective action' : 'Management action'} overdue — ${action.title}`,
      message: `Due ${fmtDate(action.due_date)} (${lateDays} day${lateDays === 1 ? '' : 's'} overdue).`,
    }
    notifyUser(practiceId, action.responsible_id, data)
    if (action.kind === 'corrective' && action.due_date <= addDays(today, -rules.corrective_escalate_days)) {
      const escalate = { ...data, level: 'CRITICAL' as const, triggerKey: 'corrective_escalated', title: `Corrective action escalated — ${action.title}`, message: `Corrective action is ${lateDays} days overdue (escalation threshold ${rules.corrective_escalate_days} days).` }
      notifyRole(practiceId, 'owner', null, escalate)
      notifyRole(practiceId, 'manager', null, escalate)
    }
  }
  for (const key of ['action_overdue', 'corrective_overdue', 'corrective_escalated']) {
    resolveKey(practiceId, key, `source_ref IN (SELECT id FROM management_actions WHERE practice_id = ? AND status IN ('Completed','Closed','Pending verification'))`, [practiceId])
  }
  resolveKey(practiceId, 'accepted_unscheduled', `source_ref IN (SELECT id FROM treatment_plans WHERE practice_id = ? AND status NOT IN ('Accepted','Partially accepted'))`, [practiceId])
  resolveKey(practiceId, 'accepted_unscheduled:escalate', `source_ref IN (SELECT id FROM treatment_plans WHERE practice_id = ? AND status NOT IN ('Accepted','Partially accepted'))`, [practiceId])
  resolveKey(practiceId, 'pending_plan_overdue', `source_ref IN (SELECT id FROM treatment_plans WHERE practice_id = ? AND status <> 'Presented')`, [practiceId])
  resolveKey(practiceId, 'stalled_treatment', `source_ref IN (SELECT id FROM treatment_plans WHERE practice_id = ? AND status NOT IN ('Scheduled','Started'))`, [practiceId])

  /* 12 — Quarterly audits for the current quarter */
  ensureQuarterRecords(practiceId, now)

  /* 13 — Persist KPI snapshots and management insights for the current month and quarter */
  for (const periodType of ['month', 'quarter'] as const) {
    const period = buildPeriod(periodType, now)
    const modules = computeAllModules({ practiceId, branchIds: all<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND is_active = 1', practiceId).map((b) => b.id) }, period, { trendCount: 4 })
    for (const mod of MODULES) {
      const m = modules[mod.key]
      for (const k of m.kpis) {
        run(
          `INSERT INTO kpi_snapshots (id, practice_id, branch_scope, period_type, period_start, period_end, period_label, module, kpi_key, value, sample_size, computed_at)
           VALUES (?, ?, 'all', ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(practice_id, branch_scope, period_type, period_start, kpi_key) DO UPDATE SET value = excluded.value, sample_size = excluded.sample_size, computed_at = excluded.computed_at`,
          newId('snap'), practiceId, periodType, period.start, period.end, period.label, mod.key, k.key, k.value ?? 0, k.sample, nowStr,
        )
      }
    }
    const fingerprints: string[] = []
    for (const mod of MODULES) {
      for (const ins of modules[mod.key].insights) {
        const fingerprint = `${periodType}|${period.label}|${mod.key}|${ins.title}`.toLowerCase().replace(/[^a-z0-9|]+/g, '-').slice(0, 180)
        fingerprints.push(fingerprint)
        run(
          `INSERT INTO management_insights (id, practice_id, branch_scope, period_label, module, severity, title, body, kpi_key, fingerprint, created_at, updated_at)
           VALUES (?, ?, 'all', ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(practice_id, fingerprint) DO UPDATE SET severity = excluded.severity, body = excluded.body, kpi_key = excluded.kpi_key, updated_at = excluded.updated_at`,
          newId('ins'), practiceId, period.label, mod.key, ins.severity, ins.title, `${ins.body} ${ins.evidence}`.trim(), ins.kpiKey ?? null, fingerprint, nowStr, nowStr,
        )
      }
    }
    const stale = all<{ id: string; fingerprint: string }>(`SELECT id, fingerprint FROM management_insights WHERE practice_id = ? AND fingerprint LIKE ?`, practiceId, `${periodType}|${period.label}|%`)
    for (const row of stale) {
      if (!fingerprints.includes(row.fingerprint)) run('DELETE FROM management_insights WHERE id = ?', row.id)
    }
  }

  run(`INSERT INTO engine_state (practice_id, last_run_at) VALUES (?, ?) ON CONFLICT(practice_id) DO UPDATE SET last_run_at = excluded.last_run_at`, practiceId, nowStr)
  return createdCount
}
