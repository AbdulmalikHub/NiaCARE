'use server'

import { redirect } from 'next/navigation'
import { allowedBranchIds, can, logActivity, requireUser, type SessionUser } from '@/lib/auth'
import { all, get, run } from '@/lib/db'
import { newId } from '@/lib/ids'
import { addDays, fmtDate, nowISO, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { branchRoleUsers, notifyRole, resolveBySource } from '@/lib/notify'
import {
  COMPLAINT_CATEGORIES, COMPLAINT_STATUSES, FOLLOWUP_OUTCOMES, INCIDENT_CATEGORIES, INCIDENT_SEVERITIES,
  INVESTIGATION_STATUSES, PRIORITIES, RECALL_OUTCOMES, RECALL_TYPES, TREATMENT_CATEGORIES,
} from '@/lib/constants'
import { fail, ensurePatient, isDate, num, succeed, text } from '@/lib/actions-util'
import { completeIpcAudit as completeIpcAuditRow } from '@/lib/audits'
import { runEngine } from '@/lib/engine'

async function guard(permission: string, formData: FormData): Promise<SessionUser> {
  const user = await requireUser()
  if (!can(user, permission)) fail(formData, 'Your role does not include permission for this action.')
  return user
}

function assertBranch(user: SessionUser, branchId: string | null, formData: FormData, fallback?: string) {
  if (!branchId || !allowedBranchIds(user).includes(branchId)) fail(formData, 'You do not have access to that branch.', fallback)
  return branchId
}

function timeIsValid(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

function logPlanHistory(planId: string, from: string | null, to: string, userId: string, note?: string) {
  run('INSERT INTO treatment_status_history (id, treatment_plan_id, from_status, to_status, changed_by, changed_at, note) VALUES (?, ?, ?, ?, ?, ?, ?)', newId('th'), planId, from ?? null, to, userId, nowISO(), note ?? null)
}

function logAppointmentHistory(appointmentId: string, from: string | null, to: string, userId: string, note?: string) {
  run('INSERT INTO appointment_status_history (id, appointment_id, from_status, to_status, changed_by, changed_at, note) VALUES (?, ?, ?, ?, ?, ?, ?)', newId('ah'), appointmentId, from ?? null, to, userId, nowISO(), note ?? null)
}

/* ---------------------------------------------------------------- TREATMENT */

export async function createTreatmentPlan(formData: FormData) {
  const user = await guard('treatment.manage', formData)
  const fallback = '/treatment-plans/new'
  const rawRef = text(formData, 'patient_ref')
  if (!rawRef) fail(formData, 'Patient reference is required.', fallback)
  const branchId = assertBranch(user, text(formData, 'branch_id'), formData, fallback)
  const category = text(formData, 'category')
  if (!TREATMENT_CATEGORIES.includes(category)) fail(formData, 'Select a valid treatment category.', fallback)
  const value = num(formData, 'value')
  if (value == null || value < 0) fail(formData, 'Enter a treatment value of zero or more.', fallback)
  const planDate = text(formData, 'plan_date')
  if (!isDate(planDate)) fail(formData, 'Enter a valid plan date.', fallback)
  const priority = PRIORITIES.includes(text(formData, 'priority') as (typeof PRIORITIES)[number]) ? text(formData, 'priority') : 'Medium'
  const patientRef = ensurePatient(user.practiceId, rawRef, branchId)
  const rules = getRules(user.practiceId)
  const clinicianId = text(formData, 'assigned_clinician_id')
  let assignedClinician: string | null = user.id
  if (clinicianId) {
    const clinician = get<{ id: string }>(`SELECT id FROM users WHERE id = ? AND practice_id = ? AND role = 'dentist' AND is_active = 1`, clinicianId, user.practiceId)
    if (!clinician) fail(formData, 'Select a valid clinician.', fallback)
    assignedClinician = clinician.id
  }
  const id = newId('tp')
  const now = nowISO()
  run(
    `INSERT INTO treatment_plans (id, practice_id, branch_id, patient_ref, plan_date, category, value, priority, status, expected_next_step, expected_next_step_date, assigned_clinician_id, notes, created_by, created_at, updated_at, last_status_change_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Presented', 'Record patient decision', ?, ?, ?, ?, ?, ?, ?)`,
    id, user.practiceId, branchId, patientRef, planDate, category, value, priority, addDays(planDate, rules.pending_plan_overdue_days), assignedClinician,
    text(formData, 'notes') || null, user.id, now, now, now,
  )
  logPlanHistory(id, null, 'Presented', user.id, 'Treatment plan presented')
  logActivity(user.practiceId, user, 'Created treatment plan', 'treatment_plan', id, `${category} for ${patientRef}`)
  redirect(`/treatment-plans/${id}?done=${encodeURIComponent('Treatment plan created.')}`)
}

export async function updateTreatmentPlanStatus(formData: FormData) {
  const user = await guard('treatment.manage', formData)
  const planId = text(formData, 'plan_id')
  const plan = get<{ id: string; branch_id: string; patient_ref: string; category: string; value: number; status: string; accepted_at: string | null }>('SELECT * FROM treatment_plans WHERE id = ? AND practice_id = ?', planId, user.practiceId)
  if (!plan) fail(formData, 'Treatment plan not found.')
  assertBranch(user, plan.branch_id, formData)
  const next = text(formData, 'status')
  const note = text(formData, 'note') || undefined
  const allowed: Record<string, string[]> = {
    Presented: ['Accepted', 'Partially accepted', 'Deferred', 'Declined'],
    Accepted: ['Partially accepted', 'Deferred', 'Declined', 'Started', 'Completed'],
    'Partially accepted': ['Deferred', 'Declined', 'Started', 'Completed'],
    Deferred: ['Accepted', 'Partially accepted', 'Declined'],
    Scheduled: ['Started', 'Completed'],
    Started: ['Completed'],
  }
  if (!(allowed[plan.status] ?? []).includes(next)) fail(formData, `A plan that is ${plan.status} cannot be moved to ${next}.`)
  const now = nowISO()
  const today = todayStr()
  const rules = getRules(user.practiceId)

  if (next === 'Accepted' || next === 'Partially accepted') {
    run(`UPDATE treatment_plans SET status = ?, accepted_at = COALESCE(accepted_at, ?), accepted_at = ?, expected_next_step = 'Schedule appointment', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`,
      next, now, now, addDays(today, rules.accepted_unscheduled_days), now, now, plan.id)
    const coordinators = branchRoleUsers(user.practiceId, 'coordinator', plan.branch_id)
    const open = get<{ id: string }>(`SELECT id FROM follow_ups WHERE practice_id = ? AND treatment_plan_id = ? AND type = 'Treatment follow-up' AND status IN ('Open','In progress','Escalated')`, user.practiceId, plan.id)
    if (!open && coordinators.length > 0) {
      run(
        `INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, treatment_plan_id, type, reason, source, required_action, assigned_to, due_date, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Treatment follow-up', ?, 'Accepted treatment', 'Book the patient for accepted treatment', ?, ?, 'Open', ?, ?, ?)`,
        newId('fu'), user.practiceId, plan.branch_id, plan.patient_ref, plan.id, `Accepted ${plan.category} treatment awaiting scheduling`, coordinators[0].id, addDays(today, rules.accepted_unscheduled_days), user.id, now, now,
      )
    }
    notifyRole(user.practiceId, 'coordinator', plan.branch_id, {
      level: 'ATTENTION', module: 'treatment', triggerKey: 'plan_accepted_task', sourceRef: plan.id, branchId: plan.branch_id, dueDate: addDays(today, rules.accepted_unscheduled_days),
      title: `Treatment accepted — book appointment for ${plan.patient_ref}`,
      message: `${plan.category} treatment was marked ${next.toLowerCase()}. Schedule the appointment within ${rules.accepted_unscheduled_days} days.`,
    })
    run(`UPDATE follow_ups SET due_date = ?, updated_at = ? WHERE practice_id = ? AND treatment_plan_id = ? AND type = 'Treatment follow-up' AND status IN ('Open','In progress')`, addDays(today, rules.accepted_unscheduled_days), now, user.practiceId, plan.id)
  } else if (next === 'Deferred') {
    run(`UPDATE treatment_plans SET status = 'Deferred', deferred_at = ?, expected_next_step = 'Re-engage at follow-up', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`, now, addDays(today, 21), now, now, plan.id)
    const coordinators = branchRoleUsers(user.practiceId, 'coordinator', plan.branch_id)
    if (coordinators.length > 0) {
      run(
        `INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, treatment_plan_id, type, reason, source, required_action, assigned_to, due_date, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Deferred treatment follow-up', ?, 'Deferred treatment', 'Re-engage the patient on deferred treatment', ?, ?, 'Open', ?, ?, ?)`,
        newId('fu'), user.practiceId, plan.branch_id, plan.patient_ref, plan.id, `Patient deferred ${plan.category} treatment`, coordinators[0].id, addDays(today, 21), user.id, now, now,
      )
    }
    resolveBySource(user.practiceId, ['accepted_unscheduled', 'accepted_unscheduled:escalate', 'plan_accepted_task'], plan.id)
  } else if (next === 'Declined') {
    run(`UPDATE treatment_plans SET status = 'Declined', declined_at = ?, expected_next_step = 'None', expected_next_step_date = NULL, last_status_change_at = ?, updated_at = ? WHERE id = ?`, now, now, now, plan.id)
    resolveBySource(user.practiceId, ['accepted_unscheduled', 'accepted_unscheduled:escalate', 'plan_accepted_task', 'pending_plan_overdue'], plan.id)
  } else if (next === 'Started') {
    run(`UPDATE treatment_plans SET status = 'Started', started_at = COALESCE(started_at, ?), expected_next_step = 'Complete treatment', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`, now, addDays(today, 21), now, now, plan.id)
  } else if (next === 'Completed') {
    run(`UPDATE treatment_plans SET status = 'Completed', completed_at = ?, started_at = COALESCE(started_at, ?), expected_next_step = 'Treatment completed', expected_next_step_date = NULL, last_status_change_at = ?, updated_at = ? WHERE id = ?`, now, now, now, now, plan.id)
    run(`UPDATE follow_ups SET status = 'Completed', completed_at = COALESCE(completed_at, ?), outcome = COALESCE(outcome, 'Treatment completed'), updated_at = ? WHERE practice_id = ? AND treatment_plan_id = ? AND status IN ('Open','In progress','Escalated')`, now, now, user.practiceId, plan.id)
    for (const fu of all<{ id: string }>('SELECT id FROM follow_ups WHERE practice_id = ? AND treatment_plan_id = ?', user.practiceId, plan.id)) {
      resolveBySource(user.practiceId, ['followup_overdue', 'followup_escalated'], fu.id)
    }
    resolveBySource(user.practiceId, ['stalled_treatment', 'accepted_unscheduled', 'accepted_unscheduled:escalate', 'plan_accepted_task', 'pending_plan_overdue'], plan.id)
  }
  logPlanHistory(plan.id, plan.status, next, user.id, note)
  logActivity(user.practiceId, user, `Treatment plan moved to ${next}`, 'treatment_plan', plan.id, plan.patient_ref)
  succeed(formData, `Treatment plan updated to ${next}.`, `/treatment-plans/${plan.id}`)
}

/* ---------------------------------------------------------------- FOLLOW-UPS */

export async function recordFollowUp(formData: FormData) {
  const user = await guard('followups.manage', formData)
  const followUpId = text(formData, 'follow_up_id')
  const fu = get<{ id: string; branch_id: string; patient_ref: string; treatment_plan_id: string | null; recall_id: string | null; status: string; assigned_to: string | null; type: string }>(
    'SELECT id, branch_id, patient_ref, treatment_plan_id, recall_id, status, assigned_to, type FROM follow_ups WHERE id = ? AND practice_id = ?', followUpId, user.practiceId,
  )
  if (!fu) fail(formData, 'Follow-up not found.')
  assertBranch(user, fu.branch_id, formData)
  if (fu.status === 'Completed' || fu.status === 'Cancelled') fail(formData, 'This follow-up is already closed.')
  const contactStatus = text(formData, 'contact_status') === 'Attempted' ? 'Attempted' : 'Successful'
  const outcome = text(formData, 'outcome')
  if (!FOLLOWUP_OUTCOMES.includes(outcome as (typeof FOLLOWUP_OUTCOMES)[number])) fail(formData, 'Select a valid contact outcome.')
  const nextDate = text(formData, 'next_date')
  const nextResponsible = text(formData, 'next_responsible')
  const needsNextDate = ['No response', 'Considering', 'Deferred', 'Other'].includes(outcome)
  if (needsNextDate && !isDate(nextDate)) fail(formData, 'Record the next follow-up date so this patient is not lost.')
  if (needsNextDate && nextDate < todayStr()) fail(formData, 'The next follow-up date cannot be in the past.')
  if (nextResponsible) {
    const valid = get<{ id: string }>('SELECT id FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', nextResponsible, user.practiceId)
    if (!valid) fail(formData, 'Select a valid responsible person.')
  }
  const now = nowISO()
  const today = todayStr()
  run('INSERT INTO follow_up_events (id, follow_up_id, contact_status, outcome, note, next_follow_up_date, next_responsible_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    newId('fue'), fu.id, contactStatus, outcome, text(formData, 'note') || null, nextDate ? nextDate : null, nextResponsible || null, user.id, now)
  if (outcome === 'Appointment booked') {
    run(`UPDATE follow_ups SET status = 'Completed', completed_at = ?, outcome = ?, contact_attempts = contact_attempts + 1, last_contact_date = ?, updated_at = ? WHERE id = ?`, now, outcome, today, now, fu.id)
    resolveBySource(user.practiceId, ['followup_overdue', 'followup_escalated', 'noshow_followup_created'], fu.id)
  } else if (needsNextDate) {
    run(`UPDATE follow_ups SET status = 'In progress', outcome = ?, due_date = ?, assigned_to = COALESCE(?, assigned_to), contact_attempts = contact_attempts + 1, last_contact_date = ?, escalation_level = 0, escalated_at = NULL, updated_at = ? WHERE id = ?`,
      outcome, nextDate, nextResponsible || null, today, now, fu.id)
    resolveBySource(user.practiceId, ['followup_overdue', 'followup_escalated'], fu.id)
  } else {
    run(`UPDATE follow_ups SET status = 'Completed', completed_at = ?, outcome = ?, contact_attempts = contact_attempts + 1, last_contact_date = ?, updated_at = ? WHERE id = ?`, now, outcome, today, now, fu.id)
    resolveBySource(user.practiceId, ['followup_overdue', 'followup_escalated', 'noshow_followup_created'], fu.id)
  }
  logActivity(user.practiceId, user, `Follow-up recorded: ${outcome}`, 'follow_up', fu.id, fu.patient_ref)
  succeed(formData, 'Follow-up recorded.')
}

export async function completeFollowUp(formData: FormData) {
  const user = await guard('followups.manage', formData)
  const fu = get<{ id: string; branch_id: string; patient_ref: string; status: string }>('SELECT id, branch_id, patient_ref, status FROM follow_ups WHERE id = ? AND practice_id = ?', text(formData, 'follow_up_id'), user.practiceId)
  if (!fu) fail(formData, 'Follow-up not found.')
  assertBranch(user, fu.branch_id, formData)
  const outcome = text(formData, 'outcome') || 'Appointment booked'
  if (!FOLLOWUP_OUTCOMES.includes(outcome as (typeof FOLLOWUP_OUTCOMES)[number])) fail(formData, 'Select a valid outcome.')
  const now = nowISO()
  run('INSERT INTO follow_up_events (id, follow_up_id, contact_status, outcome, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', newId('fue'), fu.id, 'Successful', outcome, text(formData, 'note') || null, user.id, now)
  run(`UPDATE follow_ups SET status = 'Completed', completed_at = ?, outcome = ?, contact_attempts = contact_attempts + 1, last_contact_date = ?, updated_at = ? WHERE id = ?`, now, outcome, todayStr(), now, fu.id)
  resolveBySource(user.practiceId, ['followup_overdue', 'followup_escalated', 'noshow_followup_created'], fu.id)
  logActivity(user.practiceId, user, `Follow-up completed: ${outcome}`, 'follow_up', fu.id, fu.patient_ref)
  succeed(formData, 'Follow-up completed.')
}

/* ------------------------------------------------------------- APPOINTMENTS */

export async function createAppointment(formData: FormData) {
  const user = await guard('appointments.manage', formData)
  const fallback = '/appointments'
  const rawRef = text(formData, 'patient_ref')
  if (!rawRef) fail(formData, 'Patient reference is required.', fallback)
  const branchId = assertBranch(user, text(formData, 'branch_id'), formData, fallback)
  const date = text(formData, 'scheduled_date')
  const time = text(formData, 'scheduled_time') || '09:00'
  if (!isDate(date)) fail(formData, 'Enter a valid appointment date.', fallback)
  if (!timeIsValid(time)) fail(formData, 'Enter a valid appointment time (HH:MM).', fallback)
  const patientRef = ensurePatient(user.practiceId, rawRef, branchId)
  const planId = text(formData, 'treatment_plan_id') || null
  let plan: { id: string; status: string; branch_id: string; patient_ref: string } | undefined
  if (planId) {
    plan = get<{ id: string; status: string; branch_id: string; patient_ref: string }>('SELECT id, status, branch_id, patient_ref FROM treatment_plans WHERE id = ? AND practice_id = ?', planId, user.practiceId)
    if (!plan) fail(formData, 'Linked treatment plan not found.', fallback)
    if (plan.branch_id !== branchId) fail(formData, 'The appointment branch must match the treatment plan branch.', fallback)
  }
  let staffId = text(formData, 'assigned_staff_id') || null
  if (staffId) {
    const staff = get<{ id: string }>('SELECT id FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', staffId, user.practiceId)
    if (!staff) fail(formData, 'Select a valid clinician.', fallback)
  } else {
    staffId = get<{ id: string }>(`SELECT u.id FROM users u WHERE u.practice_id = ? AND u.role = 'dentist' AND u.is_active = 1 ORDER BY u.created_at LIMIT 1`, user.practiceId)?.id ?? null
  }
  const id = newId('apt')
  const now = nowISO()
  run(
    `INSERT INTO appointments (id, practice_id, branch_id, patient_ref, treatment_plan_id, scheduled_date, scheduled_time, assigned_staff_id, status, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?, ?)`,
    id, user.practiceId, branchId, patientRef, planId, date, time, staffId, user.id, now, now,
  )
  logAppointmentHistory(id, null, 'Scheduled', user.id, 'Appointment booked')
  if (plan && ['Presented', 'Accepted', 'Partially accepted', 'Deferred'].includes(plan.status)) {
    run(`UPDATE treatment_plans SET status = 'Scheduled', scheduled_at = ?, accepted_at = COALESCE(accepted_at, ?), expected_next_step = 'Attend scheduled appointment', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`,
      now, now, date, now, now, plan.id)
    logPlanHistory(plan.id, plan.status, 'Scheduled', user.id, `Appointment booked for ${fmtDate(date)}`)
    resolveBySource(user.practiceId, ['accepted_unscheduled', 'accepted_unscheduled:escalate', 'pending_plan_overdue', 'plan_accepted_task'], plan.id)
    for (const fu of all<{ id: string }>(`SELECT id FROM follow_ups WHERE practice_id = ? AND treatment_plan_id = ? AND status IN ('Open','In progress','Escalated')`, user.practiceId, plan.id)) {
      run(`UPDATE follow_ups SET status = 'Completed', completed_at = ?, outcome = 'Appointment booked', last_contact_date = ?, updated_at = ? WHERE id = ?`, now, todayStr(), now, fu.id)
      run('INSERT INTO follow_up_events (id, follow_up_id, contact_status, outcome, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)', newId('fue'), fu.id, 'Successful', 'Appointment booked', `Appointment booked for ${fmtDate(date)}`, user.id, now)
      resolveBySource(user.practiceId, ['followup_overdue', 'followup_escalated'], fu.id)
    }
  }
  logActivity(user.practiceId, user, 'Booked appointment', 'appointment', id, `${patientRef} on ${date} ${time}`)
  redirect(`/appointments?done=${encodeURIComponent('Appointment booked.')}`)
}

export async function sendAppointmentReminder(formData: FormData) {
  const user = await guard('appointments.manage', formData)
  const appt = get<{ id: string; branch_id: string; status: string; patient_ref: string }>('SELECT id, branch_id, status, patient_ref FROM appointments WHERE id = ? AND practice_id = ?', text(formData, 'appointment_id'), user.practiceId)
  if (!appt) fail(formData, 'Appointment not found.')
  assertBranch(user, appt.branch_id, formData)
  if (['Attended', 'Cancelled', 'No-show', 'Rescheduled'].includes(appt.status)) fail(formData, 'This appointment is closed.')
  const now = nowISO()
  run(`UPDATE appointments SET reminder_sent_at = COALESCE(reminder_sent_at, ?), status = CASE WHEN status IN ('Scheduled','Unconfirmed') THEN 'Reminder sent' ELSE status END, updated_at = ? WHERE id = ?`, now, now, appt.id)
  logAppointmentHistory(appt.id, appt.status, 'Reminder sent', user.id, 'Appointment reminder sent')
  logActivity(user.practiceId, user, 'Sent appointment reminder', 'appointment', appt.id, appt.patient_ref)
  succeed(formData, `Reminder recorded for ${appt.patient_ref}.`)
}

export async function updateAppointmentStatus(formData: FormData) {
  const user = await guard('appointments.manage', formData)
  const appt = get<{ id: string; branch_id: string; patient_ref: string; status: string; treatment_plan_id: string | null; scheduled_date: string; scheduled_time: string; assigned_staff_id: string | null }>(
    'SELECT id, branch_id, patient_ref, status, treatment_plan_id, scheduled_date, scheduled_time, assigned_staff_id FROM appointments WHERE id = ? AND practice_id = ?', text(formData, 'appointment_id'), user.practiceId,
  )
  if (!appt) fail(formData, 'Appointment not found.')
  assertBranch(user, appt.branch_id, formData)
  const next = text(formData, 'status')
  if (!['Confirmed', 'Attended', 'Cancelled', 'No-show', 'Rescheduled'].includes(next)) fail(formData, 'Select a valid appointment outcome.')
  if (['Attended', 'Cancelled', 'No-show', 'Rescheduled'].includes(appt.status)) fail(formData, 'This appointment has already been closed.')
  const now = nowISO()
  const reason = text(formData, 'reason') || undefined
  const rules = getRules(user.practiceId)

  if (next === 'Confirmed') {
    run(`UPDATE appointments SET status = 'Confirmed', confirmed_at = ?, updated_at = ? WHERE id = ?`, now, now, appt.id)
    logAppointmentHistory(appt.id, appt.status, 'Confirmed', user.id, reason)
    resolveBySource(user.practiceId, ['appointment_unconfirmed'], appt.id)
    logActivity(user.practiceId, user, 'Confirmed appointment', 'appointment', appt.id, appt.patient_ref)
    succeed(formData, `Appointment confirmed for ${appt.patient_ref}.`)
  }

  if (next === 'Rescheduled') {
    const newDate = text(formData, 'new_date')
    const newTime = text(formData, 'new_time') || appt.scheduled_time
    if (!isDate(newDate) || newDate < todayStr()) fail(formData, 'Enter a new appointment date from today onwards.')
    if (!timeIsValid(newTime)) fail(formData, 'Enter a valid new time.')
    run(`UPDATE appointments SET status = 'Rescheduled', cancelled_at = ?, cancellation_reason = ?, updated_at = ? WHERE id = ?`, now, reason || 'Rescheduled', now, appt.id)
    logAppointmentHistory(appt.id, appt.status, 'Rescheduled', user.id, reason || `Moved to ${newDate} ${newTime}`)
    const newIdValue = newId('apt')
    run(`INSERT INTO appointments (id, practice_id, branch_id, patient_ref, treatment_plan_id, scheduled_date, scheduled_time, assigned_staff_id, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?, ?)`,
      newIdValue, user.practiceId, appt.branch_id, appt.patient_ref, appt.treatment_plan_id, newDate, newTime, appt.assigned_staff_id, user.id, now, now)
    logAppointmentHistory(newIdValue, null, 'Scheduled', user.id, `Rescheduled from ${fmtDate(appt.scheduled_date)}`)
    if (appt.treatment_plan_id) {
      run(`UPDATE treatment_plans SET expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`, newDate, now, now, appt.treatment_plan_id)
    }
    resolveBySource(user.practiceId, ['appointment_unconfirmed'], appt.id)
    logActivity(user.practiceId, user, 'Rescheduled appointment', 'appointment', newIdValue, `${appt.patient_ref} to ${newDate} ${newTime}`)
    succeed(formData, `Appointment rescheduled to ${fmtDate(newDate)} at ${newTime}.`)
  }

  if (next === 'Attended') {
    run(`UPDATE appointments SET status = 'Attended', attended_at = ?, confirmed_at = COALESCE(confirmed_at, ?), updated_at = ? WHERE id = ?`, now, now, now, appt.id)
    logAppointmentHistory(appt.id, appt.status, 'Attended', user.id, reason)
    if (appt.treatment_plan_id) {
      const plan = get<{ id: string; status: string }>('SELECT id, status FROM treatment_plans WHERE id = ?', appt.treatment_plan_id)
      if (plan && ['Scheduled', 'Accepted', 'Partially accepted'].includes(plan.status)) {
        run(`UPDATE treatment_plans SET status = 'Started', started_at = COALESCE(started_at, ?), expected_next_step = 'Complete treatment', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`, now, addDays(todayStr(), 21), now, now, plan.id)
        logPlanHistory(plan.id, plan.status, 'Started', user.id, 'Patient attended appointment')
      }
    }
    resolveBySource(user.practiceId, ['appointment_unconfirmed'], appt.id)
    logActivity(user.practiceId, user, 'Marked appointment attended', 'appointment', appt.id, appt.patient_ref)
    succeed(formData, `${appt.patient_ref} marked as attended.`)
  }

  if (next === 'Cancelled') {
    run(`UPDATE appointments SET status = 'Cancelled', cancelled_at = ?, cancellation_reason = ?, updated_at = ? WHERE id = ?`, now, reason || 'Cancelled', now, appt.id)
    logAppointmentHistory(appt.id, appt.status, 'Cancelled', user.id, reason)
    let planMsg = ''
    if (appt.treatment_plan_id) {
      const plan = get<{ id: string; status: string }>('SELECT id, status FROM treatment_plans WHERE id = ?', appt.treatment_plan_id)
      if (plan && plan.status === 'Scheduled') {
        run(`UPDATE treatment_plans SET status = 'Accepted', expected_next_step = 'Schedule appointment', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`, addDays(todayStr(), 2), now, now, plan.id)
        logPlanHistory(plan.id, 'Scheduled', 'Accepted', user.id, 'Appointment cancelled — rebooking required')
      }
      const coordinators = branchRoleUsers(user.practiceId, 'coordinator', appt.branch_id)
      const open = get<{ id: string }>(`SELECT id FROM follow_ups WHERE practice_id = ? AND treatment_plan_id = ? AND status IN ('Open','In progress','Escalated')`, user.practiceId, appt.treatment_plan_id)
      if (!open && coordinators.length > 0) {
        run(`INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, treatment_plan_id, appointment_id, type, reason, source, required_action, assigned_to, due_date, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Treatment follow-up', ?, 'Cancelled appointment', 'Contact the patient and rebook the cancelled appointment', ?, ?, 'Open', ?, ?, ?)`,
          newId('fu'), user.practiceId, appt.branch_id, appt.patient_ref, appt.treatment_plan_id, appt.id, `Cancelled appointment on ${fmtDate(appt.scheduled_date)}`, coordinators[0].id, addDays(todayStr(), 1), user.id, now, now)
        planMsg = ' A rebooking follow-up was created for the Care Coordinator.'
      }
    }
    resolveBySource(user.practiceId, ['appointment_unconfirmed'], appt.id)
    logActivity(user.practiceId, user, 'Cancelled appointment', 'appointment', appt.id, reason || appt.patient_ref)
    succeed(formData, `Appointment cancelled.${planMsg}`)
  }

  if (next === 'No-show') {
    run(`UPDATE appointments SET status = 'No-show', cancelled_at = ?, cancellation_reason = 'Patient did not attend', updated_at = ? WHERE id = ?`, now, now, appt.id)
    logAppointmentHistory(appt.id, appt.status, 'No-show', user.id, reason)
    let fuNote = ''
    const existing = get<{ id: string }>('SELECT id FROM follow_ups WHERE practice_id = ? AND appointment_id = ?', user.practiceId, appt.id)
    if (!existing) {
      const coordinators = branchRoleUsers(user.practiceId, 'coordinator', appt.branch_id)
      const dueDate = addDays(todayStr(), rules.noshow_followup_due_days)
      run(`INSERT INTO follow_ups (id, practice_id, branch_id, patient_ref, appointment_id, treatment_plan_id, type, reason, source, required_action, assigned_to, due_date, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'No-show follow-up', ?, 'No-show appointment', 'Contact the patient, understand the missed appointment and rebook', ?, ?, 'Open', ?, ?, ?)`,
        newId('fu'), user.practiceId, appt.branch_id, appt.patient_ref, appt.id, appt.treatment_plan_id, `Missed appointment on ${fmtDate(appt.scheduled_date)}`, coordinators[0]?.id ?? null, dueDate, user.id, now, now)
      notifyRole(user.practiceId, 'coordinator', appt.branch_id, {
        level: 'ATTENTION', module: 'appointments', triggerKey: 'noshow_followup_created', sourceRef: appt.id, branchId: appt.branch_id, dueDate,
        title: `Missed appointment — follow-up created for ${appt.patient_ref}`,
        message: `${appt.patient_ref} did not attend the appointment on ${fmtDate(appt.scheduled_date)}. Follow-up due ${fmtDate(dueDate)}.`,
      })
      fuNote = ' A follow-up task was created for the Care Coordinator.'
    }
    if (appt.treatment_plan_id) {
      const plan = get<{ id: string; status: string }>('SELECT id, status FROM treatment_plans WHERE id = ?', appt.treatment_plan_id)
      if (plan && plan.status === 'Scheduled') {
        run(`UPDATE treatment_plans SET status = 'Accepted', expected_next_step = 'Schedule appointment', expected_next_step_date = ?, last_status_change_at = ?, updated_at = ? WHERE id = ?`, addDays(todayStr(), 2), now, now, plan.id)
        logPlanHistory(plan.id, 'Scheduled', 'Accepted', user.id, 'Patient did not attend — rebooking required')
      }
    }
    resolveBySource(user.practiceId, ['appointment_unconfirmed'], appt.id)
    logActivity(user.practiceId, user, 'Recorded no-show', 'appointment', appt.id, appt.patient_ref)
    succeed(formData, `No-show recorded.${fuNote}`)
  }
}

/* ------------------------------------------------------------------ RECALLS */

export async function createRecall(formData: FormData) {
  const user = await guard('recalls.manage', formData)
  const fallback = '/recalls'
  const rawRef = text(formData, 'patient_ref')
  if (!rawRef) fail(formData, 'Patient reference is required.', fallback)
  const branchId = assertBranch(user, text(formData, 'branch_id'), formData, fallback)
  const dueDate = text(formData, 'due_date')
  if (!isDate(dueDate)) fail(formData, 'Enter a valid recall due date.', fallback)
  const type = text(formData, 'recall_type')
  if (!RECALL_TYPES.includes(type)) fail(formData, 'Select a valid recall type.', fallback)
  const patientRef = ensurePatient(user.practiceId, rawRef, branchId)
  const staff = branchRoleUsers(user.practiceId, 'front_office', branchId)
  const now = nowISO()
  run(`INSERT INTO recalls (id, practice_id, branch_id, patient_ref, recall_type, due_date, status, assigned_to, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 'Due', ?, ?, ?)`,
    newId('rc'), user.practiceId, branchId, patientRef, type, dueDate, staff[0]?.id ?? null, now, now)
  logActivity(user.practiceId, user, 'Created recall', 'recall', patientRef, `${type} due ${dueDate}`)
  succeed(formData, `Recall created for ${patientRef}.`)
}

export async function recordRecallOutcome(formData: FormData) {
  const user = await guard('recalls.manage', formData)
  const recall = get<{ id: string; branch_id: string; patient_ref: string; recall_type: string; status: string; due_date: string }>(
    'SELECT id, branch_id, patient_ref, recall_type, status, due_date FROM recalls WHERE id = ? AND practice_id = ?', text(formData, 'recall_id'), user.practiceId,
  )
  if (!recall) fail(formData, 'Recall record not found.')
  assertBranch(user, recall.branch_id, formData)
  if (['Completed', 'Booked', 'Declined', 'Deferred'].includes(recall.status)) fail(formData, 'This recall already has a final outcome.')
  const outcome = text(formData, 'outcome')
  if (!RECALL_OUTCOMES.includes(outcome as (typeof RECALL_OUTCOMES)[number])) fail(formData, 'Select a valid recall outcome.')
  const now = nowISO()
  const today = todayStr()
  let message = ''
  if (outcome === 'Booked') {
    const date = text(formData, 'appointment_date')
    const time = text(formData, 'appointment_time') || '09:00'
    if (!isDate(date) || date < today) fail(formData, 'Enter an appointment date from today onwards.')
    if (!timeIsValid(time)) fail(formData, 'Enter a valid appointment time.')
    const apptId = newId('apt')
    const dentist = get<{ id: string }>(`SELECT u.id FROM users u WHERE u.practice_id = ? AND u.role = 'dentist' AND u.is_active = 1 ORDER BY u.created_at LIMIT 1`, user.practiceId)?.id ?? null
    run(`INSERT INTO appointments (id, practice_id, branch_id, patient_ref, scheduled_date, scheduled_time, assigned_staff_id, status, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'Scheduled', ?, ?, ?)`,
      apptId, user.practiceId, recall.branch_id, recall.patient_ref, date, time, dentist, user.id, now, now)
    logAppointmentHistory(apptId, null, 'Scheduled', user.id, 'Booked from recall')
    run(`UPDATE recalls SET status = 'Booked', booked_appointment_id = ?, contact_attempts = contact_attempts + 1, last_contact_at = ?, updated_at = ? WHERE id = ?`, apptId, today, now, recall.id)
    message = `Recall booked for ${fmtDate(date)} at ${time}.`
  } else if (outcome === 'Completed') {
    run(`UPDATE recalls SET status = 'Completed', completed_at = ?, contact_attempts = contact_attempts + 1, last_contact_at = ?, updated_at = ? WHERE id = ?`, now, today, now, recall.id)
    message = 'Recall marked completed after attendance.'
  } else {
    run(`UPDATE recalls SET status = ?, contact_attempts = contact_attempts + 1, last_contact_at = ?, updated_at = ? WHERE id = ?`, outcome, today, now, recall.id)
    message = `Recall outcome recorded: ${outcome}.`
  }
  run('INSERT INTO recall_events (id, recall_id, outcome, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('rce'), recall.id, outcome, text(formData, 'note') || null, user.id, now)
  resolveBySource(user.practiceId, ['recall_overdue', 'recall_escalated'], recall.id)
  logActivity(user.practiceId, user, `Recall outcome: ${outcome}`, 'recall', recall.id, recall.patient_ref)
  succeed(formData, message)
}

/* --------------------------------------------------------------- COMPLAINTS */

export async function createComplaint(formData: FormData) {
  const user = await guard('experience.manage', formData)
  const fallback = '/experience'
  const rawRef = text(formData, 'patient_ref')
  if (!rawRef) fail(formData, 'Patient reference is required.', fallback)
  const branchId = assertBranch(user, text(formData, 'branch_id'), formData, fallback)
  const category = text(formData, 'category')
  if (!COMPLAINT_CATEGORIES.includes(category)) fail(formData, 'Select a valid complaint category.', fallback)
  const description = text(formData, 'description')
  if (description.length < 10) fail(formData, 'Describe the complaint in at least 10 characters.', fallback)
  const received = text(formData, 'received_date')
  if (!isDate(received)) fail(formData, 'Enter the date the complaint was received.', fallback)
  const rules = getRules(user.practiceId)
  const patientRef = ensurePatient(user.practiceId, rawRef, branchId)
  const id = newId('cmp')
  const now = nowISO()
  run(`INSERT INTO complaints (id, practice_id, branch_id, patient_ref, category, description, received_date, status, target_date, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'New', ?, ?, ?, ?)`,
    id, user.practiceId, branchId, patientRef, category, description, received, addDays(received, rules.complaint_target_days), user.id, now, now)
  run('INSERT INTO complaint_events (id, complaint_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ce'), id, 'Received', 'Complaint logged', user.id, now)
  notifyRole(user.practiceId, 'manager', null, {
    level: 'ATTENTION', module: 'experience', triggerKey: 'complaint_unassigned', sourceRef: id, branchId,
    title: `New complaint awaiting assignment — ${patientRef}`, message: `${category} complaint received ${fmtDate(received)} needs an owner.`,
  })
  logActivity(user.practiceId, user, 'Logged complaint', 'complaint', id, `${category} — ${patientRef}`)
  succeed(formData, 'Complaint logged. Assign an owner and record the investigation.')
}

export async function updateComplaint(formData: FormData) {
  const user = await guard('experience.manage', formData)
  const complaint = get<{ id: string; branch_id: string; patient_ref: string; status: string; owner_id: string | null; target_date: string | null; resolved_at: string | null; category: string }>(
    'SELECT id, branch_id, patient_ref, status, owner_id, target_date, resolved_at, category FROM complaints WHERE id = ? AND practice_id = ?', text(formData, 'complaint_id'), user.practiceId,
  )
  if (!complaint) fail(formData, 'Complaint not found.')
  assertBranch(user, complaint.branch_id, formData)
  const action = text(formData, 'action')
  const note = text(formData, 'note')
  const now = nowISO()
  let message = ''

  if (action === 'assign') {
    const ownerId = text(formData, 'owner_id')
    const owner = get<{ id: string; full_name: string }>('SELECT id, full_name FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', ownerId, user.practiceId)
    if (!owner) fail(formData, 'Select a valid owner.')
    run(`UPDATE complaints SET owner_id = ?, status = CASE WHEN status = 'New' THEN 'Assigned' ELSE status END, updated_at = ? WHERE id = ?`, owner.id, now, complaint.id)
    run('INSERT INTO complaint_events (id, complaint_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ce'), complaint.id, 'Assigned', `Assigned to ${owner.full_name}`, user.id, now)
    resolveBySource(user.practiceId, ['complaint_unassigned'], complaint.id)
    message = `Complaint assigned to ${owner.full_name}.`
  } else if (action === 'status') {
    const status = text(formData, 'status')
    if (!COMPLAINT_STATUSES.includes(status as (typeof COMPLAINT_STATUSES)[number])) fail(formData, 'Select a valid complaint status.')
    const investigation = text(formData, 'investigation_status')
    run(`UPDATE complaints SET status = ?, investigation_status = COALESCE(NULLIF(?, ''), investigation_status), updated_at = ? WHERE id = ?`,
      status, INVESTIGATION_STATUSES.includes(investigation as (typeof INVESTIGATION_STATUSES)[number]) ? investigation : '', now, complaint.id)
    run('INSERT INTO complaint_events (id, complaint_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ce'), complaint.id, 'Status', note || `Status set to ${status}`, user.id, now)
    message = `Complaint status updated to ${status}.`
  } else if (action === 'resolve') {
    const summary = text(formData, 'resolution_summary')
    if (summary.length < 10) fail(formData, 'Record a resolution summary of at least 10 characters.')
    run(`UPDATE complaints SET status = 'Resolved', resolution_summary = ?, resolved_at = COALESCE(resolved_at, ?), investigation_status = 'Completed', updated_at = ? WHERE id = ?`, summary, now, now, complaint.id)
    run('INSERT INTO complaint_events (id, complaint_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ce'), complaint.id, 'Resolution', summary, user.id, now)
    for (const key of ['complaint_overdue', 'complaint_escalated']) resolveBySource(user.practiceId, [key], complaint.id)
    message = 'Complaint resolved.'
  } else if (action === 'close') {
    run(`UPDATE complaints SET status = 'Closed', resolved_at = COALESCE(resolved_at, ?), closed_at = ?, investigation_status = COALESCE(investigation_status, 'Completed'), updated_at = ? WHERE id = ?`, now, now, now, complaint.id)
    run('INSERT INTO complaint_events (id, complaint_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ce'), complaint.id, 'Closed', note || 'Complaint closed', user.id, now)
    for (const key of ['complaint_overdue', 'complaint_escalated']) resolveBySource(user.practiceId, [key], complaint.id)
    message = 'Complaint closed.'
  } else if (action === 'escalate') {
    run('UPDATE complaints SET escalated = 1, escalated_at = COALESCE(escalated_at, ?), updated_at = ? WHERE id = ?', now, now, complaint.id)
    run('INSERT INTO complaint_events (id, complaint_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ce'), complaint.id, 'Escalated', note || 'Escalated for management attention', user.id, now)
    message = 'Complaint escalated.'
  } else {
    fail(formData, 'Unknown complaint action.')
  }
  logActivity(user.practiceId, user, `Complaint ${action}`, 'complaint', complaint.id, complaint.patient_ref)
  succeed(formData, message)
}

/* ------------------------------------------------------------ SAFETY & IPC */

export async function reportIncident(formData: FormData) {
  const user = await guard('safety.manage', formData)
  const fallback = '/incidents/new'
  const branchId = assertBranch(user, text(formData, 'branch_id'), formData, fallback)
  const category = text(formData, 'category')
  if (!INCIDENT_CATEGORIES.includes(category)) fail(formData, 'Select a valid incident category.', fallback)
  const severity = text(formData, 'severity')
  if (!INCIDENT_SEVERITIES.includes(severity as (typeof INCIDENT_SEVERITIES)[number])) fail(formData, 'Select a valid severity.', fallback)
  const occurredDate = text(formData, 'occurred_date')
  if (!isDate(occurredDate) || occurredDate > todayStr()) fail(formData, 'Enter the date the incident occurred (today or earlier).', fallback)
  const occurredTime = text(formData, 'occurred_time') || '00:00'
  if (!timeIsValid(occurredTime)) fail(formData, 'Enter a valid time.', fallback)
  const description = text(formData, 'description')
  if (description.length < 10) fail(formData, 'Describe what happened in at least 10 characters.', fallback)
  const count = get<{ c: number }>('SELECT COUNT(*) AS c FROM safety_incidents WHERE practice_id = ?', user.practiceId)?.c ?? 0
  const reference = `INC-${1000 + count + 1}`
  const id = newId('inc')
  const now = nowISO()
  run(`INSERT INTO safety_incidents (id, practice_id, branch_id, reference, occurred_at, category, severity, description, immediate_response, reported_by, assigned_investigator, investigation_status, corrective_action_required, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Not started', ?, 'Open', ?, ?)`,
    id, user.practiceId, branchId, reference, `${occurredDate}T${occurredTime}:00.000Z`, category, severity, description, text(formData, 'immediate_response') || null, user.id,
    severity === 'Serious' || severity === 'High' ? user.id : null, formData.get('corrective_action_required') ? 1 : 0, now, now)
  run('INSERT INTO incident_events (id, incident_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ie'), id, 'Reported', 'Incident reported through NiaCare', user.id, now)
  logActivity(user.practiceId, user, `Reported safety incident ${reference}`, 'safety_incident', id, `${severity} — ${category}`)
  runEngine(user.practiceId, new Date(), { force: true })
  redirect(`/incidents/${id}?done=${encodeURIComponent('Incident reported. Serious incidents notify the Owner and Facility Manager straight away.')}`)
}

export async function updateIncident(formData: FormData) {
  const user = await guard('safety.manage', formData)
  const incident = get<{ id: string; branch_id: string; reference: string; status: string; severity: string; investigation_status: string }>(
    'SELECT id, branch_id, reference, status, severity, investigation_status FROM safety_incidents WHERE id = ? AND practice_id = ?', text(formData, 'incident_id'), user.practiceId,
  )
  if (!incident) fail(formData, 'Incident not found.')
  assertBranch(user, incident.branch_id, formData)
  const action = text(formData, 'action')
  const note = text(formData, 'note')
  const now = nowISO()
  let message = ''

  if (action === 'assign') {
    const investigatorId = text(formData, 'assigned_investigator')
    const investigator = get<{ id: string; full_name: string }>('SELECT id, full_name FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', investigatorId, user.practiceId)
    if (!investigator) fail(formData, 'Select a valid investigator.')
    run(`UPDATE safety_incidents SET assigned_investigator = ?, status = CASE WHEN status = 'Open' THEN 'Under investigation' ELSE status END, investigation_status = CASE WHEN investigation_status = 'Not started' THEN 'In progress' ELSE investigation_status END, updated_at = ? WHERE id = ?`, investigator.id, now, incident.id)
    run('INSERT INTO incident_events (id, incident_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ie'), incident.id, 'Assigned', `Investigator assigned: ${investigator.full_name}${note ? ` — ${note}` : ''}`, user.id, now)
    resolveBySource(user.practiceId, ['incident_unassigned'], incident.id)
    message = `Investigator assigned (${investigator.full_name}).`
  } else if (action === 'investigation') {
    const invStatus = text(formData, 'investigation_status')
    if (!INVESTIGATION_STATUSES.includes(invStatus as (typeof INVESTIGATION_STATUSES)[number])) fail(formData, 'Select a valid investigation status.')
    run(`UPDATE safety_incidents SET investigation_status = ?, status = CASE WHEN status = 'Open' AND ? <> 'Not started' THEN 'Under investigation' ELSE status END, assigned_investigator = COALESCE(assigned_investigator, ?), updated_at = ? WHERE id = ?`,
      invStatus, invStatus, user.id, now, incident.id)
    run('INSERT INTO incident_events (id, incident_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ie'), incident.id, 'Investigation', `Investigation ${invStatus.toLowerCase()}${note ? ` — ${note}` : ''}`, user.id, now)
    message = `Investigation updated: ${invStatus}.`
  } else if (action === 'close') {
    const closureNote = text(formData, 'note')
    if (closureNote.length < 10) fail(formData, 'Record the investigation outcome (at least 10 characters) before closing.')
    run(`UPDATE safety_incidents SET status = 'Closed', investigation_status = 'Completed', closure_date = ?, updated_at = ? WHERE id = ?`, todayStr(), now, incident.id)
    run('INSERT INTO incident_events (id, incident_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ie'), incident.id, 'Closed', closureNote, user.id, now)
    for (const key of ['incident_serious', 'incident_investigation', 'incident_unassigned']) resolveBySource(user.practiceId, [key], incident.id)
    message = `Incident ${incident.reference} closed.`
  } else if (action === 'comment') {
    if (!note) fail(formData, 'Write a note to add to the investigation timeline.')
    run('INSERT INTO incident_events (id, incident_id, kind, note, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)', newId('ie'), incident.id, 'Note', note, user.id, now)
    run('UPDATE safety_incidents SET updated_at = ? WHERE id = ?', now, incident.id)
    message = 'Note added to the investigation timeline.'
  } else {
    fail(formData, 'Unknown incident action.')
  }
  logActivity(user.practiceId, user, `Incident ${action} (${incident.reference})`, 'safety_incident', incident.id)
  runEngine(user.practiceId, new Date(), { force: true })
  succeed(formData, message, `/incidents/${incident.id}`)
}

export async function saveIpcItem(formData: FormData) {
  const user = await guard('safety.manage', formData)
  const itemId = text(formData, 'item_id')
  const item = get<{ id: string; ipc_audit_id: string; result: string | null; audit_status: string; period_label: string; domain: string; name: string; branch_id: string | null }>(
    `SELECT i.id, i.ipc_audit_id, i.result, a.status AS audit_status, a.period_label, a.branch_id, c.domain, c.name
     FROM ipc_audit_items i JOIN ipc_audits a ON a.id = i.ipc_audit_id JOIN ipc_checklist_items c ON c.id = i.checklist_item_id
     WHERE i.id = ? AND a.practice_id = ?`, itemId, user.practiceId,
  )
  if (!item) fail(formData, 'Checklist item not found.')
  if (item.audit_status === 'Completed') fail(formData, 'This IPC audit is already completed and cannot be edited.')
  const result = text(formData, 'result')
  if (!['Compliant', 'Partially compliant', 'Non-compliant', 'NA'].includes(result)) fail(formData, 'Select a valid assessment result.')
  const riskRaw = text(formData, 'risk_level')
  const risk = ['Low', 'Medium', 'High'].includes(riskRaw) ? riskRaw : null
  const finding = text(formData, 'finding') || null
  if (result === 'Non-compliant' && !finding) fail(formData, 'Record the finding for a non-compliant checklist item.')
  const correctiveRequired = ['Non-compliant', 'Partially compliant'].includes(result)
  const assignee = text(formData, 'assigned_to') || null
  let dueDate = text(formData, 'due_date') || null
  if (dueDate && !isDate(dueDate)) fail(formData, 'Enter a valid corrective action due date.')
  const now = nowISO()
  run(`UPDATE ipc_audit_items SET result = ?, finding = ?, risk_level = ?, corrective_action_required = ?, assigned_to = ?, due_date = ?, assessed_by = ?, assessed_at = ?, updated_at = ? WHERE id = ?`,
    result, finding, correctiveRequired ? (risk ?? 'Medium') : null, correctiveRequired ? 1 : 0, assignee, dueDate, user.id, now, now, item.id)
  if (item.audit_status === 'Scheduled') run(`UPDATE ipc_audits SET status = 'In progress' WHERE id = ?`, item.ipc_audit_id)

  // Generate a corrective action for a non-compliant or partially compliant item when none is linked yet.
  if (correctiveRequired) {
    const existing = get<{ id: string }>(`SELECT id FROM management_actions WHERE practice_id = ? AND source = 'IPC finding' AND source_ref = ?`, user.practiceId, item.id)
    if (!existing) {
      if (!dueDate) dueDate = addDays(todayStr(), 14)
      const responsible = assignee
        ? get<{ id: string }>('SELECT id FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', assignee, user.practiceId)?.id ?? null
        : user.id
      run(`INSERT INTO management_actions (id, practice_id, branch_id, kind, title, description, source, source_ref, module, responsible_id, priority, created_date, due_date, status, expected_improvement, created_by, updated_at)
           VALUES (?, ?, ?, 'corrective', ?, ?, 'IPC finding', ?, 'safety', ?, ?, ?, ?, ?, ?, ?, ?)`,
        newId('act'), user.practiceId, item.branch_id, `IPC corrective action — ${item.name}`, `Corrective action raised from the ${item.period_label} IPC audit (${item.domain}). Finding: ${finding ?? result}.`, item.id,
        responsible, risk === 'High' ? 'High' : 'Medium', now, dueDate, responsible ? 'Assigned' : 'Open', `Checklist item “${item.name}” assessed compliant at the next IPC audit`, user.id, now)
    }
  }
  resolveBySource(user.practiceId, ['ipc_finding_unactioned'], item.id)
  logActivity(user.practiceId, user, `IPC checklist item assessed: ${result}`, 'ipc_audit_item', item.id, item.name)
  succeed(formData, `${item.name} assessed as ${result}.`, `/ipc-audits/${item.ipc_audit_id}`)
}

export async function completeIpcAudit(formData: FormData) {
  const user = await guard('safety.manage', formData)
  const ipcAuditId = text(formData, 'ipc_audit_id')
  const audit = get<{ id: string; status: string; period_label: string }>('SELECT id, status, period_label FROM ipc_audits WHERE id = ? AND practice_id = ?', ipcAuditId, user.practiceId)
  if (!audit) fail(formData, 'IPC audit not found.')
  if (audit.status === 'Completed') fail(formData, 'This IPC audit is already completed.')
  const pending = get<{ c: number }>('SELECT COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND (result IS NULL OR result = \'\')', ipcAuditId)?.c ?? 0
  if (pending > 0) fail(formData, `Assess every checklist item before completing the audit (${pending} remaining).`)
  completeIpcAuditRow(ipcAuditId, user.id)
  logActivity(user.practiceId, user, `Completed IPC audit ${audit.period_label}`, 'ipc_audit', ipcAuditId)
  runEngine(user.practiceId, new Date(), { force: true })
  redirect(`/ipc-audits/${ipcAuditId}?done=${encodeURIComponent('IPC audit completed. Findings feed the Safety & IPC intelligence card.')}`)
}
