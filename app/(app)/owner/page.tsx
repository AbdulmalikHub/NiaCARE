import Link from 'next/link'
import type { Metadata } from 'next'
import { branchOptions, greeting, resolveScope, requirePermission } from '@/lib/auth'
import { computeAllModules, computeModule, computePracticeHealth, getModuleCtx, type Insight, type ModuleResult } from '@/lib/intelligence'
import { MODULES, moduleLabel, type ModuleKey } from '@/lib/constants'
import { all, get } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { FilterBar } from '@/components/filter-bar'
import { Badge, Card, Dot, InsightList, PageHeader, SectionTitle, StatusPill, TrendBars, btn, healthTone } from '@/components/ui'

export const metadata: Metadata = { title: 'Practice Overview · NiaCare' }

const severityRank: Record<Insight['severity'], number> = { critical: 0, warning: 1, info: 2 }

export default async function OwnerDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('intelligence.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = resolveScope(user, one(sp, 'branch'))

  const modules = computeAllModules({ practiceId: user.practiceId, branchIds: scope.branchIds }, period, { trendCount: 6 })
  const health = computePracticeHealth(modules)
  const insights = MODULES.flatMap((m) => modules[m.key].insights).sort((a, b) => severityRank[a.severity] - severityRank[b.severity])
  const branches = branchOptions(user)

  const actionCounts = get<{ open: number; overdue: number; verification: number }>(
    `SELECT
      SUM(CASE WHEN status NOT IN ('Completed','Closed') THEN 1 ELSE 0 END) AS open,
      SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status = 'Pending verification' THEN 1 ELSE 0 END) AS verification
     FROM management_actions WHERE practice_id = ?`, user.practiceId,
  ) ?? { open: 0, overdue: 0, verification: 0 }
  const attentionActions = all<{ id: string; title: string; status: string; due_date: string | null; priority: string; kind: string }>(
    `SELECT id, title, status, due_date, priority, kind FROM management_actions WHERE practice_id = ? AND status IN ('Overdue','Pending verification','Open') ORDER BY CASE status WHEN 'Overdue' THEN 0 WHEN 'Pending verification' THEN 1 ELSE 2 END, due_date LIMIT 5`, user.practiceId,
  )

  // branch comparison
  const ctx = getModuleCtx(user.practiceId)
  const branchRows = scope.allowed.length > 1 && !scope.branchId
    ? branches.map((b) => {
        const mods = {} as Record<ModuleKey, ModuleResult>
        for (const m of MODULES) {
          const res = computeModule({ practiceId: user.practiceId, branchIds: [b.id] }, period, m.key, ctx, { light: true })
          mods[m.key] = { ...res, trend: [], insights: [] }
        }
        return { branch: b, mods, health: computePracticeHealth(mods) }
      })
    : []

  const firstName = user.fullName.split(' ')[0]

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${firstName}`}
        title="Practice Intelligence Dashboard"
        description={`${user.practiceName} · ${period.label}${scope.branchId ? '' : ' · all branches'}. Five intelligence cards computed from the practice's live operational records.`}
        actions={<Link href={addQuery('/reports', sp)} className={btn.secondary}>Open reports</Link>}
      />

      <div className="mb-6">
        <FilterBar branches={branches} branchId={scope.branchId} period={period} path="/owner" />
      </div>

      <section className={`mb-6 rounded-2xl p-6 ring-1 ring-inset ${health.status === 'critical' ? 'bg-danger-bg ring-danger/20' : health.status === 'attention' ? 'bg-warning-bg ring-warning/20' : 'bg-success-bg ring-success/20'}`}>
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Overall practice health</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span className="relative flex size-4"><span className="absolute inline-flex size-full animate-ping rounded-full bg-current opacity-30" /><span className="relative inline-flex size-4 rounded-full bg-current" /></span>
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground md:text-3xl">{health.label}</h2>
              <StatusPill status={health.status} label={health.status === 'healthy' ? 'Healthy' : health.status === 'attention' ? 'Needs attention' : 'Action required'} />
            </div>
            <p className="mt-2 max-w-3xl text-sm font-medium leading-relaxed text-foreground/80">{health.reason}</p>
            <p className="mt-1 text-xs text-muted-foreground">Weighted by severity: a serious patient safety incident outweighs a routine KPI that is slightly off target.</p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <a href="#attention" className={btn.primary}>View areas requiring attention</a>
            <Link href={addQuery('/actions', sp)} className={btn.secondary}>Management actions</Link>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-black/5 pt-4 sm:grid-cols-4">
          {[
            { label: 'Open actions', value: actionCounts.open },
            { label: 'Overdue actions', value: actionCounts.overdue ?? 0 },
            { label: 'Awaiting verification', value: actionCounts.verification ?? 0 },
            { label: 'Open insights', value: insights.length },
          ].map((item) => (
            <div key={item.label}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</p>
              <p className="mt-0.5 text-xl font-extrabold tracking-tight text-foreground tnum">{item.value}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="cards-heading" className="mb-8">
        <SectionTitle title="Five intelligence cards" description="Each card is the entry point to its detailed intelligence page. Select a card to see trends, exceptions, insights, audit findings and underlying records." />
        <h2 id="cards-heading" className="sr-only">Intelligence cards</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {MODULES.map((meta) => {
            const m = modules[meta.key]
            const activeExceptions = m.exceptions.filter((e) => e.severity !== 'info')
            const href = addQuery(`/intelligence/${meta.key}`, sp)
            return (
              <Link key={meta.key} href={href} className="card group flex flex-col p-5 transition hover:-translate-y-0.5 hover:border-primary hover:shadow-md">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">{meta.card}</p>
                    <h3 className="mt-0.5 text-base font-bold text-foreground">{m.label}</h3>
                  </div>
                  <StatusPill status={m.status} />
                </div>
                <div className="mt-4 flex items-end justify-between gap-3">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{m.headline.label}</p>
                    <p className="mt-1 text-3xl font-extrabold tracking-tight text-foreground tnum">{m.headline.display}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{m.headline.targetDisplay ? `Target ${m.headline.targetDisplay}` : 'No target set'}</p>
                  </div>
                  <TrendBars points={m.trend} className="w-32 shrink-0" />
                </div>
                <p className="mt-3 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{m.statusReason}</p>
                <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3">
                  {activeExceptions.length > 0 ? (
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <Dot tone={activeExceptions.some((e) => e.severity === 'critical') ? 'critical' : 'warning'} />
                      {(() => { const n = activeExceptions.reduce((s, e) => s + e.count, 0); return `${n} ${n === 1 ? 'item needs' : 'items need'} attention` })()}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1.5 text-xs font-semibold text-success"><Dot tone="good" /> No exceptions</span>
                  )}
                  <span className="text-xs font-bold text-primary transition group-hover:translate-x-0.5">Open card →</span>
                </div>
              </Link>
            )
          })}
          <div className="card flex flex-col justify-between bg-primary p-5 text-white">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-lime">Management action</p>
              <h3 className="mt-0.5 text-base font-bold">Turn an insight into action</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/70">Assign a responsible person, set a due date and expected improvement, then track and verify the result.</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={addQuery('/actions/new', sp)} className={btn.lime}>Create management action</Link>
              <Link href={addQuery('/audits', sp)} className="inline-flex items-center justify-center rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/10">Quarterly audit</Link>
            </div>
          </div>
        </div>
      </section>

      <section id="attention" className="mb-8 scroll-mt-20">
        <Card className="p-5">
          <SectionTitle
            title="Areas requiring attention"
            description="Ranked by severity and persistence. Each driver links to the underlying records."
            action={<Badge tone={healthTone(health.status)} dot>{health.label}</Badge>}
          />
          <ul className="mt-4 flex flex-col divide-y divide-border">
            {health.drivers.length === 0 ? (
              <li className="py-3 text-sm text-muted-foreground">No areas require attention for {period.label}.</li>
            ) : (
              health.drivers.map((driver, i) => (
                <li key={i} className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <span className="mt-1.5"><Dot tone={driver.severity === 'critical' ? 'critical' : 'warning'} /></span>
                    <p className="text-sm leading-relaxed text-foreground">{driver.text}</p>
                  </div>
                  {driver.href ? <Link href={driver.href} className="text-xs font-bold text-primary hover:underline">Open →</Link> : null}
                </li>
              ))
            )}
          </ul>
        </Card>
      </section>

      {branchRows.length > 0 ? (
        <section className="mb-8">
          <Card className="p-5">
            <SectionTitle title="Branch performance" description="The same intelligence cards, compared across your branches for the selected period." />
            <div className="mt-4 overflow-x-auto">
              <table className="tbl min-w-[760px]">
                <thead>
                  <tr>
                    <th>Branch</th><th>Health</th><th>Acceptance</th><th>No-show rate</th><th>Recall completion</th><th>Positive feedback</th><th>IPC compliance</th>
                  </tr>
                </thead>
                <tbody>
                  {branchRows.map((row) => (
                    <tr key={row.branch.id}>
                      <td><Link href={`/owner?branch=${row.branch.id}&${periodQuerySafe(period)}`} className="font-semibold text-primary hover:underline">{row.branch.name}</Link></td>
                      <td><StatusPill status={row.health.status} /></td>
                      <td className="tnum">{row.mods.treatment.headline.display} <span className="text-xs text-muted-foreground">/ {row.mods.treatment.headline.targetDisplay ?? '—'}</span></td>
                      <td className="tnum">{row.mods.appointments.headline.display} <span className="text-xs text-muted-foreground">/ {row.mods.appointments.headline.targetDisplay ?? '—'}</span></td>
                      <td className="tnum">{row.mods.recall.headline.display} <span className="text-xs text-muted-foreground">/ {row.mods.recall.headline.targetDisplay ?? '—'}</span></td>
                      <td className="tnum">{row.mods.experience.headline.display} <span className="text-xs text-muted-foreground">/ {row.mods.experience.headline.targetDisplay ?? '—'}</span></td>
                      <td className="tnum">{row.mods.safety.headline.display} <span className="text-xs text-muted-foreground">/ {row.mods.safety.headline.targetDisplay ?? '—'}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </section>
      ) : null}

      <section className="mb-8">
        <SectionTitle title="Management insights" description="Signals identified from this period's records. Insights are suggestions, not automatic decisions — assign a management action where it is warranted." className="mb-4" />
        <InsightList insights={insights.slice(0, 10)} showModule moduleLabel={moduleLabel} />
        {insights.length > 10 ? <p className="mt-3 text-xs text-muted-foreground">Showing 10 of {insights.length} insights. Open an intelligence card for the full list.</p> : null}
      </section>

      <section>
        <Card className="p-5">
          <SectionTitle title="Management actions needing the Owner" description="Overdue actions and actions waiting for verification or approval." action={<Link href={addQuery('/actions', sp)} className={btn.secondary}>All actions</Link>} />
          {attentionActions.length === 0 ? (
            <p className="mt-4 text-sm text-muted-foreground">No management actions need the Owner right now.</p>
          ) : (
            <ul className="mt-4 flex flex-col divide-y divide-border">
              {attentionActions.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <Link href={`/actions/${a.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{a.title}</Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">{a.kind === 'corrective' ? 'Corrective action' : 'Management action'} · due {fmtDate(a.due_date)} · {a.priority} priority</p>
                  </div>
                  <Badge tone={a.status === 'Overdue' ? 'critical' : a.status === 'Pending verification' ? 'warning' : 'info'}>{a.status}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>
    </div>
  )
}

function periodQuerySafe(period: { custom: boolean; type: string; start: string; end: string }) {
  return period.custom ? `from=${period.start}&to=${period.end}` : `period=${period.type}`
}
