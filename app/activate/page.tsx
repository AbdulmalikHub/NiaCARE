import type { Metadata } from 'next'
import { AuthLayout } from '@/components/auth-layout'
import { ActivateForm } from './activate-form'
import { ensureApp } from '@/lib/seed'
import { get } from '@/lib/db'
import { roleLabel } from '@/lib/constants'

export const metadata: Metadata = { title: 'Activate account · NiaCare' }

export default async function ActivatePage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  ensureApp()
  const params = await searchParams
  const token = params.token ?? ''
  const invite = token
    ? get<{ email: string; full_name: string; role: string; status: string; expires_at: string }>('SELECT email, full_name, role, status, expires_at FROM invitations WHERE token = ?', token)
    : undefined
  const valid = invite && invite.status === 'pending' && new Date(invite.expires_at).getTime() > Date.now()
  return (
    <AuthLayout>
      {valid && invite ? (
        <ActivateForm token={token} email={invite.email} fullName={invite.full_name} roleLabel={roleLabel(invite.role)} />
      ) : (
        <div className="card p-7 text-center">
          <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Link unavailable</h1>
          <p className="mt-2 text-sm text-muted-foreground">This account creation link is invalid, expired, or has already been used. Ask your Facility Owner to send a new invitation.</p>
        </div>
      )}
    </AuthLayout>
  )
}
