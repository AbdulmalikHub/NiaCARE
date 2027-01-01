'use client'

import { useActionState, useState } from 'react'
import { PlusCircle } from 'lucide-react'
import { onboardFacilityAction, type OnboardState } from '@/app/actions/platform'
import { SubmitButton } from '@/components/form'
import { cn } from '@/lib/utils'
import { btn } from '@/components/ui'

const initial: OnboardState = {}

export function OnboardForm({ feeLabel, firstDueLabel }: { feeLabel: string; firstDueLabel: string }) {
  const [state, action] = useActionState(onboardFacilityAction, initial)
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [county, setCounty] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [ownerName, setOwnerName] = useState('')
  const [ownerEmail, setOwnerEmail] = useState('')

  return (
    <form action={action} className="card overflow-hidden">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-base font-bold text-foreground">Facility details</h2>
        <p className="mt-0.5 text-sm text-muted-foreground">Creates the facility record and starts its first billing cycle today.</p>
      </div>
      <div className="px-5 py-5">
        {state.error ? <p role="alert" className="mb-4 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{state.error}</p> : null}

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="ob-name" className="label">Facility name <span className="text-danger">*</span></label>
            <input id="ob-name" name="name" required className="field" placeholder="e.g. NiaCare | Kisumu Dental Clinic" value={name} onChange={(event) => setName(event.target.value)} />
          </div>
          <div>
            <label htmlFor="ob-code" className="label">Facility code <span className="text-danger">*</span></label>
            <input id="ob-code" name="code" required className="field font-mono uppercase" placeholder="e.g. NIA-KSM-04" value={code} onChange={(event) => setCode(event.target.value)} />
          </div>
          <div>
            <label htmlFor="ob-county" className="label">County</label>
            <input id="ob-county" name="county" className="field" placeholder="e.g. Kisumu" value={county} onChange={(event) => setCounty(event.target.value)} />
          </div>
          <div>
            <label htmlFor="ob-email" className="label">Facility email</label>
            <input id="ob-email" name="email" type="email" className="field" placeholder="frontdesk@facility.co.ke" value={email} onChange={(event) => setEmail(event.target.value)} />
          </div>
          <div>
            <label htmlFor="ob-phone" className="label">Facility phone</label>
            <input id="ob-phone" name="phone" type="tel" className="field" placeholder="+254 7XX XXX XXX" value={phone} onChange={(event) => setPhone(event.target.value)} />
          </div>
        </div>

        <div className="mt-7 border-t border-border pt-5">
          <h3 className="text-sm font-bold text-foreground">Initial facility owner account</h3>
          <p className="mt-0.5 text-sm text-muted-foreground">This person can sign in immediately and manage the facility, its team and billing.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="ob-owner-name" className="label">Owner full name <span className="text-danger">*</span></label>
              <input id="ob-owner-name" name="owner_name" required className="field" value={ownerName} onChange={(event) => setOwnerName(event.target.value)} />
            </div>
            <div>
              <label htmlFor="ob-owner-email" className="label">Owner email <span className="text-danger">*</span></label>
              <input id="ob-owner-email" name="owner_email" type="email" required className="field" placeholder="owner@facility.co.ke" value={ownerEmail} onChange={(event) => setOwnerEmail(event.target.value)} />
            </div>
          </div>
        </div>

        <div className="mt-6 rounded-xl bg-surface px-4 py-3 text-sm ring-1 ring-inset ring-border">
          <div className="flex items-center justify-between gap-3">
            <span className="text-muted-foreground">Monthly subscription fee</span>
            <span className="font-bold text-foreground">{feeLabel}</span>
          </div>
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-muted-foreground">First payment due</span>
            <span className="text-right font-semibold text-foreground">{firstDueLabel} <span className="font-normal text-muted-foreground">(30 days from onboarding)</span></span>
          </div>
        </div>

        <SubmitButton className={cn(btn.primary, 'mt-5 w-full')} pendingLabel="Onboarding facility…">
          <PlusCircle className="size-4" /> Onboard Facility
        </SubmitButton>
        <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
          The owner’s sign-in details and temporary password are shown on the facility page as soon as onboarding completes.
        </p>
      </div>
    </form>
  )
}
