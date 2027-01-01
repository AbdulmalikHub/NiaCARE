import Link from 'next/link'
import { can, getScope, greeting, requirePermission } from '@/lib/auth'
import { buildDecisionBrief } from '@/lib/decisions'
import { computePracticeHealth, type ModuleResult } from '@/lib/intelligence'
import { MODULES, type ModuleKey } from '@/lib/constants'
import { all, get } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { facilityName, listFacilities } from '@/lib/facilities'
import { addQuery, periodFrom, type SP } from '@/lib/params'
import { FilterBar, periodQuery } from '@/components/filter-bar'
import { DecisionBanner, DecisionList } from '@/components/decisions'
import { Badge, Card, Dot, PageHeader, SectionTitle, StatusPill, TrendBars, btn, healthTone } from '@/components/ui'

function KpiCompare({ mod }: { mod: ModuleResult }) {
  return (
    <td className="tnum">
      {mod.headline.display} <span className="text-xs text-muted-foreground">/ {mod.headline.targetDisplay ?? '—'}</span>
    </td>
  )
}

export default async function OwnerDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('intelligence.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = await getScope(user)
  const brief = buildDecisionBrief({ practiceId: user.practiceId, branchIds: scope.branchIds }, period)
  const { modules, health, decisions } = brief
  const facilities = listFacilities(user.practiceId).filter((f) => f.isActive && scope.allowed.includes(f.id))
  const facilityLabel = scope.branchId
    ? facilityName(user.practiceId, scope.branchId) ?? 'Selected facility'
    : scope.allowed.length > 1 ? 'All facilities' : facilities[0]?.name ?? user.practiceName

  const actionCounts = get<{ open: number; overdue: number; verification: number }>(
    `SELECT
      SUM(CASE WHEN status NOT IN ('Completed','Closed') THEN 1 ELSE 0 END) AS open,
      SUM(CASE WHEN status = 'Overdue' THEN 1 ELSE 0 END) AS overdue,
      SUM(CASE WHEN status = 'Pending verification' THEN 1 ELSE 0 END) AS verification
     FROM management_actions WHERE practice_id = ?`, user.practiceId,
  ) ?? { open: 0, overdue: 0, verification: 0 }
  const attentionActions = all<{ id: string; title: string; status: string; due_date: string | null; priority: string; kind: string }>(
    `SELECT id, title, status, due_date, priority, kind FROM management_actions WHERE practice_id = ? AND status IN ('Overdue','Pending verification','Open')
     ORDER BY CASE status WHEN 'Overdue' THEN 0 WHEN 'Pending verification' THEN 1 ELSE 2 END, due_date LIMIT 5`, user.practiceId,
  )

  const canCompare = !scope.branchId && facilities.length > 1
  const facilityRows = canCompare
    ? facilities.map((facility) => {
        const mods = {} as Record<ModuleKey, ModuleResult>
        const scoped = buildDecisionBrief({ practiceId: user.practiceId, branchIds: [facility.id] }, period)
        for (const m of MODULES) mods[m.key] = { ...scoped.modules[m.key], trend: [], insights: [] }
        return { facility, mods, health: computePracticeHealth(mods) }
      })
    : []

  const firstName = user.fullName.split(' ')[0]

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${firstName}`}
        title="Facility Decision Dashboard"
        description={`${user.practiceName} · ${facilityLabel} · ${period.label}. Nia reads the live records ${scope.all ? 'across your facilities' : 'for this facility'} and tells you what to decide next.`}
        actions={<Link href={addQuery('/reports', sp)} className={`${btn.secondary} whitespace-nowrap`}>Open reports</Link>}
      />

      <div className="mb-6 flex flex-col gap-2">
        <FilterBar period={period} path="/owner" />
        <p className="text-xs font-medium text-muted-foreground">
          Period, From and To apply to every page until you reset them. The facility is chosen once in the sidebar, under <span className="font-semibold text-foreground">Facility</span>.
        </p>
      </div>

      <div className="mb-6">
        <DecisionBanner brief={brief} />
      </div>

      <section aria-labelledby="decisions-heading" className="mb-8">
        <SectionTitle
          title="Decisions Nia needs from you"
          description="Each decision shows the evidence, what Nia recommends and the impact of acting. Turn a decision into a management action with one click."
          action={<Link href={addQuery('/decisions', sp)} className={btn.secondary}>All decisions</Link>}
        />
        <h2 id="decisions-heading" className="sr-only">Decisions</h2>
        <div className="mt-4">
          {decisions.length === 0 ? (
            <Card className="p-5 text-sm text-muted-foreground">No decisions are needed for {period.label}. Every intelligence card is on target.</Card>
          ) : (
            <DecisionList decisions={decisions} limit={4} canCreateAction={can(user, 'actions.manage')} />
          )}
        </div>
      </section>

      <section className={`mb-6 rounded-2xl p-6 ring-1 ring-inset ${health.status === 'critical' ? 'bg-danger-bg ring-danger/20' : health.status === 'attention' ? 'bg-warning-bg ring-warning/20' : 'bg-success-bg ring-success/20'}`}>
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">Facility health · {facilityLabel}</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h2 className="text-2xl font-extrabold tracking-tight text-foreground md:text-3xl">{health.label}</h2>
              <StatusPill status={health.status} label={health.status === 'healthy' ? 'Healthy' : health.status === 'attention' ? 'Needs attention' : 'Action required'} />
            </div>
            <p className="mt-2 max-w-3xl text-sm font-medium leading-relaxed text-foreground/80">{health.reason}</p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <a href="#attention" className={btn.primary}>Areas requiring attention</a>
            <Link href={addQuery('/actions', sp)} className={btn.secondary}>Management actions</Link>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 border-t border-black/5 pt-4 sm:grid-cols-4">
          {[
            { label: 'Open actions', value: actionCounts.open },
            { label: 'Overdue actions', value: actionCounts.overdue ?? 0 },
            { label: 'Awaiting verification', value: actionCounts.verification ?? 0 },
            { label: 'Decisions open', value: brief.counts.act + brief.counts.decide },
          ].map((item) => (
            <div key={item.label}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{item.label}</p>
              <p className="mt-0.5 text-xl font-extrabold tracking-tight text-foreground tnum">{item.value}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="cards-heading" className="mb-8">
        <SectionTitle title="The five intelligence cards" description="Each card is the evidence behind the decisions. Select a card to see trends, exceptions, audit findings and the underlying records." />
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
              <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-lime">Revenue &amp; collections</p>
              <h3 className="mt-0.5 text-base font-bold">Money in, in KES</h3>
              <p className="mt-2 text-sm leading-relaxed text-white/70">
                {brief.finance.collectedPeriod > 0 || brief.finance.acceptedValue > 0
                  ? `${Math.round(brief.finance.collectionRate * 100)}% of accepted treatment value collected.`
                  : 'Record patient payments to see collections against accepted treatment.'}
              </p>
              <p className="mt-3 text-2xl font-extrabold tracking-tight text-lime tnum">KES {Math.round(brief.finance.outstanding).toLocaleString('en-KE')}</p>
              <p className="text-xs text-white/60">outstanding on accepted plans</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={addQuery('/finance', sp)} className={btn.lime}>Revenue &amp; payments</Link>
              <Link href={addQuery('/actions/new', sp)} className="inline-flex items-center justify-center rounded-lg border border-white/25 px-3 py-2 text-sm font-semibold text-white transition hover:bg-white/10">Create action</Link>
            </div>
          </div>
        </div>
      </section>

      {facilityRows.length > 0 ? (
        <section className="mb-8">
          <Card className="p-5">
            <SectionTitle title="Facility comparison" description="The same intelligence cards, compared across the facilities in your account for the selected period." />
            <div className="mt-4 overflow-x-auto">
              <table className="tbl min-w-[760px]">
                <thead>
                  <tr>
                    <th>Facility</th><th>Health</th><th>Acceptance</th><th>No-show rate</th><th>Recall completion</th><th>Positive feedback</th><th>IPC compliance</th>
                  </tr>
                </thead>
                <tbody>
                  {facilityRows.map((row) => (
                    <tr key={row.facility.id}>
                      <td>
                        <span className="font-semibold text-foreground">{row.facility.name}</span>
                        {row.facility.isMain ? <span className="ml-2 rounded-full bg-primary-soft px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-primary">Main</span> : null}
                      </td>
                      <td><StatusPill status={row.health.status} /></td>
                      <KpiCompare mod={row.mods.treatment} />
                      <KpiCompare mod={row.mods.appointments} />
                      <KpiCompare mod={row.mods.recall} />
                      <KpiCompare mod={row.mods.experience} />
                      <KpiCompare mod={row.mods.safety} />
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">
              Select a facility in the sidebar to make every page show that facility only, or open <Link href={`/owner/facilities?${periodQuery(period)}`} className="font-semibold text-primary hover:underline">your facilities</Link> to add, rename or deactivate one.
            </p>
          </Card>
        </section>
      ) : null}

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
