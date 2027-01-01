'use client'

import { useState, useTransition, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { recordPlatformPaymentAction, toggleFacilityStatusAction } from '@/app/actions/platform'
import { Modal } from '@/components/modal'
import { SubmitButton } from '@/components/form'
import { btn } from '@/components/ui'
import { cn } from '@/lib/utils'

export function FacilityStatusToggle({ facilityId, facilityName, active }: { facilityId: string; facilityName: string; active: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function confirm() {
    setError('')
    startTransition(async () => {
      const result = await toggleFacilityStatusAction(facilityId, !active)
      if (result?.ok) {
        setOpen(false)
        router.refresh()
      } else {
        setError(result?.error ?? 'The facility status could not be changed.')
      }
    })
  }

  return (
    <>
      <button type="button" onClick={() => { setError(''); setOpen(true) }} className={cn(active ? btn.danger : btn.primary, btn.sm)}>
        {active ? 'Discontinue' : 'Reactivate'}
      </button>
      <Modal open={open} onClose={() => { if (!pending) setOpen(false) }} title={active ? 'Discontinue facility' : 'Reactivate facility'}>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {active
            ? `${facilityName} will be marked as discontinued. Staff can still sign in, but the facility is flagged as inactive in platform reporting.`
            : `${facilityName} will be restored to active status on the platform.`}
        </p>
        {error ? <p role="alert" className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{error}</p> : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={() => setOpen(false)} className={btn.secondary} disabled={pending}>Cancel</button>
          <button type="button" onClick={confirm} disabled={pending} className={active ? btn.danger : btn.primary}>
            {pending ? 'Saving…' : active ? 'Discontinue facility' : 'Reactivate facility'}
          </button>
        </div>
      </Modal>
    </>
  )
}

const METHODS = ['Bank Transfer', 'Cheque', 'Cash', 'M-Pesa (Manual)']

export function RecordPaymentButton({ facilityId, facilityName, amountLabel }: { facilityId: string; facilityName: string; amountLabel: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState(METHODS[0])
  const [reference, setReference] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const result = await recordPlatformPaymentAction({ facilityId, method, reference })
    setBusy(false)
    if (result.ok) {
      setOpen(false)
      setReference('')
      router.refresh()
    } else {
      setError(result.error ?? 'The payment could not be recorded.')
    }
  }

  return (
    <>
      <button type="button" className={cn(btn.primary, btn.sm)} onClick={() => { setError(''); setOpen(true) }}>Record Payment</button>
      <Modal open={open} onClose={() => { if (!busy) setOpen(false) }} title={`Record payment — ${facilityName}`}>
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="dev-pay-method" className="label">Method</label>
              <select id="dev-pay-method" className="field" value={method} onChange={(event) => setMethod(event.target.value)}>
                {METHODS.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="dev-pay-ref" className="label">Reference / receipt no.</label>
              <input id="dev-pay-ref" className="field" value={reference} onChange={(event) => setReference(event.target.value)} placeholder="Optional" autoComplete="off" />
            </div>
          </div>
          <p className="rounded-lg bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground">
            Records {amountLabel} for one 30-day cycle. The facility subscription becomes active and its next due date moves forward.
          </p>
          {error ? <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className={btn.secondary} onClick={() => setOpen(false)} disabled={busy}>Cancel</button>
            <SubmitButton pendingLabel="Recording…">Confirm payment</SubmitButton>
          </div>
        </form>
      </Modal>
    </>
  )
}
