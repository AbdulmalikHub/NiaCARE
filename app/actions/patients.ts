'use server'

import { redirect } from 'next/navigation'
import { allowedBranchIds, can, logActivity, requireUser, type SessionUser } from '@/lib/auth'
import { all, get, run } from '@/lib/db'
import { newId } from '@/lib/ids'
import { nowISO, todayStr } from '@/lib/dates'
import { PATIENT_GENDERS, PATIENT_PAYMENT_TYPES } from '@/lib/constants'
import { fail, isDate, isEmail, succeed, text } from '@/lib/actions-util'

async function guard(formData: FormData): Promise<SessionUser> {
  const user = await requireUser()
  if (!can(user, 'patients.manage')) fail(formData, 'Your role does not include permission to manage patient records.')
  return user
}

function nextReference(practiceId: string) {
  const rows = all<{ reference: string }>(`SELECT reference FROM patients WHERE practice_id = ?`, practiceId)
  let max = 1000
  for (const row of rows) {
    const match = /^PT-(\d+)$/i.exec(row.reference)
    if (match) max = Math.max(max, Number(match[1]))
  }
  return `PT-${max + 1}`
}

function readDetails(formData: FormData) {
  const firstName = text(formData, 'first_name')
  const lastName = text(formData, 'last_name')
  const phone = text(formData, 'phone')
  const email = text(formData, 'email').toLowerCase()
  const dob = text(formData, 'date_of_birth')
  const gender = text(formData, 'gender')
  const paymentType = text(formData, 'payment_type')
  if (firstName.length < 2) fail(formData, 'Enter the patient’s first name.', '/patients')
  if (lastName.length < 2) fail(formData, 'Enter the patient’s last name.', '/patients')
  if (phone.replace(/\D/g, '').length < 9) fail(formData, 'Enter a valid phone number for the patient.', '/patients')
  if (email && !isEmail(email)) fail(formData, 'Enter a valid email address or leave it blank.', '/patients')
  if (dob && (!isDate(dob) || dob >= todayStr())) fail(formData, 'Enter a valid date of birth in the past.', '/patients')
  if (gender && !PATIENT_GENDERS.includes(gender as (typeof PATIENT_GENDERS)[number])) fail(formData, 'Select a valid gender.', '/patients')
  if (!PATIENT_PAYMENT_TYPES.includes(paymentType as (typeof PATIENT_PAYMENT_TYPES)[number])) fail(formData, 'Select how the patient pays.', '/patients')
  return { firstName, lastName, phone, email: email || null, dob: dob || null, gender: gender || null, paymentType }
}

export async function createPatient(formData: FormData) {
  const user = await guard(formData)
  const d = readDetails(formData)
  const branchInput = text(formData, 'branch_id')
  const allowed = allowedBranchIds(user)
  const branchId = branchInput && allowed.includes(branchInput) ? branchInput : allowed[0] ?? null
  if (!branchId) fail(formData, 'This practice has no active branch yet. Add a branch before registering patients.', '/patients')

  const id = newId('pat')
  const reference = nextReference(user.practiceId)
  run(
    `INSERT INTO patients (id, practice_id, reference, first_name, last_name, phone, email, date_of_birth, gender, payment_type, home_branch_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, user.practiceId, reference, d.firstName, d.lastName, d.phone, d.email, d.dob, d.gender, d.paymentType, branchId, nowISO(),
  )
  logActivity(user.practiceId, user, 'Registered patient', 'patient', id, `${d.firstName} ${d.lastName} · ${reference}`)
  redirect(`/patients/${id}?done=${encodeURIComponent(`${d.firstName} ${d.lastName} registered as ${reference}.`)}`)
}

export async function updatePatientDetails(formData: FormData) {
  const user = await guard(formData)
  const patientId = text(formData, 'patient_id')
  const patient = get<{ id: string }>('SELECT id FROM patients WHERE id = ? AND practice_id = ?', patientId, user.practiceId)
  if (!patient) fail(formData, 'Patient record not found.', '/patients')
  const d = readDetails(formData)
  run(
    `UPDATE patients SET first_name = ?, last_name = ?, phone = ?, email = ?, date_of_birth = ?, gender = ?, payment_type = ? WHERE id = ? AND practice_id = ?`,
    d.firstName, d.lastName, d.phone, d.email, d.dob, d.gender, d.paymentType, patientId, user.practiceId,
  )
  logActivity(user.practiceId, user, 'Updated patient details', 'patient', patientId, `${d.firstName} ${d.lastName}`)
  succeed(formData, 'Patient details saved.', `/patients/${patientId}`)
}
