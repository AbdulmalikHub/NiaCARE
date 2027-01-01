import Link from 'next/link'
import { allowedBranchIds, branchOptions, requirePermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { RECALL_OUTCOMES, RECALL_TYPES } from '@/lib/constants'
import { patientIdByRef } from '@/lib/patients'
import { createRecall, recordRecallOutcome } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Tabs, btn, statusBadgeTone } from '@/components/ui'

const VIEWS = [
  { id: 'due', label: 'Due now' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'upcoming', label: 'Due in next 30 days' },
  { id: 'in-progress', label: 'Contacted / booked' },
  { id: 'completed', label: 'Completed' },
  { id: 'all', label: 'All in period' },
]

export default async function RecallsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('recalls.manage')
  const sp = await searchParams
  const view = one(sp, 'view') ?? 'due'
  const period = periodFrom(sp)
  const rules = getRules(user.practiceId)
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user).filter((b) => allowed.includes(b.id))
  const branchParam = one(sp, 'branch')
  const branchIds = branchParam && branchParam !== 'all' && allowed.includes(branchParam) ? [branchParam] : allowed
  const currentPath = addQuery('/recalls', sp)

  const where: string[] = ['r.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  const b = inClause('r.branch_id', branchIds)
  where.push(b.sql)
  params.push(...b.params)
  let order = 'r.due_date ASC'
  if (view === 'due') { where.push(`r.due_date <= ? AND r.status IN ('Due','Contacted','Overdue')`); params.push(today) }
  else if (view === 'overdue') { where.push(`r.due_date < ? AND r.status IN ('Due','Contacted','Overdue')`); params.push(today) }
  else if (view === 'upcoming') { where.push(`r.due_date > ? AND r.due_date <= ? AND r.status IN ('Due','Contacted')`); params.push(today, addDays(today, 30)) }
  else if (view === 'in-progress') { where.push(`r.status IN ('Contacted','Booked','No response','Deferred')`) }
  else if (view === 'completed') { where.push(`r.status IN ('Completed','Declined')`); order = 'r.completed_at DESC, r.updated_at DESC' }
  else { where.push('r.due_date BETWEEN ? AND ?'); params.push(period.start, period.end); order = 'r.due_date DESC' }

  const rows = all<{
    id: string; patient_ref: string; recall_type: string; due_date: string; status: string; contact_attempts: number; last_contact_at: string | null;
    booked_appointment_id: string | null; assigned_name: string | null; branch_name: string; notes: string | null; completed_at: string | null;
  }>(
    `SELECT r.id, r.patient_ref, r.recall_type, r.due_date, r.status, r.contact_attempts, r.last_contact_at, r.booked_appointment_id, r.completed_at, r.notes,
       u.full_name AS assigned_name, b.name AS branch_name
     FROM recalls r JOIN branches b ON b.id = r.branch_id LEFT JOIN users u ON u.id = r.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 120`, ...params,
  )

  const patientIds = patientIdByRef(user.practiceId, rows.map((r) => r.patient_ref))
  const counts = get<{ due: number; overdue: number; escalated: number; upcoming: number }>(
    `SELECT
       SUM(CASE WHEN due_date <= ? AND status IN ('Due','Contacted','Overdue') THEN 1 ELSE 0 END) AS due,
       SUM(CASE WHEN due_date < ? AND status IN ('Due','Contacted','Overdue') THEN 1 ELSE 0 END) AS overdue,
       SUM(CASE WHEN due_date <= ? AND status IN ('Due','Contacted','Overdue') THEN 1 ELSE 0 END) AS escalated,
       SUM(CASE WHEN due_date > ? AND due_date <= ? AND status = 'Due' THEN 1 ELSE 0 END) AS upcoming
     FROM recalls WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}`,
    today, today, addDays(today, -rules.recall_overdue_escalate_days), today, addDays(today, 7), user.practiceId, ...inClause('branch_id', branchIds).params,
  ) ?? { due: 0, overdue: 0, escalated: 0, upcoming: 0 }

  const tabs = VIEWS.map((v) => ({ href: addQuery('/recalls', sp, { view: v.id }), label: v.label }))

  return (
    <div>
      <PageHeader
        title="Recall List"
        description={`Recall records by due date with contact attempts, bookings and overdue status. Recalls overdue by more than ${rules.recall_overdue_escalate_days} days escalate to the Practice Manager.`}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Due now</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.due ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overdue</p><p className={`mt-1 text-2xl font-extrabold tnum ${(counts.overdue ?? 0) > 0 ? 'text-danger' : ''}`}>{counts.overdue ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Escalated</p><p className={`mt-1 text-2xl font-extrabold tnum ${(counts.escalated ?? 0) > 0 ? 'text-danger' : ''}`}>{counts.escalated ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Due in 7 days</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.upcoming ?? 0}</p></div>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} current={currentPath} />
        <form method="get" action="/recalls" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          {view === 'all' ? (
            <>
              <div><label className="label" htmlFor="rc-from">From</label><input id="rc-from" type="date" name="from" defaultValue={period.custom ? period.start : ''} className="field !w-auto" /></div>
              <div><label className="label" htmlFor="rc-to">To</label><input id="rc-to" type="date" name="to" defaultValue={period.custom ? period.end : ''} className="field !w-auto" /></div>
            </>
          ) : null}
          {branches.length > 1 ? (
            <div>
              <label className="label" htmlFor="rc-branch">Branch</label>
              <select id="rc-branch" name="branch" defaultValue={branchParam ?? 'all'} className="field !w-auto">
                <option value="all">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          ) : null}
          <button type="submit" className={btn.secondary}>Apply</button>
        </form>
      </div>

      <Card className="mb-4 p-5">
        <details>
          <summary className={`${btn.primary} cursor-pointer list-none`}>Add a recall</summary>
          <div className="mt-4">
            <SectionTitle title="New recall record" description={`Default recall interval is ${rules.recall_interval_months} months.`} />
            <form action={createRecall} className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <input type="hidden" name="returnTo" value={currentPath} />
              <div><label className="label" htmlFor="rc-ref">Patient reference</label><input id="rc-ref" name="patient_ref" required placeholder="PT-1001" className="field font-mono" /></div>
              <div>
                <label className="label" htmlFor="rc-branch-new">Branch</label>
                <select id="rc-branch-new" name="branch_id" required className="field" defaultValue={branches.length === 1 ? branches[0].id : ''}>
                  <option value="" disabled>Select branch</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="rc-type">Recall type</label>
                <select id="rc-type" name="recall_type" className="field" defaultValue={RECALL_TYPES[0]}>{RECALL_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>
              </div>
              <div><label className="label" htmlFor="rc-due">Due date</label><input id="rc-due" type="date" name="due_date" required defaultValue={addDays(today, 30)} className="field" /></div>
              <div className="sm:col-span-2 lg:col-span-4"><SubmitButton pendingLabel="Adding…">Add recall</SubmitButton></div>
            </form>
          </div>
        </details>
      </Card>

      {rows.length === 0 ? (
        <EmptyState title="No recalls in this view" description="Recalls appear here as their due date approaches and when they fall overdue." />
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((r) => {
            const actionable = ['Due', 'Contacted', 'Overdue', 'No response', 'Deferred'].includes(r.status) && r.due_date <= addDays(today, 30)
            const overdue = r.due_date < today && ['Due', 'Contacted', 'Overdue'].includes(r.status)
            return (
              <li key={r.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {patientIds.get(r.patient_ref) ? <Link href={`/patients/${patientIds.get(r.patient_ref)}`} className="font-mono text-sm font-bold text-primary hover:underline">{r.patient_ref}</Link> : <span className="font-mono text-sm font-bold">{r.patient_ref}</span>}
                        <Badge tone={statusBadgeTone(r.status)}>{r.status}</Badge>
                        <Badge tone={overdue ? 'critical' : 'neutral'}>Due {fmtDate(r.due_date)}</Badge>
                        <span className="text-sm text-foreground">{r.recall_type}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {r.branch_name} · {r.assigned_name ?? 'Unassigned'} · {r.contact_attempts} contact attempt{r.contact_attempts === 1 ? '' : 's'} · Last contact {fmtDate(r.last_contact_at)}
                        {r.completed_at ? ` · Completed ${fmtDate(r.completed_at)}` : ''}
                      </p>
                      {r.notes ? <p className="mt-1 text-xs text-muted-foreground">Note: {r.notes}</p> : null}
                      {r.booked_appointment_id ? <p className="mt-1 text-xs font-medium text-success">Appointment booked — see the Appointments work list.</p> : null}
                    </div>
                  </div>
                  {actionable ? (
                    <details className="mt-3">
                      <summary className={`${btn.primary} cursor-pointer list-none`}>Record contact outcome</summary>
                      <form action={recordRecallOutcome} className="mt-3 grid gap-3 rounded-xl bg-surface/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
                        <input type="hidden" name="recall_id" value={r.id} />
                        <input type="hidden" name="returnTo" value={currentPath} />
                        <div>
                          <label className="label" htmlFor={`ro-${r.id}`}>Outcome</label>
                          <select id={`ro-${r.id}`} name="outcome" className="field" defaultValue="No response">
                            {RECALL_OUTCOMES.map((o) => <option key={o} value={o}>{o}</option>)}
                            <option value="Completed">Completed — patient attended</option>
                          </select>
                        </div>
                        <div><label className="label" htmlFor={`rd-${r.id}`}>Appointment date (if booked)</label><input id={`rd-${r.id}`} type="date" name="appointment_date" min={today} className="field" /></div>
                        <div>
                          <label className="label" htmlFor={`rt-${r.id}`}>Time (if booked)</label>
                          <select id={`rt-${r.id}`} name="appointment_time" className="field" defaultValue="09:15">{['08:30', '09:15', '10:00', '10:45', '11:30', '13:00', '13:45', '14:30', '15:15', '16:00'].map((t) => <option key={t} value={t}>{t}</option>)}</select>
                        </div>
                        <div><label className="label" htmlFor={`rn-${r.id}`}>Note</label><input id={`rn-${r.id}`} name="note" className="field" placeholder="Phone, SMS or letter" /></div>
                        <div className="sm:col-span-2 lg:col-span-4"><SubmitButton pendingLabel="Saving…">Save outcome</SubmitButton></div>
                      </form>
                    </details>
                  ) : null}
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
