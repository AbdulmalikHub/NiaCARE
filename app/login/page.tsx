import { redirect } from 'next/navigation'
import type { Metadata } from 'next'
import { AuthLayout } from '@/components/auth-layout'
import { LoginForm } from './login-form'
import { ensureApp, DEMO_PRACTICE_CODE } from '@/lib/seed'
import { getSessionUser } from '@/lib/auth'
import { roleHome, roleLabel } from '@/lib/constants'
import { all, get } from '@/lib/db'

export const metadata: Metadata = { title: 'Sign in · NiaCare' }

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ reset?: string; activated?: string }> }) {
  ensureApp()
  const session = await getSessionUser()
  if (session) redirect(roleHome(session.role))
  const params = await searchParams
  const practice = get<{ id: string }>('SELECT id FROM practices WHERE code = ?', DEMO_PRACTICE_CODE)
  const demoUsers = practice
    ? all<{ full_name: string; email: string; role: string; title: string | null }>(
        `SELECT full_name, email, role, title FROM users WHERE practice_id = ? AND is_active = 1
         ORDER BY CASE role WHEN 'owner' THEN 1 WHEN 'manager' THEN 2 WHEN 'dentist' THEN 3 WHEN 'coordinator' THEN 4 WHEN 'front_office' THEN 5 ELSE 6 END, created_at`,
        practice.id,
      )
    : []
  const notice = params.reset ? 'Your password has been reset. Sign in with your new password.' : params.activated ? 'Your account is ready. Sign in to continue.' : undefined
  return (
    <AuthLayout>
      <LoginForm
        notice={notice}
        demoUsers={demoUsers.map((u) => ({ name: u.full_name, email: u.email, roleLabel: roleLabel(u.role), title: u.title }))}
      />
    </AuthLayout>
  )
}
