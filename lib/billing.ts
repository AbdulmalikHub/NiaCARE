import { all, get, run, tx } from './db'
import { addDays, diffDays, nowISO, todayStr } from './dates'
import { newId } from './ids'

export const SUBSCRIPTION_FEE_USD = 200
export const GRACE_PERIOD_DAYS = 3
export const BILLING_CYCLE_DAYS = 30

export const MPESA_CONFIG = {
  paybill: '4127 590',
  businessName: 'NiaCare Ltd',
  supportPhone: '+254 712 445 980',
  supportEmail: 'billing@niahealthcare.co.ke',
  integrationNote:
    'Daraja STK Push is simulated in this environment. The payment prompt, receipt and renewal follow the production flow, ready for Safaricom Daraja credentials.',
}

export type SubscriptionStatus = 'active' | 'grace' | 'locked'

type SubRow = {
  practice_id: string
  monthly_fee_usd: number
  billing_cycle_start: string
  next_due_date: string
  status: SubscriptionStatus
  grace_started_at: string | null
  mpesa_number: string | null
}

export type PaymentRow = {
  id: string
  practice_id: string
  amount_usd: number
  method: string
  reference: string | null
  paid_at: string
  cycle_start: string
  cycle_end: string
  confirmed_by: string | null
  confirmed_by_name: string | null
}

export type SubscriptionView = {
  practiceId: string
  monthlyFeeUsd: number
  cycleStart: string
  nextDueDate: string
  status: SubscriptionStatus
  graceStartedAt: string | null
  mpesaNumber: string
  daysOverdue: number
  graceDaysRemaining: number
  daysUntilDue: number
  payments: PaymentRow[]
}

export function fmtUsd(value: number) {
  return `$${Math.round(value).toLocaleString('en-US')}`
}

export function fmtKesFromUsd(value: number, rate = 130) {
  return `KES ${Math.round(value * rate).toLocaleString('en-US')}`
}

export function subscriptionLabel(status: SubscriptionStatus) {
  if (status === 'active') return 'Active'
  if (status === 'grace') return 'Grace period'
  return 'Locked — Payment required'
}

export function computeSubscriptionState(nextDueDate: string, today = todayStr()) {
  const overdueBy = diffDays(nextDueDate, today)
  if (overdueBy <= 0) return { status: 'active' as const, daysOverdue: 0, graceDaysRemaining: 0, daysUntilDue: -overdueBy }
  if (overdueBy <= GRACE_PERIOD_DAYS) return { status: 'grace' as const, daysOverdue: overdueBy, graceDaysRemaining: GRACE_PERIOD_DAYS - overdueBy, daysUntilDue: 0 }
  return { status: 'locked' as const, daysOverdue: overdueBy, graceDaysRemaining: 0, daysUntilDue: 0 }
}

/** Reads a facility's subscription and keeps its stored status in step with the calendar. */
export function getSubscription(practiceId: string): SubscriptionView | null {
  const row = get<SubRow>('SELECT practice_id, monthly_fee_usd, billing_cycle_start, next_due_date, status, grace_started_at, mpesa_number FROM subscriptions WHERE practice_id = ?', practiceId)
  if (!row) return null
  const state = computeSubscriptionState(row.next_due_date)
  if (state.status !== row.status) {
    const graceStartedAt = state.status === 'active' ? null : (row.grace_started_at ?? row.next_due_date)
    run('UPDATE subscriptions SET status = ?, grace_started_at = ?, updated_at = ? WHERE practice_id = ?', state.status, graceStartedAt, nowISO(), practiceId)
    row.status = state.status
    row.grace_started_at = graceStartedAt
  }
  const payments = all<PaymentRow>(
    'SELECT id, practice_id, amount_usd, method, reference, paid_at, cycle_start, cycle_end, confirmed_by, confirmed_by_name FROM subscription_payments WHERE practice_id = ? ORDER BY paid_at DESC, created_at DESC',
    practiceId,
  )
  return {
    practiceId,
    monthlyFeeUsd: row.monthly_fee_usd,
    cycleStart: row.billing_cycle_start,
    nextDueDate: row.next_due_date,
    graceStartedAt: row.grace_started_at,
    mpesaNumber: row.mpesa_number ?? '',
    ...state,
    payments,
  }
}

function storedSubscription(practiceId: string): SubRow {
  const row = get<SubRow>('SELECT practice_id, monthly_fee_usd, billing_cycle_start, next_due_date, status, grace_started_at, mpesa_number FROM subscriptions WHERE practice_id = ?', practiceId)
  if (!row) throw new Error('This facility does not have a subscription record.')
  return row
}

/**
 * Records a subscription payment and opens the next 30-day cycle.
 * An overdue facility starts its new cycle today; a facility still inside its
 * cycle is extended from the existing due date so early payment is not lost.
 */
export function recordPayment(practiceId: string, input: { method: string; reference?: string | null; confirmedBy?: string | null; confirmedByName?: string | null }) {
  const sub = storedSubscription(practiceId)
  const today = todayStr()
  const cycleStart = diffDays(sub.next_due_date, today) > 0 ? today : sub.next_due_date
  const cycleEnd = addDays(cycleStart, BILLING_CYCLE_DAYS)
  const paymentId = newId('pay')
  tx(() => {
    run(
      `INSERT INTO subscription_payments (id, practice_id, amount_usd, method, reference, paid_at, cycle_start, cycle_end, confirmed_by, confirmed_by_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      paymentId, practiceId, sub.monthly_fee_usd, input.method, input.reference ?? null, today, cycleStart, cycleEnd,
      input.confirmedBy ?? null, input.confirmedByName ?? null, nowISO(),
    )
    run(`UPDATE subscriptions SET next_due_date = ?, status = 'active', grace_started_at = NULL, updated_at = ? WHERE practice_id = ?`, cycleEnd, nowISO(), practiceId)
  })
  return { paymentId, cycleStart, cycleEnd }
}

export type FacilityView = {
  id: string
  name: string
  code: string
  email: string | null
  phone: string | null
  address: string | null
  county: string | null
  isDemo: boolean
  activeStatus: boolean
  deletionStatus: string | null
  onboardedAt: string | null
  createdAt: string
  staffCount: number
  patientCount: number
  planCount: number
  planValue: number
  subscription: SubscriptionView | null
}

type FacilityRow = {
  id: string; name: string; code: string; email: string | null; phone: string | null; address: string | null; county: string | null
  is_demo: number; active_status: number; deletion_status: string | null; onboarded_at: string | null; created_at: string
  staff_count: number; patient_count: number; plan_count: number; plan_value: number
}

const FACILITY_SELECT = `
  SELECT p.id, p.name, p.code, p.email, p.phone, p.address, p.county, p.is_demo, p.active_status, p.deletion_status, p.onboarded_at, p.created_at,
    (SELECT COUNT(*) FROM users u WHERE u.practice_id = p.id) AS staff_count,
    (SELECT COUNT(*) FROM patients pt WHERE pt.practice_id = p.id) AS patient_count,
    (SELECT COUNT(*) FROM treatment_plans tp WHERE tp.practice_id = p.id) AS plan_count,
    (SELECT COALESCE(SUM(tp.value), 0) FROM treatment_plans tp WHERE tp.practice_id = p.id) AS plan_value
  FROM practices p`

function toFacility(row: FacilityRow): FacilityView {
  return {
    id: row.id, name: row.name, code: row.code, email: row.email, phone: row.phone, address: row.address, county: row.county,
    isDemo: row.is_demo === 1, activeStatus: row.active_status === 1, deletionStatus: row.deletion_status,
    onboardedAt: row.onboarded_at, createdAt: row.created_at,
    staffCount: row.staff_count, patientCount: row.patient_count, planCount: row.plan_count, planValue: row.plan_value,
    subscription: getSubscription(row.id),
  }
}

export function listFacilities(): FacilityView[] {
  return all<FacilityRow>(`${FACILITY_SELECT} WHERE p.is_platform = 0 ORDER BY p.created_at, p.name`).map(toFacility)
}

export function getFacility(id: string): FacilityView | null {
  const row = get<FacilityRow>(`${FACILITY_SELECT} WHERE p.id = ? AND p.is_platform = 0`, id)
  return row ? toFacility(row) : null
}

export type RevenueSummary = {
  today: string
  monthKey: string
  monthLabel: string
  quarterLabel: string
  halfLabel: string
  year: number
  thisMonth: number
  thisQuarter: number
  thisHalf: number
  thisYear: number
  allTime: number
  paymentCount: number
  facilityCount: number
  activeFacilityCount: number
  lockedFacilityCount: number
  discontinuedCount: number
  monthlyTarget: number
  targetPct: number
  annualTarget: number
  annualPct: number
  months: { key: string; label: string; total: number }[]
  byFacility: { facilityId: string; name: string; total: number; count: number; status: SubscriptionStatus }[]
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function revenueSummary(): RevenueSummary {
  const facilities = listFacilities()
  const payments = facilities.flatMap((f) =>
    (f.subscription?.payments ?? []).map((p) => ({ ...p, facilityId: f.id, facilityName: f.name })),
  )
  const today = new Date(`${todayStr()}T00:00:00.000Z`)
  const year = today.getUTCFullYear()
  const month = today.getUTCMonth()
  const quarter = Math.floor(month / 3)
  const half = month < 6 ? 0 : 1
  const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`

  const paid = (p: { paid_at: string }) => new Date(`${p.paid_at.slice(0, 10)}T00:00:00.000Z`)
  const sum = (rows: { amount_usd: number }[]) => rows.reduce((total, p) => total + p.amount_usd, 0)

  const thisMonth = sum(payments.filter((p) => p.paid_at.slice(0, 7) === monthKey))
  const thisQuarter = sum(payments.filter((p) => { const d = paid(p); return d.getUTCFullYear() === year && Math.floor(d.getUTCMonth() / 3) === quarter }))
  const thisHalf = sum(payments.filter((p) => { const d = paid(p); return d.getUTCFullYear() === year && (d.getUTCMonth() < 6 ? 0 : 1) === half }))
  const thisYear = sum(payments.filter((p) => paid(p).getUTCFullYear() === year))

  const months: RevenueSummary['months'] = []
  for (let i = 5; i >= 0; i--) {
    const d = new Date(Date.UTC(year, month - i, 1))
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
    months.push({
      key,
      label: `${MONTHS[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`,
      total: sum(payments.filter((p) => p.paid_at.slice(0, 7) === key)),
    })
  }

  const active = facilities.filter((f) => f.activeStatus && f.subscription?.status !== 'locked')
  const monthlyTarget = active.length * SUBSCRIPTION_FEE_USD
  const annualTarget = facilities.length * SUBSCRIPTION_FEE_USD * 12

  return {
    today: todayStr(),
    monthKey,
    monthLabel: `${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][month]} ${year}`,
    quarterLabel: `Q${quarter + 1} ${year}`,
    halfLabel: `H${half + 1} ${year}`,
    year,
    thisMonth, thisQuarter, thisHalf, thisYear,
    allTime: sum(payments),
    paymentCount: payments.length,
    facilityCount: facilities.length,
    activeFacilityCount: active.length,
    lockedFacilityCount: facilities.filter((f) => f.subscription?.status === 'locked').length,
    discontinuedCount: facilities.filter((f) => !f.activeStatus).length,
    monthlyTarget,
    targetPct: monthlyTarget ? Math.min(100, Math.round((thisMonth / monthlyTarget) * 100)) : 0,
    annualTarget,
    annualPct: annualTarget ? Math.min(100, Math.round((thisYear / annualTarget) * 100)) : 0,
    months,
    byFacility: facilities
      .map((f) => ({
        facilityId: f.id,
        name: f.name,
        total: sum(f.subscription?.payments ?? []),
        count: f.subscription?.payments.length ?? 0,
        status: f.subscription?.status ?? 'active',
      }))
      .sort((a, b) => b.total - a.total),
  }
}
