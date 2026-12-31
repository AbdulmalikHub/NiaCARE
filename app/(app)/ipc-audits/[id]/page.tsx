import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { can, requireAnyPermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { ipcAuditCompliance } from '@/lib/audits'
import { completeIpcAudit } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { IpcChecklist } from '@/components/ipc-checklist'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, SectionTitle, Stat, btn, statusBadgeTone } from '@/components/ui'
import { addQuery, type SP } from '@/lib/params'

export const metadata: Metadata = { title: 'IPC audit checklist · NiaCare' }

export default async function IpcAuditDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params
  const sp = await searchParams
  const user = await requireAnyPermission(['safety.manage', 'safety.view_all'])
  const audit = get<{ id: string; title: string; period_label: string; audit_date: string; status: string; performed_by: string | null; completed_at: string | null; performer_name: string | null }>(
    `SELECT a.id, a.title, a.period_label, a.audit_date, a.status, a.performed_by, a.completed_at, u.full_name AS performer_name FROM ipc_audits a LEFT JOIN users u ON u.id = a.performed_by
     WHERE a.id = ? AND a.practice_id = ?`, id, user.practiceId,
  )
  if (!audit) notFound()
  const compliance = ipcAuditCompliance(audit.id)
  const totalItems = get<{ c: number }>('SELECT COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ?', audit.id)?.c ?? 0
  const findings = get<{ c: number }>(`SELECT COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND result IN ('Non-compliant','Partially compliant')`, audit.id)?.c ?? 0
  const highRisk = get<{ c: number }>(`SELECT COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND result IN ('Non-compliant','Partially compliant') AND risk_level = 'High'`, audit.id)?.c ?? 0
  const canEdit = can(user, 'safety.manage')
  const returnTo = `/ipc-audits/${audit.id}`
  const staffOptions = all<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE practice_id = ? AND role IN ('ipc','manager','owner') AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const linkedAudit = get<{ id: string; period_label: string; status: string }>('SELECT id, period_label, status FROM audits WHERE practice_id = ? AND ipc_audit_id = ?', user.practiceId, audit.id)

  return (
    <div>
      <PageHeader
        eyebrow={`IPC audit · ${audit.period_label}`}
        title={audit.title}
        description={`Scheduled for ${fmtDate(audit.audit_date)}${audit.performer_name ? ` · performed by ${audit.performer_name}` : ''}. Assess every checklist item; non-compliant and partially compliant items require a finding and raise corrective actions.`}
        actions={
          <>
            <Badge tone={statusBadgeTone(audit.status)} className="!px-3 !py-1 !text-sm">{audit.status}</Badge>
            <Link href="/ipc-audits" className={btn.secondary}>All IPC audits</Link>
            {linkedAudit ? <Link href={addQuery(`/audits/${linkedAudit.id}`, sp, { m: 'safety' })} className={btn.secondary}>Quarterly practice audit</Link> : null}
          </>
        }
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Compliance" value={compliance.rate == null ? '—' : `${(Math.round(compliance.rate * 10) / 10).toFixed(1)}%`} hint={`${compliance.compliant} of ${compliance.assessed} assessed items compliant`} tone={compliance.rate != null && compliance.rate >= 90 ? 'good' : 'warning'} />
        <Stat label="Items assessed" value={`${compliance.assessed} / ${totalItems}`} hint="Every active checklist item must be assessed" />
        <Stat label="Findings" value={findings} hint="Non-compliant or partially compliant items" tone={findings > 0 ? 'warning' : 'good'} />
        <Stat label="High-risk gaps" value={highRisk} hint="Escalate to Owner if open beyond the configured threshold" tone={highRisk > 0 ? 'critical' : 'good'} />
      </div>

      {canEdit && audit.status !== 'Completed' ? (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
          <div>
            <p className="text-sm font-semibold text-foreground">Complete the IPC audit</p>
            <p className="text-xs text-muted-foreground">
              {compliance.assessed === totalItems
                ? 'All items are assessed. Completing the audit locks the checklist and updates the Safety & IPC intelligence card.'
                : `${totalItems - compliance.assessed} checklist item${totalItems - compliance.assessed === 1 ? '' : 's'} still need an assessment.`}
            </p>
          </div>
          <form action={completeIpcAudit}>
            <input type="hidden" name="ipc_audit_id" value={audit.id} />
            <input type="hidden" name="returnTo" value={returnTo} />
            <SubmitButton pendingLabel="Completing…">Complete IPC audit</SubmitButton>
          </form>
        </Card>
      ) : null}

      <section>
        <SectionTitle title="IPC checklist" description="Items come from the configurable IPC checklist in Rules & Targets. Required domains: hand hygiene, PPE, sterilisation, cleaning & disinfection, waste segregation, sharps safety, environmental cleanliness, IPC supplies, water & sanitation controls." className="mb-3" />
        <IpcChecklist ipcAuditId={audit.id} returnTo={returnTo} canEdit={canEdit} staffOptions={staffOptions} />
      </section>
    </div>
  )
}
