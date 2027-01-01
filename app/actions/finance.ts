'use server'

import { can, getScope, logActivity, requireUser } from '@/lib/auth'
import { get, run } from '@/lib/db'
import { newId } from '@/lib/ids'
import { isDate, ensurePatient, fail, succeed, text, num } from '@/lib/actions-util'
import { PAYMENT_METHODS } from '@/lib/constants'
import { nowISO, todayStr } from '@/lib/dates'

/** Records a patient payment in KES against the facility currently in scope. */
export async function recordPatientPayment(formData: FormData) {
  const user = await requireUser()
  if (!can(user, 'finance.manage')) fail(formData, 'Your role does not include permission to record payments.', '/finance')
  const scope = await getScope(user)

  const facilityId = scope.branchId ?? text(formData, 'branch_id')
  if (!facilityId || !scope.allowed.includes(facilityId)) fail(formData, 'Select the facility this payment belongs to.', '/finance')

  const reference = text(formData, 'patient_ref')
  if (reference.length < 2) fail(formData, 'Enter the patient reference (for example PT-1001).', '/finance')
  const amount = num(formData, 'amount')
  if (amount == null || !Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    fail(formData, 'Enter a payment amount in KES between 1 and 10,000,000.', '/finance')
  }
  const method = text(formData, 'method')
  if (!PAYMENT_METHODS.includes(method as (typeof PAYMENT_METHODS)[number])) fail(formData, 'Select a valid payment method.', '/finance')
  const receivedDate = text(formData, 'received_date') || todayStr()
  if (!isDate(receivedDate)) fail(formData, 'Enter a valid payment date.', '/finance')

  const planId = text(formData, 'treatment_plan_id') || null
  if (planId) {
    const plan = get<{ id: string }>('SELECT id FROM treatment_plans WHERE id = ? AND practice_id = ? AND branch_id = ?', planId, user.practiceId, facilityId)
    if (!plan) fail(formData, 'That treatment plan does not belong to the selected facility.', '/finance')
  }

  const patientRef = ensurePatient(user.practiceId, reference, facilityId)
  const id = newId('ppay')
  run(
    `INSERT INTO patient_payments (id, practice_id, branch_id, patient_ref, treatment_plan_id, amount_kes, method, reference, received_date, received_by, notes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, user.practiceId, facilityId, patientRef, planId, Math.round(amount), method, text(formData, 'reference') || null,
    receivedDate, user.id, text(formData, 'notes') || null, nowISO(),
  )
  logActivity(user.practiceId, user, 'Recorded a patient payment', 'patient_payment', id, `${patientRef} · ${method} · KES ${Math.round(amount).toLocaleString('en-KE')}`)
  succeed(formData, `Payment of KES ${Math.round(amount).toLocaleString('en-KE')} recorded for ${patientRef}.`, '/finance')
}
