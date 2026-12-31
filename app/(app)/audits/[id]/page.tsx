import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { can, requireAnyPermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { moduleLabel } from '@/lib/constants'
import { AUDIT_MODULES, getAuditSummary, ipcAuditCompliance } from '@/lib/audits'
import { completeAuditAction, createActionFromFinding, sampleAuditModule } from '@/app/actions/management'
import { SubmitButton } from '@/components/form'
import { AuditCheckForm } from '@/components/audit-check'
import { IpcChecklist } from '@/components/ipc-checklist'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Stat, TableShell, btn, statusBadgeTone } from '@/components/ui'
import { addQuery, one, type SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Audit workspace · NiaCare' }

const TABS = [
  { key: 'treatment', label: 'Card 1 · Treatment' },
  { key: 'appointments', label: 'Card 2 · Follow-up & Appointments' },
  { key: 'recall', label: 'Card 3 · Recall' },
  { key: 'experience', label: 'Card 4 · Patient experience' },
  { key: 'safety', label: 'Card 5 · Safety & IPC' },
] as const

type TabKey = (typeof TABS)[number]['key']

export default async function AuditWorkspacePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params
  const sp = await searchParams
  const user = await requireAnyPermission(['audit.conduct', 'intelligence.view'])
  const summary = getAuditSummary(id)
  if (!summary || summary.audit.practice_id !== user.practiceId) notFound()
  const audit = summary.audit
  const tab = (TABS.find((t) => t.key === one(sp, 'm'))?.key ?? 'treatment') as TabKey
  const canConduct = can(user, 'audit.conduct')
  const editable = canConduct && audit.status !== 'Completed'
  const returnTo = `/audits/${audit.id}?m=${tab}`
  const managerName = audit.responsible_manager_id
    ? get<{ full_name: string }>('SELECT full_name FROM users WHERE id = ?', audit.responsible_manager_id)?.full_name ?? '—'
    : '—'

  const prevAudit = get<{ id: string }>(`SELECT id FROM audits WHERE practice_id = ? AND status = 'Completed' AND period_start < ? ORDER BY period_start DESC LIMIT 1`, user.practiceId, audit.period_start)
  const prev = prevAudit ? getAuditSummary(prevAudit.id) : null
  const prevIpc = prev?.audit.ipc_audit_id ? ipcAuditCompliance(prev.audit.ipc_audit_id) : null
  const currentIpc = audit.ipc_audit_id ? ipcAuditCompliance(audit.ipc_audit_id) : null
  const ipcAudit = audit.ipc_audit_id ? get<{ id: string; status: string; title: string }>('SELECT id, status, title FROM ipc_audits WHERE id = ?', audit.ipc_audit_id) : undefined

  // per-module progress
  const progress = AUDIT_MODULES.map((m) => {
    const samples = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_samples WHERE audit_id = ? AND module = ?', audit.id, m)?.c ?? 0
    const unassessed = get<{ c: number }>(`SELECT COUNT(*) AS c FROM audit_sample_checks c JOIN audit_samples s ON s.id = c.sample_id WHERE s.audit_id = ? AND s.module = ? AND (c.result IS NULL OR c.result = '')`, audit.id, m)?.c ?? 0
    return { module: m, samples, unassessed }
  })
  const ipcPending = ipcAudit ? get<{ c: number }>(`SELECT COUNT(*) AS c FROM ipc_audit_items WHERE ipc_audit_id = ? AND (result IS NULL OR result = '')`, ipcAudit.id)?.c ?? 0 : 99
  const blockers: string[] = []
  for (const p of progress) {
    if (p.samples === 0) blockers.push(`${moduleLabel(p.module)} has no sampled records`)
    else if (p.unassessed > 0) blockers.push(`${moduleLabel(p.module)}: ${p.unassessed} criteria unassessed`)
  }
  if (!ipcAudit || ipcAudit.status !== 'Completed') blockers.push(ipcPending > 0 ? `IPC checklist: ${ipcPending} item(s) unassessed` : 'IPC audit checklist not marked complete')

  const criteria = tab !== 'safety' ? all<{ id: string; code: string; label: string }>('SELECT id, code, label FROM audit_criteria WHERE practice_id = ? AND module = ? ORDER BY sort_order', user.practiceId, tab) : []
  const samples = tab !== 'safety'
    ? all<{ id: string; record_label: string; record_date: string | null; record_status: string | null; record_type: string }>('SELECT id, record_label, record_date, record_status, record_type FROM audit_samples WHERE audit_id = ? AND module = ? ORDER BY sampled_at, id', audit.id, tab)
    : []
  const checks = tab !== 'safety'
    ? all<{ id: string; sample_id: string; result: string | null; finding: string | null; risk_level: string | null; code: string; label: string }>(
        `SELECT c.id, c.sample_id, c.result, c.finding, c.risk_level, k.code, k.label FROM audit_sample_checks c JOIN audit_criteria k ON k.id = c.criterion_id JOIN audit_samples s ON s.id = c.sample_id
         WHERE s.audit_id = ? AND s.module = ? ORDER BY k.sort_order`, audit.id, tab,
      )
    : []
  const checksBySample = new Map<string, typeof checks>()
  for (const c of checks) {
    const list = checksBySample.get(c.sample_id) ?? []
    list.push(c)
    checksBySample.set(c.sample_id, list)
  }

  const findings = all<{
    id: string; module: string; description: string; risk_level: string; action_id: string | null; action_status: string | null; action_title: string | null;
  }>(
    `SELECT f.id, f.module, f.description, f.risk_level, m.id AS action_id, m.status AS action_status, m.title AS action_title
     FROM audit_findings f LEFT JOIN management_actions m ON m.source = 'Quarterly audit' AND m.source_ref = (? || ':' || f.id)
     WHERE f.audit_id = ? ORDER BY CASE f.risk_level WHEN 'High' THEN 0 WHEN 'Medium' THEN 1 ELSE 2 END, f.module`, audit.id, audit.id,
  )
  const people = all<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE practice_id = ? AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const canRaiseActions = (canConduct || can(user, 'actions.manage')) && audit.status === 'Completed'
  const currentTabIndex = TABS.findIndex((t) => t.key === tab)
  const activeTab = TABS[currentTabIndex]

  return (
    <div>
      <PageHeader
        eyebrow={`Quarterly audit · ${audit.period_label}`}
        title={audit.title}
        description={`Period ${fmtDate(audit.period_start)} → ${fmtDate(audit.period_end)} · responsible manager ${managerName} · audit date ${fmtDate(audit.audit_date)}${audit.completed_at ? ` · completed ${fmtDate(audit.completed_at)}` : ''}.`}
        actions={
          <>
            <Badge tone={statusBadgeTone(audit.status)} className="!px-3 !py-1 !text-sm">{audit.status}</Badge>
            <Link href="/audits" className={btn.secondary}>All audits</Link>
          </>
        }
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Records sampled" value={summary.samples} hint={`${summary.assessedSamples} fully assessed (criteria answered)`} />
        <Stat label="Compliant records" value={summary.compliant} hint="All criteria followed or not applicable" tone="good" />
        <Stat label="Non-compliant records" value={summary.nonCompliant} hint="At least one criterion not followed" tone={summary.nonCompliant > 0 ? 'critical' : 'good'} />
        <Stat label="Findings" value={`${summary.findings}`} hint={`${summary.findingsByRisk.High} high · ${summary.findingsByRisk.Medium} medium · ${summary.findingsByRisk.Low} low risk`} tone={summary.findings > 0 ? 'warning' : 'good'} />
        <Stat label="IPC compliance" value={currentIpc?.rate == null ? '—' : `${(Math.round(currentIpc.rate * 10) / 10).toFixed(1)}%`} hint={`${summary.ipcFindings} IPC findings · ${summary.ipcHighRisk} high risk`} tone={summary.ipcHighRisk > 0 ? 'critical' : 'warning'} />
      </div>

      <div className="mb-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title={`Comparison with ${prev ? prev.audit.period_label : 'previous quarter'}`} description="Audit performance is compared with the previous completed quarterly audit." />
          {prev ? (
            <TableShell className="mt-3 border-0">
              <table className="tbl">
                <thead><tr><th>Measure</th><th>{audit.period_label}</th><th>{prev.audit.period_label}</th><th>Change</th></tr></thead>
                <tbody>
                  {[
                    { label: 'Records sampled', cur: summary.samples, old: prev.samples, better: null },
                    { label: 'Non-compliant records', cur: summary.nonCompliant, old: prev.nonCompliant, better: 'lower' as const },
                    { label: 'Findings recorded', cur: summary.findings, old: prev.findings, better: 'lower' as const },
                    { label: 'IPC compliance %', cur: currentIpc?.rate ?? null, old: prevIpc?.rate ?? null, better: 'higher' as const, pct: true },
                  ].map((row) => {
                    const diff = row.cur != null && row.old != null ? row.cur - row.old : null
                    const good = diff == null || row.better == null ? null : row.better === 'lower' ? diff <= 0 : diff >= 0
                    return (
                      <tr key={row.label}>
                        <td>{row.label}</td>
                        <td className="font-semibold tnum">{row.cur == null ? '—' : row.pct ? `${(Math.round(row.cur * 10) / 10).toFixed(1)}%` : row.cur}</td>
                        <td className="tnum text-muted-foreground">{row.old == null ? '—' : row.pct ? `${(Math.round(row.old * 10) / 10).toFixed(1)}%` : row.old}</td>
                        <td className={`tnum font-semibold ${good === true ? 'text-success' : good === false ? 'text-danger' : 'text-muted-foreground'}`}>{diff == null ? '—' : `${diff > 0 ? '+' : ''}${row.pct ? (Math.round(diff * 10) / 10).toFixed(1) : diff}`}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </TableShell>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">No previous completed audit to compare against yet.</p>
          )}
        </Card>

        <Card className="p-5">
          <SectionTitle title="Audit completion" description={audit.status === 'Completed' ? 'This audit is finalised. Corrective actions can still be generated from findings below.' : 'Complete every module and the IPC checklist, then complete the audit to finalise the summary.'} />
          <ul className="mt-3 flex flex-col gap-1.5 text-sm">
            {progress.map((p) => (
              <li key={p.module} className="flex items-center justify-between gap-2">
                <span>{moduleLabel(p.module)}</span>
                <span className="text-xs text-muted-foreground">{p.samples} sampled · {p.unassessed} unassessed criteria {p.samples > 0 && p.unassessed === 0 ? <Badge tone="good" className="ml-1">Ready</Badge> : <Badge tone="warning" className="ml-1">Pending</Badge>}</span>
              </li>
            ))}
            <li className="flex items-center justify-between gap-2">
              <span>IPC checklist ({ipcAudit?.status ?? 'not found'})</span>
              <span className="text-xs text-muted-foreground">{ipcPending === 0 && ipcAudit?.status === 'Completed' ? <Badge tone="good">Ready</Badge> : <Badge tone="warning">Pending</Badge>}</span>
            </li>
          </ul>
          {editable ? (
            <form action={completeAuditAction} className="mt-4">
              <input type="hidden" name="audit_id" value={audit.id} />
              <input type="hidden" name="returnTo" value={returnTo} />
              {blockers.length > 0 ? <p className="mb-2 rounded-lg bg-warning-bg px-3 py-2 text-xs font-medium text-warning">Before completing: {blockers.join('; ')}.</p> : null}
              <SubmitButton pendingLabel="Completing audit…">Complete quarterly audit</SubmitButton>
            </form>
          ) : null}
        </Card>
      </div>

      <nav className="mb-4 flex flex-wrap gap-1 overflow-x-auto rounded-xl bg-surface p-1" aria-label="Audit modules">
        {TABS.map((t) => (
          <Link key={t.key} href={addQuery(`/audits/${audit.id}`, sp, { m: t.key })} className={`whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition ${t.key === tab ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-card hover:text-foreground'}`}>
            {t.label}
          </Link>
        ))}
      </nav>

      {tab !== 'safety' ? (
        <section className="mb-6">
          <Card className="p-5">
            <SectionTitle
              title={`${activeTab.label} — audit criteria`}
              description="Each sampled record is assessed against every criterion: Process followed, Process not followed (with finding) or Not applicable."
              action={
                editable ? (
                  <form action={sampleAuditModule}>
                    <input type="hidden" name="audit_id" value={audit.id} />
                    <input type="hidden" name="module" value={tab} />
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <SubmitButton variant="primary" pendingLabel="Sampling…">Sample 5 records</SubmitButton>
                  </form>
                ) : null
              }
            />
            <ol className="mt-3 grid gap-1.5 sm:grid-cols-2">
              {criteria.map((c) => (
                <li key={c.id} className="text-sm text-foreground"><span className="mr-1.5 font-mono text-xs font-bold text-primary">{c.code}</span>{c.label}</li>
              ))}
            </ol>
            {samples.length === 0 ? (
              <div className="mt-4">
                <EmptyState title="No records sampled for this module yet" description={editable ? 'Use “Sample 5 records” to draw existing records from the audit period and start assessing them.' : 'The manager has not sampled this module yet.'} />
              </div>
            ) : (
              <div className="mt-4 flex flex-col gap-4">
                {samples.map((s, idx) => {
                  const sampleChecks = checksBySample.get(s.id) ?? []
                  const hasNotFollowed = sampleChecks.some((c) => c.result === 'not_followed')
                  const assessed = sampleChecks.some((c) => c.result)
                  return (
                    <div key={s.id} className={`rounded-xl border p-4 ${hasNotFollowed ? 'border-danger/30 bg-danger-bg/20' : 'border-border bg-surface/40'}`}>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-muted-foreground">Sample {idx + 1} · {s.record_type.replace('_', ' ')}</p>
                          <p className="text-sm font-bold text-foreground">{s.record_label}</p>
                          <p className="text-xs text-muted-foreground">Record date {fmtDate(s.record_date)} · Record status: {s.record_status ?? '—'}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {hasNotFollowed ? <Badge tone="critical">Non-compliant</Badge> : assessed ? <Badge tone="good">Compliant so far</Badge> : <Badge tone="neutral">Not assessed</Badge>}
                        </div>
                      </div>
                      <div className="mt-3 flex flex-col gap-2">
                        {sampleChecks.map((c) => (
                          <AuditCheckForm
                            key={c.id}
                            checkId={c.id}
                            code={c.code}
                            criterionLabel={c.label}
                            result={c.result}
                            finding={c.finding}
                            risk={c.risk_level}
                            returnTo={returnTo}
                            editable={editable}
                          />
                        ))}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>
        </section>
      ) : (
        <section className="mb-6">
          <Card className="p-5">
            <SectionTitle
              title="Card 5 — Patient safety & IPC checklist"
              description="Assess each IPC checklist item: Compliant, Partially compliant, Non-compliant or Not applicable. Findings need a risk level, corrective action and due date."
              action={ipcAudit ? <Link href={`/ipc-audits/${ipcAudit.id}`} className={btn.secondary}>Open IPC audit page</Link> : null}
            />
            <div className="mt-4">
              {ipcAudit ? (
                <IpcChecklist ipcAuditId={ipcAudit.id} returnTo={returnTo} canEdit={can(user, 'safety.manage') && ipcAudit.status !== 'Completed'} staffOptions={people} />
              ) : (
                <EmptyState title="No IPC audit linked" description="The IPC audit for this quarter has not been created yet." />
              )}
            </div>
          </Card>
        </section>
      )}

      <section>
        <Card className="p-5">
          <SectionTitle
            title="Findings & corrective actions"
            description={audit.status === 'Completed' ? 'Generate a corrective action for each finding. Corrective actions are tracked in the Management Action Centre and are due for verification at the next audit.' : 'Findings appear as criteria are marked “Not followed”. Corrective actions can be generated once the audit is completed.'}
          />
          {findings.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">No findings recorded for this audit.</p>
          ) : (
            <ul className="mt-4 flex flex-col gap-3">
              {findings.map((f) => (
                <li key={f.id} className="rounded-xl border border-border p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 max-w-2xl">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge tone={f.risk_level === 'High' ? 'critical' : f.risk_level === 'Low' ? 'neutral' : 'warning'}>{f.risk_level} risk</Badge>
                        <Badge tone="neutral">{moduleLabel(f.module)}</Badge>
                      </div>
                      <p className="mt-1.5 text-sm text-foreground">{f.description}</p>
                    </div>
                    {f.action_id ? (
                      <div className="flex flex-col items-end gap-1">
                        <Link href={`/actions/${f.action_id}`} className="text-sm font-semibold text-primary hover:underline">{f.action_title}</Link>
                        <Badge tone={statusBadgeTone(f.action_status ?? 'Open')}>{f.action_status}</Badge>
                      </div>
                    ) : canRaiseActions ? (
                      <form action={createActionFromFinding} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="finding_id" value={f.id} />
                        <input type="hidden" name="returnTo" value={returnTo} />
                        <div>
                          <label className="label" htmlFor={`fa-${f.id}`}>Responsible</label>
                          <select id={`fa-${f.id}`} name="responsible_id" className="field !w-auto !py-1 !text-xs" defaultValue="">
                            <option value="">Assign later</option>
                            {people.map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
                          </select>
                        </div>
                        <div>
                          <label className="label" htmlFor={`fd-${f.id}`}>Due</label>
                          <input id={`fd-${f.id}`} type="date" name="due_date" defaultValue={addDays(todayStr(), 14)} className="field !w-auto !py-1 !text-xs" />
                        </div>
                        <input type="hidden" name="priority" value={f.risk_level === 'High' ? 'High' : 'Medium'} />
                        <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Generate corrective action</SubmitButton>
                      </form>
                    ) : (
                      <span className="text-xs text-muted-foreground">{audit.status === 'Completed' ? 'No corrective action generated.' : 'Complete the audit to generate corrective actions.'}</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {summary.ipcFindings > 0 ? (
            <p className="mt-4 rounded-lg bg-warning-bg px-3 py-2 text-xs text-warning">
              {summary.ipcFindings} IPC checklist finding{summary.ipcFindings === 1 ? '' : 's'} ({summary.ipcHighRisk} high risk) are tracked with corrective actions on the IPC side — <Link href="/ipc/findings" className="font-semibold underline">open IPC findings</Link>.
            </p>
          ) : null}
        </Card>
      </section>
    </div>
  )
}
