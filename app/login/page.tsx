import { redirect } from 'next/navigation'
import { AuthLayout } from '@/components/auth-layout'
import { LoginForm } from './login-form'
import { ensureApp, DEMO_PASSWORD, DEMO_PRACTICE_CODE } from '@/lib/seed'
import { getSessionUser } from '@/lib/auth'
import { roleHome, roleLabel } from '@/lib/constants'
import { all, get } from '@/lib/db'
import { DEFAULT_DEV_ACCESS_CODE } from '@/lib/platform-seed'

const PICKER_ORDER = ['owner', 'manager', 'dentist', 'coordinator', 'front_office', 'ipc']

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string; activated?: string }> }) {
  ensureApp()
  const session = await getSessionUser()
  if (session) redirect(roleHome(session.role))
  const params = await searchParams
  const practice = get<{ id: string; name: string }>('SELECT id, name FROM practices WHERE code = ?', DEMO_PRACTICE_CODE)
  const demoUsers = practice
    ? all<{ full_name: string; email: string; role: string }>(
        `SELECT full_name, email, role FROM users WHERE practice_id = ? AND is_active = 1 ORDER BY created_at`,
        practice.id,
      )
    : []
  const roles = PICKER_ORDER.flatMap((roleId) => {
    const match = demoUsers.find((u) => u.role === roleId)
    return match ? [{ id: roleId, label: roleLabel(roleId), name: match.full_name, email: match.email }] : []
  })
  const developer = get<{ email: string }>(`SELECT email FROM users WHERE role = 'super_admin' LIMIT 1`)
  const notice = params.reset ? 'Your password has been reset. Sign in with your new password.' : params.activated ? 'Your account is ready. Sign in to continue.' : undefined

  return (
    <AuthLayout>
      <LoginForm
        notice={notice}
        roles={roles}
        demoPassword={DEMO_PASSWORD}
        facilityName={practice?.name ?? 'your facility'}
        developerEmail={developer?.email ?? ''}
        developerCodeHint={process.env.PLATFORM_ACCESS_CODE ? null : DEFAULT_DEV_ACCESS_CODE}
      />
    </AuthLayout>
  )
}
