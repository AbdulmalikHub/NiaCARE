'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { activateAccount, type AuthState } from '@/app/actions/auth'
import { SubmitButton } from '@/components/form'

const initial: AuthState = {}

export function ActivateForm({ token, email, fullName, roleLabel }: { token: string; email: string; fullName: string; roleLabel: string }) {
  const [state, action] = useActionState(activateAccount, initial)
  return (
    <div className="card p-7">
      <h1 className="text-2xl font-extrabold tracking-tight text-foreground">Create your account</h1>
      <p className="mt-1 text-sm text-muted-foreground">You have been invited to join the practice team as <span className="font-semibold text-foreground">{roleLabel}</span>.</p>
      <dl className="mt-4 grid gap-1 rounded-xl bg-surface px-4 py-3 text-sm">
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Name</dt><dd className="font-semibold text-foreground">{fullName}</dd></div>
        <div className="flex justify-between gap-3"><dt className="text-muted-foreground">Email</dt><dd className="truncate font-semibold text-foreground">{email}</dd></div>
      </dl>
      {state.error ? <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{state.error}</p> : null}
      <form action={action} className="mt-5 flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        <div>
          <label htmlFor="password" className="label">Create password</label>
          <input id="password" name="password" type="password" minLength={8} required className="field" autoComplete="new-password" />
        </div>
        <div>
          <label htmlFor="confirm" className="label">Confirm password</label>
          <input id="confirm" name="confirm" type="password" minLength={8} required className="field" autoComplete="new-password" />
        </div>
        <SubmitButton className="w-full" pendingLabel="Creating account…">Activate account</SubmitButton>
      </form>
      <p className="mt-5 text-center text-sm text-muted-foreground">
        <Link href="/login" className="font-semibold text-primary hover:underline">Back to sign in</Link>
      </p>
    </div>
  )
}
