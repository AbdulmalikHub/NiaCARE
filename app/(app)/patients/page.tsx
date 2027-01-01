import Link from 'next/link'
import { allowedBranchIds, branchOptions, requirePermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { fmtValue } from '@/lib/intelligence'
import { one, type SP } from '@/lib/params'
import { patientInitials, patientJourneyStatus, patientName } from '@/lib/patients'
import { Flash } from '@/components/flash'
import { PatientDialog } from '@/components/patient-dialog'
import { Badge, Card, EmptyState, PageHeader, TableShell, btn } from '@/components/ui'

const PAYMENT_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'Cash', label: 'Cash' },
  { id: 'Insurance', label: 'Insurance' },
]

type Row = {
  id: string
  reference: string
  first_name: string | null
  last_name: string | null
  phone: string | null
  email: string | null
  payment_type: string | null
  created_at: string
  branch_name: string | null
  plan_count: number
  plan_value: number
  plan_statuses: string | null
}

export default async function PatientsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('patients.manage')
  const sp = await searchParams
  const q = (one(sp, 'q') ?? '').trim()
  const payment = one(sp, 'payment') ?? 'all'
  const branchParam = one(sp, 'branch')
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user)
  const branchIds = branchParam && branchParam !== 'all' && allowed.includes(branchParam) ? [branchParam] : allowed
  if (branchIds.length === 0) branchIds.push('__none__')

  const baseWhere: string[] = ['p.practice_id = ?', `(p.home_branch_id IN (${branchIds.map(() => '?').join(', ')}) OR p.home_branch_id IS NULL)`]
  const baseParams: string[] = [user.practiceId, ...branchIds]

  const where = [...baseWhere]
  const params = [...baseParams]
  if (q) {
    const like = `%${q.replace(/[%_]/g, '')}%`
    where.push(`(p.first_name LIKE ? OR p.last_name LIKE ? OR (COALESCE(p.first_name, '') || ' ' || COALESCE(p.last_name, '')) LIKE ? OR p.reference LIKE ? OR p.phone LIKE ?)`)
    params.push(like, like, like, like, like)
  }
  if (payment === 'Cash') where.push(`p.payment_type LIKE 'Cash%'`)
  if (payment === 'Insurance') where.push(`p.payment_type LIKE 'Insurance%'`)

  const rows = all<Row>(
    `SELECT p.id, p.reference, p.first_name, p.last_name, p.phone, p.email, p.payment_type, p.created_at, b.name AS branch_name,
       (SELECT COUNT(*) FROM treatment_plans tp WHERE tp.practice_id = p.practice_id AND tp.patient_ref = p.reference) AS plan_count,
       (SELECT COALESCE(SUM(tp.value), 0) FROM treatment_plans tp WHERE tp.practice_id = p.practice_id AND tp.patient_ref = p.reference) AS plan_value,
       (SELECT GROUP_CONCAT(DISTINCT tp.status) FROM treatment_plans tp WHERE tp.practice_id = p.practice_id AND tp.patient_ref = p.reference) AS plan_statuses
     FROM patients p LEFT JOIN branches b ON b.id = p.home_branch_id
     WHERE ${where.join(' AND ')}
     ORDER BY p.created_at DESC, p.reference LIMIT 200`,
    ...params,
  )

  const summary = get<{ total: number; in_treatment: number; awaiting: number; no_plan: number; value: number }>(
    `SELECT COUNT(*) AS total,
       SUM(CASE WHEN EXISTS (SELECT 1 FROM treatment_plans tp WHERE tp.practice_id = p.practice_id AND tp.patient_ref = p.reference AND tp.status IN ('Scheduled','Started')) THEN 1 ELSE 0 END) AS in_treatment,
       SUM(CASE WHEN EXISTS (SELECT 1 FROM treatment_plans tp WHERE tp.practice_id = p.practice_id AND tp.patient_ref = p.reference AND tp.status = 'Presented') THEN 1 ELSE 0 END) AS awaiting,
       SUM(CASE WHEN NOT EXISTS (SELECT 1 FROM treatment_plans tp WHERE tp.practice_id = p.practice_id AND tp.patient_ref = p.reference) THEN 1 ELSE 0 END) AS no_plan,
       (SELECT COALESCE(SUM(tp.value), 0) FROM treatment_plans tp WHERE tp.practice_id = ? AND ${inClause('tp.branch_id', branchIds).sql}) AS value
     FROM patients p WHERE ${baseWhere.join(' AND ')}`,
    user.practiceId, ...inClause('branch_id', branchIds).params, ...baseParams,
  ) ?? { total: 0, in_treatment: 0, awaiting: 0, no_plan: 0, value: 0 }

  const linkFor = (next: Record<string, string | undefined>) => {
    const p = new URLSearchParams()
    const merged = { q: q || undefined, payment: payment !== 'all' ? payment : undefined, branch: branchParam || undefined, ...next }
    for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v)
    const qs = p.toString()
    return qs ? `/patients?${qs}` : '/patients'
  }

  return (
    <div>
      <PageHeader
        eyebrow="Patient Journey"
        title="Patients"
        description={`${summary.total} patient${summary.total === 1 ? '' : 's'} registered${branches.length > 1 ? ' across your branches' : ''}. Open a record to follow every treatment plan from presentation to completion, with appointments and follow-ups in one place.`}
        actions={<PatientDialog mode="create" branches={branches} triggerLabel="New patient" />}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Registered patients</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{summary.total ?? 0}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{summary.no_plan ?? 0} without a treatment plan yet</p>
        </div>
        <Link href={linkFor({ payment: undefined })} className="card p-4 transition hover:border-primary">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">In treatment</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{summary.in_treatment ?? 0}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Plan scheduled or in delivery</p>
        </Link>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Awaiting decision</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{summary.awaiting ?? 0}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Presented, no decision recorded</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Treatment value</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{fmtValue(summary.value ?? 0)}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">Value of plans in scope</p>
        </div>
      </div>

      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-5 py-4">
          <form method="get" action="/patients" className="flex flex-wrap items-center gap-2">
            {branchParam ? <input type="hidden" name="branch" value={branchParam} /> : null}
            {payment !== 'all' ? <input type="hidden" name="payment" value={payment} /> : null}
            <label htmlFor="patient-q" className="sr-only">Search patients</label>
            <input id="patient-q" name="q" defaultValue={q} placeholder="Search name, number or phone" className="field !w-64" />
            {branches.length > 1 ? (
              <>
                <label htmlFor="patient-branch" className="sr-only">Branch</label>
                <select id="patient-branch" name="branch" defaultValue={branchParam ?? 'all'} className="field !w-auto">
                  <option value="all">All branches</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </>
            ) : null}
            <button type="submit" className={btn.secondary}>Search</button>
          </form>
          <nav className="flex items-center gap-1 rounded-full bg-surface p-1" aria-label="Filter by payment type">
            {PAYMENT_FILTERS.map((f) => {
              const active = payment === f.id || (f.id === 'all' && payment !== 'Cash' && payment !== 'Insurance')
              return (
                <Link
                  key={f.id}
                  href={linkFor({ payment: f.id === 'all' ? undefined : f.id })}
                  aria-current={active ? 'page' : undefined}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${active ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-primary'}`}
                >
                  {f.label}
                </Link>
              )
            })}
          </nav>
          <p className="ml-auto text-xs text-muted-foreground">{rows.length} of {summary.total ?? 0} patients</p>
        </div>

        {rows.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="No patients match this view"
              description="Adjust the search or payment filter, or register a new patient."
              action={<PatientDialog mode="create" branches={branches} triggerLabel="New patient" />}
            />
          </div>
        ) : (
          <TableShell className="rounded-none border-0">
            <table className="tbl min-w-[820px]">
              <thead>
                <tr>
                  <th>Patient</th><th>Contact</th><th>Payment</th><th>Journey status</th><th>Treatment value</th><th>Registered</th><th><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => {
                  const statuses = (p.plan_statuses ?? '').split(',').filter(Boolean)
                  const journey = patientJourneyStatus(statuses)
                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="flex items-center gap-3">
                          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-xs font-bold text-primary">{patientInitials(p)}</span>
                          <div className="min-w-0">
                            <Link href={`/patients/${p.id}`} className="block truncate text-sm font-semibold text-foreground hover:text-primary hover:underline">{patientName(p)}</Link>
                            <p className="font-mono text-[11px] text-muted-foreground">{p.reference}</p>
                          </div>
                        </div>
                      </td>
                      <td className="text-xs">
                        <span className="block text-foreground">{p.phone ?? '—'}</span>
                        <span className="block text-muted-foreground">{p.email ?? '—'}</span>
                      </td>
                      <td className="text-xs">{p.payment_type ?? '—'}</td>
                      <td><Badge tone={journey.tone}>{journey.label}</Badge></td>
                      <td className="whitespace-nowrap font-semibold tnum">{p.plan_count > 0 ? fmtValue(p.plan_value) : '—'}</td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {fmtDate(p.created_at)}
                        {p.branch_name ? <span className="block">{p.branch_name}</span> : null}
                      </td>
                      <td className="text-right">
                        <Link href={`/patients/${p.id}`} className="text-xs font-bold text-primary hover:underline">Open</Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </TableShell>
        )}
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">Showing up to 200 patient records. Open a patient to see treatment journeys, appointments, follow-ups and specialised tracking.</p>
    </div>
  )
}
