'use server'

import crypto from 'node:crypto'
import { revalidatePath } from 'next/cache'
import { canManageBilling, logActivity, requireUser } from '@/lib/auth'
import { recordPayment } from '@/lib/billing'
import { fmtDate } from '@/lib/dates'

export type PaymentResult = { ok: boolean; error?: string; receipt?: string; message?: string }

function revalidateBilling() {
  revalidatePath('/billing')
  revalidatePath('/locked')
}

/** M-Pesa STK push. The prompt is simulated here, but the renewal is recorded exactly as a live receipt would be. */
export async function sendStkPromptAction(phone: string): Promise<PaymentResult> {
  const user = await requireUser()
  if (!canManageBilling(user)) return { ok: false, error: 'Your role cannot manage this facility’s billing.' }

  const digits = phone.replace(/\D/g, '')
  if (digits.length < 9 || digits.length > 15) return { ok: false, error: 'Enter a valid M-Pesa number, e.g. +254 7XX XXX XXX.' }

  const receipt = `S${crypto.randomBytes(4).toString('hex').toUpperCase()}`
  const renewal = recordPayment(user.practiceId, { method: 'M-Pesa', reference: receipt, confirmedBy: user.id, confirmedByName: user.fullName })
  logActivity(user.practiceId, user, 'Renewed subscription via M-Pesa', 'subscription', user.practiceId, `${receipt} · payment confirmed`)
  revalidateBilling()
  return { ok: true, receipt, message: `Subscription renewed for another 30 days. Next payment due ${fmtDate(renewal.cycleEnd)}.` }
}

/** Fallback for a Paybill payment made outside the prompt: the owner enters the M-Pesa transaction code. */
export async function confirmManualPaymentAction(code: string): Promise<PaymentResult> {
  const user = await requireUser()
  if (!canManageBilling(user)) return { ok: false, error: 'Your role cannot manage this facility’s billing.' }

  const receipt = code.trim().toUpperCase()
  if (!/^[A-Z0-9]{6,20}$/.test(receipt)) return { ok: false, error: 'Enter the M-Pesa transaction code shown in your confirmation SMS.' }

  const renewal = recordPayment(user.practiceId, { method: 'M-Pesa (Manual)', reference: receipt, confirmedBy: user.id, confirmedByName: user.fullName })
  logActivity(user.practiceId, user, 'Confirmed a manual subscription payment', 'subscription', user.practiceId, receipt)
  revalidateBilling()
  return { ok: true, receipt, message: `Payment confirmed. Subscription renewed — next payment due ${fmtDate(renewal.cycleEnd)}.` }
}
