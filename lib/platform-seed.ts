import { all, get, run, tx } from './db'
import { addDays, nowISO, todayStr } from './dates'
import { newId } from './ids'
import { hashPassword } from './auth'
import { DEFAULT_ROLE_PERMISSIONS, ROLES, type Role } from './constants'
import { BILLING_CYCLE_DAYS, SUBSCRIPTION_FEE_KES } from './billing'
import { DEFAULT_KPI_TARGETS, DEFAULT_RULES } from './rules'
import { generateDemographics } from './patient-seed'

export const PLATFORM_PRACTICE_CODE = 'NIA-PLATFORM'
export const PLATFORM_ADMIN_EMAIL = 'platform@niahealthcare.co.ke'
export const INITIAL_ACCOUNT_PASSWORD = 'NiaCare#2026'
/** Demo access code for the hidden developer sign-in. Set PLATFORM_ACCESS_CODE to override it. */
export const DEFAULT_DEV_ACCESS_CODE = 'NIA-DEV-2026'

function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row)
  run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => row[k] as string | number | null))
}

function stampFor(dateStr: string, hour = 10) {
  return new Date(`${dateStr}T${String(hour).padStart(2, '0')}:00:00.000Z`).toISOString()
}

/** Role permissions, notification rules and KPI targets a facility needs to operate. */
function seedFacilityBaseline(practiceId: string) {
  for (const role of ROLES) {
    for (const permission of DEFAULT_ROLE_PERMISSIONS[role.id]) {
      run('INSERT OR IGNORE INTO role_permissions (practice_id, role, permission, allowed) VALUES (?, ?, ?, 1)', practiceId, role.id, permission)
    }
  }
  DEFAULT_RULES.forEach((rule, i) => insert('notification_rules', {
    id: newId('rule'), practice_id: practiceId, key: rule.key, label: rule.label, description: rule.description, value: rule.value, unit: rule.unit, level: rule.level ?? null, sort_order: i,
  }))
  DEFAULT_KPI_TARGETS.forEach((target, i) => insert('kpi_targets', {
    id: newId('kpi'), practice_id: practiceId, kpi_key: target.kpi_key, label: target.label, target: target.target, direction: target.direction, unit: target.unit, sort_order: i,
  }))
}

function addSubscription(practiceId: string, input: { monthsPaid: number; nextDueInDays: number; active: boolean; mpesaNumber?: string }) {
  const today = todayStr()
  const nextDue = addDays(today, input.nextDueInDays)
  // Walk backwards one cycle per payment made, so every cycle date lines up with the next due date.
  const start = addDays(nextDue, -BILLING_CYCLE_DAYS * input.monthsPaid)
  insert('subscriptions', {
    practice_id: practiceId,
    monthly_fee_kes: SUBSCRIPTION_FEE_KES,
    billing_cycle_start: start,
    next_due_date: nextDue,
    status: input.active ? 'active' : 'locked',
    grace_started_at: input.active ? null : nextDue,
    mpesa_number: input.mpesaNumber ?? '',
    updated_at: nowISO(),
  })
  const methods = ['Bank Transfer', 'M-Pesa', 'M-Pesa', 'Bank Transfer', 'M-Pesa', 'M-Pesa', 'M-Pesa']
  for (let i = 0; i < input.monthsPaid; i++) {
    const paidAt = addDays(start, i * BILLING_CYCLE_DAYS)
    const method = methods[i % methods.length]
    insert('subscription_payments', {
      id: newId('pay'), practice_id: practiceId, amount_kes: SUBSCRIPTION_FEE_KES, method,
      reference: method === 'M-Pesa' ? `S${newId('r').slice(2, 10).toUpperCase()}` : `BT-${String(4100 + i)}`,
      paid_at: paidAt, cycle_start: paidAt, cycle_end: addDays(paidAt, BILLING_CYCLE_DAYS),
      confirmed_by: 'system_seed', confirmed_by_name: 'System', created_at: stampFor(paidAt, 9),
    })
  }
}

function addFacilityUser(practiceId: string, branchId: string, input: { name: string; email: string; role: Role; title: string; passwordHash: string; createdAt: string }) {
  const id = newId('usr')
  insert('users', {
    id, practice_id: practiceId, email: input.email, password_hash: input.passwordHash, full_name: input.name,
    role: input.role, title: input.title, is_active: 1, created_at: stampFor(input.createdAt, 9),
  })
  if (input.role !== 'owner') insert('user_branches', { user_id: id, branch_id: branchId })
  return id
}

/** Creates a facility, its first branch and the owner login. Used by onboarding and the platform seed. */
export function provisionFacility(input: {
  name: string; code: string; county: string; email?: string | null; phone?: string | null; address?: string | null
  ownerName: string; ownerEmail: string; onboardedAt?: string
}) {
  const today = todayStr()
  const onboardedAt = input.onboardedAt ?? today
  const practiceId = newId('prc')
  const branchId = newId('br')
  insert('practices', {
    id: practiceId, name: input.name, code: input.code, email: input.email ?? null, phone: input.phone ?? null, address: input.address ?? null,
    county: input.county || null, is_demo: 0, is_platform: 0, active_status: 1, deletion_status: null, onboarded_at: onboardedAt, created_at: stampFor(onboardedAt, 9),
  })
  // The first facility onboarded is the account's main facility and keeps the facility name.
  insert('branches', {
    id: branchId, practice_id: practiceId, name: input.name, code: 'MAIN', address: input.address ?? null, phone: input.phone ?? null, county: input.county || null, email: input.email ?? null, is_active: 1, created_at: stampFor(onboardedAt, 9),
  })
  seedFacilityBaseline(practiceId)
  const ownerId = addFacilityUser(practiceId, branchId, {
    name: input.ownerName, email: input.ownerEmail.toLowerCase(), role: 'owner', title: 'Facility Owner', passwordHash: hashPassword(INITIAL_ACCOUNT_PASSWORD), createdAt: onboardedAt,
  })
  insert('subscriptions', {
    practice_id: practiceId, monthly_fee_kes: SUBSCRIPTION_FEE_KES, billing_cycle_start: today, next_due_date: addDays(today, BILLING_CYCLE_DAYS),
    status: 'active', grace_started_at: null, mpesa_number: '', updated_at: nowISO(),
  })
  return { practiceId, branchId, ownerId }
}

function ensurePlatformAdmin() {
  let platform = get<{ id: string }>('SELECT id FROM practices WHERE code = ?', PLATFORM_PRACTICE_CODE)
  if (!platform) {
    const id = newId('prc')
    insert('practices', {
      id, name: 'NiaCare Platform', code: PLATFORM_PRACTICE_CODE, email: PLATFORM_ADMIN_EMAIL, phone: '+254 712 445 980',
      address: null, county: null, is_demo: 0, is_platform: 1, active_status: 1, deletion_status: null, onboarded_at: '2024-01-01', created_at: stampFor('2024-01-01', 8),
    })
    platform = { id }
  }
  const admin = get<{ id: string }>(`SELECT id FROM users WHERE role = 'super_admin'`)
  if (!admin) {
    insert('users', {
      id: newId('usr'), practice_id: platform.id, email: PLATFORM_ADMIN_EMAIL, password_hash: hashPassword(INITIAL_ACCOUNT_PASSWORD),
      full_name: 'NIA Platform Admin', role: 'super_admin', title: 'Super Admin / Developer', is_active: 1, created_at: stampFor('2024-01-01', 8),
    })
  }
}

/** Demo practice subscription: active, four months paid, next payment due in 3 days (inside the reminder window). */
function ensureDemoSubscription() {
  const demo = get<{ id: string; county: string | null; onboarded_at: string | null; created_at: string }>(
    'SELECT id, county, onboarded_at, created_at FROM practices WHERE is_demo = 1 AND is_platform = 0',
  )
  if (!demo) return
  if (!demo.county || !demo.onboarded_at) {
    run('UPDATE practices SET county = COALESCE(county, ?), onboarded_at = COALESCE(onboarded_at, substr(created_at, 1, 10)) WHERE id = ?', 'Nairobi', demo.id)
  }
  const existing = get<{ practice_id: string }>('SELECT practice_id FROM subscriptions WHERE practice_id = ?', demo.id)
  if (existing) return
  const nextDueInDays = 3
  const monthsPaid = 4
  const nextDue = addDays(todayStr(), nextDueInDays)
  const start = addDays(nextDue, -BILLING_CYCLE_DAYS * (monthsPaid + 1))
  insert('subscriptions', {
    practice_id: demo.id, monthly_fee_kes: SUBSCRIPTION_FEE_KES, billing_cycle_start: start, next_due_date: nextDue,
    status: 'active', grace_started_at: null, mpesa_number: '+254 712 445 980', updated_at: nowISO(),
  })
  const methods = ['Bank Transfer', 'M-Pesa', 'M-Pesa', 'Bank Transfer']
  for (let i = 0; i < monthsPaid; i++) {
    const paidAt = addDays(start, i * BILLING_CYCLE_DAYS)
    const method = methods[i % methods.length]
    insert('subscription_payments', {
      id: newId('pay'), practice_id: demo.id, amount_kes: SUBSCRIPTION_FEE_KES, method,
      reference: method === 'M-Pesa' ? `S${newId('r').slice(2, 10).toUpperCase()}` : 'BT-4098',
      paid_at: paidAt, cycle_start: paidAt, cycle_end: addDays(paidAt, BILLING_CYCLE_DAYS),
      confirmed_by: 'system_seed', confirmed_by_name: 'System', created_at: stampFor(paidAt, 9),
    })
  }
}

function seedExtraFacility(spec: {
  name: string; code: string; county: string; email: string; phone: string; address: string; onboardedDaysAgo: number
  ownerName: string; ownerEmail: string; active: boolean
  team: { name: string; email: string; role: Role; title: string }[]
  memberships: { monthsPaid: number; nextDueInDays: number }
  patientPrefix: string; patientCount: number
  plans: { category: string; value: number; status: string; daysAgo: number }[]
}) {
  const existing = get<{ id: string }>('SELECT id FROM practices WHERE code = ?', spec.code)
  if (existing) return
  const onboardedAt = addDays(todayStr(), -spec.onboardedDaysAgo)
  const { practiceId, branchId, ownerId } = provisionFacility({
    name: spec.name, code: spec.code, county: spec.county, email: spec.email, phone: spec.phone, address: spec.address,
    ownerName: spec.ownerName, ownerEmail: spec.ownerEmail, onboardedAt,
  })
  // provisionFacility opens an active subscription; replace it with the seeded billing history.
  run('DELETE FROM subscriptions WHERE practice_id = ?', practiceId)
  addSubscription(practiceId, { monthsPaid: spec.memberships.monthsPaid, nextDueInDays: spec.memberships.nextDueInDays, active: spec.active, mpesaNumber: spec.phone })
  run('UPDATE practices SET active_status = ? WHERE id = ?', spec.active ? 1 : 0, practiceId)

  const passwordHash = hashPassword(INITIAL_ACCOUNT_PASSWORD)
  let dentistId: string | null = null
  for (const member of spec.team) {
    const id = addFacilityUser(practiceId, branchId, { ...member, passwordHash, createdAt: onboardedAt })
    if (member.role === 'dentist' && !dentistId) dentistId = id
  }

  const patientRefs: string[] = []
  for (let i = 1; i <= spec.patientCount; i++) {
    const ref = `${spec.patientPrefix}-${1000 + i}`
    patientRefs.push(ref)
    insert('patients', {
      id: newId('pat'), practice_id: practiceId, reference: ref, ...generateDemographics(`${practiceId}:${ref}`),
      home_branch_id: branchId, created_at: stampFor(addDays(todayStr(), -(spec.onboardedDaysAgo - i * 9)), 10),
    })
  }
  spec.plans.forEach((plan, i) => {
    const date = addDays(todayStr(), -plan.daysAgo)
    const accepted = ['Accepted', 'Scheduled', 'Started', 'Completed'].includes(plan.status)
    const completed = plan.status === 'Completed'
    insert('treatment_plans', {
      id: newId('tp'), practice_id: practiceId, branch_id: branchId, patient_ref: patientRefs[i % patientRefs.length],
      plan_date: date, category: plan.category, value: plan.value, priority: i % 3 === 0 ? 'High' : 'Medium', status: plan.status,
      expected_next_step: null, expected_next_step_date: null, assigned_clinician_id: dentistId, notes: null, created_by: ownerId,
      created_at: stampFor(date, 11), updated_at: stampFor(date, 11),
      accepted_at: accepted ? stampFor(date, 12) : null, scheduled_at: completed ? stampFor(addDays(date, 2), 12) : null,
      started_at: completed ? stampFor(addDays(date, 3), 12) : null, completed_at: completed ? stampFor(addDays(date, 5), 12) : null,
      declined_at: plan.status === 'Declined' ? stampFor(addDays(date, 4), 12) : null, deferred_at: plan.status === 'Deferred' ? stampFor(addDays(date, 4), 12) : null,
      last_status_change_at: stampFor(date, 12),
    })
  })
}

function ensureExtraFacilities() {
  seedExtraFacility({
    name: 'NiaCare | Kileleshwa Smile Studio', code: 'NIA-NRB-02', county: 'Nairobi', email: 'info@kileleshwasmile.co.ke', phone: '+254 721 334 510',
    address: 'Kileleshwa, Nairobi', onboardedDaysAgo: 540, ownerName: 'Wanjiku Njoroge', ownerEmail: 'wanjiku@kileleshwasmile.co.ke', active: true,
    team: [
      { name: 'Otieno Were', email: 'otieno@kileleshwasmile.co.ke', role: 'manager', title: 'Facility Manager' },
      { name: 'Dr. Peter Kamau', email: 'peter.kamau@kileleshwasmile.co.ke', role: 'dentist', title: 'Lead Dentist' },
      { name: 'Mercy Wambui', email: 'mercy@kileleshwasmile.co.ke', role: 'front_office', title: 'Front Office Lead' },
    ],
    memberships: { monthsPaid: 6, nextDueInDays: 30 },
    patientPrefix: 'KS', patientCount: 14,
    plans: [
      { category: 'Restorative', value: 92000, status: 'Completed', daysAgo: 96 },
      { category: 'Endodontic', value: 210000, status: 'Completed', daysAgo: 74 },
      { category: 'Orthodontic', value: 1650000, status: 'Started', daysAgo: 61 },
      { category: 'Preventive', value: 48000, status: 'Completed', daysAgo: 48 },
      { category: 'Prosthodontic', value: 740000, status: 'Accepted', daysAgo: 35 },
      { category: 'Restorative', value: 128000, status: 'Scheduled', daysAgo: 22 },
      { category: 'Cosmetic', value: 560000, status: 'Presented', daysAgo: 14 },
      { category: 'Periodontal', value: 188000, status: 'Started', daysAgo: 9 },
      { category: 'Oral surgery', value: 245000, status: 'Accepted', daysAgo: 4 },
    ],
  })
  seedExtraFacility({
    name: 'NiaCare | Eldoret Family Dental', code: 'NIA-ELD-03', county: 'Uasin Gishu', email: 'admin@eldoretfamilydental.co.ke', phone: '+254 733 902 218',
    address: 'Eldoret Town, Uasin Gishu', onboardedDaysAgo: 610, ownerName: 'Joyce Chebet', ownerEmail: 'joyce@eldoretfamilydental.co.ke', active: false,
    team: [
      { name: 'Dr. Sammy Ruto', email: 'sammy.ruto@eldoretfamilydental.co.ke', role: 'dentist', title: 'Dentist' },
      { name: 'Catherine Njeri', email: 'catherine@eldoretfamilydental.co.ke', role: 'coordinator', title: 'Care Coordinator' },
    ],
    memberships: { monthsPaid: 3, nextDueInDays: -60 },
    patientPrefix: 'EF', patientCount: 7,
    plans: [
      { category: 'Restorative', value: 76000, status: 'Completed', daysAgo: 120 },
      { category: 'Endodontic', value: 185000, status: 'Deferred', daysAgo: 95 },
      { category: 'Preventive', value: 36000, status: 'Completed', daysAgo: 80 },
      { category: 'Prosthodontic', value: 640000, status: 'Presented', daysAgo: 70 },
    ],
  })
}

const PLATFORM_SEED_VERSION = 'platform-layer-2'
let checkedVersion: string | null = null

/** Idempotent platform layer: developer account, billing baselines and the wider facility network. */
export function seedPlatformLayer() {
  if (checkedVersion === PLATFORM_SEED_VERSION) return
  const marker = get<{ value: string }>(`SELECT value FROM app_meta WHERE key = 'platform_seed_version'`)?.value
  if (marker === PLATFORM_SEED_VERSION) {
    checkedVersion = PLATFORM_SEED_VERSION
    return
  }
  tx(() => {
    ensurePlatformAdmin()
    const facilities = all<{ id: string }>('SELECT id FROM practices WHERE is_platform = 0')
    for (const facility of facilities) {
      run(`INSERT OR IGNORE INTO role_permissions (practice_id, role, permission, allowed) VALUES (?, 'owner', 'billing.manage', 1)`, facility.id)
      run(`INSERT OR IGNORE INTO role_permissions (practice_id, role, permission, allowed) VALUES (?, 'manager', 'billing.manage', 1)`, facility.id)
    }
    ensureDemoSubscription()
    ensureExtraFacilities()
    run(
      `INSERT INTO app_meta (key, value) VALUES ('platform_seed_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      PLATFORM_SEED_VERSION,
    )
  })
  checkedVersion = PLATFORM_SEED_VERSION
}
