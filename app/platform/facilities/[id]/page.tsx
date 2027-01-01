import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, KeyRound } from 'lucide-react'
import { requirePlatformAdmin } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { fmtKes, getFacility, subscriptionLabel } from '@/lib/billing'
import { fmtDate } from '@/lib/dates'
import { fmtValue } from '@/lib/intelligence'
import { roleLabel } from '@/lib/constants'
import { INITIAL_ACCOUNT_PASSWORD } from '@/lib/platform-seed'
import { Badge, Card, EmptyState, PageHeader, Tabs, btn, statusBadgeTone } from '@/components/ui'
import { StatCard, subscriptionTone } from '@/components/stat-card'
import { cn } from '@/lib/utils'
import { FacilityStatusToggle, RecordPaymentButton } from './facility-actions'

type SP = { tab?: string; onboarded?: string }
const TABS = ['overview', 'staff', 'patients', 'plans', 'billing'] as const

export default async function FacilityDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  await requirePlatformAdmin()
  const { id } = await params
  const sp = await searchParams
  const facility = getFacility(id)
  if (!facility) notFound()

  const tab = TABS.includes((sp.tab ?? 'overview') as (typeof TABS)[number]) ? (sp.tab ?? 'overview') : 'overview'

  const staff = all<{ id: string; full_name: string; email: string; role: string; is_active: number; created_at: string }>(
    `SELECT id, full_name, email, role, is_active, created_at FROM users WHERE practice_id = ? AND role <> 'super_admin' ORDER BY created_at, full_name`,
    facility.id,
  )
  const owner = staff.find((member) => member.role === 'owner')
  const patients = all<{ reference: string; created_at: string; branch_name: string | null; plan_count: number }>(
    `SELECT pt.reference, pt.created_at, b.name AS branch_name,
       (SELECT COUNT(*) FROM treatment_plans tp WHERE tp.practice_id = pt.practice_id AND tp.patient_ref = pt.reference) AS plan_count
     FROM patients pt LEFT JOIN branches b ON b.id = pt.home_branch_id
     WHERE pt.practice_id = ? ORDER BY pt.created_at DESC LIMIT 60`,
    facility.id,
  )
  const plans = all<{ id: string; patient_ref: string; category: string; value: number; status: string; plan_date: string; clinician: string | null }>(
    `SELECT tp.id, tp.patient_ref, tp.category, tp.value, tp.status, tp.plan_date, u.full_name AS clinician
     FROM treatment_plans tp LEFT JOIN users u ON u.id = tp.assigned_clinician_id
     WHERE tp.practice_id = ? ORDER BY tp.plan_date DESC, tp.created_at DESC LIMIT 60`,
    facility.id,
  )
  const completedValue = get<{ total: number }>(`SELECT COALESCE(SUM(value), 0) AS total FROM treatment_plans WHERE practice_id = ? AND status = 'Completed'`, facility.id)?.total ?? 0
  const openPlans = get<{ c: number }>(`SELECT COUNT(*) AS c FROM treatment_plans WHERE practice_id = ? AND status NOT IN ('Completed','Declined')`, facility.id)?.c ?? 0
  const sub = facility.subscription

  const base = `/platform/facilities/${facility.id}`
  const tabs = [
    { href: base, label: 'Overview' },
    { href: `${base}?tab=staff`, label: 'Staff', count: facility.staffCount },
    { href: `${base}?tab=patients`, label: 'Patients', count: facility.patientCount },
    { href: `${base}?tab=plans`, label: 'Treatment Plans', count: facility.planCount },
    { href: `${base}?tab=billing`, label: 'Subscription & Billing' },
  ]
  const currentHref = tab === 'overview' ? base : `${base}?tab=${tab}`

  return (
    <div>
      <Link href="/platform/facilities" className={cn(btn.ghost, btn.sm, '-ml-2.5 mb-3')}>
        <ArrowLeft className="size-3.5" /> All Facilities
      </Link>

      <PageHeader
        eyebrow={facility.code}
        title={facility.name}
        description={`${facility.county ?? 'County not set'} · Onboarded ${fmtDate(facility.onboardedAt ?? facility.createdAt)}`}
        actions={
          <>
            <Badge tone={facility.activeStatus ? 'good' : 'neutral'} dot>
              {facility.deletionStatus === 'deleted_by_owner' ? 'Deleted by owner' : facility.activeStatus ? 'Active' : 'Discontinued'}
            </Badge>
            {sub ? <Badge tone={subscriptionTone(sub.status)} dot>{subscriptionLabel(sub.status)}</Badge> : null}
          </>
        }
      />

      {sp.onboarded === '1' && owner ? (
        <div className="mb-6 flex items-start gap-3 rounded-xl border border-success/30 bg-success-bg p-4" role="status">
          <KeyRound className="mt-0.5 size-5 shrink-0 text-success" />
          <div className="text-sm leading-relaxed text-foreground/85">
            <p className="font-bold text-foreground">{facility.name} is onboarded. First payment is due {sub ? fmtDate(sub.nextDueDate) : 'in 30 days'}.</p>
            <p className="mt-1">
              Share the owner’s sign-in details: <span className="font-semibold text-foreground">{owner.email}</span> with temporary password{' '}
              <code className="rounded bg-card px-1.5 py-0.5 font-mono text-xs font-semibold text-foreground">{INITIAL_ACCOUNT_PASSWORD}</code>.
              They can sign in from the <Link href="/login" className="font-semibold text-primary hover:underline">facility sign-in page</Link>.
            </p>
          </div>
        </div>
      ) : null}

      <Tabs tabs={tabs} current={currentHref} />

      {tab === 'overview' ? (
        <>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total patients" value={facility.patientCount} foot="Registered at this facility" />
            <StatCard label="Treatment plans" value={facility.planCount} foot={`${openPlans} still open`} />
            <StatCard label="Total plan value" value={fmtValue(facility.planValue)} foot="All treatment plans" />
            <StatCard label="Completed value" value={fmtValue(completedValue)} accent="primary" foot="Plans marked Completed" />
          </div>

          <Card className="mt-4 p-5">
            <h2 className="text-base font-bold text-foreground">Facility details</h2>
            <dl className="mt-3 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
              <div className="flex items-center justify-between gap-3 border-b border-border pb-2.5">
                <dt className="text-muted-foreground">Facility email</dt><dd className="font-medium text-foreground">{facility.email ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-b border-border pb-2.5">
                <dt className="text-muted-foreground">Facility phone</dt><dd className="font-medium text-foreground">{facility.phone ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-b border-border pb-2.5">
                <dt className="text-muted-foreground">County</dt><dd className="font-medium text-foreground">{facility.county ?? '—'}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 border-b border-border pb-2.5">
                <dt className="text-muted-foreground">Facility code</dt><dd className="font-mono text-xs font-semibold text-foreground">{facility.code}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 sm:col-span-2">
                <dt className="text-muted-foreground">Address</dt><dd className="font-medium text-foreground">{facility.address ?? '—'}</dd>
              </div>
            </dl>
          </Card>

          <Card className="mt-4 flex flex-wrap items-center justify-between gap-4 border-dashed p-5">
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-foreground">{facility.activeStatus ? 'Discontinue this facility' : 'Reactivate this facility'}</h2>
              <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                {facility.activeStatus
                  ? 'This marks the facility as discontinued. Staff can still sign in, but the facility is flagged as inactive in platform reporting and revenue targets.'
                  : 'This restores the facility to active status on the platform and counts it toward monthly revenue targets again.'}
              </p>
            </div>
            <FacilityStatusToggle facilityId={facility.id} facilityName={facility.name} active={facility.activeStatus} />
          </Card>
        </>
      ) : null}

      {tab === 'staff' ? (
        <Card className="mt-5 overflow-hidden">
          {staff.length === 0 ? (
            <div className="p-5"><EmptyState title="No staff on record" description="Staff accounts created for this facility will appear here." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl min-w-[720px]">
                <thead><tr><th>Name</th><th>Email</th><th>Role</th><th>Status</th><th>Joined</th></tr></thead>
                <tbody>
                  {staff.map((member) => (
                    <tr key={member.id}>
                      <td className="font-semibold text-foreground">{member.full_name}</td>
                      <td className="text-muted-foreground">{member.email}</td>
                      <td>{roleLabel(member.role)}</td>
                      <td><Badge tone={member.is_active ? 'good' : 'neutral'} dot>{member.is_active ? 'Active' : 'Inactive'}</Badge></td>
                      <td className="whitespace-nowrap">{fmtDate(member.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'patients' ? (
        <Card className="mt-5 overflow-hidden">
          {patients.length === 0 ? (
            <div className="p-5"><EmptyState title="No patients on record" description="Patients registered at this facility will appear here." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl min-w-[620px]">
                <thead><tr><th>Patient reference</th><th>Home branch</th><th>Treatment plans</th><th>Registered</th></tr></thead>
                <tbody>
                  {patients.map((patient) => (
                    <tr key={patient.reference}>
                      <td className="font-mono text-xs font-semibold text-foreground">{patient.reference}</td>
                      <td>{patient.branch_name ?? '—'}</td>
                      <td className="tnum">{patient.plan_count}</td>
                      <td className="whitespace-nowrap">{fmtDate(patient.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {facility.patientCount > patients.length ? (
                <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">Showing the {patients.length} most recent of {facility.patientCount} patients.</p>
              ) : null}
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'plans' ? (
        <Card className="mt-5 overflow-hidden">
          {plans.length === 0 ? (
            <div className="p-5"><EmptyState title="No treatment plans on record" description="Treatment plans created at this facility will appear here." /></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl min-w-[760px]">
                <thead><tr><th>Patient</th><th>Category</th><th>Clinician</th><th>Value</th><th>Status</th><th>Plan date</th></tr></thead>
                <tbody>
                  {plans.map((plan) => (
                    <tr key={plan.id}>
                      <td className="font-mono text-xs font-semibold text-foreground">{plan.patient_ref}</td>
                      <td>{plan.category}</td>
                      <td className="text-muted-foreground">{plan.clinician ?? '—'}</td>
                      <td className="whitespace-nowrap tnum">{fmtValue(plan.value)}</td>
                      <td><Badge tone={statusBadgeTone(plan.status)}>{plan.status}</Badge></td>
                      <td className="whitespace-nowrap">{fmtDate(plan.plan_date)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {facility.planCount > plans.length ? (
                <p className="border-t border-border px-4 py-2.5 text-xs text-muted-foreground">Showing the {plans.length} most recent of {facility.planCount} treatment plans.</p>
              ) : null}
            </div>
          )}
        </Card>
      ) : null}

      {tab === 'billing' ? (
        sub ? (
          <>
            <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <StatCard label="Subscription status" value={<Badge tone={subscriptionTone(sub.status)} dot className="!px-3 !py-1 !text-sm">{subscriptionLabel(sub.status)}</Badge>} foot={sub.status === 'active' ? `Next payment in ${sub.daysUntilDue} day${sub.daysUntilDue === 1 ? '' : 's'}` : sub.status === 'grace' ? `${sub.graceDaysRemaining} grace day${sub.graceDaysRemaining === 1 ? '' : 's'} remaining` : `${sub.daysOverdue} day${sub.daysOverdue === 1 ? '' : 's'} overdue`} />
              <StatCard label="Monthly fee" value={fmtKes(sub.monthlyFeeKes)} foot="Billed every 30 days" />
              <StatCard label="Next due" value={fmtDate(sub.nextDueDate)} accent={sub.status === 'active' ? 'default' : 'critical'} foot={`Cycle started ${fmtDate(sub.cycleStart)}`} />
              <StatCard label="Days overdue" value={sub.daysOverdue} accent={sub.daysOverdue > 0 ? 'critical' : 'default'} foot={sub.graceStartedAt ? `Grace started ${fmtDate(sub.graceStartedAt)}` : 'No payment overdue'} />
            </div>

            <Card className="mt-4 flex flex-wrap items-center justify-between gap-4 border-dashed p-5">
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-foreground">Manually confirm a payment for this facility</h2>
                <p className="mt-1 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                  Use this if the facility paid offline (bank transfer, cheque, cash) and you need to renew their access yourself.
                </p>
              </div>
              <RecordPaymentButton facilityId={facility.id} facilityName={facility.name} amountLabel={fmtKes(sub.monthlyFeeKes)} />
            </Card>

            <Card className="mt-4 overflow-hidden">
              <div className="border-b border-border px-4 py-3"><h2 className="text-sm font-bold text-foreground">Payment history</h2></div>
              {sub.payments.length === 0 ? (
                <div className="p-5"><EmptyState title="No payments recorded" description="Payments confirmed by the facility or by the platform team will appear here." /></div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="tbl min-w-[760px]">
                    <thead><tr><th>Date paid</th><th>Billing cycle</th><th>Amount</th><th>Method</th><th>Reference</th><th>Confirmed by</th></tr></thead>
                    <tbody>
                      {sub.payments.map((payment) => (
                        <tr key={payment.id}>
                          <td className="whitespace-nowrap font-semibold text-foreground">{fmtDate(payment.paid_at)}</td>
                          <td className="whitespace-nowrap text-muted-foreground">{fmtDate(payment.cycle_start)} – {fmtDate(payment.cycle_end)}</td>
                          <td className="font-semibold tnum">{fmtKes(payment.amount_kes)}</td>
                          <td>{payment.method}</td>
                          <td className="font-mono text-xs text-muted-foreground">{payment.reference ?? '—'}</td>
                          <td className="text-muted-foreground">{payment.confirmed_by_name ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </>
        ) : (
          <div className="mt-5"><EmptyState title="No subscription on record" description="This facility does not have a billing record yet." /></div>
        )
      ) : null}
    </div>
  )
}
