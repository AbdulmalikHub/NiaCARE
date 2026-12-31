import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { branchOptions, resolveScope, requirePermission } from '@/lib/auth'
import { computeAllModules, fmtValue, type Insight } from '@/lib/intelligence'
import { MODULES, type ModuleKey } from '@/lib/constants'
import { all, get, inClause } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { shiftPeriod } from '@/lib/period'
import { FilterBar } from '@/components/filter-bar'
import { BreakdownBars, TrendChart } from '@/components/charts'
import {
  Badge, Card, ExceptionList, InsightList, KpiTile, PageHeader, SectionTitle, StatusPill, TableShell, btn, statusBadgeTone,
} from '@/components/ui'

export const metadata: Metadata = { title: 'Intelligence card · NiaCare' }

const BLURBS: Record<ModuleKey, string> = {
  treatment: 'Treatment plans by status, acceptance rate, pending value and progression from acceptance to a booked appointment.',
  appointments: 'Appointments, confirmation, attendance and no-shows, plus every patient follow-up task with its due date and escalation state.',
  recall: 'Recall records that fell due in the period, contact attempts, bookings conversion and overdue recalls.',
  experience: 'Patient feedback sentiment and the complaints register from receipt through investigation to resolution.',
  safety: 'Patient safety incidents, investigation completion, IPC audit compliance and corrective action follow-through.',
}

const severityOrder: Record<Insight['severity'], number> = { critical: 0, warning: 1, info: 2 }

type RecordRow = { id: string; ref: string; detail: string; date: string; status: string; extra?: string; href?: string }

export default async function IntelligenceModulePage({ params, searchParams }: { params: Promise<{ module: string }>; searchParams: Promise<SP> }) {
  const { module: moduleParam } = await params
  const meta = MODULES.find((m) => m.key === moduleParam)
  if (!meta) notFound()
  const key = meta.key as ModuleKey
  const user = await requirePermission('intelligence.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = resolveScope(user, one(sp, 'branch'))
  const branches = branchOptions(user)

  const modules = computeAllModules({ practiceId: user.practiceId, branchIds: scope.branchIds }, period, { trendCount: 6 })
  const result = modules[key]
  const trend = result.trend
  const previous = trend.length > 1 ? trend[trend.length - 2] : null
  const delta = previous && previous.value != null && result.headline.value != null ? result.headline.value - previous.value : null
  const prevLabel = shiftPeriod(period, 1).label

  const b = inClause('branch_id', scope.branchIds)
  const actions = all<{ id: string; title: string; status: string; due_date: string | null; kind: string; responsible_name: string | null; source: string }>(
    `SELECT m.id, m.title, m.status, m.due_date, m.kind, m.source, u.full_name AS responsible_name FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
     WHERE m.practice_id = ? AND m.module = ? AND (m.branch_id IS NULL OR ${b.sql}) ORDER BY m.created_date DESC LIMIT 6`,
    user.practiceId, key, ...b.params,
  )

  const latestAudit = get<{ id: string; period_label: string; audit_date: string; status: string }>(
    `SELECT id, period_label, audit_date, status FROM audits WHERE practice_id = ? AND status = 'Completed' ORDER BY period_end DESC LIMIT 1`, user.practiceId,
  )
  const findings = latestAudit && key !== 'safety'
    ? all<{ id: string; description: string; risk_level: string }>(`SELECT id, description, risk_level FROM audit_findings WHERE audit_id = ? AND module = ? ORDER BY risk_level DESC LIMIT 6`, latestAudit.id, key)
    : []

  const records: RecordRow[] = []
  if (key === 'treatment') {
    const rows = all<{ id: string; patient_ref: string; plan_date: string; category: string; status: string; value: number }>(
      `SELECT id, patient_ref, plan_date, category, status, value FROM treatment_plans WHERE practice_id = ? AND ${b.sql} AND plan_date BETWEEN ? AND ? ORDER BY plan_date DESC LIMIT 30`,
      user.practiceId, ...b.params, period.start, period.end,
    )
    for (const r of rows) records.push({ id: r.id, ref: r.patient_ref, detail: `${r.category} · ${fmtValue(r.value)}`, date: r.plan_date, status: r.status, href: `/treatment-plans/${r.id}` })
  } else if (key === 'appointments') {
    const rows = all<{ id: string; patient_ref: string; scheduled_date: string; scheduled_time: string; status: string }>(
      `SELECT id, patient_ref, scheduled_date, scheduled_time, status FROM appointments WHERE practice_id = ? AND ${b.sql} AND scheduled_date BETWEEN ? AND ? ORDER BY scheduled_date DESC, scheduled_time DESC LIMIT 30`,
      user.practiceId, ...b.params, period.start, period.end,
    )
    for (const r of rows) records.push({ id: r.id, ref: r.patient_ref, detail: `Appointment ${r.scheduled_time}`, date: r.scheduled_date, status: r.status, href: '/appointments' })
    const fus = all<{ id: string; patient_ref: string; type: string; due_date: string; status: string }>(
      `SELECT id, patient_ref, type, due_date, status FROM follow_ups WHERE practice_id = ? AND ${b.sql} AND status IN ('Open','In progress','Escalated') ORDER BY due_date ASC LIMIT 8`,
      user.practiceId, ...b.params,
    )
    for (const f of fus) records.push({ id: f.id, ref: f.patient_ref, detail: `${f.type} (due ${fmtDate(f.due_date)})`, date: f.due_date, status: f.status, href: '/follow-ups' })
  } else if (key === 'recall') {
    const rows = all<{ id: string; patient_ref: string; due_date: string; recall_type: string; status: string; contact_attempts: number }>(
      `SELECT id, patient_ref, due_date, recall_type, status, contact_attempts FROM recalls WHERE practice_id = ? AND ${b.sql} AND due_date BETWEEN ? AND ? ORDER BY due_date DESC LIMIT 30`,
      user.practiceId, ...b.params, period.start, period.end,
    )
    for (const r of rows) records.push({ id: r.id, ref: r.patient_ref, detail: `${r.recall_type} · ${r.contact_attempts} contact attempt${r.contact_attempts === 1 ? '' : 's'}`, date: r.due_date, status: r.status, href: '/recalls' })
  } else if (key === 'experience') {
    const rows = all<{ id: string; patient_ref: string; received_date: string; category: string; status: string; escalated: number; target_date: string | null }>(
      `SELECT id, patient_ref, received_date, category, status, escalated, target_date FROM complaints WHERE practice_id = ? AND ${b.sql} AND received_date BETWEEN ? AND ? ORDER BY received_date DESC LIMIT 30`,
      user.practiceId, ...b.params, period.start, period.end,
    )
    for (const r of rows) records.push({ id: r.id, ref: r.patient_ref, detail: `${r.category} complaint${r.escalated ? ' · escalated' : ''}`, date: r.received_date, status: r.status, href: '/experience' })
    const openComplaints = all<{ id: string; patient_ref: string; received_date: string; category: string; status: string; target_date: string | null }>(
      `SELECT id, patient_ref, received_date, category, status, target_date FROM complaints WHERE practice_id = ? AND ${b.sql} AND status NOT IN ('Resolved','Closed') AND received_date NOT BETWEEN ? AND ? ORDER BY received_date ASC LIMIT 10`,
      user.practiceId, ...b.params, period.start, period.end,
    )
    for (const r of openComplaints) records.push({ id: r.id, ref: r.patient_ref, detail: `${r.category} complaint (open from earlier period, target ${fmtDate(r.target_date)})`, date: r.received_date, status: r.status, href: '/experience?view=open' })
  } else {
    const incidents = all<{ id: string; reference: string; occurred_at: string; category: string; severity: string; status: string }>(
      `SELECT id, reference, occurred_at, category, severity, status FROM safety_incidents WHERE practice_id = ? AND ${b.sql} AND substr(occurred_at,1,10) BETWEEN ? AND ? ORDER BY occurred_at DESC LIMIT 20`,
      user.practiceId, ...b.params, period.start, period.end,
    )
    for (const r of incidents) records.push({ id: r.id, ref: r.reference, detail: `${r.severity} severity · ${r.category}`, date: r.occurred_at.slice(0, 10), status: r.status, href: `/incidents/${r.id}` })
    const ipcAudits = all<{ id: string; title: string; period_label: string; audit_date: string; status: string }>(
      `SELECT id, title, period_label, audit_date, status FROM ipc_audits WHERE practice_id = ? ORDER BY audit_date DESC LIMIT 6`,
    )
    for (const a of ipcAudits) records.push({ id: a.id, ref: a.period_label, detail: `${a.title}`, date: a.audit_date, status: a.status, href: `/ipc-audits/${a.id}` })
  }

  const insights = [...result.insights].sort((x, y) => severityOrder[x.severity] - severityOrder[y.severity])
  const activeBreakdown = result.breakdown.filter((d) => d.value > 0)
  const statusMeta = MODULES.find((m) => m.key === key)!

  return (
    <div>
      <PageHeader
        eyebrow={`Intelligence card · ${statusMeta.card}`}
        title={result.label}
        description={BLURBS[key]}
        actions={
          <>
            <StatusPill status={result.status} />
            <Link href={addQuery('/actions/new', sp, { module: key, source: 'Intelligence insight' })} className={btn.primary}>Create management action</Link>
          </>
        }
      />

      <div className="mb-6">
        <FilterBar branches={branches} branchId={scope.branchId} period={period} path={`/intelligence/${key}`} />
      </div>

      <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-3" aria-label="Key performance indicators">
        {result.kpis.map((k) => (
          <KpiTile key={k.key} kpi={k} />
        ))}
      </section>

      <section id="performance" className="mb-6 scroll-mt-20">
        <div className="grid gap-4 lg:grid-cols-5">
          <Card className="p-5 lg:col-span-3">
            <SectionTitle
              title={`${result.headline.label} trend`}
              description={`${result.headline.label} across the last ${trend.length} periods ending ${period.label}.`}
              action={
                <div className="text-right">
                  <p className="text-2xl font-extrabold tracking-tight text-foreground tnum">{result.headline.display}</p>
                  <p className="text-xs text-muted-foreground">
                    Target {result.headline.targetDisplay ?? '—'}
                    {delta != null ? ` · ${delta >= 0 ? '+' : ''}${result.headline.unit === '%' ? `${(Math.round(delta * 10) / 10).toFixed(1)} pts` : Math.round(delta)} vs ${prevLabel}` : ''}
                  </p>
                </div>
              }
            />
            <div className="mt-4">
              <TrendChart data={trend.map((p) => ({ label: p.label, value: p.value }))} target={result.headline.target} unit={result.headline.unit} gradientId={`trend-${key}`} />
            </div>
          </Card>
          <Card className="p-5 lg:col-span-2">
            <SectionTitle title="Record breakdown" description={`What makes up ${period.label} for this card.`} />
            {activeBreakdown.length > 0 ? (
              <div className="mt-4">
                <BreakdownBars data={activeBreakdown} />
              </div>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">No records in this period for the selected filters.</p>
            )}
            <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{result.statusReason}</p>
          </Card>
        </div>
      </section>

      <section className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card id="exceptions" className="scroll-mt-20 p-5">
          <SectionTitle title="Exceptions" description="Records that breach a configured rule or target. Select one to open the underlying work list." />
          <div className="mt-4">
            <ExceptionList exceptions={result.exceptions} />
          </div>
        </Card>
        <Card id="insights" className="scroll-mt-20 p-5">
          <SectionTitle title="Management insights" description="Generated from this card's records and trends. Suggestions only — assign an action where warranted." />
          <div className="mt-4">
            <InsightList insights={insights} />
          </div>
        </Card>
      </section>

      <section id="records" className="mb-6 scroll-mt-20">
        <Card className="p-5">
          <SectionTitle
            title="Underlying operational records"
            description={`${key === 'safety' ? 'Incidents reported in the period and IPC audits.' : 'A sample of the records behind the numbers above, newest first.'} Showing up to ${records.length} record${records.length === 1 ? '' : 's'}.`}
            action={<Badge tone="neutral">{period.label}</Badge>}
          />
          {records.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No records in scope for this period.</p>
          ) : (
            <TableShell className="mt-4 border-0">
              <table className="tbl">
                <thead>
                  <tr>
                    <th>Patient / Ref</th>
                    <th>Detail</th>
                    <th>Date</th>
                    <th>Status</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {records.map((r) => (
                    <tr key={`${r.id}-${r.date}`}>
                      <td className="font-mono text-xs font-semibold text-foreground">{r.ref}</td>
                      <td>{r.detail}</td>
                      <td className="whitespace-nowrap text-muted-foreground">{fmtDate(r.date)}</td>
                      <td><Badge tone={statusBadgeTone(r.status)}>{r.status}</Badge></td>
                      <td>{r.href ? <Link href={r.href} className="text-xs font-bold text-primary hover:underline">Open →</Link> : null}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableShell>
          )}
        </Card>
      </section>

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Related management actions" description="Actions linked to this card, newest first." action={<Link href={addQuery('/actions', sp)} className={btn.secondary}>All actions</Link>} />
          {actions.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No management actions are linked to this card yet.</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {actions.map((a) => (
                <li key={a.id} className="flex flex-wrap items-start justify-between gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <Link href={`/actions/${a.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{a.title}</Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {a.kind === 'corrective' ? 'Corrective' : 'Management'} action · {a.responsible_name ?? 'Unassigned'} · due {fmtDate(a.due_date)} · source: {a.source}
                    </p>
                  </div>
                  <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle
            title="Latest audit findings"
            description={latestAudit ? `Quarterly audit ${latestAudit.period_label} (completed ${fmtDate(latestAudit.audit_date)}).` : 'No completed quarterly audit yet.'}
            action={latestAudit ? <Link href={addQuery(`/audits/${latestAudit.id}`, sp, { m: key })} className={btn.secondary}>Open audit</Link> : null}
          />
          {key === 'safety' ? (
            <div className="mt-4">
              <IPCFindingsInline practiceId={user.practiceId} />
            </div>
          ) : findings.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">{latestAudit ? 'No findings were recorded for this card in the latest completed audit.' : 'Complete a quarterly audit to see findings here.'}</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {findings.map((f) => (
                <li key={f.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <p className="text-sm text-foreground">{f.description}</p>
                  <Badge tone={f.risk_level === 'High' ? 'critical' : f.risk_level === 'Low' ? 'neutral' : 'warning'}>{f.risk_level} risk</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  )
}

function IPCFindingsInline({ practiceId }: { practiceId: string }) {
  const rows = all<{ id: string; finding: string | null; risk_level: string | null; result: string; period_label: string }>(
    `SELECT i.id, i.finding, i.risk_level, i.result, a.period_label FROM ipc_audit_items i JOIN ipc_audits a ON a.id = i.ipc_audit_id
     WHERE a.practice_id = ? AND i.result IN ('Non-compliant','Partially compliant') ORDER BY a.audit_date DESC LIMIT 6`, practiceId,
  )
  if (rows.length === 0) return <p className="text-sm text-muted-foreground">No IPC findings recorded.</p>
  return (
    <ul className="flex flex-col divide-y divide-border">
      {rows.map((f) => (
        <li key={f.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div>
            <p className="text-sm text-foreground">{f.finding ?? 'Non-compliant checklist item'}</p>
            <p className="text-xs text-muted-foreground">{f.period_label} IPC audit · {f.result}</p>
          </div>
          <Badge tone={f.risk_level === 'High' ? 'critical' : 'warning'}>{f.risk_level ?? 'Medium'} risk</Badge>
        </li>
      ))}
    </ul>
  )
}
