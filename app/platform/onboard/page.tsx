import { requirePlatformAdmin } from '@/lib/auth'
import { fmtUsd, SUBSCRIPTION_FEE_USD, BILLING_CYCLE_DAYS } from '@/lib/billing'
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
        <OnboardForm feeLabel={fmtUsd(SUBSCRIPTION_FEE_USD)} firstDueLabel={fmtDate(firstDue)} />
      </div>
    </div>
  )
}
