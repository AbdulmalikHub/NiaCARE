import { can, getScope, requirePermission } from '@/lib/auth'
import { buildDecisionBrief, URGENCY_META, type DecisionUrgency } from '@/lib/decisions'
import { facilityName } from '@/lib/facilities'
import { periodFrom, type SP } from '@/lib/params'
import { DecisionBanner, DecisionList } from '@/components/decisions'
import { Card, PageHeader, SectionTitle } from '@/components/ui'

const ORDER: DecisionUrgency[] = ['act', 'decide', 'watch']

export default async function DecisionsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('intelligence.view')
  const sp = await searchParams
  const period = periodFrom(sp)
  const scope = await getScope(user)
  const brief = buildDecisionBrief({ practiceId: user.practiceId, branchIds: scope.branchIds }, period)
  const facilityLabel = scope.branchId
    ? facilityName(user.practiceId, scope.branchId) ?? 'Selected facility'
    : scope.allowed.length > 1 ? 'All facilities' : user.practiceName
  const canAct = can(user, 'actions.manage')

  return (
    <div>
      <PageHeader
        eyebrow="Decision Centre"
        title="What Nia decides you should do next"
        description={`${facilityLabel} · ${period.label}. Nia reads the facility's operating records, ranks what matters and recommends the decision to make. Every decision can become a management action with an owner and a due date.`}
      />

      <div className="mb-6">
        <DecisionBanner brief={brief} showCta={false} />
      </div>

      <div className="mb-8 grid gap-3 sm:grid-cols-3" aria-label="Decision summary">
        {ORDER.map((urgency) => (
          <Card key={urgency} className="p-4">
            <p className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">{URGENCY_META[urgency].label}</p>
            <p className="mt-1 text-3xl font-extrabold tracking-tight text-foreground tnum">{brief.counts[urgency]}</p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{URGENCY_META[urgency].blurb}</p>
          </Card>
        ))}
      </div>

      {ORDER.map((urgency) => {
        const items = brief.decisions.filter((d) => d.urgency === urgency)
        if (items.length === 0) return null
        return (
          <section key={urgency} className="mb-8" aria-labelledby={`decisions-${urgency}`}>
            <SectionTitle title={URGENCY_META[urgency].label} description={URGENCY_META[urgency].blurb} className="mb-4" />
            <h2 id={`decisions-${urgency}`} className="sr-only">{URGENCY_META[urgency].label}</h2>
            <DecisionList decisions={items} canCreateAction={canAct} />
          </section>
        )
      })}

      <p className="text-xs leading-relaxed text-muted-foreground">
        Decisions are recalculated from live records on every visit. Change the period on the Facility Owner&apos;s dashboard, or change the facility from the sidebar, to review a different set of decisions.
      </p>
    </div>
  )
}
