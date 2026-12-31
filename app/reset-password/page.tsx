import type { Metadata } from 'next'
import { AuthLayout } from '@/components/auth-layout'
import { ResetForm } from './reset-form'

export const metadata: Metadata = { title: 'Reset password · NiaCare' }

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams
  return (
    <AuthLayout>
      <ResetForm token={params.token ?? ''} />
    </AuthLayout>
  )
}
