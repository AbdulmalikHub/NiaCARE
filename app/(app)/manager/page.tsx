import Link from 'next/link'
import type { Metadata } from 'next'
import { branchOptions, greeting, resolveScope, requirePermission } from '@/lib/auth'
import { computeAllModules, type Insight } from '@/lib/intelligence'
import { MODULES, moduleLabel } from '@/lib/constants'
import { all, get } from '@/lib/db'
import { fmtDate, quarterLabel } from '@/lib/dates'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { FilterBar } from '@/components/filter-bar'
import { Flash } from '@/components/flash'
import { Badge, Card, Dot, InsightList, PageHeader, SectionTitle, StatusPill, TrendBars, btn } from '@/components/ui'
import { getOrCreatePracticeAudit } from '@/lib/audits'

export const metadata: Metadata = { title: 'Operations Dashboard · NiaCare' }

const severityOrder: Record<Insight['severity'], number> = { critical: 0, warning: 1, info: 2 }

function TaskRow({ count, label, note, href, action, tone }: { count: number; label: string; note: string; href: string; action: string; tone: 'critical' | 'warning' | 'neutral' }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="flex min-w-0 items-start gap-2.5">
        <span className={`mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold tnum ${count === 0 ? 'bg-surface text-muted-foreground' : tone === 'critical' ? 'bg-danger-bg text-danger' : 'bg-warning-bg text-warning'}`}>{count}</span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">{label}</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{note}</p>
        </div>
      </div>
      <Link href={href} className={count === 0 ? 'text-xs font-semibold text-muted-foreground hover:text-primary' : 'text-xs font-bold text-primary hover:underline'}>{action} →</Link>
    </li>
  )
}

export default async function ManagerDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('intelligence.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = resolveScope(user, one(sp, 'branch'))
  const branches = branchOptions(user)
  const modules = computeAllModules({ practiceId: user.practiceId, branchIds: scope.branchIds }, period, { trendCount: 6 })
  const insights = MODULES.flatMap((m) => modules[m.key].insights).sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity])
  const criticalInsights = insights.filter((i) => i.severity === 'critical' || i.title.includes('consecutive periods'))
  const positiveInsights = insights.filter((i) => i.severity === 'info' && /within target|recovered|now within/i.test(i.title))

  const now = new Date()
  const quarter = quarterLabel(now)
  const audit = getOrCreatePracticeAudit(user.practiceId, now.getUTCFullYear(), Number(quarter.split('-Q')[1]))
  const auditAssessed = get<{ c: number }>(
    `SELECT COUNT(*) AS c FROM audit_samples s WHERE s.audit_id = ? AND EXISTS (SELECT 1 FROM audit_sample_checks c WHERE c.sample_id = s.id AND c.result IS NOT NULL)`, audit.id,
  )?.c ?? 0
  const auditSamples = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_samples WHERE audit_id = ?', audit.id)?.c ?? 0
  const ipcAudit = audit.ipc_audit_id ? get<{ id: string; status: string }>('SELECT id, status FROM ipc_audits WHERE id = ?', audit.ipc_audit_id) : undefined

  const f = (key: 'treatment' | 'appointments' | 'recall' | 'experience' | 'safety') => modules[key].facts
  const treatment = f('treatment')
  const appointments = f('appointments')
  const recall = f('recall')
  const experience = f('experience')
  const safety = f('safety')

  const actions = get<{ open: number; overdue: number; verification: number; completed: number; in_progress: number }>(
    `SELECT
       SUM(CASE WHEN status NOT IN ('Completed','Closed') THEN 1 ELSE 0 END) AS open,
       SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue,
       SUM(CASE WHEN status = 'Pending verification' THEN 1 ELSE 0 END) AS verification,
       SUM(CASE WHEN status = 'In progress' THEN 1 ELSE 0 END) AS in_progress,
       SUM(CASE WHEN status IN ('Completed','Closed') AND COALESCE(closed_at, completed_at) >= ? THEN 1 ELSE 0 END) AS completed
     FROM management_actions WHERE practice_id = ?`, new Date(Date.now() - 90 * 86_400_000).toISOString(), user.practiceId,
  ) ?? { open: 0, overdue: 0, verification: 0, completed: 0, in_progress: 0 }
  const overdueActions = all<{ id: string; title: string; due_date: string | null; kind: string; responsible_name: string | null }>(
    `SELECT m.id, m.title, m.due_date, m.kind, u.full_name AS responsible_name FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
     WHERE m.practice_id = ? AND m.status = 'Overdue' ORDER BY m.due_date LIMIT 5`, user.practiceId,
  )
  const recentActivity = all<{ id: string; action: string; actor_name: string | null; created_at: string; detail: string | null }>(
    'SELECT id, action, actor_name, created_at, detail FROM activity_logs WHERE practice_id = ? ORDER BY created_at DESC LIMIT 8', user.practiceId,
  )

  const firstName = user.fullName.split(' ')[0]

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${firstName}`}
        title="Practice Operations Dashboard"
        description={`${user.practiceName} · ${period.label}${scope.branchId ? '' : ' · all branches'}. Your working view: what needs attention now, what the team is doing, and how management action is performing.`}
        actions={<Link href={addQuery('/reports', sp)} className={btn.secondary}>Reports</Link>}
      />
      <Flash sp={sp} />
      <div className="mb-6">
        <FilterBar branches={branches} branchId={scope.branchId} period={period} path="/manager" />
      </div>

      <section className="mb-6 grid gap-3 sm:grid-cols-2 xl:grid-cols-5" aria-label="Intelligence cards">
        {MODULES.map((meta) => {
          const m = modules[meta.key]
          return (
            <Link key={meta.key} href={addQuery(`/intelligence/${meta.key}`, sp)} className="card group flex flex-col p-4 transition hover:border-primary hover:shadow-md">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-bold text-foreground">{m.label}</p>
                <StatusPill status={m.status} />
              </div>
              <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{m.headline.label}</p>
              <p className="mt-0.5 text-2xl font-extrabold tracking-tight text-foreground tnum">{m.headline.display}</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">Target {m.headline.targetDisplay ?? '—'}</p>
              <TrendBars points={m.trend} className="mt-3 h-10" />
              <span className="mt-3 text-xs font-bold text-primary group-hover:underline">Open card →</span>
            </Link>
          )
        })}
      </section>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Immediate attention" description="Critical exceptions and persistent problems — issues where management action is required, not optional." />
          {criticalInsights.length === 0 ? (
            <p className="mt-4 rounded-xl bg-success-bg px-4 py-3 text-sm font-medium text-success">No critical or persistent issues in {period.label}.</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {criticalInsights.slice(0, 6).map((insight, i) => (
                <li key={i} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-1.5"><Dot tone={insight.severity === 'critical' ? 'critical' : 'warning'} /></span>
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-foreground">{insight.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">{insight.body}</p>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge tone="neutral">{moduleLabel(insight.module)}</Badge>
                    {insight.href ? <Link href={insight.href} className="text-xs font-bold text-primary hover:underline">Open →</Link> : null}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <SectionTitle title="Management activities & actions" description="Assigned work and whether it is progressing." action={<Link href={addQuery('/actions', sp)} className={btn.secondary}>All actions</Link>} />
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: 'Open', value: actions.open ?? 0 },
              { label: 'In progress', value: actions.in_progress ?? 0 },
              { label: 'Awaiting verification', value: actions.verification ?? 0 },
              { label: 'Overdue', value: actions.overdue ?? 0, tone: (actions.overdue ?? 0) > 0 ? 'text-danger' : '' },
            ].map((s) => (
              <div key={s.label} className="rounded-xl border border-border bg-surface/60 px-3 py-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{s.label}</p>
                <p className={`mt-0.5 text-xl font-extrabold tnum ${s.tone ?? 'text-foreground'}`}>{s.value}</p>
              </div>
            ))}
          </div>
          <p className="mt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Overdue actions</p>
          {overdueActions.length === 0 ? (
            <p className="mt-2 text-sm text-muted-foreground">No overdue actions.</p>
          ) : (
            <ul className="mt-2 flex flex-col divide-y divide-border">
              {overdueActions.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={`/actions/${a.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{a.title}</Link>
                    <p className="text-xs text-muted-foreground">{a.kind === 'corrective' ? 'Corrective' : 'Management'} · {a.responsible_name ?? 'Unassigned'} · due {fmtDate(a.due_date)}</p>
                  </div>
                  <Badge tone="critical">Overdue</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Today’s management tasks" description="Records and work waiting on a manager decision or action." />
          <ul className="mt-4 flex flex-col divide-y divide-border">
            <TaskRow count={experience.overdue_open} label="Complaints past resolution target" note={`${experience.open_complaints} open complaints, ${experience.escalated_open} escalated, ${experience.unassigned_open} without an owner.`} href={addQuery('/experience', sp, { view: experience.overdue_open > 0 ? 'overdue' : 'open' })} action="Review complaints" tone="critical" />
            <TaskRow count={safety.serious_open + safety.investigation_overdue} label="Serious incidents & overdue investigations" note={`${safety.open_incidents} open incidents; ${safety.serious_open} serious; ${safety.investigation_overdue} investigations overdue.`} href="/incidents?view=open" action="Open incidents" tone="critical" />
            <TaskRow count={safety.high_risk_open} label="High-risk IPC gaps" note={`${safety.open_findings} open IPC findings; ${safety.unactioned_findings} have no corrective action; ${safety.overdue_corrective} corrective actions overdue.`} href="/ipc/findings" action="Review findings" tone="critical" />
            <TaskRow count={actions.verification ?? 0} label="Actions waiting for verification" note="Responsible persons marked these complete. Verify the evidence, then complete or reopen." href={addQuery('/actions', sp, { status: 'Pending verification' })} action="Verify actions" tone="warning" />
            <TaskRow count={treatment.pending_count} label="Pending treatment decisions" note={`${treatment.pending_count} plans worth ${treatment.pending_value ? '₦' + Math.round(treatment.pending_value / 1000000 * 10) / 10 + 'M' : '—'}; ${treatment.overdue_pending} past the decision window.`} href="/treatment-plans?filter=pending" action="View plans" tone="warning" />
            <TaskRow count={auditSamples - auditAssessed} label={`Quarterly audit ${quarter} — ${audit.status}`} note={auditSamples === 0 ? 'No records sampled yet. Start the quarterly practice audit across all five intelligence cards.' : `${auditAssessed} of ${auditSamples} sampled records assessed.${ipcAudit ? ` IPC audit: ${ipcAudit.status}.` : ''}`} href={`/audits/${audit.id}`} action={auditSamples === 0 ? 'Start audit' : 'Continue audit'} tone="warning" />
          </ul>
        </Card>

        <Card className="p-5">
          <SectionTitle title="Staff workflow issues" description="Operational work lists owned by coordinators, front office, clinicians and IPC." />
          <ul className="mt-4 flex flex-col divide-y divide-border">
            <TaskRow count={appointments.overdue_followups + appointments.escalated_followups} label="Overdue & escalated follow-ups" note={`${appointments.open_followups} open; ${appointments.overdue_followups} overdue; ${appointments.escalated_followups} escalated.`} href="/follow-ups?view=overdue" action="Follow-ups" tone="critical" />
            <TaskRow count={treatment.overdue_unscheduled} label="Accepted treatment not scheduled" note={`${treatment.unscheduled_count} accepted plans awaiting booking; ${treatment.escalate_unscheduled} past the escalation threshold; ${treatment.stalled} stalled in treatment.`} href="/treatment-plans?filter=unscheduled" action="Treatment plans" tone="critical" />
            <TaskRow count={appointments.unconfirmed_soon} label="Upcoming appointments not confirmed" note={`${appointments.unconfirmed_soon} within the confirmation window; ${appointments.reminders_due} reminders still to send.`} href="/appointments?view=unconfirmed" action="Appointments" tone="warning" />
            <TaskRow count={recall.overdue} label="Overdue recalls" note={`${recall.overdue} overdue; ${recall.overdue_escalated} escalated; ${recall.due_soon} due in the next 7 days.`} href="/recalls?view=overdue" action="Recalls" tone="warning" />
            <TaskRow count={safety.open_findings} label="IPC findings open" note={`${safety.assessed_items - safety.compliant_items} non-compliant or partially compliant items in the last completed IPC audit.`} href="/ipc/findings" action="IPC findings" tone="warning" />
          </ul>
        </Card>
      </div>

      <div className="mb-6 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <SectionTitle title="Improvement & positive signals" description="Where performance is moving in the right direction. Related actions are shown as associations, not proof of cause." />
          {positiveInsights.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No improving indicators detected in {period.label} yet.</p>
          ) : (
            <div className="mt-4">
              <InsightList insights={positiveInsights} showModule moduleLabel={moduleLabel} />
            </div>
          )}
        </Card>
        <Card className="p-5">
          <SectionTitle title="Recent activity" description="Latest changes recorded in NiaCare." />
          {recentActivity.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No activity recorded yet.</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {recentActivity.map((a) => (
                <li key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-sm text-foreground">{a.action}</p>
                    {a.detail ? <p className="truncate text-xs text-muted-foreground">{a.detail}</p> : null}
                  </div>
                  <p className="shrink-0 text-xs text-muted-foreground">{a.actor_name} · {fmtDate(a.created_at)}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <section>
        <SectionTitle title="All management insights" description="Every signal generated for this period, across the five cards." className="mb-4" />
        <InsightList insights={insights} showModule moduleLabel={moduleLabel} />
      </section>
      <p className="mt-6 text-xs text-muted-foreground">Status colours follow the shared key: <Badge tone="good">Good</Badge> <Badge tone="warning">Needs attention</Badge> <Badge tone="critical">Action required</Badge></p>
    </div>
  )
}
