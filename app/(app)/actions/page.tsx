import Link from 'next/link'
import type { Metadata } from 'next'
import { branchOptions, can, requireAnyPermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { ACTION_SOURCES, MODULES, moduleLabel } from '@/lib/constants'
import { addQuery, one, type SP } from '@/lib/params'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, Stat, Tabs, btn, statusBadgeTone } from '@/components/ui'

export const metadata: Metadata = { title: 'Management Actions · NiaCare' }

const VIEWS = [
  { id: 'open', label: 'Open' },
  { id: 'overdue', label: 'Overdue' },
  { id: 'verification', label: 'Awaiting verification' },
  { id: 'completed', label: 'Completed' },
  { id: 'closed', label: 'Closed' },
  { id: 'all', label: 'All' },
]

export default async function ActionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['actions.manage', 'actions.approve', 'safety.manage'])
  const sp = await searchParams
  const view = one(sp, 'view') ?? one(sp, 'status') ?? 'open'
  const kind = one(sp, 'kind') ?? ''
  const source = one(sp, 'source') ?? ''
  const moduleKey = one(sp, 'module') ?? ''
  const branchParam = one(sp, 'branch') ?? ''
  const q = (one(sp, 'q') ?? '').trim()
  const manage = can(user, 'actions.manage')
  const safetyOnly = !manage && !can(user, 'actions.approve')
  const branches = branchOptions(user)

  const where: string[] = ['m.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  if (safetyOnly) where.push(`m.kind = 'corrective'`)
  if (branchParam && branchParam !== 'all' && branches.some((b) => b.id === branchParam)) { where.push('m.branch_id = ?'); params.push(branchParam) }
  if (kind) { where.push('m.kind = ?'); params.push(kind) }
  if (source) { where.push('m.source = ?'); params.push(source) }
  if (moduleKey) { where.push('m.module = ?'); params.push(moduleKey) }
  if (q) { where.push('m.title LIKE ?'); params.push(`%${q}%`) }

  const viewWhere: Record<string, string> = {
    open: `m.status NOT IN ('Completed','Closed')`,
    overdue: `m.status = 'Overdue'`,
    verification: `m.status = 'Pending verification'`,
    completed: `m.status = 'Completed'`,
    closed: `m.status = 'Closed'`,
    all: '1 = 1',
  }
  const viewClause = viewWhere[view] ?? viewWhere.open

  const rows = all<{
    id: string; title: string; kind: string; source: string; module: string | null; priority: string; status: string; due_date: string | null;
    created_date: string; responsible_name: string | null; branch_name: string | null; completed_at: string | null; closed_at: string | null;
  }>(
    `SELECT m.id, m.title, m.kind, m.source, m.module, m.priority, m.status, m.due_date, m.created_date, m.completed_at, m.closed_at, u.full_name AS responsible_name, b.name AS branch_name
     FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id LEFT JOIN branches b ON b.id = m.branch_id
     WHERE ${where.join(' AND ')} AND ${viewClause}
     ORDER BY CASE m.status WHEN 'Overdue' THEN 0 WHEN 'Pending verification' THEN 1 WHEN 'In progress' THEN 2 WHEN 'Assigned' THEN 3 WHEN 'Open' THEN 4 ELSE 5 END, m.due_date ASC LIMIT 150`, ...params,
  )

  const counts = get<{ open: number; overdue: number; verification: number; completed: number }>(
    `SELECT
       SUM(CASE WHEN status NOT IN ('Completed','Closed') THEN 1 ELSE 0 END) AS open,
       SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue,
       SUM(CASE WHEN status = 'Pending verification' THEN 1 ELSE 0 END) AS verification,
       SUM(CASE WHEN status IN ('Completed','Closed') THEN 1 ELSE 0 END) AS completed
     FROM management_actions WHERE practice_id = ?${safetyOnly ? ` AND kind = 'corrective'` : ''}`, user.practiceId,
  ) ?? { open: 0, overdue: 0, verification: 0, completed: 0 }

  const tabs = VIEWS.filter((v) => !(safetyOnly && !['open', 'overdue', 'all'].includes(v.id))).map((v) => ({ href: addQuery('/actions', sp, { view: v.id, status: undefined }), label: v.label }))

  return (
    <div>
      <PageHeader
        eyebrow={safetyOnly ? 'Corrective actions' : 'Management Action Centre'}
        title={safetyOnly ? 'Corrective Actions' : 'Management Actions'}
        description="Issues escalated into assigned work: a responsible person, a due date, expected improvement, completion evidence and manager verification before closure."
        actions={manage ? <Link href="/actions/new" className={btn.primary}>Create management action</Link> : null}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Open" value={counts.open ?? 0} hint="Assigned, in progress or awaiting verification" />
        <Stat label="Overdue" value={counts.overdue ?? 0} hint="Past the agreed due date" tone={(counts.overdue ?? 0) > 0 ? 'critical' : 'good'} />
        <Stat label="Awaiting verification" value={counts.verification ?? 0} hint="Marked complete by the responsible person" tone={(counts.verification ?? 0) > 0 ? 'warning' : 'good'} />
        <Stat label="Completed or closed" value={counts.completed ?? 0} hint="Verified improvement" tone="good" />
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} current={addQuery('/actions', sp, { status: undefined })} />
        <form method="get" action="/actions" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          {!safetyOnly && kind ? <input type="hidden" name="kind" value={kind} /> : null}
          {!safetyOnly ? (
            <div>
              <label className="label" htmlFor="ac-kind">Type</label>
              <select id="ac-kind" name="kind" defaultValue={kind} className="field !w-auto">
                <option value="">All types</option>
                <option value="action">Management action</option>
                <option value="corrective">Corrective action</option>
              </select>
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="ac-source">Source</label>
            <select id="ac-source" name="source" defaultValue={source} className="field !w-auto">
              <option value="">Any source</option>
              {ACTION_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="ac-module">Intelligence card</label>
            <select id="ac-module" name="module" defaultValue={moduleKey} className="field !w-auto">
              <option value="">Any card</option>
              {MODULES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>
          {branches.length > 1 ? (
            <div>
              <label className="label" htmlFor="ac-branch">Branch</label>
              <select id="ac-branch" name="branch" defaultValue={branchParam || 'all'} className="field !w-auto">
                <option value="all">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="ac-q">Search</label>
            <input id="ac-q" name="q" defaultValue={q} className="field !w-44" placeholder="Action title" />
          </div>
          <button type="submit" className={btn.secondary}>Apply</button>
        </form>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No actions match these filters" description={manage ? 'Create a management action from an insight, audit finding, complaint or incident.' : 'Nothing to show in this view.'} action={manage ? <Link href="/actions/new" className={btn.primary}>Create management action</Link> : undefined} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="tbl min-w-[900px]">
              <thead>
                <tr><th>Action</th><th>Type</th><th>Source</th><th>Card</th><th>Responsible</th><th>Due</th><th>Priority</th><th>Status</th></tr>
              </thead>
              <tbody>
                {rows.map((a) => (
                  <tr key={a.id}>
                    <td className="max-w-sm">
                      <Link href={`/actions/${a.id}`} className="font-semibold text-foreground hover:text-primary">{a.title}</Link>
                      <p className="text-xs text-muted-foreground">Created {fmtDate(a.created_date)}{a.branch_name ? ` · ${a.branch_name}` : ' · Practice-wide'}</p>
                    </td>
                    <td><Badge tone={a.kind === 'corrective' ? 'warning' : 'primary'}>{a.kind === 'corrective' ? 'Corrective' : 'Management'}</Badge></td>
                    <td className="text-xs">{a.source}</td>
                    <td className="text-xs">{a.module ? moduleLabel(a.module) : '—'}</td>
                    <td className="text-xs">{a.responsible_name ?? <span className="text-danger">Unassigned</span>}</td>
                    <td className="whitespace-nowrap text-xs">{fmtDate(a.due_date)}</td>
                    <td><Badge tone={a.priority === 'Critical' ? 'critical' : a.priority === 'High' ? 'warning' : a.priority === 'Low' ? 'neutral' : 'info'}>{a.priority}</Badge></td>
                    <td><Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
