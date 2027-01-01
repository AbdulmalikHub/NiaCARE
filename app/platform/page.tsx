import Link from 'next/link'
import { PlusCircle } from 'lucide-react'
import { requirePlatformAdmin } from '@/lib/auth'
import { fmtUsd, listFacilities, revenueSummary, subscriptionLabel, SUBSCRIPTION_FEE_USD } from '@/lib/billing'
import { fmtDate } from '@/lib/dates'
import { Badge, Card, PageHeader, SectionTitle, btn } from '@/components/ui'
import { FootDot, Progress, StatCard, subscriptionTone } from '@/components/stat-card'

export default async function PlatformOverviewPage() {
  await requirePlatformAdmin()
  const facilities = listFacilities()
  const revenue = revenueSummary()

  return (
    <div>
      <PageHeader
        eyebrow="Platform Console"
        title="Platform Overview"
        description="Cross-facility metrics across every NIA Quality Care deployment — onboarded facilities, subscription health and collected revenue."
        actions={
          <Link href="/platform/onboard" className={btn.primary}>
            <PlusCircle className="size-4" /> Onboard Facility
          </Link>
        }
      />

      <section className="mb-8">
        <SectionTitle title="Facility network" description="Every facility onboarded onto NIA Quality Care, regardless of plan status." className="mb-4" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <StatCard label="Hospitals onboarded" value={revenue.facilityCount} foot="Facilities on the platform" />
          <StatCard label="Active facilities" value={revenue.activeFacilityCount} tone="good" foot={<FootDot tone="good">Paying &amp; operational</FootDot>} />
          <StatCard
            label="Locked (non-payment)"
            value={revenue.lockedFacilityCount}
            tone={revenue.lockedFacilityCount > 0 ? 'critical' : undefined}
            foot={revenue.lockedFacilityCount > 0 ? <FootDot tone="critical">Needs follow-up</FootDot> : 'None currently'}
          />
          <StatCard label="Discontinued" value={revenue.discontinuedCount} foot="Marked inactive on the platform" />
        </div>
      </section>

      <section className="mb-8">
        <SectionTitle title="Revenue collected" description="Subscription revenue across all facilities, rolled up by period." className="mb-4" />
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard label="This month" value={fmtUsd(revenue.thisMonth)} foot={revenue.monthLabel} />
          <StatCard label="This quarter" value={fmtUsd(revenue.thisQuarter)} foot={revenue.quarterLabel} />
          <StatCard label="This half-year" value={fmtUsd(revenue.thisHalf)} foot={revenue.halfLabel} />
          <StatCard label="This year" value={fmtUsd(revenue.thisYear)} foot={`${revenue.year} to date`} />
          <StatCard label="All-time revenue" value={fmtUsd(revenue.allTime)} accent="primary" foot={`${revenue.paymentCount} payment${revenue.paymentCount === 1 ? '' : 's'} total`} />
        </div>
      </section>

      <section className="mb-8">
        <SectionTitle title="Monthly target" description="Expected revenue this month if every active facility pays on time." className="mb-4" />
        <Card className="p-5">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Target achieved</p>
              <p className="mt-1 text-sm text-muted-foreground">
                {fmtUsd(revenue.thisMonth)} collected of {fmtUsd(revenue.monthlyTarget)} target ({revenue.activeFacilityCount} active facilit{revenue.activeFacilityCount === 1 ? 'y' : 'ies'} × {fmtUsd(SUBSCRIPTION_FEE_USD)})
              </p>
            </div>
            <p className="text-2xl font-extrabold leading-none tracking-tight text-primary tnum">{revenue.targetPct}%</p>
          </div>
          <Progress value={revenue.targetPct} className="mt-4" />
        </Card>
      </section>

      <section>
        <SectionTitle title="Facility status" description="Quick view of every facility and its billing health." className="mb-4" />
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="tbl min-w-[760px]">
              <thead>
                <tr>
                  <th>Facility</th><th>County</th><th>Status</th><th>Subscription</th><th>Next due</th><th><span className="sr-only">Open facility</span></th>
                </tr>
              </thead>
              <tbody>
                {facilities.map((facility) => (
                  <tr key={facility.id}>
                    <td>
                      <Link href={`/platform/facilities/${facility.id}`} className="font-semibold text-foreground hover:text-primary">{facility.name}</Link>
                      <p className="font-mono text-[11px] text-muted-foreground">{facility.code}</p>
                    </td>
                    <td>{facility.county ?? '—'}</td>
                    <td>
                      <Badge tone={facility.activeStatus ? 'good' : 'neutral'} dot>
                        {facility.deletionStatus === 'deleted_by_owner' ? 'Deleted by owner' : facility.activeStatus ? 'Active' : 'Discontinued'}
                      </Badge>
                    </td>
                    <td>
                      {facility.subscription ? (
                        <Badge tone={subscriptionTone(facility.subscription.status)} dot>{subscriptionLabel(facility.subscription.status)}</Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">{facility.subscription ? fmtDate(facility.subscription.nextDueDate) : '—'}</td>
                    <td className="text-right">
                      <Link href={`/platform/facilities/${facility.id}`} className={`${btn.secondary} ${btn.sm}`}>Open</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>
    </div>
  )
}
