'use client'

import Link from 'next/link'
import { useActionState } from 'react'
import { loginAction, quickDemoLogin, type AuthState } from '@/app/actions/auth'
import { SubmitButton } from '@/components/form'
import { Badge } from '@/components/ui'

type DemoUser = { name: string; email: string; roleLabel: string; title: string | null }

const initial: AuthState = {}

export function LoginForm({ demoUsers, notice }: { demoUsers: DemoUser[]; notice?: string }) {
  const [state, action] = useActionState(loginAction, initial)
  return (
    <div>
      <div className="card p-7">
        <h2 className="text-2xl font-extrabold tracking-tight text-foreground">Sign in</h2>
        <p className="mt-1 text-sm text-muted-foreground">Use your practice account to continue to your workspace.</p>
        {notice ? <p className="mt-4 rounded-lg bg-success-bg px-3 py-2 text-sm font-medium text-success">{notice}</p> : null}
        {state.error ? <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{state.error}</p> : null}
        <form action={action} className="mt-5 flex flex-col gap-4">
          <div>
            <label htmlFor="email" className="label">Work email</label>
            <input id="email" name="email" type="email" autoComplete="email" required className="field" placeholder="you@practice.com" />
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="password" className="label !mb-0">Password</label>
              <Link href="/forgot-password" className="text-xs font-semibold text-primary hover:underline">Forgot password?</Link>
            </div>
            <input id="password" name="password" type="password" autoComplete="current-password" required className="field" placeholder="••••••••" />
          </div>
          <SubmitButton className="w-full" pendingLabel="Signing in…">Sign in</SubmitButton>
        </form>
      </div>

      <div className="mt-6">
        <div className="mb-3 flex items-center gap-3">
          <span className="h-px flex-1 bg-border" />
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Demo accounts · sample data</span>
          <span className="h-px flex-1 bg-border" />
        </div>
        <div className="grid gap-2">
          {demoUsers.map((user) => (
            <form key={user.email} action={quickDemoLogin} className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-2.5 transition hover:border-primary">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{user.name}</p>
                <p className="truncate text-xs text-muted-foreground">{user.title ?? user.roleLabel} · {user.email}</p>
              </div>
              <input type="hidden" name="email" value={user.email} />
              <div className="flex items-center gap-2">
                <Badge tone="primary">{user.roleLabel}</Badge>
                <SubmitButton variant="lime" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Open</SubmitButton>
              </div>
            </form>
          ))}
        </div>
        <p className="mt-3 text-center text-xs text-muted-foreground">Demo password for every account: <span className="font-mono font-semibold text-foreground">NiaCare#2026</span></p>
      </div>
    </div>
  )
}
