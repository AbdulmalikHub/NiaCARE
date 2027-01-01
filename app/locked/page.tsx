import Image from 'next/image'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Lock, LogOut, Wallet } from 'lucide-react'
import { canManageBilling, isPlatformAdmin, requireUser } from '@/lib/auth'
import { ensureApp } from '@/lib/seed'
import { fmtUsd, getSubscription, GRACE_PERIOD_DAYS, MPESA_CONFIG } from '@/lib/billing'
import { fmtDate } from '@/lib/dates'
import { roleHome, roleLabel } from '@/lib/constants'
import { signOutAction } from '@/app/actions/auth'
import { btn } from '@/components/ui'

function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
}

export default async function LockedPage() {
  ensureApp()
  const user = await requireUser()
  if (isPlatformAdmin(user)) redirect('/platform')

  const sub = getSubscription(user.practiceId)
  if (!sub || sub.status !== 'locked') redirect(roleHome(user.role))

  const canRenew = canManageBilling(user)
  const amountLabel = fmtUsd(sub.monthlyFeeUsd)

  return (
    <div className="min-h-screen bg-surface lg:grid lg:grid-cols-[260px_1fr]">
      <aside className="hidden flex-col bg-primary text-white lg:flex">
        <div className="flex items-center gap-3 px-5 pb-5 pt-5">
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white p-2">
            <Image src="/nia-mark.webp" alt="" width={44} height={44} className="size-full object-contain" />
          </span>
          <span>
            <span className="block text-[17px] font-extrabold leading-tight tracking-tight">NIA Quality Care</span>
            <span className="block text-[10.5px] font-medium uppercase tracking-[0.08em] text-white/55">Dental Facility System</span>
          </span>
        </div>
        <div className="mx-4 rounded-xl bg-white/8 px-3.5 py-3 ring-1 ring-inset ring-white/10">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">Facility</p>
          <p className="mt-1 truncate text-sm font-semibold text-white" title={user.practiceName}>{user.practiceName}</p>
          <span className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-danger-bg px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-danger">
            <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
            Locked — payment required
          </span>
        </div>
        <div className="flex-1" />
        <div className="border-t border-white/10 p-4">
          <div className="flex items-center gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-white/15 text-xs font-extrabold text-white">{initials(user.fullName)}</span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{user.fullName}</p>
              <p className="truncate text-[11px] text-white/60">{roleLabel(user.role)}</p>
            </div>
            <form action={signOutAction}>
              <button type="submit" className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
                <LogOut className="size-4" />
              </button>
            </form>
          </div>
        </div>
      </aside>

      <main className="flex flex-col">
        <div className="flex items-center justify-between border-b border-border bg-card px-4 py-3 lg:hidden">
          <span className="flex items-center gap-2 text-sm font-bold text-primary">
            <span className="flex size-7 items-center justify-center rounded-lg bg-white p-1 ring-1 ring-border">
              <Image src="/nia-mark.webp" alt="" width={28} height={28} className="size-full object-contain" />
            </span>
            NIA Quality Care · {user.practiceName}
          </span>
          <form action={signOutAction}>
            <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-semibold text-foreground">
              <LogOut className="size-3.5" /> Sign out
            </button>
          </form>
        </div>

        <div className="mx-auto flex w-full max-w-[560px] flex-1 flex-col justify-center px-5 py-12 text-center">
          <div className="mx-auto flex size-[72px] items-center justify-center rounded-[20px] bg-danger text-white">
            <Lock className="size-8" strokeWidth={2} />
          </div>
          <h1 className="mt-6 text-2xl font-extrabold tracking-tight text-foreground md:text-[28px]">Account access locked</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-muted-foreground">
            {user.practiceName}&apos;s subscription payment is {sub.daysOverdue} day{sub.daysOverdue === 1 ? '' : 's'} overdue.
            The {GRACE_PERIOD_DAYS}-day grace period has ended, so operational pages — patients, treatment plans, appointments
            and all clinical records — are temporarily unavailable until payment is renewed.
          </p>

          <div className="card mt-7 px-5 py-4 text-left">
            <div className="flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">Monthly subscription</span>
              <span className="font-bold text-foreground">{amountLabel} / month</span>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">Payment was due</span>
              <span className="font-bold text-danger">{fmtDate(sub.nextDueDate)}</span>
            </div>
            <div className="mt-2.5 flex items-center justify-between gap-3 text-sm">
              <span className="text-muted-foreground">Days overdue</span>
              <span className="font-bold text-foreground">{sub.daysOverdue} days</span>
            </div>
          </div>

          {canRenew ? (
            <>
              <Link href="/billing" className={`${btn.primary} mt-6 w-full`}>
                <Wallet className="size-4" /> Renew subscription now
              </Link>
              <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                As {roleLabel(user.role)}, you can renew this subscription via M-Pesa from the Billing &amp; Subscription page.
              </p>
            </>
          ) : (
            <div className="mt-6 rounded-xl border border-dashed border-border-strong bg-card px-4 py-4 text-left">
              <p className="text-sm leading-relaxed text-muted-foreground">
                Only your Facility Owner or Practice Manager can renew this subscription. Please contact them directly, or reach our billing team at{' '}
                <span className="font-semibold text-foreground">{MPESA_CONFIG.supportEmail}</span> /{' '}
                <span className="font-semibold text-foreground">{MPESA_CONFIG.supportPhone}</span>.
              </p>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
