import Link from 'next/link'
import type { Metadata } from 'next'
import { can, requireAnyPermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { fmtDate, quarterLabel } from '@/lib/dates'
import { getAuditSummary, ipcAuditCompliance } from '@/lib/audits'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, Stat, TableShell, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Quarterly Audits · NiaCare' }

export default async function AuditsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['audit.conduct', 'intelligence.view'])
  const sp = await searchParams
  const rows = all<{ id: string; title: string; period_label: string; period_start: string; period_end: string; audit_date: string; status: string; completed_at: string | null; manager_name: string | null }>(
    `SELECT a.id, a.title, a.period_label, a.period_start, a.period_end, a.audit_date, a.status, a.completed_at, u.full_name AS manager_name
     FROM audits a LEFT JOIN users u ON u.id = a.responsible_manager_id WHERE a.practice_id = ? ORDER BY a.period_start DESC`, user.practiceId,
  )
  const items = rows.map((r) => {
    const summary = getAuditSummary(r.id)
    const ipc = summary?.audit.ipc_audit_id ? ipcAuditCompliance(summary.audit.ipc_audit_id) : null
    return { ...r, summary, ipc }
  })
  const current = items.find((i) => i.status !== 'Completed')
  const lastCompleted = items.find((i) => i.status === 'Completed')
  const canConduct = can(user, 'audit.conduct')
  const quarter = quarterLabel(new Date())

  return (
    <div>
      <PageHeader
        title="Quarterly Practice Audits"
        description="Each quarter NiaCare opens a practice audit covering the five intelligence cards. The Practice Manager samples existing records against configurable criteria, records findings and generates corrective actions."
        actions={current && canConduct ? <Link href={`/audits/${current.id}`} className={btn.primary}>{current.status === 'Scheduled' && (current.summary?.samples ?? 0) === 0 ? 'Start' : 'Continue'} {current.period_label} audit</Link> : null}
      />
      <Flash sp={sp} />

      {current ? (
        <Card className="mb-5 border-primary/30 bg-primary-soft/40 p-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-primary">Current audit · {current.period_label}</p>
              <h2 className="mt-1 text-lg font-extrabold tracking-tight text-foreground">{current.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Period {fmtDate(current.period_start)} → {fmtDate(current.period_end)} · {current.summary?.samples ?? 0} sampled records · {current.summary?.assessedSamples ?? 0} assessed · {current.summary?.findings ?? 0} findings · IPC audit {(current.summary?.audit.ipc_audit_id ? current.ipc?.assessed ?? 0 : 0)} / {current.summary?.ipcAssessed ?? 0} assessed
              </p>
            </div>
            <div className="flex items-center gap-2">
              <Badge tone={statusBadgeTone(current.status)}>{current.status}</Badge>
              {canConduct ? <Link href={`/audits/${current.id}`} className={btn.primary}>Open audit workspace</Link> : <Link href={`/audits/${current.id}`} className={btn.secondary}>View audit</Link>}
            </div>
          </div>
        </Card>
      ) : null}

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Audits on record" value={items.length} hint={`Current quarter ${quarter}`} />
        <Stat label="Last completed" value={lastCompleted?.period_label ?? '—'} hint={lastCompleted ? `Completed ${fmtDate(lastCompleted.completed_at)}` : 'No completed audit yet'} />
        <Stat label="Last audit non-compliant samples" value={lastCompleted?.summary ? `${lastCompleted.summary.nonCompliant} / ${lastCompleted.summary.samples}` : '—'} hint="Records sampled with at least one criterion not followed" tone={lastCompleted?.summary && lastCompleted.summary.nonCompliant > 0 ? 'warning' : 'good'} />
        <Stat label="Corrective actions from audits" value={lastCompleted?.summary ? lastCompleted.summary.actionsOpen + lastCompleted.summary.actionsClosed : '—'} hint={lastCompleted?.summary ? `${lastCompleted.summary.actionsOpen} open · ${lastCompleted.summary.actionsOverdue} overdue · ${lastCompleted.summary.actionsClosed} closed` : ''} />
      </div>

      <Card className="overflow-hidden">
        <TableShell className="border-0">
          <table className="tbl min-w-[900px]">
            <thead>
              <tr><th>Quarter</th><th>Audit date</th><th>Status</th><th>Samples</th><th>Compliant</th><th>Non-compliant</th><th>Findings</th><th>IPC compliance</th><th>Responsible manager</th><th /></tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id}>
                  <td className="font-mono text-xs font-bold">{i.period_label}</td>
                  <td className="whitespace-nowrap">{fmtDate(i.audit_date)}</td>
                  <td><Badge tone={statusBadgeTone(i.status)}>{i.status}</Badge></td>
                  <td className="tnum">{i.summary?.samples ?? 0}</td>
                  <td className="tnum">{i.summary?.compliant ?? 0}</td>
                  <td className={`tnum ${(i.summary?.nonCompliant ?? 0) > 0 ? 'font-semibold text-danger' : ''}`}>{i.summary?.nonCompliant ?? 0}</td>
                  <td className="tnum">{i.summary?.findings ?? 0}</td>
                  <td className="tnum">{i.ipc?.rate == null ? '—' : `${(Math.round(i.ipc.rate * 10) / 10).toFixed(1)}%`}</td>
                  <td className="text-xs">{i.manager_name ?? '—'}</td>
                  <td><Link href={`/audits/${i.id}`} className="text-xs font-bold text-primary hover:underline">{i.status === 'Completed' || !canConduct ? 'View' : 'Open'} →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      </Card>
      <p className="mt-3 text-xs text-muted-foreground">A new audit is opened automatically for each quarter. Audits compare the current quarter with the previous completed audit.</p>
    </div>
  )
}
