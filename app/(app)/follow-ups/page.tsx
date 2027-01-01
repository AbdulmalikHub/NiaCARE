import Link from 'next/link'
import { allowedBranchIds, branchOptions, can, requireAnyPermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { fmtDate, todayStr } from '@/lib/dates'
import { addQuery, one, type SP } from '@/lib/params'
import { FOLLOWUP_TYPES } from '@/lib/constants'
import { patientIdByRef } from '@/lib/patients'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, Tabs, btn, statusBadgeTone } from '@/components/ui'
import { FollowUpForm } from './follow-up-form'
import { refreshEngineAction } from '@/app/actions/management'
import { SubmitButton } from '@/components/form'

const VIEWS = [
  { id: 'overdue', label: 'Overdue' },
  { id: 'today', label: 'Due today' },
  { id: 'open', label: 'Open' },
  { id: 'treatment', label: 'Treatment follow-up' },
  { id: 'noshow', label: 'No-show follow-up' },
  { id: 'recall', label: 'Recall follow-up' },
  { id: 'completed', label: 'Recently completed' },
]

export default async function FollowUpsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['followups.manage', 'followups.view_all'])
  const sp = await searchParams
  const view = one(sp, 'view') ?? 'open'
  const typeFilter = one(sp, 'type') ?? ''
  const assigneeFilter = one(sp, 'assignee') ?? ''
  const search = (one(sp, 'q') ?? '').trim().toUpperCase()
  const viewAll = can(user, 'followups.view_all')
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user).filter((b) => allowed.includes(b.id))
  const branchParam = one(sp, 'branch')
  const branchIds = branchParam && branchParam !== 'all' && allowed.includes(branchParam) ? [branchParam] : allowed
  const today = todayStr()

  const where: string[] = ['f.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  const b = inClause('f.branch_id', branchIds)
  where.push(b.sql)
  params.push(...b.params)

  if (!viewAll) {
    where.push('(f.assigned_to = ? OR f.assigned_to IS NULL)')
    params.push(user.id)
  } else if (assigneeFilter) {
    where.push('f.assigned_to = ?')
    params.push(assigneeFilter)
  }
  if (view === 'overdue') { where.push(`f.status IN ('Open','In progress','Escalated') AND f.due_date < ?`); params.push(today) }
  else if (view === 'today') { where.push(`f.status IN ('Open','In progress','Escalated') AND f.due_date = ?`); params.push(today) }
  else if (view === 'open') { where.push(`f.status IN ('Open','In progress','Escalated')`) }
  else if (view === 'treatment') { where.push(`f.type = 'Treatment follow-up' AND f.status IN ('Open','In progress','Escalated')`) }
  else if (view === 'noshow') { where.push(`f.type = 'No-show follow-up' AND f.status IN ('Open','In progress','Escalated')`) }
  else if (view === 'recall') { where.push(`f.type = 'Recall follow-up' AND f.status IN ('Open','In progress','Escalated')`) }
  else if (view === 'completed') { where.push('f.status = \'Completed\'') }
  if (typeFilter) { where.push('f.type = ?'); params.push(typeFilter) }
  if (search) { where.push('f.patient_ref LIKE ?'); params.push(`%${search.replace(/[^A-Z0-9-]/g, '')}%`) }

  const rows = all<{
    id: string; patient_ref: string; type: string; reason: string | null; source: string; due_date: string; status: string; contact_attempts: number;
    outcome: string | null; last_contact_date: string | null; escalation_level: number; escalated_at: string | null; treatment_plan_id: string | null;
    plan_status: string | null; plan_category: string | null; assigned_name: string | null; assigned_to: string | null; branch_name: string; created_at: string; completed_at: string | null;
  }>(
    `SELECT f.id, f.patient_ref, f.type, f.reason, f.source, f.due_date, f.status, f.contact_attempts, f.outcome, f.last_contact_date, f.escalation_level, f.escalated_at,
       f.treatment_plan_id, f.assigned_to, f.created_at, f.completed_at, tp.status AS plan_status, tp.category AS plan_category, u.full_name AS assigned_name, b.name AS branch_name
     FROM follow_ups f JOIN branches b ON b.id = f.branch_id LEFT JOIN treatment_plans tp ON tp.id = f.treatment_plan_id LEFT JOIN users u ON u.id = f.assigned_to
     WHERE ${where.join(' AND ')} ORDER BY ${view === 'completed' ? 'f.completed_at DESC' : 'f.due_date ASC, f.created_at ASC'} LIMIT 100`,
    ...params,
  )

  const counts = get<{ overdue: number; today: number; open: number; escalated: number }>(
    `SELECT
       SUM(CASE WHEN status IN ('Open','In progress','Escalated') AND due_date < ? THEN 1 ELSE 0 END) AS overdue,
       SUM(CASE WHEN status IN ('Open','In progress','Escalated') AND due_date = ? THEN 1 ELSE 0 END) AS today,
       SUM(CASE WHEN status IN ('Open','In progress','Escalated') THEN 1 ELSE 0 END) AS open,
       SUM(CASE WHEN status = 'Escalated' THEN 1 ELSE 0 END) AS escalated
     FROM follow_ups WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}${viewAll ? '' : ' AND (assigned_to = ? OR assigned_to IS NULL)'}`,
    today, today, user.practiceId, ...inClause('branch_id', branchIds).params, ...(viewAll ? [] : [user.id]),
  ) ?? { overdue: 0, today: 0, open: 0, escalated: 0 }

  const patientIds = patientIdByRef(user.practiceId, rows.map((r) => r.patient_ref))
  const responsibleOptions = all<{ id: string; name: string }>(`SELECT id, full_name AS name FROM users WHERE practice_id = ? AND role IN ('coordinator','manager') AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const currentPath = addQuery('/follow-ups', sp)
  const canRecord = can(user, 'followups.manage')
  const tabs = VIEWS.map((v) => ({ href: addQuery('/follow-ups', sp, { view: v.id }), label: v.label }))

  return (
    <div>
      <PageHeader
        title={viewAll ? 'Patient Follow-ups' : 'My Follow-ups'}
        description="Follow-up tasks created from accepted treatment, missed appointments, deferred treatment, recalls and patient requests. Record the contact outcome so the next step is scheduled."
        actions={
          <form action={refreshEngineAction}>
            <input type="hidden" name="returnTo" value={currentPath} />
            <SubmitButton variant="secondary" pendingLabel="Checking…">Run workflow checks</SubmitButton>
          </form>
        }
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Open</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.open}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Due today</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.today}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overdue</p><p className={`mt-1 text-2xl font-extrabold tnum ${counts.overdue > 0 ? 'text-danger' : ''}`}>{counts.overdue}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Escalated</p><p className={`mt-1 text-2xl font-extrabold tnum ${counts.escalated > 0 ? 'text-danger' : ''}`}>{counts.escalated}</p></div>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} current={currentPath} />
        <form method="get" action="/follow-ups" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          <div>
            <label className="label" htmlFor="fu-branch">Branch</label>
            <select id="fu-branch" name="branch" defaultValue={branchParam ?? 'all'} className="field !w-auto">
              <option value="all">All my branches</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="fu-type">Type</label>
            <select id="fu-type" name="type" defaultValue={typeFilter} className="field !w-auto">
              <option value="">All types</option>
              {FOLLOWUP_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          {viewAll ? (
            <div>
              <label className="label" htmlFor="fu-assignee">Assigned to</label>
              <select id="fu-assignee" name="assignee" defaultValue={assigneeFilter} className="field !w-auto">
                <option value="">Anyone</option>
                {responsibleOptions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="fu-q">Patient ref</label>
            <input id="fu-q" name="q" defaultValue={one(sp, 'q') ?? ''} className="field !w-32 font-mono" placeholder="PT-1001" />
          </div>
          <button type="submit" className={btn.secondary}>Apply</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No follow-ups in this view" description="Follow-ups appear here when treatment is accepted or deferred, when a patient misses an appointment, or when a recall falls overdue." />
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((f) => {
            const overdue = ['Open', 'In progress', 'Escalated'].includes(f.status) && f.due_date < today
            return (
              <li key={f.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {patientIds.get(f.patient_ref) ? <Link href={`/patients/${patientIds.get(f.patient_ref)}`} className="font-mono text-sm font-bold text-primary hover:underline">{f.patient_ref}</Link> : <span className="font-mono text-sm font-bold">{f.patient_ref}</span>}
                        <Badge tone="primary">{f.type}</Badge>
                        <Badge tone={statusBadgeTone(f.status)}>{f.status}</Badge>
                        {overdue ? <Badge tone="critical">Overdue {fmtDate(f.due_date)}</Badge> : <Badge tone="neutral">Due {fmtDate(f.due_date)}</Badge>}
                        {f.escalation_level > 0 ? <Badge tone="critical">Escalated to manager</Badge> : null}
                      </div>
                      <p className="mt-1.5 text-sm text-foreground">{f.reason ?? f.type}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {f.branch_name} · Assigned to {f.assigned_name ?? 'Unassigned'} · {f.contact_attempts} contact attempt{f.contact_attempts === 1 ? '' : 's'} · Last contact {fmtDate(f.last_contact_date)} · Source: {f.source}
                      </p>
                      {f.treatment_plan_id ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Linked plan: <Link href={`/treatment-plans/${f.treatment_plan_id}`} className="font-semibold text-primary hover:underline">{f.plan_category} · {f.plan_status}</Link>
                        </p>
                      ) : null}
                      {f.outcome ? <p className="mt-1 text-xs font-medium text-foreground">Recorded outcome: {f.outcome}</p> : null}
                    </div>
                    {f.status === 'Completed' ? (
                      <p className="text-xs text-muted-foreground">Completed {fmtDate(f.completed_at)}</p>
                    ) : null}
                  </div>
                  {canRecord && f.status !== 'Completed' && f.status !== 'Cancelled' ? (
                    <details className="group mt-3">
                      <summary className={`${btn.primary} cursor-pointer list-none`}>Record follow-up</summary>
                      <div className="mt-3 rounded-xl bg-surface/70 p-4">
                        <FollowUpForm followUpId={f.id} returnTo={currentPath} responsibleOptions={responsibleOptions} />
                      </div>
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
