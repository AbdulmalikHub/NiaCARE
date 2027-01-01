'use server'

import { allowedBranchIds, can, logActivity, requireUser, type SessionUser } from '@/lib/auth'
import { get, run } from '@/lib/db'
import { newId } from '@/lib/ids'
import { addDays, isDateOnly, nowISO, todayStr } from '@/lib/dates'
import { fail, int, safeReturn, succeed, text } from '@/lib/actions-util'

async function guard(formData: FormData): Promise<SessionUser> {
  const user = await requireUser()
  if (!can(user, 'specialised.manage')) fail(formData, 'Your role does not include permission to manage specialised tracking cases.')
  return user
}

type PatientRef = { id: string; reference: string; home_branch_id: string | null }

function resolvePatient(user: SessionUser, formData: FormData): PatientRef {
  const patient = get<PatientRef>(
    'SELECT id, reference, home_branch_id FROM patients WHERE id = ? AND practice_id = ?',
    text(formData, 'patient_id'), user.practiceId,
  )
  if (!patient) fail(formData, 'Select a patient registered at this practice.')
  return patient
}

function branchFor(user: SessionUser, patient: PatientRef, formData: FormData) {
  const allowed = allowedBranchIds(user)
  if (patient.home_branch_id && allowed.includes(patient.home_branch_id)) return patient.home_branch_id
  if (allowed[0]) return allowed[0]
  fail(formData, 'You do not have access to an active branch for this patient.')
}

function resolvePlan(user: SessionUser, patient: PatientRef, formData: FormData) {
  const planId = text(formData, 'treatment_plan_id')
  if (!planId) return null
  const plan = get<{ id: string }>(
    'SELECT id FROM treatment_plans WHERE id = ? AND practice_id = ? AND patient_ref = ?',
    planId, user.practiceId, patient.reference,
  )
  if (!plan) fail(formData, 'The selected treatment plan does not belong to this patient.')
  return plan.id
}

/* ------------------------------------------------------------------ ROOT CANAL */

export async function startRootCanalCase(formData: FormData) {
  const user = await guard(formData)
  const patient = resolvePatient(user, formData)
  const tooth = text(formData, 'tooth_number')
  if (!/^\d{2}$/.test(tooth)) fail(formData, 'Enter the tooth number as two digits (for example 36 or 46).')
  const planned = int(formData, 'planned_sessions')
  if (planned == null || planned < 1 || planned > 12) fail(formData, 'Planned sessions must be between 1 and 12.')
  const nextDate = text(formData, 'next_session_date')
  if (nextDate && !isDateOnly(nextDate)) fail(formData, 'Enter a valid next session date.')
  const planId = resolvePlan(user, patient, formData)
  const branchId = branchFor(user, patient, formData)
  const id = newId('rc')
  const now = nowISO()
  run(
    `INSERT INTO root_canal_cases (id, practice_id, branch_id, patient_ref, treatment_plan_id, tooth_number, planned_sessions, next_session_date, status, notes, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?)`,
    id, user.practiceId, branchId, patient.reference, planId, tooth, planned, nextDate || addDays(todayStr(), 7), text(formData, 'notes') || null, user.id, now, now,
  )
  logActivity(user.practiceId, user, 'Started root canal tracking case', 'root_canal_case', id, `${patient.reference} · tooth ${tooth}`)
  succeed(formData, `Root canal case started for ${patient.reference}, tooth ${tooth}.`, safeReturn(formData, '/root-canal'))
}

export async function logRootCanalSession(formData: FormData) {
  const user = await guard(formData)
  const caseId = text(formData, 'case_id')
  const rcCase = get<{ id: string; patient_ref: string; tooth_number: string; planned_sessions: number; status: string }>(
    'SELECT id, patient_ref, tooth_number, planned_sessions, status FROM root_canal_cases WHERE id = ? AND practice_id = ?',
    caseId, user.practiceId,
  )
  if (!rcCase) fail(formData, 'That root canal case could not be found.', safeReturn(formData, '/root-canal'))
  if (rcCase.status !== 'Active') fail(formData, 'This case is already completed. Completed cases keep their recorded sessions.', safeReturn(formData, '/root-canal'))

  const procedure = text(formData, 'procedure_done')
  if (procedure.length < 3) fail(formData, 'Describe the procedure performed in this session.', safeReturn(formData, '/root-canal'))
  const sessionDate = text(formData, 'session_date') || todayStr()
  if (!isDateOnly(sessionDate) || sessionDate > todayStr()) fail(formData, 'Session date cannot be in the future.', safeReturn(formData, '/root-canal'))
  const final = text(formData, 'final') === 'yes'
  const nextDate = text(formData, 'next_session_date')
  if (!final && (!nextDate || !isDateOnly(nextDate) || nextDate < sessionDate)) fail(formData, 'Enter the next session date, on or after this session.', safeReturn(formData, '/root-canal'))

  const done = get<{ c: number }>('SELECT COUNT(*) AS c FROM root_canal_sessions WHERE case_id = ?', caseId)?.c ?? 0
  const sessionNumber = done + 1
  if (!final && sessionNumber >= rcCase.planned_sessions) {
    fail(formData, `This case planned ${rcCase.planned_sessions} sessions. Mark this session as the final one, or record a new planned-session count first.`, safeReturn(formData, '/root-canal'))
  }

  run(
    `INSERT INTO root_canal_sessions (id, case_id, provider_id, session_number, session_date, procedure_done, next_session_date, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('rcs'), caseId, user.id, sessionNumber, sessionDate, procedure, final ? null : nextDate, text(formData, 'notes') || null, user.id, nowISO(),
  )
  run(
    `UPDATE root_canal_cases SET status = ?, next_session_date = ?, updated_at = ?, completed_at = ? WHERE id = ?`,
    final ? 'Completed' : 'Active', final ? null : nextDate, nowISO(), final ? `${sessionDate}T23:59:59.000Z` : null, caseId,
  )
  logActivity(user.practiceId, user, final ? 'Completed root canal case' : 'Logged root canal session', 'root_canal_case', caseId, `${rcCase.patient_ref} · tooth ${rcCase.tooth_number} · session ${sessionNumber}`)
  succeed(formData, final ? 'Final session logged and case marked completed.' : `Session ${sessionNumber} logged.`, safeReturn(formData, '/root-canal'))
}

/* ---------------------------------------------------------------------- BRACES */

export async function startBracesCase(formData: FormData) {
  const user = await guard(formData)
  const patient = resolvePatient(user, formData)
  const startDate = text(formData, 'treatment_start_date') || todayStr()
  if (!isDateOnly(startDate) || startDate > todayStr()) fail(formData, 'Enter a valid treatment start date on or before today.')
  const duration = int(formData, 'expected_duration_months')
  if (duration == null || duration < 3 || duration > 48) fail(formData, 'Expected duration must be between 3 and 48 months.')
  const stage = text(formData, 'current_stage')
  if (stage.length < 3) fail(formData, 'Enter the current stage of treatment.')
  const nextReview = text(formData, 'next_review_date')
  if (nextReview && !isDateOnly(nextReview)) fail(formData, 'Enter a valid next review date.')
  const planId = resolvePlan(user, patient, formData)
  const branchId = branchFor(user, patient, formData)
  const id = newId('bc')
  const now = nowISO()
  run(
    `INSERT INTO braces_cases (id, practice_id, branch_id, patient_ref, treatment_plan_id, treatment_start_date, expected_duration_months, current_stage, next_review_date, status, notes, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, ?, ?, ?)`,
    id, user.practiceId, branchId, patient.reference, planId, startDate, duration, stage, nextReview || addDays(todayStr(), 30), text(formData, 'notes') || null, user.id, now, now,
  )
  logActivity(user.practiceId, user, 'Started braces tracking case', 'braces_case', id, `${patient.reference} · ${duration} months`)
  succeed(formData, `Braces case started for ${patient.reference}.`, safeReturn(formData, '/braces'))
}

export async function logBracesVisit(formData: FormData) {
  const user = await guard(formData)
  const caseId = text(formData, 'case_id')
  const bracesCase = get<{ id: string; patient_ref: string; status: string }>(
    'SELECT id, patient_ref, status FROM braces_cases WHERE id = ? AND practice_id = ?',
    caseId, user.practiceId,
  )
  if (!bracesCase) fail(formData, 'That braces case could not be found.', safeReturn(formData, '/braces'))
  if (bracesCase.status !== 'Active') fail(formData, 'This case is completed. Completed cases keep their recorded visits.', safeReturn(formData, '/braces'))

  const adjustment = text(formData, 'adjustment_performed')
  if (adjustment.length < 3) fail(formData, 'Describe the adjustment performed at this visit.', safeReturn(formData, '/braces'))
  const visitDate = text(formData, 'visit_date') || todayStr()
  if (!isDateOnly(visitDate) || visitDate > todayStr()) fail(formData, 'Visit date cannot be in the future.', safeReturn(formData, '/braces'))
  const stage = text(formData, 'current_stage')
  if (stage.length < 3) fail(formData, 'Enter the current stage of treatment.', safeReturn(formData, '/braces'))
  const final = text(formData, 'final') === 'yes'
  const nextReview = text(formData, 'next_review_date')
  if (!final && (!nextReview || !isDateOnly(nextReview) || nextReview < visitDate)) fail(formData, 'Enter the next review date, on or after this visit.', safeReturn(formData, '/braces'))

  run(
    `INSERT INTO braces_visits (id, case_id, provider_id, visit_date, adjustment_performed, next_review_date, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('bv'), caseId, user.id, visitDate, adjustment, final ? null : nextReview, text(formData, 'notes') || null, user.id, nowISO(),
  )
  run(
    `UPDATE braces_cases SET current_stage = ?, status = ?, next_review_date = ?, updated_at = ?, completed_at = ? WHERE id = ?`,
    stage, final ? 'Completed' : 'Active', final ? null : nextReview, nowISO(), final ? `${visitDate}T23:59:59.000Z` : null, caseId,
  )
  logActivity(user.practiceId, user, final ? 'Completed braces case' : 'Logged braces review visit', 'braces_case', caseId, `${bracesCase.patient_ref} · ${stage}`)
  succeed(formData, final ? 'Visit logged and the case marked completed.' : 'Review visit logged.', safeReturn(formData, '/braces'))
}
