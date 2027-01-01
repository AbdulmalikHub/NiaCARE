import { AuthLayout } from '@/components/auth-layout'
import { ResetForm } from './reset-form'

export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const params = await searchParams
  return (
    <AuthLayout>
      <ResetForm token={params.token ?? ''} />
    </AuthLayout>
  )
}
