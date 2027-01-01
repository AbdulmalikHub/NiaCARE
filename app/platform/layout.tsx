import { requirePlatformAdmin } from '@/lib/auth'
import { ensureApp } from '@/lib/seed'
import { platformShellData } from '@/lib/shell-data'
import { AppShell } from '@/components/shell'
import { signOutAction } from '@/app/actions/auth'

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  ensureApp()
  const user = await requirePlatformAdmin()
  const shell = platformShellData(user)
  return (
    <AppShell
      nav={shell.nav}
      user={shell.user}
      practiceName={shell.practiceName}
      isDemo={shell.isDemo}
      unread={shell.unread}
      homeHref={shell.homeHref}
      context={shell.context}
      variant={shell.variant}
      showNotifications={shell.showNotifications}
      signOutAction={signOutAction}
    >
      {children}
    </AppShell>
  )
}
