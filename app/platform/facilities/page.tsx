import Link from 'next/link'
import { PlusCircle } from 'lucide-react'
import { requirePlatformAdmin } from '@/lib/auth'
import { listFacilities, subscriptionLabel } from '@/lib/billing'
import { fmtDate } from '@/lib/dates'
import { Badge, Card, PageHeader, btn } from '@/components/ui'
import { subscriptionTone } from '@/components/stat-card'

export default async function PlatformFacilitiesPage() {
  await requirePlatformAdmin()
  const facilities = listFacilities()

  return (
    <div>
      <PageHeader
        eyebrow="Platform Console"
        title="Facilities"
        description={`${facilities.length} facilit${facilities.length === 1 ? 'y' : 'ies'} onboarded onto NIA Quality Care. Open a facility to review its team, patient records and subscription.`}
        actions={
          <Link href="/platform/onboard" className={btn.primary}>
            <PlusCircle className="size-4" /> Onboard Facility
          </Link>
        }
      />

      <Card className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="tbl min-w-[880px]">
            <thead>
              <tr>
                <th>Facility</th><th>County</th><th>Onboarded</th><th>Status</th><th>Subscription</th><th>Staff</th><th>Patients</th><th><span className="sr-only">Open</span></th>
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
                  <td className="whitespace-nowrap">{fmtDate(facility.onboardedAt ?? facility.createdAt)}</td>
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
                  <td className="tnum">{facility.staffCount}</td>
                  <td className="tnum">{facility.patientCount}</td>
                  <td className="text-right">
                    <Link href={`/platform/facilities/${facility.id}`} className={`${btn.secondary} ${btn.sm}`}>Open</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
