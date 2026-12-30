'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { resetPassword, type AuthState } from '@/app/actions/auth'
import { SubmitButton } from '@/components/form'

const initial: AuthState = {}

export function ResetForm({ token }: { token: string }) {
  const [state, action] = useActionState(resetPassword, initial)
  return (
    <div className="card p-7">
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Set a new password</h1>
      <p className="mt-1 text-sm text-muted-foreground">Choose a password of at least 8 characters. You will use it to sign in from now on.</p>
      {state.error ? <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{state.error}</p> : null}
      {!token ? <p className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">This link is missing its token. Request a new reset link.</p> : null}
      <form action={action} className="mt-5 flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        <div>
          <label htmlFor="password" className="label">New password</label>
          <input id="password" name="password" type="password" minLength={8} required className="field" autoComplete="new-password" />
        </div>
        <div>
          <label htmlFor="confirm" className="label">Confirm password</label>
          <input id="confirm" name="confirm" type="password" minLength={8} required className="field" autoComplete="new-password" />
        </div>
        <SubmitButton className="w-full" pendingLabel="Saving…">Save new password</SubmitButton>
      </form>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-semibold text-primary hover:underline">Back to sign in</Link>
      </p>
    </div>
  )
}
