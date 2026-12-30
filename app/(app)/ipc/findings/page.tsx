import Link from 'next/link'
import type { Metadata } from 'next'
import { can, requireAnyPermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { fmtDate, diffDays, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, Stat, TableShell, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'IPC Findings · NiaCare' }

type FindingRow = {
  id: string; ipc_audit_id: string; period_label: string; audit_date: string; audit_status: string; domain: string; name: string; result: string; finding: string | null;
  risk_level: string | null; assessed_at: string | null; action_id: string | null; action_status: string | null; action_due: string | null;
  responsible_name: string | null; action_title: string | null;
}

export default async function IpcFindingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['safety.manage', 'safety.view_all'])
  const sp = await searchParams
  const rules = getRules(user.practiceId)
  const today = todayStr()
  const rows = all<FindingRow>(
    `SELECT i.id, i.ipc_audit_id, a.period_label, a.audit_date, a.status AS audit_status, c.domain, c.name, i.result, i.finding, i.risk_level, i.assessed_at,
       m.id AS action_id, m.status AS action_status, m.due_date AS action_due, u.full_name AS responsible_name, m.title AS action_title
     FROM ipc_audit_items i JOIN ipc_audits a ON a.id = i.ipc_audit_id JOIN ipc_checklist_items c ON c.id = i.checklist_item_id
     LEFT JOIN management_actions m ON m.source = 'IPC finding' AND m.source_ref = i.id
     LEFT JOIN users u ON u.id = m.responsible_id
     WHERE a.practice_id = ? AND i.result IN ('Non-compliant','Partially compliant')
     ORDER BY CASE WHEN m.status IN ('Completed','Closed') THEN 1 ELSE 0 END, CASE i.risk_level WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, a.period_label DESC`,
    user.practiceId,
  )
  const open = rows.filter((r) => !(r.action_status && ['Completed', 'Closed'].includes(r.action_status)))
  const closed = rows.filter((r) => r.action_status && ['Completed', 'Closed'].includes(r.action_status))
  const highRiskOpen = open.filter((r) => r.risk_level === 'High')
  const agedHighRisk = highRiskOpen.filter((r) => (r.assessed_at ?? r.audit_date).slice(0, 10) <= new Date(Date.now() - rules.high_risk_ipc_days * 86_400_000).toISOString().slice(0, 10))
  const overdue = open.filter((r) => r.action_due && r.action_due < today)
  const unactioned = open.filter((r) => !r.action_id)
  const canAct = can(user, 'safety.manage')

  return (
    <div>
      <PageHeader
        title="IPC Findings"
        description={`Open findings from IPC audits. High-risk gaps open for more than ${rules.high_risk_ipc_days} days escalate to the Owner. Each finding is linked to its corrective action and responsible person.`}
        actions={canAct ? <Link href="/ipc-audits" className={btn.primary}>Go to IPC audits</Link> : null}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Open findings" value={open.length} hint={`${closed.length} closed through corrective action`} tone={open.length > 0 ? 'warning' : 'good'} />
        <Stat label="High-risk open" value={highRiskOpen.length} hint={`${agedHighRisk.length} past the ${rules.high_risk_ipc_days}-day escalation threshold`} tone={highRiskOpen.length > 0 ? 'critical' : 'good'} />
        <Stat label="Without corrective action" value={unactioned.length} hint="Create an action to close the loop" tone={unactioned.length > 0 ? 'warning' : 'good'} />
        <Stat label="Corrective action overdue" value={overdue.length} hint="Past the agreed due date" tone={overdue.length > 0 ? 'critical' : 'good'} />
        <Stat label="Findings recorded (all time)" value={rows.length} hint="Across all IPC audits" />
      </div>

      <section className="mb-6">
        <h2 className="mb-3 text-base font-bold">Open findings</h2>
        {open.length === 0 ? (
          <EmptyState title="No open IPC findings" description="Every finding from completed IPC audits has been closed through a verified corrective action." />
        ) : (
          <div className="flex flex-col gap-3">
            {open.map((f) => {
              const ageDays = diffDays((f.assessed_at ?? f.audit_date).slice(0, 10), today)
              return (
                <Card key={f.id} className={`p-4 ${f.risk_level === 'High' ? 'border-danger/30' : ''}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 max-w-3xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={f.risk_level === 'High' ? 'critical' : 'warning'}>{f.risk_level ?? 'Medium'} risk</Badge>
                        <Badge tone="neutral">{f.period_label} IPC audit</Badge>
                        <Badge tone={f.result === 'Non-compliant' ? 'critical' : 'warning'}>{f.result}</Badge>
                        {ageDays > rules.high_risk_ipc_days && f.risk_level === 'High' ? <Badge tone="critical">Open {ageDays} days — escalated</Badge> : <Badge tone="neutral">Open {ageDays} day{ageDays === 1 ? '' : 's'}</Badge>}
                      </div>
                      <p className="mt-1.5 text-sm font-bold text-foreground">{f.name}</p>
                      <p className="text-xs text-muted-foreground">{f.domain}</p>
                      {f.finding ? <p className="mt-2 text-sm text-foreground">{f.finding}</p> : null}
                      <p className="mt-1 text-xs text-muted-foreground">Assessed {fmtDate(f.assessed_at ?? f.audit_date)}</p>
                    </div>
                    <div className="flex w-full flex-col items-start gap-2 sm:w-auto sm:items-end">
                      {f.action_id ? (
                        <>
                          <Link href={`/actions/${f.action_id}`} className="text-sm font-semibold text-primary hover:underline">{f.action_title}</Link>
                          <p className="text-xs text-muted-foreground">{f.responsible_name ?? 'Unassigned'} · due {fmtDate(f.action_due)}</p>
                          <Badge tone={statusBadgeTone(f.action_status ?? 'Open')}>{f.action_status}</Badge>
                        </>
                      ) : (
                        <span className="text-xs font-semibold text-danger">No corrective action yet{f.action_id ? ` (${f.action_status})` : ''}</span>
                      )}
                      <Link href={`/ipc-audits/${f.ipc_audit_id}`} className={btn.secondary + ' !px-2.5 !py-1 !text-xs'}>Open audit</Link>
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-base font-bold">Closed findings</h2>
        {closed.length === 0 ? (
          <p className="text-sm text-muted-foreground">No closed findings yet.</p>
        ) : (
          <Card className="overflow-hidden">
            <TableShell className="border-0">
              <table className="tbl min-w-[760px]">
                <thead>
                  <tr><th>Period</th><th>Checklist item</th><th>Result</th><th>Risk</th><th>Finding</th><th>Corrective action</th></tr>
                </thead>
                <tbody>
                  {closed.map((f) => (
                    <tr key={f.id}>
                      <td className="whitespace-nowrap font-mono text-xs">{f.period_label}</td>
                      <td>{f.name}</td>
                      <td><Badge tone={statusBadgeTone(f.result)}>{f.result}</Badge></td>
                      <td>{f.risk_level ?? '—'}</td>
                      <td className="max-w-xs text-xs text-muted-foreground">{f.finding ?? '—'}</td>
                      <td>
                        {f.action_id ? <Link href={`/actions/${f.action_id}`} className="text-xs font-semibold text-primary hover:underline">{f.action_status}</Link> : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          </Card>
        )}
      </section>
    </div>
  )
}
