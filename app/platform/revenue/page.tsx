import { requirePlatformAdmin } from '@/lib/auth'
import { fmtUsd, listFacilities, revenueSummary, subscriptionLabel } from '@/lib/billing'
import { Badge, Card, PageHeader, SectionTitle } from '@/components/ui'
import { Progress, subscriptionTone } from '@/components/stat-card'

export default async function PlatformRevenuePage() {
  await requirePlatformAdmin()
  const facilities = listFacilities()
  const revenue = revenueSummary()
  const maxMonthly = Math.max(...revenue.months.map((month) => month.total), 1)
  const facilityName = new Map(facilities.map((facility) => [facility.id, facility.name]))

  return (
    <div>
      <PageHeader
        eyebrow="Platform Console"
        title="Revenue &amp; Targets"
        description="Subscription revenue performance across the NIA Quality Care network, tracked against the expected monthly and annual targets."
      />

      <section className="mb-8">
        <SectionTitle title="Targets" description="Collected revenue against expected revenue if every facility pays on time." className="mb-4" />
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Monthly target</p>
                <p className="mt-1 text-sm text-muted-foreground">{fmtUsd(revenue.thisMonth)} of {fmtUsd(revenue.monthlyTarget)} this month</p>
              </div>
              <p className="text-2xl font-extrabold leading-none tracking-tight text-primary tnum">{revenue.targetPct}%</p>
            </div>
            <Progress value={revenue.targetPct} className="mt-4" />
          </Card>
          <Card className="p-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">Annual target</p>
                <p className="mt-1 text-sm text-muted-foreground">{fmtUsd(revenue.thisYear)} of {fmtUsd(revenue.annualTarget)} in {revenue.year}</p>
              </div>
              <p className="text-2xl font-extrabold leading-none tracking-tight text-primary tnum">{revenue.annualPct}%</p>
            </div>
            <Progress value={revenue.annualPct} tone="good" className="mt-4" />
          </Card>
        </div>
      </section>

      <section className="mb-8">
        <SectionTitle title="Monthly revenue trend" description="Subscription revenue collected over the last six months." className="mb-4" />
        <Card className="p-5">
          <div className="flex h-60 items-end gap-3 sm:gap-6" aria-hidden="true">
            {revenue.months.map((month, index) => {
              const pct = Math.max(3, Math.round((month.total / maxMonthly) * 100))
              const isCurrent = index === revenue.months.length - 1
              return (
                <div key={month.key} className="flex h-full flex-1 flex-col items-center gap-2" title={`${month.label}: ${fmtUsd(month.total)}`}>
                  <span className="text-[11px] font-bold text-foreground tnum">{fmtUsd(month.total)}</span>
                  <div className="flex w-full flex-1 items-end justify-center">
                    <div
                      className={`w-full max-w-[46px] rounded-t-lg ${isCurrent ? 'bg-lime' : 'bg-primary'} ${month.total === 0 ? 'opacity-30' : ''}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className={`text-[11px] font-medium ${isCurrent ? 'font-bold text-foreground' : 'text-muted-foreground'}`}>{month.label}</span>
                </div>
              )
            })}
          </div>
          <table className="sr-only">
            <caption>Subscription revenue by month</caption>
            <tbody>
              {revenue.months.map((month) => (
                <tr key={month.key}><th scope="row">{month.label}</th><td>{fmtUsd(month.total)}</td></tr>
              ))}
            </tbody>
          </table>
        </Card>
      </section>

      <section>
        <SectionTitle title="Revenue by facility" description="Lifetime subscription revenue contributed by each facility." className="mb-4" />
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="tbl min-w-[680px]">
              <thead>
                <tr><th>Facility</th><th>Lifetime revenue</th><th>Payments made</th><th>Current status</th></tr>
              </thead>
              <tbody>
                {revenue.byFacility.map((row) => (
                  <tr key={row.facilityId}>
                    <td className="font-semibold text-foreground">{facilityName.get(row.facilityId) ?? row.name}</td>
                    <td className="font-semibold tnum">{fmtUsd(row.total)}</td>
                    <td className="tnum">{row.count}</td>
                    <td><Badge tone={subscriptionTone(row.status)} dot>{subscriptionLabel(row.status)}</Badge></td>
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
