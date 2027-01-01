'use client'

import { useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Check, PhoneCall } from 'lucide-react'
import { confirmManualPaymentAction, sendStkPromptAction } from '@/app/actions/billing'
import { SubmitButton } from '@/components/form'
import { Modal } from '@/components/modal'
import { btn } from '@/components/ui'
import { cn } from '@/lib/utils'

export function RenewViaMpesa({ defaultPhone, amountLabel, kesLabel }: { defaultPhone: string; amountLabel: string; kesLabel: string }) {
  const router = useRouter()
  const [phone, setPhone] = useState(defaultPhone)
  const [phase, setPhase] = useState<'idle' | 'sending' | 'done'>('idle')
  const [receipt, setReceipt] = useState('')
  const [error, setError] = useState('')

  async function startPrompt() {
    setError('')
    setPhase('sending')
    const startedAt = Date.now()
    const result = await sendStkPromptAction(phone)
    const remaining = 2200 - (Date.now() - startedAt)
    if (remaining > 0) await new Promise((resolve) => setTimeout(resolve, remaining))
    if (result.ok && result.receipt) {
      setReceipt(result.receipt)
      setPhase('done')
    } else {
      setPhase('idle')
      setError(result.error ?? 'The payment prompt could not be sent. Please try again.')
    }
  }

  function finish() {
    setPhase('idle')
    setReceipt('')
    router.refresh()
  }

  return (
    <>
      <div>
        <label htmlFor="bill-mpesa-number" className="label">M-Pesa number</label>
        <input
          id="bill-mpesa-number" type="tel" inputMode="tel" autoComplete="tel" className="field"
          value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="+254 7XX XXX XXX"
        />
      </div>
      <div className="mt-3">
        <label htmlFor="bill-amount" className="label">Amount</label>
        <input id="bill-amount" className="field bg-surface text-muted-foreground" value={`${amountLabel} (≈ ${kesLabel})`} readOnly />
      </div>
      {error ? <p role="alert" className="mt-3 rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{error}</p> : null}
      <button type="button" onClick={startPrompt} className={cn(btn.primary, 'mt-4 w-full')}>
        <PhoneCall className="size-4" /> Send payment prompt to M-Pesa
      </button>
      <p className="mt-3 text-center text-xs leading-relaxed text-muted-foreground">
        You&apos;ll receive an STK push prompt on your phone to enter your M-Pesa PIN and complete payment.
      </p>

      <Modal open={phase !== 'idle'} onClose={() => { if (phase === 'done') finish() }} title="M-Pesa payment prompt">
        {phase === 'sending' ? (
          <div className="px-2 py-6 text-center" aria-live="polite">
            <div className="mx-auto size-14 animate-spin rounded-full border-4 border-border border-t-primary" aria-hidden="true" />
            <p className="mt-4 text-sm font-bold text-foreground">Sending prompt to {phone}…</p>
            <p className="mt-1 text-sm text-muted-foreground">Asking you to enter your M-Pesa PIN to pay {amountLabel}.</p>
          </div>
        ) : (
          <div className="px-2 py-2 text-center" aria-live="polite">
            <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-success text-white">
              <Check className="size-7" strokeWidth={2.5} />
            </div>
            <p className="mt-4 text-base font-bold text-foreground">Payment received!</p>
            <p className="mt-1 text-sm text-muted-foreground">
              M-Pesa receipt <span className="font-mono font-semibold text-foreground">{receipt}</span> — {amountLabel} confirmed.
            </p>
            <button type="button" onClick={finish} className={cn(btn.primary, 'mt-5 w-full')}>Done</button>
          </div>
        )}
      </Modal>
    </>
  )
}

export function ManualConfirm({ amountLabel }: { amountLabel: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError('')
    setBusy(true)
    const result = await confirmManualPaymentAction(code)
    setBusy(false)
    if (result.ok) {
      setOpen(false)
      setCode('')
      router.refresh()
    } else {
      setError(result.error ?? 'The payment could not be confirmed. Please try again.')
    }
  }

  return (
    <>
      <button type="button" onClick={() => { setError(''); setOpen(true) }} className={cn(btn.secondary, 'w-full')}>
        I&apos;ve paid via Paybill — confirm manually
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Confirm manual payment">
        <form onSubmit={submit} className="flex flex-col gap-4">
          <div>
            <label htmlFor="manual-receipt" className="label">M-Pesa transaction code</label>
            <input
              id="manual-receipt" required value={code} onChange={(event) => setCode(event.target.value)}
              placeholder="e.g. SFA1B2C3D4" autoComplete="off" className="field font-mono uppercase tracking-wide"
            />
          </div>
          <div>
            <label htmlFor="manual-amount" className="label">Amount paid</label>
            <input id="manual-amount" value={amountLabel} readOnly className="field bg-surface text-muted-foreground" />
          </div>
          {error ? <p role="alert" className="rounded-lg bg-danger-bg px-3 py-2 text-sm font-medium text-danger">{error}</p> : null}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => setOpen(false)} className={btn.secondary}>Cancel</button>
            <SubmitButton pendingLabel="Confirming…">Confirm payment</SubmitButton>
          </div>
        </form>
      </Modal>
      <span className="sr-only" aria-live="polite">{busy ? 'Confirming payment' : ''}</span>
    </>
  )
}
