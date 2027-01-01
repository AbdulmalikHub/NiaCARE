'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { logActivity, requirePlatformAdmin } from '@/lib/auth'
import { get, run, tx } from '@/lib/db'
import { isEmail, text } from '@/lib/actions-util'
import { provisionFacility } from '@/lib/platform-seed'
import { getFacility, recordPayment } from '@/lib/billing'

export type OnboardState = { error?: string }

function revalidatePlatform(facilityId?: string) {
  revalidatePath('/platform')
  revalidatePath('/platform/facilities')
  revalidatePath('/platform/revenue')
  if (facilityId) revalidatePath(`/platform/facilities/${facilityId}`)
}

export async function onboardFacilityAction(_prev: OnboardState, formData: FormData): Promise<OnboardState> {
  const admin = await requirePlatformAdmin()

  const name = text(formData, 'name')
  const code = text(formData, 'code').toUpperCase().replace(/[^A-Z0-9-]/g, '')
  const county = text(formData, 'county').slice(0, 60)
  const email = text(formData, 'email').toLowerCase()
  const phone = text(formData, 'phone').slice(0, 40)
  const ownerName = text(formData, 'owner_name')
  const ownerEmail = text(formData, 'owner_email').toLowerCase()

  if (name.length < 3) return { error: 'Enter the facility name.' }
  if (code.length < 2) return { error: 'Enter a facility code of at least 2 characters (letters, numbers and dashes).' }
  if (!ownerName || ownerName.length < 3) return { error: 'Enter the facility owner’s full name.' }
  if (!isEmail(ownerEmail)) return { error: 'Enter a valid email address for the facility owner.' }
  if (email && !isEmail(email)) return { error: 'Enter a valid facility email address, or leave it blank.' }
  if (get<{ id: string }>('SELECT id FROM practices WHERE code = ?', code)) return { error: `${code} is already in use by another facility.` }
  if (get<{ id: string }>('SELECT id FROM users WHERE email = ?', ownerEmail)) return { error: 'An account already exists with that owner email.' }

  const created = tx(() => provisionFacility({ name, code, county, email: email || null, phone: phone || null, ownerName, ownerEmail }))
  logActivity(created.practiceId, admin, 'Onboarded facility', 'practice', created.practiceId, `${name} · first payment due in 30 days`)
  revalidatePlatform(created.practiceId)
  redirect(`/platform/facilities/${created.practiceId}?onboarded=1`)
}

export async function toggleFacilityStatusAction(facilityId: string, active: boolean) {
  const admin = await requirePlatformAdmin()
  const facility = getFacility(facilityId)
  if (!facility) return { ok: false, error: 'Facility not found.' }

  run('UPDATE practices SET active_status = ? WHERE id = ?', active ? 1 : 0, facility.id)
  logActivity(facility.id, admin, active ? 'Reactivated facility' : 'Discontinued facility', 'practice', facility.id, facility.name)
  revalidatePlatform(facility.id)
  return { ok: true }
}

export async function recordPlatformPaymentAction(input: { facilityId: string; method: string; reference: string }) {
  const admin = await requirePlatformAdmin()
  const facility = getFacility(input.facilityId)
  if (!facility) return { ok: false, error: 'Facility not found.' }

  const methods = ['Bank Transfer', 'Cheque', 'Cash', 'M-Pesa (Manual)']
  if (!methods.includes(input.method)) return { ok: false, error: 'Select a valid payment method.' }

  const reference = input.reference.trim().slice(0, 40).toUpperCase() || null
  const renewal = recordPayment(facility.id, { method: input.method, reference, confirmedBy: admin.id, confirmedByName: `${admin.fullName} (Platform)` })
  logActivity(facility.id, admin, 'Recorded a subscription payment', 'subscription', facility.id, `${input.method}${reference ? ` · ${reference}` : ''}`)
  revalidatePlatform(facility.id)
  return { ok: true, nextDueDate: renewal.cycleEnd }
}
