import Link from 'next/link'
import type { Metadata } from 'next'
import { allowedBranchIds, branchOptions, can, requireAnyPermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { fmtDate, todayStr } from '@/lib/dates'
import { addQuery, one, type SP } from '@/lib/params'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, Tabs, btn, statusBadgeTone } from '@/components/ui'

export const metadata: Metadata = { title: 'Safety Incidents · NiaCare' }

const VIEWS = [
  { id: 'open', label: 'Open' },
  { id: 'investigating', label: 'Awaiting investigation' },
  { id: 'overdue', label: 'Investigation overdue' },
  { id: 'closed', label: 'Closed' },
  { id: 'all', label: 'All' },
]

export default async function IncidentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['safety.manage', 'safety.view_all'])
  const sp = await searchParams
  const view = one(sp, 'view') ?? 'open'
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user).filter((b) => allowed.includes(b.id))
  const branchParam = one(sp, 'branch')
  const branchIds = branchParam && branchParam !== 'all' && allowed.includes(branchParam) ? [branchParam] : allowed
  const today = todayStr()
  const currentPath = addQuery('/incidents', sp)

  const where: string[] = ['i.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  const b = inClause('i.branch_id', branchIds)
  where.push(b.sql)
  params.push(...b.params)
  if (view === 'open') where.push(`i.status <> 'Closed'`)
  else if (view === 'investigating') where.push(`i.status <> 'Closed' AND i.severity IN ('High','Serious') AND i.investigation_status <> 'Completed'`)
  else if (view === 'overdue') { where.push(`i.status <> 'Closed' AND i.severity IN ('High','Serious') AND i.investigation_status <> 'Completed' AND substr(i.occurred_at,1,10) <= ?`); params.push(today) }
  else if (view === 'closed') where.push(`i.status = 'Closed'`)

  const rows = all<{
    id: string; reference: string; occurred_at: string; category: string; severity: string; status: string; investigation_status: string;
    assigned_investigator: string | null; investigator_name: string | null; branch_name: string; closure_date: string | null; corrective_action_required: number;
  }>(
    `SELECT i.id, i.reference, i.occurred_at, i.category, i.severity, i.status, i.investigation_status, i.assigned_investigator, i.closure_date, i.corrective_action_required,
       b.name AS branch_name, u.full_name AS investigator_name
     FROM safety_incidents i JOIN branches b ON b.id = i.branch_id LEFT JOIN users u ON u.id = i.assigned_investigator
     WHERE ${where.join(' AND ')} ORDER BY CASE i.severity WHEN 'Serious' THEN 0 WHEN 'High' THEN 1 WHEN 'Moderate' THEN 2 ELSE 3 END, i.occurred_at DESC LIMIT 100`, ...params,
  )

  const counts = get<{ open: number; serious: number; investigating: number; overdue: number; unassigned: number }>(
    `SELECT
       SUM(CASE WHEN status <> 'Closed' THEN 1 ELSE 0 END) AS open,
       SUM(CASE WHEN status <> 'Closed' AND severity = 'Serious' THEN 1 ELSE 0 END) AS serious,
       SUM(CASE WHEN status <> 'Closed' AND severity IN ('High','Serious') AND investigation_status <> 'Completed' THEN 1 ELSE 0 END) AS investigating,
       SUM(CASE WHEN status <> 'Closed' AND severity IN ('High','Serious') AND investigation_status <> 'Completed' AND substr(occurred_at,1,10) < ? THEN 1 ELSE 0 END) AS overdue,
       SUM(CASE WHEN status <> 'Closed' AND assigned_investigator IS NULL THEN 1 ELSE 0 END) AS unassigned
     FROM safety_incidents WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}`,
    today, user.practiceId, ...inClause('branch_id', branchIds).params,
  ) ?? { open: 0, serious: 0, investigating: 0, overdue: 0, unassigned: 0 }

  const tabs = VIEWS.map((v) => ({ href: addQuery('/incidents', sp, { view: v.id }), label: v.label }))

  return (
    <div>
      <PageHeader
        title="Patient Safety Incidents"
        description="Every incident is reported, investigated, actioned and closed. Serious incidents notify the Owner, Practice Manager and IPC lead immediately; high and serious incidents need a completed investigation before closure."
        actions={can(user, 'safety.manage') ? <Link href="/incidents/new" className={btn.primary}>Report incident</Link> : null}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Open</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.open ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Serious, open</p><p className={`mt-1 text-2xl font-extrabold tnum ${(counts.serious ?? 0) > 0 ? 'text-danger' : ''}`}>{counts.serious ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Investigations pending</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.investigating ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Investigation overdue</p><p className={`mt-1 text-2xl font-extrabold tnum ${(counts.overdue ?? 0) > 0 ? 'text-warning' : ''}`}>{counts.overdue ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">No investigator assigned</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.unassigned ?? 0}</p></div>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} current={currentPath} />
        {branches.length > 1 ? (
          <form method="get" action="/incidents" className="flex flex-wrap items-end gap-2">
            <input type="hidden" name="view" value={view} />
            <div>
              <label className="label" htmlFor="inc-branch">Branch</label>
              <select id="inc-branch" name="branch" defaultValue={branchParam ?? 'all'} className="field !w-auto">
                <option value="all">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
            <button type="submit" className={btn.secondary}>Apply</button>
          </form>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState title="No incidents in this view" description={can(user, 'safety.manage') ? 'Report an incident when it happens so investigation and corrective action can be tracked.' : 'Nothing to review here.'} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="tbl min-w-[820px]">
              <thead>
                <tr><th>Reference</th><th>Occurred</th><th>Category</th><th>Severity</th><th>Status</th><th>Investigation</th><th>Investigator</th><th>Branch</th><th /></tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr key={i.id}>
                    <td className="font-mono text-xs font-bold">{i.reference}</td>
                    <td className="whitespace-nowrap">{fmtDate(i.occurred_at)}</td>
                    <td>{i.category}</td>
                    <td><Badge tone={i.severity === 'Serious' ? 'critical' : i.severity === 'High' ? 'warning' : i.severity === 'Moderate' ? 'info' : 'neutral'}>{i.severity}</Badge></td>
                    <td><Badge tone={statusBadgeTone(i.status)}>{i.status}</Badge></td>
                    <td className="text-xs">{i.investigation_status}</td>
                    <td className="text-xs">{i.investigator_name ?? <span className="text-danger">Unassigned</span>}</td>
                    <td className="text-xs text-muted-foreground">{i.branch_name}</td>
                    <td><Link href={`/incidents/${i.id}`} className="text-xs font-bold text-primary hover:underline">Open →</Link></td>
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
