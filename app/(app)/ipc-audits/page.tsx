import Link from 'next/link'
import type { Metadata } from 'next'
import { can, requireAnyPermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { ipcAuditCompliance } from '@/lib/audits'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, TableShell, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'IPC Audits · NiaCare' }

export default async function IpcAuditsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['safety.manage', 'safety.view_all'])
  const sp = await searchParams
  const audits = all<{ id: string; title: string; period_label: string; audit_date: string; status: string; completed_at: string | null; performed_name: string | null }>(
    `SELECT a.id, a.title, a.period_label, a.audit_date, a.status, a.completed_at, u.full_name AS performed_name FROM ipc_audits a LEFT JOIN users u ON u.id = a.performed_by
     WHERE a.practice_id = ? ORDER BY a.period_label DESC`, user.practiceId,
  )
  const rows = audits.map((a) => ({ ...a, compliance: ipcAuditCompliance(a.id) }))
  const current = rows.find((r) => r.status !== 'Completed')
  const canEdit = can(user, 'safety.manage')

  return (
    <div>
      <PageHeader
        title="IPC Audits"
        description="Quarterly infection prevention and control audits against the configurable IPC checklist. Non-compliant and partially compliant items become findings and raise corrective actions automatically."
        actions={current ? <Link href={`/ipc-audits/${current.id}`} className={btn.primary}>{current.status === 'Scheduled' ? 'Start' : 'Continue'} {current.period_label} audit</Link> : null}
      />
      <Flash sp={sp} />
      <Card className="overflow-hidden">
        <TableShell className="border-0">
          <table className="tbl min-w-[760px]">
            <thead>
              <tr><th>Period</th><th>Title</th><th>Audit date</th><th>Status</th><th>Compliance</th><th>Assessed</th><th>Performed by</th><th /></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td className="font-mono text-xs font-bold">{r.period_label}</td>
                  <td>{r.title}</td>
                  <td className="whitespace-nowrap">{fmtDate(r.audit_date)}</td>
                  <td><Badge tone={statusBadgeTone(r.status)}>{r.status}</Badge></td>
                  <td className="tnum font-semibold">{r.compliance.rate == null ? '—' : `${(Math.round(r.compliance.rate * 10) / 10).toFixed(1)}%`}</td>
                  <td className="tnum">{r.compliance.assessed} item{r.compliance.assessed === 1 ? '' : 's'}</td>
                  <td className="text-xs">{r.performed_name ?? '—'}</td>
                  <td><Link href={`/ipc-audits/${r.id}`} className="text-xs font-bold text-primary hover:underline">{r.status === 'Completed' ? 'View' : canEdit ? 'Open checklist' : 'View'} →</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </TableShell>
      </Card>
    </div>
  )
}
