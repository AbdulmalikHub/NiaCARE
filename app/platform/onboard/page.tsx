import { requirePlatformAdmin } from '@/lib/auth'
import { fmtKes, SUBSCRIPTION_FEE_KES, BILLING_CYCLE_DAYS } from '@/lib/billing'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { PageHeader } from '@/components/ui'
import { OnboardForm } from './onboard-form'

export default async function PlatformOnboardPage() {
  await requirePlatformAdmin()
  const firstDue = addDays(todayStr(), BILLING_CYCLE_DAYS)

  return (
    <div>
      <PageHeader
        eyebrow="Platform Console"
        title="Onboard Facility"
        description="Add a new dental facility to the NIA Quality Care platform. Onboarding creates the facility record, its first billing cycle and the Facility Owner’s sign-in."
      />
      <div className="max-w-[680px]">
        <OnboardForm feeLabel={fmtKes(SUBSCRIPTION_FEE_KES)} firstDueLabel={fmtDate(firstDue)} />
      </div>
    </div>
  )
}
