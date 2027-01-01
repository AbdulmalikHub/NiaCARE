import { getScope, requirePermission } from '@/lib/auth'
import { all, inClause } from '@/lib/db'
import { fmtDate, todayStr } from '@/lib/dates'
import { facilityName, listFacilities } from '@/lib/facilities'
import { fmtValue, fmtValueCompact } from '@/lib/intelligence'
import { PAYMENT_METHODS } from '@/lib/constants'
import { periodFrom, type SP } from '@/lib/params'
import { recordPatientPayment } from '@/app/actions/finance'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Card, EmptyState, PageHeader, SectionTitle, TableShell, btn } from '@/components/ui'
import { StatCard } from '@/components/stat-card'

type PaymentRow = {
  id: string; patient_ref: string; amount_kes: number; method: string; reference: string | null; received_date: string;
  notes: string | null; facility_name: string; received_by_name: string | null; category: string | null
}

export default async function FinancePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('finance.manage')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = await getScope(user)
  const facilityLabel = scope.branchId
    ? facilityName(user.practiceId, scope.branchId) ?? 'Selected facility'
    : scope.allowed.length > 1 ? 'All facilities' : user.practiceName
  const facilities = listFacilities(user.practiceId).filter((f) => f.isActive && scope.allowed.includes(f.id))

  if (scope.branchIds.length === 0) {
    return (
      <div>
        <PageHeader eyebrow="Finance" title="Revenue &amp; payments" description="No facility is assigned to you yet." />
        <EmptyState title="No facility assigned" description="Ask the Facility Owner to assign you to a facility from Team & Roles." />
      </div>
    )
  }

  const b = inClause('pp.branch_id', scope.branchIds)
  const collectedPeriod = all<{ total: number; count: number }>(
    `SELECT COALESCE(SUM(pp.amount_kes), 0) AS total, COUNT(*) AS count FROM patient_payments pp
     WHERE pp.practice_id = ? AND ${b.sql} AND pp.received_date BETWEEN ? AND ?`,
    user.practiceId, ...b.params, period.start, period.end,
  )[0] ?? { total: 0, count: 0 }
  const collectedAll = all<{ total: number }>(
    `SELECT COALESCE(SUM(amount_kes), 0) AS total FROM patient_payments WHERE practice_id = ? AND ${inClause('branch_id', scope.branchIds).sql}`,
    user.practiceId, ...inClause('branch_id', scope.branchIds).params,
  )[0]?.total ?? 0

  const bp = inClause('branch_id', scope.branchIds)
  const acceptedValue = all<{ total: number }>(
    `SELECT COALESCE(SUM(value), 0) AS total FROM treatment_plans WHERE practice_id = ? AND ${bp.sql}
       AND status IN ('Accepted','Partially accepted','Scheduled','Started','Completed')`,
    user.practiceId, ...bp.params,
  )[0]?.total ?? 0
  const outstanding = Math.max(0, acceptedValue - collectedAll)
  const collectionRate = acceptedValue > 0 ? Math.min(100, Math.round((collectedAll / acceptedValue) * 100)) : 0

  const payments = all<PaymentRow>(
    `SELECT pp.id, pp.patient_ref, pp.amount_kes, pp.method, pp.reference, pp.received_date, pp.notes,
       f.name AS facility_name, u.full_name AS received_by_name, tp.category AS category
     FROM patient_payments pp JOIN branches f ON f.id = pp.branch_id
     LEFT JOIN users u ON u.id = pp.received_by LEFT JOIN treatment_plans tp ON tp.id = pp.treatment_plan_id
     WHERE pp.practice_id = ? AND ${b.sql}
     ORDER BY pp.received_date DESC, pp.created_at DESC LIMIT 40`,
    user.practiceId, ...b.params,
  )

  const byMethod = all<{ method: string; total: number; count: number }>(
    `SELECT method, COALESCE(SUM(amount_kes), 0) AS total, COUNT(*) AS count FROM patient_payments
     WHERE practice_id = ? AND ${inClause('branch_id', scope.branchIds).sql} AND received_date BETWEEN ? AND ?
     GROUP BY method ORDER BY total DESC`,
    user.practiceId, ...inClause('branch_id', scope.branchIds).params, period.start, period.end,
  )

  const byFacility = scope.all
    ? facilities.map((f) => ({
        facility: f,
        total: all<{ total: number }>(
          `SELECT COALESCE(SUM(amount_kes), 0) AS total FROM patient_payments WHERE practice_id = ? AND branch_id = ? AND received_date BETWEEN ? AND ?`,
          user.practiceId, f.id, period.start, period.end,
        )[0]?.total ?? 0,
      }))
    : []

  const outstandingPatients = all<{ patient_ref: string; planned: number; paid: number }>(
    `SELECT tp.patient_ref AS patient_ref, SUM(tp.value) AS planned,
       (SELECT COALESCE(SUM(pp.amount_kes), 0) FROM patient_payments pp
          WHERE pp.practice_id = tp.practice_id AND pp.patient_ref = tp.patient_ref) AS paid
     FROM treatment_plans tp
     WHERE tp.practice_id = ? AND tp.branch_id IN (${scope.branchIds.map(() => '?').join(', ')})
       AND tp.status IN ('Accepted','Partially accepted','Scheduled','Started','Completed')
     GROUP BY tp.patient_ref
     HAVING planned > paid
     ORDER BY planned - paid DESC LIMIT 12`,
    user.practiceId, ...scope.branchIds,
  )

  const openPlans = all<{ id: string; patient_ref: string; category: string; value: number }>(
    `SELECT id, patient_ref, category, value FROM treatment_plans
     WHERE practice_id = ? AND branch_id IN (${scope.branchIds.map(() => '?').join(', ')})
       AND status IN ('Accepted','Partially accepted','Scheduled','Started')
     ORDER BY value DESC LIMIT 60`,
    user.practiceId, ...scope.branchIds,
  )

  return (
    <div>
      <PageHeader
        eyebrow="Finance"
        title="Revenue &amp; payments"
        description={`${facilityLabel} · ${period.label}. Money in, in Kenyan Shillings. Record patient payments, compare collections with accepted treatment value and see the balance still owed.`}
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Collected this period" value={fmtValue(collectedPeriod.total)} foot={`${collectedPeriod.count} payment${collectedPeriod.count === 1 ? '' : 's'} · ${period.label}`} />
        <StatCard label="Outstanding on accepted plans" value={fmtValue(outstanding)} accent={outstanding > 0 ? 'critical' : 'default'} foot={`${collectionRate}% of accepted value collected`} />
        <StatCard label="Accepted treatment value" value={fmtValueCompact(acceptedValue)} foot="All accepted, scheduled, started and completed plans" />
        <StatCard label="Collected all time" value={fmtValueCompact(collectedAll)} accent="primary" foot="Every recorded patient payment" />
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        <Card className="p-5">
          <SectionTitle title="Record a patient payment" description={`Payments are recorded in KES against ${scope.branchId ? facilityLabel : 'the facility you choose'}.`} />
          <form action={recordPatientPayment} className="mt-4 grid gap-4 sm:grid-cols-2">
            {!scope.branchId && facilities.length > 1 ? (
              <div className="sm:col-span-2">
                <label htmlFor="pay-facility" className="label">Facility</label>
                <select id="pay-facility" name="branch_id" required className="field" defaultValue="">
                  <option value="" disabled>Select facility</option>
                  {facilities.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </div>
            ) : null}
            <div>
              <label htmlFor="pay-ref" className="label">Patient reference</label>
              <input id="pay-ref" name="patient_ref" required className="field font-mono uppercase" placeholder="PT-1001" />
            </div>
            <div>
              <label htmlFor="pay-amount" className="label">Amount (KES)</label>
              <input id="pay-amount" name="amount" type="number" inputMode="numeric" min={1} max={10000000} step={1} required className="field tnum" placeholder="5000" />
            </div>
            <div>
              <label htmlFor="pay-method" className="label">Method</label>
              <select id="pay-method" name="method" className="field" defaultValue="M-Pesa">
                {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pay-date" className="label">Received date</label>
              <input id="pay-date" name="received_date" type="date" defaultValue={todayStr()} max={todayStr()} className="field" />
            </div>
            <div>
              <label htmlFor="pay-txn" className="label">Reference (optional)</label>
              <input id="pay-txn" name="reference" className="field" placeholder="M-Pesa code or receipt" />
            </div>
            <div>
              <label htmlFor="pay-plan" className="label">Treatment plan (optional)</label>
              <select id="pay-plan" name="treatment_plan_id" className="field" defaultValue="">
                <option value="">Not linked to a plan</option>
                {openPlans.map((p) => <option key={p.id} value={p.id}>{p.patient_ref} · {p.category} · {fmtValue(p.value)}</option>)}
              </select>
            </div>
            <div className="sm:col-span-2">
              <label htmlFor="pay-notes" className="label">Notes (optional)</label>
              <input id="pay-notes" name="notes" className="field" placeholder="Deposit for crown, balance due on fitting" />
            </div>
            <div className="sm:col-span-2"><SubmitButton pendingLabel="Recording…">Record payment</SubmitButton></div>
          </form>
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <SectionTitle title="Collected by method" description={`How patients paid in ${period.label}.`} />
            {byMethod.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No payments recorded in this period yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col gap-2.5">
                {byMethod.map((m) => {
                  const pct = collectedPeriod.total > 0 ? Math.round((m.total / collectedPeriod.total) * 100) : 0
                  return (
                    <li key={m.method}>
                      <div className="flex items-center justify-between gap-3 text-sm">
                        <span className="font-semibold text-foreground">{m.method}</span>
                        <span className="tnum text-muted-foreground">{fmtValue(m.total)} · {pct}%</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-surface">
                        <div className="h-full rounded-full bg-primary" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>

          {byFacility.length > 0 ? (
            <Card className="p-5">
              <SectionTitle title="Collected by facility" description={`Payments in ${period.label}, per facility.`} />
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {byFacility.map((row) => (
                  <li key={row.facility.id} className="flex items-center justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                    <span className="truncate font-medium text-foreground">{row.facility.name}{row.facility.isMain ? ' · Main' : ''}</span>
                    <span className="shrink-0 font-bold tnum text-foreground">{fmtValue(row.total)}</span>
                  </li>
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Balances still owed" description="Accepted treatment value not yet matched by recorded payments, largest first." />
          {outstandingPatients.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">Every accepted plan has been fully collected.</p>
          ) : (
            <TableShell className="mt-3 border-0">
              <table className="tbl">
                <thead><tr><th>Patient</th><th className="text-right">Accepted</th><th className="text-right">Paid</th><th className="text-right">Balance</th></tr></thead>
                <tbody>
                  {outstandingPatients.map((p) => (
                    <tr key={p.patient_ref}>
                      <td className="font-mono text-xs">{p.patient_ref}</td>
                      <td className="text-right tnum">{fmtValue(p.planned)}</td>
                      <td className="text-right tnum text-muted-foreground">{fmtValue(p.paid)}</td>
                      <td className="text-right font-bold tnum text-danger">{fmtValue(p.planned - p.paid)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </Card>

        <Card className="p-5">
          <SectionTitle title="Recent payments" description="The latest 40 payments recorded in this scope." />
          {payments.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No patient payments have been recorded yet. Use the form above to record the first one.</p>
          ) : (
            <TableShell className="mt-3 border-0">
              <table className="tbl">
                <thead><tr><th>Date</th><th>Patient</th><th>Method</th><th className="text-right">Amount</th></tr></thead>
                <tbody>
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="whitespace-nowrap text-xs">{fmtDate(p.received_date)}</td>
                      <td>
                        <span className="font-mono text-xs">{p.patient_ref}</span>
                        <span className="block text-[11px] text-muted-foreground">{[p.category, p.reference, scope.all ? p.facility_name : p.received_by_name].filter(Boolean).join(' · ')}</span>
                      </td>
                      <td className="text-xs">{p.method}</td>
                      <td className="text-right font-bold tnum">{fmtValue(p.amount_kes)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </Card>
      </div>

      <p className="text-xs text-muted-foreground">
        Tip: record payments as they arrive so the <a href="/decisions" className={`${btn.ghost} !px-1 !py-0`}>Decision Centre</a> can tell you exactly how much accepted treatment value is still uncollected.
      </p>
    </div>
  )
}
