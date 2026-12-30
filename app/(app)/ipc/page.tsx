import Link from 'next/link'
import type { Metadata } from 'next'
import { greeting, requirePermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { diffDays, fmtDate, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { ipcAuditCompliance } from '@/lib/audits'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Stat, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Safety & IPC Dashboard · NiaCare' }

export default async function IpcDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('safety.manage')
  const sp = await searchParams
  const rules = getRules(user.practiceId)
  const today = todayStr()

  const incidents = all<{
    id: string; reference: string; category: string; severity: string; status: string; investigation_status: string; occurred_at: string;
    assigned_investigator: string | null; investigator_name: string | null;
  }>(
    `SELECT i.id, i.reference, i.category, i.severity, i.status, i.investigation_status, i.occurred_at, i.assigned_investigator, u.full_name AS investigator_name
     FROM safety_incidents i LEFT JOIN users u ON u.id = i.assigned_investigator
     WHERE i.practice_id = ? AND i.status <> 'Closed'
     ORDER BY CASE i.severity WHEN 'Serious' THEN 0 WHEN 'High' THEN 1 WHEN 'Moderate' THEN 2 ELSE 3 END, i.occurred_at ASC`, user.practiceId,
  )
  const seriousOpen = incidents.filter((i) => i.severity === 'Serious')
  const investigationsPending = incidents.filter((i) => ['High', 'Serious'].includes(i.severity) && i.investigation_status !== 'Completed')
  const unassigned = incidents.filter((i) => !i.assigned_investigator)

  const audit = get<{ id: string; title: string; period_label: string; audit_date: string; status: string }>(
    `SELECT id, title, period_label, audit_date, status FROM ipc_audits WHERE practice_id = ? ORDER BY period_label DESC LIMIT 1`, user.practiceId,
  )
  const auditCompliance = audit ? ipcAuditCompliance(audit.id) : null
  const auditTotal = audit ? get<{ c: number }>('SELECT COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ?', audit.id)?.c ?? 0 : 0

  const findings = all<{ id: string; name: string; domain: string; risk_level: string | null; result: string; finding: string | null; assessed_at: string | null; ipc_audit_id: string; period_label: string; action_id: string | null; action_status: string | null }>(
    `SELECT i.id, c.name, c.domain, i.risk_level, i.result, i.finding, i.assessed_at, i.ipc_audit_id, a.period_label, m.id AS action_id, m.status AS action_status
     FROM ipc_audit_items i JOIN ipc_audits a ON a.id = i.ipc_audit_id JOIN ipc_checklist_items c ON c.id = i.checklist_item_id
     LEFT JOIN management_actions m ON m.source = 'IPC finding' AND m.source_ref = i.id
     WHERE a.practice_id = ? AND i.result IN ('Non-compliant','Partially compliant')
       AND NOT EXISTS (SELECT 1 FROM management_actions m2 WHERE m2.source = 'IPC finding' AND m2.source_ref = i.id AND m2.status IN ('Completed','Closed'))
     ORDER BY CASE i.risk_level WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, a.period_label DESC`, user.practiceId,
  )
  const highRisk = findings.filter((f) => f.risk_level === 'High')
  const agedHighRisk = highRisk.filter((f) => (f.assessed_at ?? '').slice(0, 10) <= new Date(Date.now() - rules.high_risk_ipc_days * 86_400_000).toISOString().slice(0, 10))
  const overdueCorrective = all<{ id: string; title: string; due_date: string | null; status: string; responsible_name: string | null; responsible_id: string | null }>(
    `SELECT m.id, m.title, m.due_date, m.status, m.responsible_id, u.full_name AS responsible_name FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
     WHERE m.practice_id = ? AND m.kind = 'corrective' AND m.status NOT IN ('Completed','Closed') ORDER BY CASE m.status WHEN 'Overdue' THEN 0 ELSE 1 END, m.due_date LIMIT 12`, user.practiceId,
  )

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${user.fullName.split(' ')[0]}`}
        title="Safety & IPC Dashboard"
        description="Report incidents, complete investigations, run the quarterly IPC audit and close findings through corrective action. Serious incidents and high-risk gaps notify the Owner and Practice Manager automatically."
        actions={
          <>
            <Link href="/incidents/new" className={btn.primary}>Report incident</Link>
            {audit ? <Link href={`/ipc-audits/${audit.id}`} className={btn.secondary}>{audit.status === 'Completed' ? 'View' : 'Open'} {audit.period_label} IPC audit</Link> : null}
          </>
        }
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Open incidents" value={incidents.length} hint={`${seriousOpen.length} serious`} tone={seriousOpen.length > 0 ? 'critical' : incidents.length > 0 ? 'warning' : 'good'} />
        <Stat label="Investigations pending" value={investigationsPending.length} hint="High and serious incidents not yet investigated" tone={investigationsPending.length > 0 ? 'warning' : 'good'} />
        <Stat label="No investigator" value={unassigned.length} hint="Assign an investigator to every open incident" tone={unassigned.length > 0 ? 'warning' : 'good'} />
        <Stat label="Open IPC findings" value={findings.length} hint={`${highRisk.length} high risk · ${agedHighRisk.length} past ${rules.high_risk_ipc_days}-day escalation`} tone={highRisk.length > 0 ? 'critical' : findings.length > 0 ? 'warning' : 'good'} />
        <Stat label="IPC compliance" value={auditCompliance?.rate == null ? '—' : `${(Math.round(auditCompliance.rate * 10) / 10).toFixed(1)}%`} hint={audit ? `${audit.period_label} · ${audit.status}` : 'No IPC audit yet'} tone={auditCompliance?.rate != null && auditCompliance.rate >= 90 ? 'good' : 'warning'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Open incidents & investigations" description="Sorted by severity, then oldest first. Open an incident to assign an investigator, record notes and close it." action={<Link href="/incidents" className={btn.secondary}>All incidents</Link>} />
          {incidents.length === 0 ? (
            <div className="mt-4"><EmptyState title="No open incidents" description="Report incidents as they happen so investigation and corrective action are tracked." /></div>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {incidents.map((i) => {
                const age = diffDays(i.occurred_at.slice(0, 10), today)
                return (
                  <li key={i.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <Link href={`/incidents/${i.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{i.reference} · {i.category}</Link>
                        <p className="mt-0.5 text-xs text-muted-foreground">{fmtDate(i.occurred_at)} ({age} day{age === 1 ? '' : 's'} ago) · {i.investigator_name ?? 'No investigator'}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge tone={i.severity === 'Serious' ? 'critical' : i.severity === 'High' ? 'warning' : 'neutral'}>{i.severity}</Badge>
                        <Badge tone={statusBadgeTone(i.status)}>{i.status}</Badge>
                        <Badge tone={i.investigation_status === 'Completed' ? 'good' : 'warning'}>Investigation: {i.investigation_status}</Badge>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <SectionTitle title="IPC audit — current quarter" description={audit ? `${audit.title} · scheduled ${fmtDate(audit.audit_date)}` : 'No IPC audit found'} action={audit ? <Link href={`/ipc-audits/${audit.id}`} className={btn.primary}>{audit.status === 'Completed' ? 'View results' : 'Open checklist'}</Link> : null} />
            {audit ? (
              <div className="mt-3">
                <div className="flex items-center justify-between text-sm">
                  <span className="text-muted-foreground">{auditCompliance?.assessed ?? 0} of {auditTotal} items assessed</span>
                  <Badge tone={statusBadgeTone(audit.status)}>{audit.status}</Badge>
                </div>
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface">
                  <div className="h-full rounded-full bg-primary" style={{ width: `${auditTotal ? Math.round(((auditCompliance?.assessed ?? 0) / auditTotal) * 100) : 0}%` }} />
                </div>
                <p className="mt-2 text-xs text-muted-foreground">Checklist domains: hand hygiene, PPE, sterilisation, decontamination, waste segregation, sharps safety, cleaning, supplies, water & sanitation controls.</p>
              </div>
            ) : null}
          </Card>

          <Card className="p-5">
            <SectionTitle title="Corrective actions" description="Corrective actions from IPC findings, audits and incident investigations." action={<Link href="/actions?kind=corrective" className={btn.secondary}>All corrective actions</Link>} />
            {overdueCorrective.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No open corrective actions.</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {overdueCorrective.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <Link href={`/actions/${a.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{a.title}</Link>
                      <p className="text-xs text-muted-foreground">{a.responsible_name ?? 'Unassigned'}{a.responsible_id === user.id ? ' (you)' : ''} · due {fmtDate(a.due_date)}</p>
                    </div>
                    <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card className="mt-4 p-5">
        <SectionTitle title="Open IPC findings" description="Non-compliant or partially compliant checklist items that have not been closed through a verified corrective action." action={<Link href="/ipc/findings" className={btn.secondary}>All findings</Link>} />
        {findings.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No open IPC findings.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {findings.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0 max-w-2xl">
                  <p className="text-sm font-semibold text-foreground">{f.name} <span className="font-normal text-muted-foreground">· {f.domain}</span></p>
                  {f.finding ? <p className="mt-0.5 text-xs text-muted-foreground">{f.finding}</p> : null}
                  <p className="mt-0.5 text-xs text-muted-foreground">{f.period_label} IPC audit · {f.result}{f.assessed_at ? ` · assessed ${fmtDate(f.assessed_at)}` : ''}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={f.risk_level === 'High' ? 'critical' : 'warning'}>{f.risk_level ?? 'Medium'} risk</Badge>
                  {f.action_id ? <Badge tone={statusBadgeTone(f.action_status ?? 'Open')}>Action: {f.action_status}</Badge> : <Badge tone="critical">No corrective action</Badge>}
                  <Link href={`/ipc-audits/${f.ipc_audit_id}`} className="text-xs font-bold text-primary hover:underline">Open audit →</Link>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
