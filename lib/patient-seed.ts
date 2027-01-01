import { all, get, run, tx } from './db'
import { newId } from './ids'
import { addDays, nowISO, todayStr } from './dates'
import { DEFAULT_ROLE_PERMISSIONS, LATE_PERMISSION_DEFAULTS, ROLES } from './constants'

const FIRST_NAMES_FEMALE = [
  'Amina', 'Grace', 'Halima', 'Faith', 'Ngozi', 'Aisha', 'Zainab', 'Esther', 'Chiamaka', 'Ifeoma', 'Funmi', 'Cynthia',
  'Mercy', 'Naomi', 'Blessing', 'Rukayat', 'Adaeze', 'Yetunde', 'Kemi', 'Chidinma', 'Damilola', 'Rose', 'Beatrice', 'Hauwa', 'Temitope',
]
const FIRST_NAMES_MALE = [
  'Daniel', 'Musa', 'Tobi', 'Kevin', 'Brian', 'Peter', 'Samuel', 'Joseph', 'David', 'Elijah', 'Hassan', 'Dennis', 'Collins', 'Victor',
  'Felix', 'Martin', 'George', 'Patrick', 'Kelvin', 'Moses', 'Anthony', 'James', 'Stephen', 'Eric', 'Chinedu',
]
const SURNAMES = [
  'Okafor', 'Mensah', 'Adeyemi', 'Balogun', 'Nwosu', 'Sani', 'Bello', 'Obi', 'Eze', 'Okonkwo', 'Adeleke', 'Olawale', 'Umeh', 'Chukwu',
  'Ismail', 'Abubakar', 'Akinola', 'Ogunleye', 'Onyeka', 'Ojo', 'Adebayo', 'Danjuma', 'Mbah', 'Salami', 'Oladipo', 'Nwachukwu', 'Yakubu',
  'Ibrahim', 'Obi', 'Oluwole', 'Nnamdi', 'Ekpo',
]
const PAYMENT_MIX = [
  'Cash', 'Cash', 'Cash', 'Cash', 'M-Pesa', 'M-Pesa', 'M-Pesa', 'Private insurance', 'Private insurance',
  'SHA / NHIF', 'Corporate scheme', 'Corporate scheme',
]

function hashString(value: string) {
  let h = 2166136261
  for (let i = 0; i < value.length; i++) {
    h ^= value.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

function rng(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export type PatientDemographics = {
  first_name: string
  last_name: string
  phone: string
  email: string | null
  date_of_birth: string
  gender: string
  payment_type: string
}

/** Stable, realistic demographics for a seeded patient record. Same seed always returns the same person. */
export function generateDemographics(seed: string): PatientDemographics {
  const rand = rng(hashString(seed))
  const gender = rand() < 0.54 ? 'Female' : 'Male'
  const first = gender === 'Female'
    ? FIRST_NAMES_FEMALE[Math.floor(rand() * FIRST_NAMES_FEMALE.length)]
    : FIRST_NAMES_MALE[Math.floor(rand() * FIRST_NAMES_MALE.length)]
  const last = SURNAMES[Math.floor(rand() * SURNAMES.length)]
  const phone = `+254 7${['1', '2', '4', '5'][Math.floor(rand() * 4)]}${Math.floor(rand() * 9)} ${String(Math.floor(rand() * 900) + 100)} ${String(Math.floor(rand() * 9000) + 1000)}`
  const email = rand() < 0.42 ? `${first.toLowerCase()}.${last.toLowerCase()}@example.co.ke` : null
  const age = Math.floor(rand() * 60) + 6
  const year = new Date().getUTCFullYear() - age
  const month = String(Math.floor(rand() * 12) + 1).padStart(2, '0')
  const day = String(Math.floor(rand() * 27) + 1).padStart(2, '0')
  return {
    first_name: first,
    last_name: last,
    phone,
    email,
    date_of_birth: `${year}-${month}-${day}`,
    gender,
    payment_type: PAYMENT_MIX[Math.floor(rand() * PAYMENT_MIX.length)],
  }
}

function claimOnce(key: string) {
  const existing = get<{ value: string }>('SELECT value FROM app_meta WHERE key = ?', key)
  if (existing) return false
  run('INSERT INTO app_meta (key, value) VALUES (?, ?)', key, nowISO())
  return true
}

/**
 * One-time: give the patient records that existed before demographics were captured a name, phone
 * and payment type so the Patient Journey screens are usable. Patients registered afterwards are
 * never touched — their details come from the registration form or from editing the record.
 */
export function backfillPatientDemographics() {
  if (!claimOnce('migration.patient_demographics')) return
  const rows = all<{ id: string; practice_id: string; reference: string }>(
    `SELECT id, practice_id, reference FROM patients WHERE first_name IS NULL OR first_name = ''`,
  )
  if (rows.length === 0) return
  tx(() => {
    for (const row of rows) {
      const d = generateDemographics(`${row.practice_id}:${row.reference}`)
      run(
        `UPDATE patients SET first_name = ?, last_name = ?, phone = ?, email = ?, date_of_birth = ?, gender = ?, payment_type = ?
         WHERE id = ? AND (first_name IS NULL OR first_name = '')`,
        d.first_name, d.last_name, d.phone, d.email, d.date_of_birth, d.gender, d.payment_type, row.id,
      )
    }
  })
}

/** One-time: give existing practices the permissions that were introduced with the Patient Journey and tracking modules. */
export function applyLatePermissionDefaults() {
  if (!claimOnce('migration.late_permissions')) return
  const practices = all<{ id: string }>('SELECT id FROM practices WHERE is_platform = 0')
  tx(() => {
    for (const practice of practices) {
      for (const permission of LATE_PERMISSION_DEFAULTS) {
        for (const role of ROLES) {
          const existing = get<{ permission: string }>(
            'SELECT permission FROM role_permissions WHERE practice_id = ? AND role = ? AND permission = ?',
            practice.id, role.id, permission,
          )
          if (existing) continue
          const allowed = DEFAULT_ROLE_PERMISSIONS[role.id].includes(permission) ? 1 : 0
          run('INSERT INTO role_permissions (practice_id, role, permission, allowed) VALUES (?, ?, ?, ?)', practice.id, role.id, permission, allowed)
        }
      }
    }
  })
}

/** One-time: give existing practices the finance permission introduced with revenue & payments. */
export function applyFinancePermission() {
  if (!claimOnce('migration.finance_permission')) return
  const practices = all<{ id: string }>('SELECT id FROM practices WHERE is_platform = 0')
  tx(() => {
    for (const practice of practices) {
      for (const role of ROLES) {
        const allowed = DEFAULT_ROLE_PERMISSIONS[role.id].includes('finance.manage') ? 1 : 0
        run(
          `INSERT INTO role_permissions (practice_id, role, permission, allowed) VALUES (?, ?, 'finance.manage', ?)
           ON CONFLICT(practice_id, role, permission) DO NOTHING`,
          practice.id, role.id, allowed,
        )
      }
    }
  })
}

const ROOT_CANAL_PROCEDURES = [
  'Access opening + pulp extirpation',
  'Canal cleaning and shaping',
  'Intracanal medicament placement',
  'Master cone fit + obturation',
  'Final restoration and review',
]
const BRACES_ADJUSTMENTS = [
  'Archwire tension adjustment',
  'Spacer placement and band fitting',
  'Bracket repositioning and new wire',
  'Elastic chain change, space closure',
  'Progress review and retention assessment',
]

/**
 * Demo facilities only: derive root canal and braces tracking cases from the treatment plans that
 * are already in the database, so the Specialised Tracking screens show a working workflow on the
 * sample practice. Real facilities always start with empty trackers and create their own cases.
 */
export function seedDemoSpecialisedCases() {
  if (!claimOnce('migration.demo_specialised_cases')) return
  const demoPractices = all<{ id: string }>('SELECT id FROM practices WHERE is_demo = 1')
  if (demoPractices.length === 0) return
  const today = todayStr()

  for (const practice of demoPractices) {
    const hasCases = get<{ c: number }>(
      'SELECT (SELECT COUNT(*) FROM root_canal_cases WHERE practice_id = ?) + (SELECT COUNT(*) FROM braces_cases WHERE practice_id = ?) AS c',
      practice.id, practice.id,
    )?.c ?? 0
    if (hasCases > 0) continue

    const dentists = all<{ id: string }>(`SELECT id FROM users WHERE practice_id = ? AND role = 'dentist' AND is_active = 1 ORDER BY created_at`, practice.id)
    if (dentists.length === 0) continue
    const provider = (i: number) => dentists[i % dentists.length].id

    const endoPatients = all<{ patient_ref: string; branch_id: string; plan_date: string }>(
      `SELECT patient_ref, branch_id, MAX(plan_date) AS plan_date FROM treatment_plans WHERE practice_id = ? AND category = 'Endodontic'
       GROUP BY patient_ref ORDER BY MAX(plan_date) DESC LIMIT 9`,
      practice.id,
    )
    const orthoPatients = all<{ patient_ref: string; branch_id: string; plan_date: string }>(
      `SELECT patient_ref, branch_id, MAX(plan_date) AS plan_date FROM treatment_plans WHERE practice_id = ? AND category = 'Orthodontic'
       GROUP BY patient_ref ORDER BY MAX(plan_date) DESC LIMIT 6`,
      practice.id,
    )

    tx(() => {
      // ---------- Root canal tracker: five completed cases and four active multi-session cases ----------
      let seq = 0
      endoPatients.forEach((row, index) => {
        const rand = rng(hashString(`rc:${practice.id}:${row.patient_ref}`))
        const completed = index < 5
        const caseId = newId('rc')
        const tooth = `${1 + Math.floor(rand() * 4)}${[1, 2, 3, 4, 6, 7][Math.floor(rand() * 6)]}`
        const planned = 3 + Math.floor(rand() * 2)
        const logged = completed ? planned : index % 2 === 0 ? 1 : 2
        const startDate = completed
          ? addDays(today, -(logged * 14 + 7 + Math.floor(rand() * 90)))
          : addDays(today, -(14 + Math.floor(rand() * 21)))
        const nextSession = completed ? null : addDays(today, index === 5 ? -3 : index === 6 ? -1 : 4 + Math.floor(rand() * 10))
        seq++
        run(
          `INSERT INTO root_canal_cases (id, practice_id, branch_id, patient_ref, treatment_plan_id, tooth_number, planned_sessions, next_session_date, status, notes, created_by, created_at, updated_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          caseId, practice.id, row.branch_id, row.patient_ref, null, tooth, planned, nextSession, completed ? 'Completed' : 'Active',
          completed ? `Endodontic treatment on tooth ${tooth} completed and reviewed.` : `Multi-session root canal treatment on tooth ${tooth}.`,
          provider(seq), `${startDate}T09:00:00.000Z`, nowISO(), completed ? `${addDays(startDate, (logged - 1) * 14)}T16:00:00.000Z` : null,
        )
        for (let n = 1; n <= logged; n++) {
          const sessionDate = addDays(startDate, (n - 1) * 14)
          const isLast = n === logged
          run(
            `INSERT INTO root_canal_sessions (id, case_id, provider_id, session_number, session_date, procedure_done, next_session_date, notes, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            newId('rcs'), caseId, provider(n + seq), n, sessionDate, ROOT_CANAL_PROCEDURES[(n - 1) % ROOT_CANAL_PROCEDURES.length],
            isLast ? nextSession : addDays(sessionDate, 14),
            n === 1 ? 'Patient tolerated the procedure well.' : null, provider(n + seq), `${sessionDate}T10:00:00.000Z`,
          )
        }
      })

      // ---------- Braces tracker: three completed cases and three active cases under monthly review ----------
      let bSeq = 0
      orthoPatients.forEach((row, index) => {
        const rand = rng(hashString(`bc:${practice.id}:${row.patient_ref}`))
        const completed = index < 3
        const duration = [18, 20, 24][Math.floor(rand() * 3)]
        const caseId = newId('bc')
        const monthsIn = completed ? duration : 2 + (index % 4)
        const startDate = addDays(today, -(monthsIn * 30 + (completed ? 30 : 6)))
        const nextReview = completed ? null : addDays(today, index === 4 ? -2 : 5 + Math.floor(rand() * 18))
        bSeq++
        const stage = completed
          ? 'Retention — Stage 8'
          : index === 3 ? 'Alignment — Stage 3' : index === 4 ? 'Spacing — Stage 4' : 'Initial Bonding — Stage 1'
        run(
          `INSERT INTO braces_cases (id, practice_id, branch_id, patient_ref, treatment_plan_id, treatment_start_date, expected_duration_months, current_stage, next_review_date, status, notes, created_by, created_at, updated_at, completed_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          caseId, practice.id, row.branch_id, row.patient_ref, null, startDate, duration, stage, nextReview, completed ? 'Completed' : 'Active',
          completed ? 'Orthodontic treatment completed, retention review done.' : 'Orthodontic treatment with monthly adjustment reviews.',
          provider(bSeq), `${startDate}T09:00:00.000Z`, nowISO(), completed ? `${addDays(startDate, duration * 30)}T16:00:00.000Z` : null,
        )
        const visits = completed ? 6 : Math.min(6, monthsIn)
        for (let v = 1; v <= visits; v++) {
          const visitDate = addDays(startDate, v * 30)
          const isLast = v === visits
          run(
            `INSERT INTO braces_visits (id, case_id, provider_id, visit_date, adjustment_performed, next_review_date, notes, created_by, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            newId('bv'), caseId, provider(v + bSeq), visitDate, BRACES_ADJUSTMENTS[(v - 1) % BRACES_ADJUSTMENTS.length],
            isLast && completed ? null : isLast ? nextReview : addDays(visitDate, 30),
            v === 1 ? 'Initial review completed, treatment plan explained.' : null, provider(v + bSeq), `${visitDate}T11:00:00.000Z`,
          )
        }
      })
    })
  }
}
