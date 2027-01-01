import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Bell, Lock, Wallet } from 'lucide-react'
import { canManageBilling, requireUser } from '@/lib/auth'
import { fmtKesFromUsd, fmtUsd, getSubscription, MPESA_CONFIG, subscriptionLabel, type SubscriptionStatus } from '@/lib/billing'
import { fmtDate } from '@/lib/dates'
import { roleHome } from '@/lib/constants'
import { Badge, Card, PageHeader, SectionTitle, btn, type Tone } from '@/components/ui'
import { StatCard } from '@/components/stat-card'
import { RenewViaMpesa, ManualConfirm } from './billing-actions'

function statusTone(status: SubscriptionStatus): Tone {
  return status === 'active' ? 'good' : status === 'grace' ? 'warning' : 'critical'
}

export default async function BillingPage() {
  const user = await requireUser()
  if (!canManageBilling(user)) redirect('/locked')

  const sub = getSubscription(user.practiceId)
  if (!sub) notFound()

  const amountLabel = fmtUsd(sub.monthlyFeeUsd)
  const kesLabel = fmtKesFromUsd(sub.monthlyFeeUsd)

  const banner =
    sub.status === 'active' && sub.daysUntilDue <= 5
      ? {
          className: 'border-warning/30 bg-warning-bg',
          icon: <Bell className="size-5 shrink-0 text-warning" />,
          title: 'Payment reminder',
          titleClass: 'text-foreground',
          body: `Your next payment of ${amountLabel} is due on ${fmtDate(sub.nextDueDate)} — in ${sub.daysUntilDue} day${sub.daysUntilDue === 1 ? '' : 's'}. Renew early to avoid any interruption.`,
        }
      : sub.status === 'grace'
        ? {
            className: 'border-danger/30 bg-danger-bg',
            icon: <Bell className="size-5 shrink-0 text-danger" />,
            title: 'Payment overdue — grace period active',
            titleClass: 'text-danger',
            body: `Payment of ${amountLabel} was due on ${fmtDate(sub.nextDueDate)}. Your team keeps full access for ${sub.graceDaysRemaining} more day${sub.graceDaysRemaining === 1 ? '' : 's'} before operational pages lock automatically. Renew now to stay uninterrupted.`,
          }
        : sub.status === 'locked'
          ? {
              className: 'border-danger/40 bg-danger-bg',
              icon: <Lock className="size-5 shrink-0 text-danger" />,
              title: 'System locked — payment required',
              titleClass: 'text-danger',
              body: `Payment was due ${fmtDate(sub.nextDueDate)} (${sub.daysOverdue} day${sub.daysOverdue === 1 ? '' : 's'} ago). Operational pages are locked for everyone except you and your Practice Manager until the subscription is renewed.`,
            }
          : null

  return (
    <div>
      <PageHeader
        eyebrow="Administration"
        title="Billing & Subscription"
        description={`Manage ${user.practiceName}'s subscription and payment history.`}
        actions={
          sub.status === 'locked' ? (
            <Link href="/locked" className={btn.secondary}>← Access notice</Link>
          ) : (
            <Link href={roleHome(user.role)} className={btn.secondary}>← Back to workspace</Link>
          )
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Subscription status"
          value={<Badge tone={statusTone(sub.status)} dot className="!px-3 !py-1 !text-sm">{subscriptionLabel(sub.status)}</Badge>}
          foot={sub.status === 'active' ? `Next payment in ${sub.daysUntilDue} day${sub.daysUntilDue === 1 ? '' : 's'}` : sub.status === 'grace' ? `${sub.graceDaysRemaining} grace day${sub.graceDaysRemaining === 1 ? '' : 's'} remaining` : `${sub.daysOverdue} day${sub.daysOverdue === 1 ? '' : 's'} overdue`}
        />
        <StatCard label="Monthly fee" value={amountLabel} foot="Billed every 30 days" />
        <StatCard label="Next due date" value={fmtDate(sub.nextDueDate)} accent={sub.status === 'active' ? 'default' : 'critical'} foot={`Cycle started ${fmtDate(sub.cycleStart)}`} />
        <StatCard label="Lifetime payments" value={sub.payments.length} foot={`${fmtUsd(sub.payments.reduce((total, p) => total + p.amount_usd, 0))} paid to date`} />
      </div>

      {banner ? (
        <div className={`mt-5 flex items-start gap-3 rounded-xl border p-4 ${banner.className}`} role="status">
          {banner.icon}
          <div>
            <p className={`text-sm font-bold ${banner.titleClass}`}>{banner.title}</p>
            <p className="mt-1 text-sm leading-relaxed text-foreground/80">{banner.body}</p>
          </div>
        </div>
      ) : null}

      <div className="mt-6 grid gap-4 lg:grid-cols-2">
        <Card className="flex flex-col">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-bold text-foreground">Renew via M-Pesa</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Send a payment prompt straight to your phone.</p>
          </div>
          <div className="px-5 py-4">
            <RenewViaMpesa defaultPhone={sub.mpesaNumber} amountLabel={amountLabel} kesLabel={kesLabel} />
          </div>
        </Card>

        <Card className="flex flex-col">
          <div className="border-b border-border px-5 py-4">
            <h2 className="text-base font-bold text-foreground">M-Pesa payment details</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Pay manually via Paybill if you prefer.</p>
          </div>
          <div className="flex flex-1 flex-col px-5 py-4">
            <dl className="flex flex-col gap-2.5 text-sm">
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Paybill number</dt>
                <dd className="font-mono font-bold text-foreground">{MPESA_CONFIG.paybill}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Account number</dt>
                <dd className="font-mono font-bold text-foreground">{user.practiceCode}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Business name</dt>
                <dd className="font-semibold text-foreground">{MPESA_CONFIG.businessName}</dd>
              </div>
              <div className="flex items-center justify-between gap-3">
                <dt className="text-muted-foreground">Amount due</dt>
                <dd className="font-bold text-foreground">{amountLabel}</dd>
              </div>
            </dl>
            <p className="mt-4 rounded-lg bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">{MPESA_CONFIG.integrationNote}</p>
            <div className="mt-4">
              <ManualConfirm amountLabel={amountLabel} />
            </div>
          </div>
        </Card>
      </div>

      <div className="mt-8">
        <SectionTitle title="Payment history" description="Every subscription payment recorded for this facility." className="mb-4" />
        <Card className="overflow-hidden">
          {sub.payments.length === 0 ? (
            <div className="flex flex-col items-center px-6 py-10 text-center">
              <Wallet className="size-6 text-muted-foreground" />
              <p className="mt-2 text-sm font-semibold text-foreground">No payments recorded yet</p>
              <p className="mt-1 text-sm text-muted-foreground">Your first payment will appear here once the M-Pesa prompt or Paybill confirmation completes.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="tbl min-w-[760px]">
                <thead>
                  <tr>
                    <th>Date paid</th><th>Billing cycle</th><th>Amount</th><th>Method</th><th>Reference</th><th>Confirmed by</th>
                  </tr>
                </thead>
                <tbody>
                  {sub.payments.map((payment) => (
                    <tr key={payment.id}>
                      <td className="font-semibold text-foreground">{fmtDate(payment.paid_at)}</td>
                      <td className="text-muted-foreground">{fmtDate(payment.cycle_start)} – {fmtDate(payment.cycle_end)}</td>
                      <td className="font-semibold text-foreground tnum">{fmtUsd(payment.amount_usd)}</td>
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
      </div>
    </div>
  )
}
