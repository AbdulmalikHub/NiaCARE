import { requireUser } from '@/lib/auth'
import { runEngine } from '@/lib/engine'
import { navFor } from '@/lib/nav'
import { AppShell } from '@/components/shell'
import { signOutAction } from '@/app/actions/auth'
import { get } from '@/lib/db'
import { ensureApp } from '@/lib/seed'
import { roleHome, roleLabel } from '@/lib/constants'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  ensureApp()
  const user = await requireUser()
  try {
    runEngine(user.practiceId)
  } catch (error) {
    console.log('[v0] engine run failed:', error instanceof Error ? error.message : error)
  }
  const practice = get<{ is_demo: number }>('SELECT is_demo FROM practices WHERE id = ?', user.practiceId)
  const unread = get<{ c: number }>(`SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read_at IS NULL AND status <> 'resolved'`, user.id)?.c ?? 0
  return (
    <AppShell
      nav={navFor(user)}
      user={{ name: user.fullName, roleLabel: roleLabel(user.role), email: user.email }}
      practiceName={user.practiceName}
      isDemo={practice?.is_demo === 1}
      unread={unread}
      homeHref={roleHome(user.role)}
      signOutAction={signOutAction}
    >
      {children}
    </AppShell>
  )
}
