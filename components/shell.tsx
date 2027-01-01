'use client'

import Image from 'next/image'
import Link, { useLinkStatus } from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState } from 'react'
import {
  AlertTriangle, BarChart3, Bell, Braces, Building2, CalendarClock, CalendarDays, ClipboardCheck, ClipboardList, Drill, LayoutDashboard, ListChecks,
  MessageCircle, Menu, PhoneCall, PlusCircle, RefreshCcw, Settings, ShieldAlert, Stethoscope, UserRound, Users, X, LogOut, Wallet, TrendingUp, Globe2, Lock,
  Coins, Target,
} from 'lucide-react'
import type { NavGroup } from '@/lib/nav'
import { FacilitySwitcher, type SwitcherBadge, type SwitcherFacility } from './facility-switcher'
import { cn } from '@/lib/utils'

const ICONS: Record<string, React.ComponentType<{ className?: string; strokeWidth?: number }>> = {
  dashboard: LayoutDashboard, bell: Bell, stethoscope: Stethoscope, calendarClock: CalendarClock, refresh: RefreshCcw, message: MessageCircle,
  shieldAlert: ShieldAlert, listChecks: ListChecks, clipboardCheck: ClipboardCheck, chart: BarChart3, building: Building2, users: Users,
  settings: Settings, user: UserRound, clipboardList: ClipboardList, phone: PhoneCall, calendar: CalendarDays, alert: AlertTriangle, plus: PlusCircle,
  wallet: Wallet, buildings: Building2, trend: TrendingUp, globe: Globe2, lock: Lock,
  patients: UserRound, rootcanal: Drill, braces: Braces, target: Target, coins: Coins,
}

export type ShellContextBadge = { label: string; tone: 'good' | 'warning' | 'critical' | 'neutral' }
export type ShellContext = { label: string; badge?: ShellContextBadge }

const CONTEXT_BADGE_CLASS: Record<ShellContextBadge['tone'], string> = {
  good: 'bg-lime text-lime-foreground',
  warning: 'bg-warning-bg text-warning',
  critical: 'bg-danger-bg text-danger',
  neutral: 'bg-white/12 text-white/75',
}

function initials(name: string) {
  return name.split(' ').filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('')
}

function isActive(pathname: string, href: string) {
  const base = href.split('?')[0]
  if (base === '/owner' || base === '/manager' || base === '/dentist' || base === '/coordinator' || base === '/front-office' || base === '/ipc' || base === '/platform' || base === '/billing') return pathname === base
  return pathname === base || pathname.startsWith(`${base}/`)
}

/* Fixed-size hint inside each Link, so the clicked item acknowledges the tap without shifting layout */
function NavPending() {
  const { pending } = useLinkStatus()
  return (
    <span
      aria-hidden="true"
      className={cn(
        'ml-auto size-1.5 shrink-0 rounded-full bg-current transition-opacity duration-150',
        pending ? 'animate-pulse opacity-70' : 'opacity-0',
      )}
    />
  )
}

export type ShellFacilityScope = {
  accountName: string
  facilities: SwitcherFacility[]
  active: string
  canSwitch: boolean
  badge?: SwitcherBadge
}

export function AppShell({
  nav, user, practiceName, isDemo, unread, homeHref, children, signOutAction, context, variant = 'facility', showNotifications = true,
  facility, switchAction,
}: {
  nav: NavGroup[]
  user: { name: string; roleLabel: string; email: string }
  practiceName: string
  isDemo: boolean
  unread: number
  homeHref: string
  children: React.ReactNode
  signOutAction: () => Promise<void>
  context?: ShellContext
  variant?: 'facility' | 'platform'
  showNotifications?: boolean
  facility?: ShellFacilityScope
  switchAction?: (formData: FormData) => Promise<void>
}) {
  const pathname = usePathname()
  const [open, setOpen] = useState(false)

  useEffect(() => {
    if (!open) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setOpen(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open])

  const sidebar = (
    <div className="flex h-full flex-col bg-primary text-white">
      <div className="flex items-center justify-between px-5 pb-5 pt-5">
        <Link href={homeHref} className="flex items-center gap-3" onClick={() => setOpen(false)}>
          <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-white p-1.5">
            <Image src="/nia-mark.webp" alt="" width={44} height={44} className="size-full object-contain" />
          </span>
          <span>
            <span className="block text-[17px] font-extrabold leading-tight tracking-tight">NIA Quality Care</span>
            <span className="block max-w-[172px] truncate text-[10.5px] font-medium uppercase tracking-[0.08em] text-white/55">{variant === 'platform' ? 'Developer Console' : 'Dental Facility System'}</span>
          </span>
        </Link>
        <button type="button" className="rounded-lg p-1.5 text-white/70 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Close navigation">
          <X className="size-5" />
        </button>
      </div>
      {facility && switchAction ? (
        <FacilitySwitcher
          accountName={facility.accountName}
          facilities={facility.facilities}
          active={facility.active}
          canSwitch={facility.canSwitch}
          badge={facility.badge}
          switchAction={switchAction}
        />
      ) : context ? (
        <div className="mx-4 mb-5 rounded-xl bg-white/8 px-3.5 py-3 ring-1 ring-inset ring-white/10">
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">{variant === 'platform' ? 'Mode' : 'Facility'}</p>
          <p className="mt-1 truncate text-sm font-semibold text-white" title={context.label}>{context.label}</p>
          {context.badge ? (
            <span className={cn('mt-2 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide', CONTEXT_BADGE_CLASS[context.badge.tone])}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              {context.badge.label}
            </span>
          ) : null}
        </div>
      ) : null}
      <nav className="flex-1 overflow-y-auto px-3 pb-4" aria-label="Main navigation">
        {nav.map((group) => (
          <div key={group.title} className="mb-5">
            <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">{group.title}</p>
            <ul className="flex flex-col gap-0.5">
              {group.items.map((item) => {
                const Icon = ICONS[item.icon] ?? LayoutDashboard
                const active = isActive(pathname, item.href)
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      className={cn('flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition', active ? 'bg-lime font-semibold text-lime-foreground' : 'text-white/80 hover:bg-white/10 hover:text-white')}
                      aria-current={active ? 'page' : undefined}
                    >
                      <Icon className="size-[18px] shrink-0" strokeWidth={2} />
                      <span className="truncate">{item.label}</span>
                      <NavPending />
                    </Link>
                  </li>
                )
              })}
            </ul>
          </div>
        ))}
      </nav>
      <div className="border-t border-white/10 p-4">
        <div className="flex items-center gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-lime text-xs font-extrabold text-lime-foreground">{initials(user.name)}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-white">{user.name}</p>
            <p className="truncate text-[11px] text-white/60">{user.roleLabel}</p>
          </div>
          <form action={signOutAction}>
            <button type="submit" className="rounded-lg p-2 text-white/70 transition hover:bg-white/10 hover:text-white" aria-label="Sign out" title="Sign out">
              <LogOut className="size-4" />
            </button>
          </form>
        </div>
      </div>
    </div>
  )

  return (
    <div className="min-h-screen bg-surface">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[260px] lg:block">{sidebar}</aside>
      <div className={cn('fixed inset-0 z-40 lg:hidden', open ? '' : 'pointer-events-none')} aria-hidden={!open}>
        <button
          type="button"
          tabIndex={open ? 0 : -1}
          className={cn('absolute inset-0 bg-black/40 transition-opacity duration-200', open ? 'opacity-100' : 'opacity-0')}
          aria-label="Close navigation"
          onClick={() => setOpen(false)}
        />
        <aside
          inert={!open}
          className={cn('absolute inset-y-0 left-0 w-[280px] shadow-2xl transition-transform duration-200 ease-out', open ? 'translate-x-0' : '-translate-x-full')}
        >
          {sidebar}
        </aside>
      </div>
      <div className="lg:pl-[260px]">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-border bg-white/85 px-4 backdrop-blur md:px-8">
          <div className="flex items-center gap-2">
            <button type="button" className="rounded-lg border border-border p-2 text-foreground lg:hidden" onClick={() => setOpen(true)} aria-label="Open navigation">
              <Menu className="size-4" />
            </button>
            <span className="flex items-center gap-2 text-sm font-semibold text-primary">
              <span className="hidden size-2 rounded-full bg-lime sm:block" />
              <span className="truncate">{practiceName}</span>
            </span>
            {isDemo ? <span className="rounded-full bg-lime-soft px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground ring-1 ring-lime">Demo data</span> : null}
          </div>
          <div className="flex items-center gap-1.5">
            {showNotifications ? (
              <Link href="/notifications" className="relative rounded-lg p-2 text-foreground/70 transition hover:bg-surface hover:text-primary" aria-label={`Notifications${unread ? `, ${unread} unread` : ''}`}>
                <Bell className="size-[18px]" />
                {unread > 0 ? <span className="absolute -right-0.5 -top-0.5 flex min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold leading-4 text-white tnum">{unread > 99 ? '99+' : unread}</span> : null}
              </Link>
            ) : null}
            <details className="group relative">
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-semibold text-foreground transition hover:bg-surface [&::-webkit-details-marker]:hidden">
                <span className="flex size-8 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">{initials(user.name)}</span>
                <span className="hidden sm:block">{user.name.split(' ')[0]}</span>
              </summary>
              <div className="absolute right-0 z-30 mt-2 w-60 rounded-xl border border-border bg-card p-2 shadow-lg">
                <div className="px-2 py-1.5">
                  <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
                  <p className="truncate text-xs text-muted-foreground">{user.email}</p>
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-wide text-primary">{user.roleLabel}</p>
                </div>
                <Link href="/profile" className="block rounded-lg px-2 py-1.5 text-sm text-foreground hover:bg-surface">My profile</Link>
                <Link href="/notifications" className="block rounded-lg px-2 py-1.5 text-sm text-foreground hover:bg-surface">Notifications</Link>
                <form action={signOutAction} className="mt-1 border-t border-border pt-1">
                  <button type="submit" className="w-full rounded-lg px-2 py-1.5 text-left text-sm font-medium text-danger hover:bg-danger-bg">Sign out</button>
                </form>
              </div>
            </details>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-8 md:py-8">{children}</main>
      </div>
    </div>
  )
}
