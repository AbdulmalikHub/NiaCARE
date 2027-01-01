import { all, get } from './db'

export type PatientRow = {
  id: string
  practice_id: string
  reference: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  date_of_birth: string | null
  gender: string | null
  payment_type: string | null
  home_branch_id: string | null
  home_branch_name?: string | null
  created_at: string
}

export function patientName(patient?: { first_name?: string | null; last_name?: string | null; reference?: string | null } | null) {
  if (!patient) return 'Unknown patient'
  const name = [patient.first_name, patient.last_name].filter(Boolean).join(' ').trim()
  return name || patient.reference || 'Unnamed patient'
}

export function patientInitials(patient?: { first_name?: string | null; last_name?: string | null; reference?: string | null } | null) {
  const name = patientName(patient)
  const parts = name.split(/[\s-]+/).filter(Boolean)
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

export function findPatient(practiceId: string, id: string) {
  return get<PatientRow>(
    `SELECT p.id, p.practice_id, p.reference, p.first_name, p.last_name, p.phone, p.email, p.date_of_birth, p.gender, p.payment_type,
       p.home_branch_id, b.name AS home_branch_name, p.created_at
     FROM patients p LEFT JOIN branches b ON b.id = p.home_branch_id
     WHERE p.practice_id = ? AND p.id = ?`,
    practiceId, id,
  )
}

/** Map from patient reference (PT-1001) to the patient record id, for linking lists that store only the reference. */
export function patientIdByRef(practiceId: string, references: string[]) {
  const map = new Map<string, string>()
  const unique = Array.from(new Set(references.filter(Boolean)))
  if (unique.length === 0) return map
  const clause = `SELECT reference, id FROM patients WHERE practice_id = ? AND reference IN (${unique.map(() => '?').join(', ')})`
  for (const row of all<{ reference: string; id: string }>(clause, practiceId, ...unique)) map.set(row.reference, row.id)
  return map
}

export const JOURNEY_STAGES = [
  'Plan created',
  'Plan presented',
  'Patient decision',
  'Appointment booked',
  'Treatment delivery',
  'Completed',
] as const

/** Position of a treatment plan on the six-stage patient journey, derived from the plan status. */
export function journeyFor(status: string) {
  switch (status) {
    case 'Presented':
      return { index: 1, blocked: false }
    case 'Deferred':
    case 'Declined':
      return { index: 2, blocked: true }
    case 'Accepted':
    case 'Partially accepted':
      return { index: 2, blocked: false }
    case 'Scheduled':
      return { index: 3, blocked: false }
    case 'Started':
      return { index: 4, blocked: false }
    case 'Completed':
      return { index: 5, blocked: false }
    default:
      return { index: 0, blocked: false }
  }
}

/** Journey snapshot for a patient: the most advanced plan determines the headline status. */
export function patientJourneyStatus(statuses: string[]) {
  if (statuses.length === 0) return { label: 'No plan', tone: 'neutral' as const }
  if (statuses.some((s) => s === 'Started' || s === 'Scheduled')) return { label: 'In treatment', tone: 'info' as const }
  if (statuses.some((s) => s === 'Accepted' || s === 'Partially accepted')) return { label: 'Accepted', tone: 'primary' as const }
  if (statuses.every((s) => s === 'Completed')) return { label: 'Completed', tone: 'good' as const }
  if (statuses.some((s) => s === 'Presented')) return { label: 'Awaiting decision', tone: 'warning' as const }
  if (statuses.some((s) => s === 'Deferred' || s === 'Declined')) return { label: 'Not proceeding', tone: 'critical' as const }
  return { label: 'Active', tone: 'neutral' as const }
}

export function monthsBetween(from: string, to: string) {
  const start = new Date(`${from.slice(0, 10)}T00:00:00Z`).getTime()
  const end = new Date(`${to.slice(0, 10)}T00:00:00Z`).getTime()
  if (Number.isNaN(start) || Number.isNaN(end)) return 0
  return Math.max(0, Math.round((end - start) / (30 * 86_400_000)))
}
