import type { Metadata } from 'next'
import { AuthLayout } from '@/components/auth-layout'
import { ForgotForm } from './forgot-form'

export const metadata: Metadata = { title: 'Forgot password · NiaCare' }

export default function ForgotPasswordPage() {
  return (
    <AuthLayout>
      <ForgotForm />
    </AuthLayout>
  )
}
