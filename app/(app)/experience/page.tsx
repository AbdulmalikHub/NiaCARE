import type { Metadata } from 'next'
import { allowedBranchIds, branchOptions, requirePermission } from '@/lib/auth'
import { all, inClause } from '@/lib/db'
import { fmtDate, fmtDateTime, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { computeModule, getModuleCtx } from '@/lib/intelligence'
import { COMPLAINT_CATEGORIES, COMPLAINT_OPEN_STATUSES, COMPLAINT_STATUSES } from '@/lib/constants'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { createComplaint, updateComplaint } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Tabs, btn, statusBadgeTone } from '@/components/ui'

export const metadata: Metadata = { title: 'Patient Experience · NiaCare' }

const VIEWS = [
  { id: 'open', label: 'Open' },
  { id: 'overdue', label: 'Past target' },
  { id: 'unassigned', label: 'Unassigned' },
  { id: 'escalated', label: 'Escalated' },
  { id: 'resolved', label: 'Resolved & closed' },
  { id: 'all', label: 'All in period' },
]

export default async function ExperiencePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('experience.manage')
  const sp = await searchParams
  const view = one(sp, 'view') ?? 'open'
  const period = periodFrom(sp)
  const rules = getRules(user.practiceId)
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user).filter((b) => allowed.includes(b.id))
  const branchParam = one(sp, 'branch')
  const branchIds = branchParam && branchParam !== 'all' && allowed.includes(branchParam) ? [branchParam] : allowed
  const currentPath = addQuery('/experience', sp)

  const moduleResult = computeModule({ practiceId: user.practiceId, branchIds }, period, 'experience', getModuleCtx(user.practiceId), { light: true })
  const facts = moduleResult.facts

  const openList = COMPLAINT_OPEN_STATUSES.map(() => '?').join(', ')
  const where: string[] = ['c.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  const b = inClause('c.branch_id', branchIds)
  where.push(b.sql)
  params.push(...b.params)
  if (view === 'open') { where.push(`c.status IN (${openList})`); params.push(...COMPLAINT_OPEN_STATUSES) }
  else if (view === 'overdue') { where.push(`c.status IN (${openList}) AND c.target_date < ?`); params.push(...COMPLAINT_OPEN_STATUSES, today) }
  else if (view === 'unassigned') { where.push(`c.status IN (${openList}) AND c.owner_id IS NULL`); params.push(...COMPLAINT_OPEN_STATUSES) }
  else if (view === 'escalated') { where.push(`c.status IN (${openList}) AND c.escalated = 1`); params.push(...COMPLAINT_OPEN_STATUSES) }
  else if (view === 'resolved') { where.push(`c.status IN ('Resolved','Closed')`) }
  else { where.push('c.received_date BETWEEN ? AND ?'); params.push(period.start, period.end) }

  const rows = all<{
    id: string; patient_ref: string; category: string; description: string; received_date: string; status: string; investigation_status: string | null;
    owner_id: string | null; owner_name: string | null; target_date: string | null; resolved_at: string | null; closed_at: string | null;
    escalated: number; escalated_at: string | null; recurring: number; resolution_summary: string | null; branch_name: string;
  }>(
    `SELECT c.id, c.patient_ref, c.category, c.description, c.received_date, c.status, c.investigation_status, c.owner_id, c.target_date, c.resolved_at, c.closed_at,
       c.escalated, c.escalated_at, c.recurring, c.resolution_summary, b.name AS branch_name, u.full_name AS owner_name
     FROM complaints c JOIN branches b ON b.id = c.branch_id LEFT JOIN users u ON u.id = c.owner_id
     WHERE ${where.join(' AND ')} ORDER BY CASE WHEN c.status IN ('Resolved','Closed') THEN 1 ELSE 0 END, c.target_date ASC, c.received_date DESC LIMIT 80`, ...params,
  )

  const owners = all<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE practice_id = ? AND role IN ('manager','owner','coordinator') AND is_active = 1 ORDER BY CASE role WHEN 'manager' THEN 0 WHEN 'owner' THEN 1 ELSE 2 END, full_name`, user.practiceId)
  const tabs = VIEWS.map((v) => ({ href: addQuery('/experience', sp, { view: v.id }), label: v.label }))

  return (
    <div>
      <PageHeader
        title="Patient Experience"
        description={`Feedback sentiment and the complaints register. Complaints have a ${rules.complaint_target_days}-day resolution target; complaints unresolved ${rules.complaint_escalate_days}+ days past target escalate to the Practice Manager and Owner. Recurring themes are flagged when a category reaches ${rules.complaint_recurring_count} complaints in 90 days.`}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Positive feedback</p><p className="mt-1 text-2xl font-extrabold tnum">{moduleResult.headline.display}</p><p className="mt-0.5 text-xs text-muted-foreground">{facts.feedback_count} responses · target {moduleResult.headline.targetDisplay}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Negative responses</p><p className={`mt-1 text-2xl font-extrabold tnum ${facts.negative > 0 ? 'text-warning' : ''}`}>{facts.negative}</p><p className="mt-0.5 text-xs text-muted-foreground">In {period.label}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Open complaints</p><p className="mt-1 text-2xl font-extrabold tnum">{facts.open_complaints}</p><p className="mt-0.5 text-xs text-muted-foreground">{facts.overdue_open} past target · {facts.unassigned_open} unassigned</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Escalated</p><p className={`mt-1 text-2xl font-extrabold tnum ${facts.escalated_open > 0 ? 'text-danger' : ''}`}>{facts.escalated_open}</p><p className="mt-0.5 text-xs text-muted-foreground">Awaiting management attention</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Recurring themes</p><p className={`mt-1 text-2xl font-extrabold tnum ${facts.recurring_themes > 0 ? 'text-warning' : ''}`}>{facts.recurring_themes}</p><p className="mt-0.5 text-xs text-muted-foreground">{facts.recurring_top_count > 0 ? `${facts.recurring_top_count} complaints in one category (90 days)` : 'None at threshold'}</p></div>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} current={currentPath} />
        <form method="get" action="/experience" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          {view === 'all' ? (
            <>
              <div><label className="label" htmlFor="ex-from">From</label><input id="ex-from" type="date" name="from" defaultValue={period.custom ? period.start : ''} className="field !w-auto" /></div>
              <div><label className="label" htmlFor="ex-to">To</label><input id="ex-to" type="date" name="to" defaultValue={period.custom ? period.end : ''} className="field !w-auto" /></div>
            </>
          ) : null}
          {branches.length > 1 ? (
            <div>
              <label className="label" htmlFor="ex-branch">Branch</label>
              <select id="ex-branch" name="branch" defaultValue={branchParam ?? 'all'} className="field !w-auto">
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
          <summary className={`${btn.primary} cursor-pointer list-none`}>Log a complaint</summary>
          <div className="mt-4">
            <SectionTitle title="New complaint" description="Capture the complaint with its category and branch. An owner must be assigned before investigation." />
            <form action={createComplaint} className="mt-3 grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="returnTo" value={currentPath} />
              <div><label className="label" htmlFor="cm-ref">Patient reference</label><input id="cm-ref" name="patient_ref" required placeholder="PT-1001" className="field font-mono" /></div>
              <div>
                <label className="label" htmlFor="cm-branch">Branch</label>
                <select id="cm-branch" name="branch_id" required className="field" defaultValue={branches.length === 1 ? branches[0].id : ''}>
                  <option value="" disabled>Select branch</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="cm-category">Category</label>
                <select id="cm-category" name="category" className="field" defaultValue={COMPLAINT_CATEGORIES[0]}>{COMPLAINT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}</select>
              </div>
              <div><label className="label" htmlFor="cm-date">Date received</label><input id="cm-date" type="date" name="received_date" required defaultValue={today} max={today} className="field" /></div>
              <div className="sm:col-span-2"><label className="label" htmlFor="cm-desc">Description</label><textarea id="cm-desc" name="description" rows={3} required className="field" placeholder="What happened, from the patient's perspective." /></div>
              <div className="sm:col-span-2"><SubmitButton pendingLabel="Saving…">Log complaint</SubmitButton></div>
            </form>
          </div>
        </details>
      </Card>

      {rows.length === 0 ? (
        <EmptyState title="No complaints in this view" description="Complaints appear here from the moment they are logged until they are closed." />
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((c) => {
            const open = (COMPLAINT_OPEN_STATUSES as readonly string[]).includes(c.status)
            const overdue = open && c.target_date && c.target_date < today
            return (
              <li key={c.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold">{c.patient_ref}</span>
                        <Badge tone={statusBadgeTone(c.status)}>{c.status}</Badge>
                        <Badge tone="neutral">{c.category}</Badge>
                        {overdue ? <Badge tone="critical">Past target ({fmtDate(c.target_date)})</Badge> : open && c.target_date ? <Badge tone="neutral">Target {fmtDate(c.target_date)}</Badge> : null}
                        {c.escalated ? <Badge tone="critical">Escalated {fmtDate(c.escalated_at)}</Badge> : null}
                        {c.recurring ? <Badge tone="warning">Recurring theme</Badge> : null}
                      </div>
                      <p className="mt-2 text-sm text-foreground">{c.description}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Received {fmtDate(c.received_date)} · {c.branch_name} · Owner: {c.owner_name ?? 'Unassigned'}
                        {c.investigation_status ? ` · Investigation: ${c.investigation_status}` : ''}
                        {c.resolved_at ? ` · Resolved ${fmtDate(c.resolved_at)}` : ''}
                        {c.closed_at ? ` · Closed ${fmtDate(c.closed_at)}` : ''}
                      </p>
                      {c.resolution_summary ? <p className="mt-1.5 rounded-lg bg-success-bg px-3 py-2 text-xs text-success"><span className="font-semibold">Resolution:</span> {c.resolution_summary}</p> : null}
                    </div>
                  </div>

                  {open ? (
                    <details className="mt-3">
                      <summary className={`${btn.primary} cursor-pointer list-none`}>Manage complaint</summary>
                      <div className="mt-3 grid gap-3 rounded-xl bg-surface/70 p-4 lg:grid-cols-3">
                        <form action={updateComplaint} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                          <input type="hidden" name="complaint_id" value={c.id} />
                          <input type="hidden" name="action" value="assign" />
                          <input type="hidden" name="returnTo" value={currentPath} />
                          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Assign owner</p>
                          <select name="owner_id" className="field" defaultValue={c.owner_id ?? ''} aria-label="Complaint owner">
                            <option value="" disabled>Select owner</option>
                            {owners.map((o) => <option key={o.id} value={o.id}>{o.full_name}</option>)}
                          </select>
                          <SubmitButton variant="secondary" className="!py-1.5 !text-xs" pendingLabel="…">Assign</SubmitButton>
                        </form>
                        <form action={updateComplaint} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                          <input type="hidden" name="complaint_id" value={c.id} />
                          <input type="hidden" name="action" value="status" />
                          <input type="hidden" name="returnTo" value={currentPath} />
                          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Update progress</p>
                          <select name="status" className="field" defaultValue={c.status} aria-label="Complaint status">
                            {COMPLAINT_STATUSES.filter((s) => s !== 'Resolved' && s !== 'Closed').map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                          <select name="investigation_status" className="field" defaultValue={c.investigation_status ?? 'Not started'} aria-label="Investigation status">
                            {['Not started', 'In progress', 'Completed'].map((s) => <option key={s} value={s}>{s}</option>)}
                          </select>
                          <input name="note" placeholder="Progress note" className="field" aria-label="Progress note" />
                          <SubmitButton variant="secondary" className="!py-1.5 !text-xs" pendingLabel="…">Update</SubmitButton>
                        </form>
                        <form action={updateComplaint} className="flex flex-col gap-2 rounded-lg border border-border bg-card p-3">
                          <input type="hidden" name="complaint_id" value={c.id} />
                          <input type="hidden" name="action" value="resolve" />
                          <input type="hidden" name="returnTo" value={currentPath} />
                          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Record resolution</p>
                          <textarea name="resolution_summary" rows={2} required className="field" placeholder="What was done for the patient and what changed." aria-label="Resolution summary" />
                          <SubmitButton variant="lime" className="!py-1.5 !text-xs" pendingLabel="…">Mark resolved</SubmitButton>
                        </form>
                        <div className="flex flex-wrap items-center gap-2 lg:col-span-3">
                          {!c.escalated ? (
                            <form action={updateComplaint}>
                              <input type="hidden" name="complaint_id" value={c.id} />
                              <input type="hidden" name="action" value="escalate" />
                              <input type="hidden" name="returnTo" value={currentPath} />
                              <SubmitButton variant="danger" className="!py-1 !text-xs" pendingLabel="…">Escalate to owner</SubmitButton>
                            </form>
                          ) : null}
                          {c.owner_id ? (
                            <form action={updateComplaint}>
                              <input type="hidden" name="complaint_id" value={c.id} />
                              <input type="hidden" name="action" value="close" />
                              <input type="hidden" name="returnTo" value={currentPath} />
                              <SubmitButton variant="secondary" className="!py-1 !text-xs" pendingLabel="…">Close complaint</SubmitButton>
                            </form>
                          ) : null}
                          <span className="text-xs text-muted-foreground">Target resolution {fmtDate(c.target_date)} · last updated {fmtDateTime(c.received_date)}</span>
                        </div>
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
