'use client'

import Link from 'next/link'
import { useActionState, useState } from 'react'
import { ArrowLeft, Briefcase, CalendarClock, Crown, Globe2, PhoneCall, ShieldCheck, Stethoscope } from 'lucide-react'
import { developerLoginAction, loginAction, type AuthState } from '@/app/actions/auth'
import { SubmitButton } from '@/components/form'
import { cn } from '@/lib/utils'

type RoleOption = { id: string; label: string; name: string; email: string }

const ROLE_ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  owner: Crown,
  manager: Briefcase,
  dentist: Stethoscope,
  coordinator: PhoneCall,
  front_office: CalendarClock,
  ipc: ShieldCheck,
}

const initial: AuthState = {}

export function LoginForm({
  roles, demoPassword, notice, facilityName, developerEmail, developerCodeHint,
}: {
  roles: RoleOption[]
  demoPassword: string
  notice?: string
  facilityName: string
  developerEmail: string
  developerCodeHint: string | null
}) {
  const [view, setView] = useState<'facility' | 'developer'>('facility')
  const [roleId, setRoleId] = useState(roles[0]?.id ?? '')
  const [email, setEmail] = useState(roles[0]?.email ?? '')
  const [password, setPassword] = useState(roles[0] ? demoPassword : '')
  const [state, action] = useActionState(loginAction, initial)
  const [devState, devAction] = useActionState(developerLoginAction, initial)

  function pickRole(role: RoleOption) {
    setRoleId(role.id)
    setEmail(role.email)
    setPassword(demoPassword)
  }

  if (view === 'developer') {
    return (
      <div className="card p-7">
        <div className="flex items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Globe2 className="size-5" />
          </span>
          <div>
            <h2 className="text-xl font-extrabold tracking-tight text-foreground">Developer Access</h2>
            <p className="text-xs font-medium text-muted-foreground">Platform-level access for NIA Quality Care developers and operators. Not a facility account.</p>
          </div>
        </div>

        {devState.error ? <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{devState.error}</p> : null}

        <form action={devAction} className="mt-5 flex flex-col gap-4">
          <div>
            <label htmlFor="dev-email" className="label">Developer email</label>
            <input id="dev-email" name="email" type="email" autoComplete="username" required defaultValue={developerEmail} className="field" placeholder="platform@niahealthcare.co.ke" />
          </div>
          <div>
            <label htmlFor="dev-code" className="label">Access code</label>
            <input id="dev-code" name="code" type="password" autoComplete="off" required className="field" placeholder="Enter access code" />
            {developerCodeHint ? (
              <p className="mt-1.5 text-xs text-muted-foreground">Demo access code: <code className="font-mono font-semibold text-foreground">{developerCodeHint}</code></p>
            ) : null}
          </div>
          <SubmitButton className="w-full" pendingLabel="Verifying…">Enter developer console</SubmitButton>
        </form>

        <button
          type="button"
          onClick={() => setView('facility')}
          className="mt-4 inline-flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-sm font-semibold text-primary transition hover:bg-primary-soft"
        >
          <ArrowLeft className="size-4" /> Back to facility sign in
        </button>
      </div>
    )
  }

  return (
    <div>
      <div className="card p-7">
        <h2 className="text-2xl font-extrabold tracking-tight text-foreground">Welcome back</h2>
        <p className="mt-1 text-sm text-muted-foreground">Sign in to NIA Quality Care · {facilityName}.</p>
        {notice ? <p className="mt-4 rounded-lg bg-success-bg px-3 py-2 text-sm font-medium text-success">{notice}</p> : null}
        {state.error ? <p role="alert" className="mt-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{state.error}</p> : null}

        {roles.length > 0 ? (
          <fieldset className="mt-5">
            <legend className="label">Choose your role to preview</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {roles.map((role) => {
                const Icon = ROLE_ICONS[role.id] ?? Stethoscope
                const active = roleId === role.id
                return (
                  <button
                    key={role.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => pickRole(role)}
                    className={cn(
                      'flex flex-col items-start gap-1.5 rounded-xl border px-3 py-2.5 text-left text-xs font-semibold transition',
                      active
                        ? 'border-primary bg-primary-soft text-primary ring-2 ring-primary/15'
                        : 'border-border bg-card text-foreground hover:border-primary/50 hover:bg-surface',
                    )}
                  >
                    <Icon className="size-4" />
                    <span className="leading-tight">{role.label}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>
        ) : null}

        <form action={action} className="mt-5 flex flex-col gap-4">
          <div>
            <label htmlFor="email" className="label">Work email</label>
            <input
              id="email" name="email" type="email" autoComplete="email" required className="field"
              placeholder="you@practice.com" value={email} onChange={(event) => setEmail(event.target.value)}
            />
          </div>
          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <label htmlFor="password" className="label !mb-0">Password</label>
              <Link href="/forgot-password" className="text-xs font-semibold text-primary hover:underline">Forgot password?</Link>
            </div>
            <input
              id="password" name="password" type="password" autoComplete="current-password" required className="field"
              placeholder="••••••••" value={password} onChange={(event) => setPassword(event.target.value)}
            />
          </div>
          <SubmitButton className="w-full" pendingLabel="Signing in…">Sign in</SubmitButton>
        </form>

        <div className="mt-5 flex items-start justify-between gap-3 border-t border-border pt-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            <span className="font-semibold text-foreground">Demo mode.</span> Pick a role above to sign in as that team member — navigation and permissions adapt automatically.
          </p>
          <button
            type="button"
            onClick={() => setView('developer')}
            title="Developer Access"
            aria-label="Developer access"
            className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-full border border-border px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-muted-foreground transition hover:border-primary hover:text-primary"
          >
            <Globe2 className="size-3" />
            Dev
          </button>
        </div>
      </div>
      {roles.length > 0 ? (
        <p className="mt-3 text-center text-xs text-muted-foreground">Demo password for every sample account: <span className="font-mono font-semibold text-foreground">{demoPassword}</span></p>
      ) : null}
    </div>
  )
}
