import Link from 'next/link'
import { allowedBranchIds, branchOptions, can, requireAnyPermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { fmtValue } from '@/lib/intelligence'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { FilterBar } from '@/components/filter-bar'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, TableShell, btn, statusBadgeTone } from '@/components/ui'
import { PRIORITIES } from '@/lib/constants'
import { patientIdByRef } from '@/lib/patients'

const FILTERS = [
  { id: '', label: 'All plans' },
  { id: 'pending', label: 'Awaiting decision' },
  { id: 'pending_overdue', label: 'Pending past window' },
  { id: 'unscheduled', label: 'Accepted not scheduled' },
  { id: 'deferred', label: 'Deferred' },
  { id: 'stalled', label: 'Stalled' },
  { id: 'active', label: 'In progress' },
  { id: 'completed', label: 'Completed' },
]

export default async function TreatmentPlansPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['treatment.view_all', 'treatment.manage'])
  const sp = await searchParams
  const period = periodFrom(sp)
  const viewAll = can(user, 'treatment.view_all')
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user)
  const branchFilter = one(sp, 'branch')
  const branchIds = branchFilter && branchFilter !== 'all' && allowed.includes(branchFilter) ? [branchFilter] : allowed
  const filter = one(sp, 'filter') ?? ''
  const status = one(sp, 'status') ?? ''
  const q = (one(sp, 'q') ?? '').trim()
  const clinicianFilter = one(sp, 'clinician') ?? ''
  const rules = getRules(user.practiceId)
  const today = todayStr()

  const where: string[] = ['tp.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  const b = inClause('tp.branch_id', branchIds)
  where.push(b.sql)
  params.push(...b.params)
  if (!viewAll) {
    where.push('tp.assigned_clinician_id = ?')
    params.push(user.id)
  } else if (clinicianFilter) {
    where.push('tp.assigned_clinician_id = ?')
    params.push(clinicianFilter)
  }
  if (!['pending_overdue', 'unscheduled', 'stalled'].includes(filter)) {
    where.push('tp.plan_date BETWEEN ? AND ?')
    params.push(period.start, period.end)
  }
  if (status) {
    where.push('tp.status = ?')
    params.push(status)
  }
  if (q) {
    where.push('tp.patient_ref LIKE ?')
    params.push(`%${q.toUpperCase().replace(/[^A-Z0-9-]/g, '')}%`)
  }
  if (filter === 'pending') where.push(`tp.status = 'Presented'`)
  if (filter === 'pending_overdue') { where.push(`tp.status = 'Presented' AND tp.plan_date <= ?`); params.push(addDays(today, -rules.pending_plan_overdue_days)) }
  if (filter === 'unscheduled') where.push(`tp.status IN ('Accepted','Partially accepted')`)
  if (filter === 'deferred') where.push(`tp.status = 'Deferred'`)
  if (filter === 'stalled') { where.push(`tp.status IN ('Scheduled','Started') AND substr(tp.last_status_change_at,1,10) <= ?`); params.push(addDays(today, -rules.stalled_treatment_days)) }
  if (filter === 'active') where.push(`tp.status IN ('Scheduled','Started')`)
  if (filter === 'completed') where.push(`tp.status = 'Completed'`)

  const plans = all<{ id: string; patient_ref: string; plan_date: string; category: string; value: number; priority: string; status: string; expected_next_step: string | null; expected_next_step_date: string | null; branch_name: string; clinician_name: string | null; accepted_at: string | null; last_status_change_at: string }>(
    `SELECT tp.id, tp.patient_ref, tp.plan_date, tp.category, tp.value, tp.priority, tp.status, tp.expected_next_step, tp.expected_next_step_date,
       b.name AS branch_name, u.full_name AS clinician_name, tp.accepted_at, tp.last_status_change_at
     FROM treatment_plans tp JOIN branches b ON b.id = tp.branch_id LEFT JOIN users u ON u.id = tp.assigned_clinician_id
     WHERE ${where.join(' AND ')} ORDER BY tp.plan_date DESC, tp.created_at DESC LIMIT 150`,
    ...params,
  )

  const counts = get<{ pending: number; unscheduled: number; overdue_pending: number; overdue_unscheduled: number; stalled: number }>(
    `SELECT
       SUM(CASE WHEN status = 'Presented' THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status IN ('Accepted','Partially accepted') THEN 1 ELSE 0 END) AS unscheduled,
       SUM(CASE WHEN status = 'Presented' AND plan_date <= ? THEN 1 ELSE 0 END) AS overdue_pending,
       SUM(CASE WHEN status IN ('Accepted','Partially accepted') AND accepted_at IS NOT NULL AND substr(accepted_at,1,10) <= ? THEN 1 ELSE 0 END) AS overdue_unscheduled,
       SUM(CASE WHEN status IN ('Scheduled','Started') AND substr(last_status_change_at,1,10) <= ? THEN 1 ELSE 0 END) AS stalled
     FROM treatment_plans WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}${viewAll ? '' : ' AND assigned_clinician_id = ?'}`,
    addDays(today, -rules.pending_plan_overdue_days), addDays(today, -rules.accepted_unscheduled_days), addDays(today, -rules.stalled_treatment_days), user.practiceId,
    ...inClause('branch_id', branchIds).params, ...(viewAll ? [] : [user.id]),
  ) ?? { pending: 0, unscheduled: 0, overdue_pending: 0, overdue_unscheduled: 0, stalled: 0 }

  const patientIds = patientIdByRef(user.practiceId, plans.map((p) => p.patient_ref))
  const clinicians = all<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE practice_id = ? AND role = 'dentist' AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const basePath = '/treatment-plans'
  const tabs = FILTERS.map((f) => ({
    href: addQuery(basePath, sp, { filter: f.id || undefined, status: f.id ? undefined : status || undefined }),
    label: f.label,
  }))

  return (
    <div>
      <PageHeader
        title={viewAll ? 'Treatment Plans' : 'My Treatment Plans'}
        description={viewAll ? 'Every treatment plan with its status, value, next step and responsible clinician. Plans move from presented to accepted, scheduled, started and completed.' : 'Treatment plans assigned to you. Update decisions and treatment progress so coordinators and managers see the current state.'}
        actions={can(user, 'treatment.manage') ? <Link href="/treatment-plans/new" className={btn.primary}>New treatment plan</Link> : null}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Link href={addQuery(basePath, sp, { filter: 'pending', status: undefined })} className="card p-4 transition hover:border-primary">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Awaiting decision</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{counts.pending}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{counts.overdue_pending} past the {rules.pending_plan_overdue_days}-day window</p>
        </Link>
        <Link href={addQuery(basePath, sp, { filter: 'unscheduled', status: undefined })} className="card p-4 transition hover:border-primary">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Accepted, not scheduled</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{counts.unscheduled}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{counts.overdue_unscheduled} past the {rules.accepted_unscheduled_days}-day window</p>
        </Link>
        <Link href={addQuery(basePath, sp, { filter: 'stalled', status: undefined })} className="card p-4 transition hover:border-primary">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Stalled</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{counts.stalled}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">No progress for {rules.stalled_treatment_days}+ days</p>
        </Link>
        <Link href={addQuery(basePath, sp, { filter: 'completed', status: undefined })} className="card p-4 transition hover:border-primary">
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completed in period</p>
          <p className="mt-1 text-2xl font-extrabold tnum">{get<{ c: number }>(`SELECT COUNT(*) AS c FROM treatment_plans WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql} AND substr(completed_at,1,10) BETWEEN ? AND ?${viewAll ? '' : ' AND assigned_clinician_id = ?'}`, user.practiceId, ...inClause('branch_id', branchIds).params, period.start, period.end, ...(viewAll ? [] : [user.id]))?.c ?? 0}</p>
          <p className="mt-0.5 text-xs text-muted-foreground">{period.label}</p>
        </Link>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <FilterBar
          branches={branches}
          branchId={branchFilter && branchFilter !== 'all' ? branchFilter : null}
          period={period}
          path={basePath}
          hidden={{ filter: filter || undefined, status: status || undefined, q: q || undefined, clinician: clinicianFilter || undefined }}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {tabs.map((tab) => {
            const active = tab.href === addQuery(basePath, sp, { filter: filter || undefined, status: filter ? undefined : status || undefined })
            return (
              <Link key={tab.label} href={tab.href} className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${active ? 'bg-primary text-primary-foreground' : 'bg-card text-muted-foreground ring-1 ring-border hover:text-primary'}`}>
                {tab.label}
              </Link>
            )
          })}
        </div>
        <form method="get" action={basePath} className="flex flex-wrap items-end gap-2">
          {one(sp, 'branch') ? <input type="hidden" name="branch" value={one(sp, 'branch')} /> : null}
          {one(sp, 'period') ? <input type="hidden" name="period" value={one(sp, 'period')} /> : null}
          {filter ? <input type="hidden" name="filter" value={filter} /> : null}
          {status ? <input type="hidden" name="status" value={status} /> : null}
          <div>
            <label className="label" htmlFor="tp-q">Patient reference</label>
            <input id="tp-q" name="q" defaultValue={q} placeholder="PT-1001" className="field !w-40" />
          </div>
          {viewAll && clinicians.length > 0 ? (
            <div>
              <label className="label" htmlFor="tp-clinician">Clinician</label>
              <select id="tp-clinician" name="clinician" defaultValue={clinicianFilter} className="field !w-auto">
                <option value="">All clinicians</option>
                {clinicians.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
              </select>
            </div>
          ) : null}
          <button type="submit" className={btn.secondary}>Search</button>
        </form>
      </div>

      {plans.length === 0 ? (
        <EmptyState title="No treatment plans match these filters" description="Adjust the filters, or create a new treatment plan if you are a clinician." action={can(user, 'treatment.manage') ? <Link href="/treatment-plans/new" className={btn.primary}>New treatment plan</Link> : undefined} />
      ) : (
        <Card className="overflow-hidden">
          <TableShell className="border-0">
            <table className="tbl min-w-[900px]">
              <thead>
                <tr>
                  <th>Patient</th><th>Plan date</th><th>Treatment</th><th>Value</th><th>Priority</th><th>Status</th><th>Next step</th><th>Clinician</th><th>Branch</th><th />
                </tr>
              </thead>
              <tbody>
                {plans.map((p) => (
                  <tr key={p.id}>
                    <td>{patientIds.get(p.patient_ref) ? <Link href={`/patients/${patientIds.get(p.patient_ref)}`} className="font-mono text-xs font-semibold text-primary hover:underline">{p.patient_ref}</Link> : <span className="font-mono text-xs font-semibold">{p.patient_ref}</span>}</td>
                    <td className="whitespace-nowrap">{fmtDate(p.plan_date)}</td>
                    <td>{p.category}</td>
                    <td className="whitespace-nowrap tnum">{fmtValue(p.value)}</td>
                    <td><Badge tone={p.priority === 'High' ? 'critical' : p.priority === 'Low' ? 'neutral' : 'warning'}>{p.priority}</Badge></td>
                    <td><Badge tone={statusBadgeTone(p.status)}>{p.status}</Badge></td>
                    <td className="text-xs text-muted-foreground">{p.expected_next_step ?? '—'}{p.expected_next_step_date ? <span className="block">{fmtDate(p.expected_next_step_date)}</span> : null}</td>
                    <td className="whitespace-nowrap text-xs">{p.clinician_name ?? '—'}</td>
                    <td className="whitespace-nowrap text-xs text-muted-foreground">{p.branch_name}</td>
                    <td><Link href={`/treatment-plans/${p.id}`} className="text-xs font-bold text-primary hover:underline">Open →</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </TableShell>
        </Card>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Showing up to 150 plans for {period.label} · {PRIORITIES.length} priority levels · Statuses: Presented → Accepted / Partially accepted / Deferred / Declined → Scheduled → Started → Completed.</p>
    </div>
  )
}
