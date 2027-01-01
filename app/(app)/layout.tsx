import { redirect } from 'next/navigation'
import { getScope, isPlatformAdmin, requireUser } from '@/lib/auth'
import { runEngine } from '@/lib/engine'
import { AppShell } from '@/components/shell'
import { signOutAction } from '@/app/actions/auth'
import { setActiveFacility } from '@/app/actions/facility'
import { ensureApp } from '@/lib/seed'
import { facilityShellData } from '@/lib/shell-data'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  ensureApp()
  const user = await requireUser()
  if (isPlatformAdmin(user)) redirect('/platform')

  const scope = await getScope(user)
  const shell = facilityShellData(user, scope)
  // A locked subscription closes every operational page for facility staff.
  if (shell.subscription?.status === 'locked') redirect('/locked')

  try {
    runEngine(user.practiceId)
  } catch (error) {
    console.log('[v0] engine run failed:', error instanceof Error ? error.message : error)
  }

  return (
    <AppShell
      nav={shell.nav}
      user={shell.user}
      practiceName={shell.practiceName}
      isDemo={shell.isDemo}
      unread={shell.unread}
      homeHref={shell.homeHref}
      context={shell.context}
      facility={shell.facility}
      switchAction={setActiveFacility}
      variant={shell.variant}
      showNotifications={shell.showNotifications}
      signOutAction={signOutAction}
    >
      {children}
    </AppShell>
  )
}
