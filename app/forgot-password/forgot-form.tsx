'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { requestPasswordReset, type AuthState } from '@/app/actions/auth'
import { SubmitButton, CopyButton } from '@/components/form'

const initial: AuthState = {}

export function ForgotForm() {
  const [state, action] = useActionState(requestPasswordReset, initial)
  return (
    <div className="card p-7">
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Reset your password</h1>
      <p className="mt-1 text-sm text-muted-foreground">Enter the email address linked to your practice account and we will generate a secure reset link.</p>
      {state.error ? <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{state.error}</p> : null}
      {state.message ? (
        <div className="mt-4 rounded-lg bg-warning-bg px-3 py-2.5 text-sm text-warning">
          <p className="font-medium">{state.message}</p>
          {state.link ? (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Link href={state.link} className="break-all font-mono text-xs font-semibold text-primary underline">{state.link}</Link>
              <CopyButton value={state.link} label="Copy link" />
            </div>
          ) : null}
        </div>
      ) : null}
      <form action={action} className="mt-5 flex flex-col gap-4">
        <div>
          <label htmlFor="email" className="label">Work email</label>
          <input id="email" name="email" type="email" required className="field" placeholder="you@practice.com" autoComplete="email" />
        </div>
        <SubmitButton className="w-full" pendingLabel="Generating link…">Generate reset link</SubmitButton>
      </form>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-semibold text-primary hover:underline">Back to sign in</Link>
      </p>
    </div>
  )
}
