import { get } from './db'
import { navFor } from './nav'
import { roleHome, roleLabel } from './constants'
import { getSubscription, subscriptionLabel, type SubscriptionView } from './billing'
import { listFacilities } from './facilities'
import type { ActiveScope, SessionUser } from './auth'
import type { ShellContext, ShellFacilityScope } from '@/components/shell'

export type ShellData = {
  nav: ReturnType<typeof navFor>
  user: { name: string; roleLabel: string; email: string }
  practiceName: string
  isDemo: boolean
  unread: number
  homeHref: string
  context: ShellContext
  facility: ShellFacilityScope
  variant: 'facility' | 'platform'
  showNotifications: boolean
  subscription: SubscriptionView | null
}

export function facilityShellData(user: SessionUser, scope: ActiveScope): ShellData {
  const practice = get<{ name: string; is_demo: number }>('SELECT name, is_demo FROM practices WHERE id = ?', user.practiceId)
  const subscription = getSubscription(user.practiceId)
  const unread = get<{ c: number }>(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL AND status <> 'resolved'`, user.id)?.c ?? 0
  const badge = subscription
    ? subscription.status === 'active'
      ? { label: 'Active', tone: 'good' as const }
      : subscription.status === 'grace'
        ? { label: subscriptionLabel(subscription.status), tone: 'warning' as const }
        : { label: 'Locked', tone: 'critical' as const }
    : undefined
  const accountName = practice?.name ?? user.practiceName
  const allowed = new Set(scope.allowed)
  const facilities = listFacilities(user.practiceId)
    .filter((f) => f.isActive && allowed.has(f.id))
    .map((f) => ({ id: f.id, name: f.name, isMain: f.isMain }))
  return {
    nav: navFor(user),
    user: { name: user.fullName, roleLabel: roleLabel(user.role), email: user.email },
    practiceName: accountName,
    isDemo: practice?.is_demo === 1,
    unread,
    homeHref: roleHome(user.role),
    context: { label: accountName, badge },
    facility: {
      accountName,
      facilities,
      active: scope.branchId ?? 'all',
      canSwitch: user.role === 'owner',
      badge,
    },
    variant: 'facility',
    showNotifications: true,
    subscription,
  }
}

export function platformShellData(user: SessionUser): ShellData {
  return {
    nav: navFor(user),
    user: { name: user.fullName, roleLabel: roleLabel(user.role), email: user.email },
    practiceName: 'NiaCare Platform',
    isDemo: false,
    unread: 0,
    homeHref: '/platform',
    context: { label: 'Platform Console', badge: undefined },
    facility: { accountName: 'NiaCare Platform', facilities: [], active: 'all', canSwitch: false },
    variant: 'platform',
    showNotifications: false,
    subscription: null,
  }
}
