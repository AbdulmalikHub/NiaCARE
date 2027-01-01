'use server'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { ALL_FACILITIES, FACILITY_COOKIE, can, logActivity, requireUser } from '@/lib/auth'
import { all, get, run } from '@/lib/db'
import { newId } from '@/lib/ids'
import { nowISO } from '@/lib/dates'
import { fail, ids, isEmail, succeed, text } from '@/lib/actions-util'
import { roleHome } from '@/lib/constants'
import { mainFacility } from '@/lib/facilities'

const ONE_YEAR = 60 * 60 * 24 * 365

/** Only the Facility Owner switches the active facility. Every page then reads that facility's data. */
export async function setActiveFacility(formData: FormData) {
  const user = await requireUser()
  if (user.role !== 'owner') redirect(roleHome(user.role))
  const value = text(formData, 'facility')
  const store = await cookies()
  if (value === ALL_FACILITIES) {
    store.set(FACILITY_COOKIE, ALL_FACILITIES, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: ONE_YEAR })
  } else {
    const facility = get<{ id: string }>('SELECT id FROM branches WHERE id = ? AND practice_id = ? AND is_active = 1', value, user.practiceId)
    if (!facility) redirect(roleHome(user.role))
    store.set(FACILITY_COOKIE, value, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: ONE_YEAR })
  }
  revalidatePath('/', 'layout')
}

async function ownerGuard(formData: FormData) {
  const user = await requireUser()
  if (user.role !== 'owner' || !can(user, 'practice.manage')) fail(formData, 'Only the Facility Owner can manage the facilities under this account.', '/owner/facilities')
  return user
}

/** Adds a facility under the owner's main facility. Each facility keeps its own records. */
export async function createFacility(formData: FormData) {
  const user = await ownerGuard(formData)
  const name = text(formData, 'name')
  const code = text(formData, 'code').toUpperCase().replace(/[^A-Z0-9-]/g, '')
  const email = text(formData, 'email').toLowerCase()
  if (name.length < 2) fail(formData, 'Enter the facility name.', '/owner/facilities')
  if (code.length < 2) fail(formData, 'Enter a facility code of at least 2 characters (letters, numbers and dashes).', '/owner/facilities')
  if (email && !isEmail(email)) fail(formData, 'Enter a valid facility email or leave it blank.', '/owner/facilities')
  if (get<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND code = ?', user.practiceId, code)) {
    fail(formData, 'That facility code is already in use.', '/owner/facilities')
  }
  const id = newId('br')
  run(
    'INSERT INTO branches (id, practice_id, name, code, address, phone, county, email, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)',
    id, user.practiceId, name, code, text(formData, 'address') || null, text(formData, 'phone') || null,
    text(formData, 'county') || null, email || null, nowISO(),
  )
  logActivity(user.practiceId, user, 'Added a facility', 'branch', id, name)
  succeed(formData, `${name} is now part of your account. Assign staff to it from Team & Roles.`, '/owner/facilities')
}

/** Renames, updates or (de)activates a facility. Only the owner can do this. */
export async function updateFacility(formData: FormData) {
  const user = await ownerGuard(formData)
  const facilityId = text(formData, 'facility_id')
  const facility = get<{ id: string; name: string; created_at: string }>('SELECT id, name, created_at FROM branches WHERE id = ? AND practice_id = ?', facilityId, user.practiceId)
  if (!facility) fail(formData, 'Facility not found.', '/owner/facilities')
  const name = text(formData, 'name')
  const code = text(formData, 'code').toUpperCase().replace(/[^A-Z0-9-]/g, '')
  const email = text(formData, 'email').toLowerCase()
  if (name.length < 2) fail(formData, 'Enter the facility name.', '/owner/facilities')
  if (code.length < 2) fail(formData, 'Enter a facility code of at least 2 characters.', '/owner/facilities')
  if (email && !isEmail(email)) fail(formData, 'Enter a valid facility email or leave it blank.', '/owner/facilities')
  if (get<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND code = ? AND id <> ?', user.practiceId, code, facilityId)) {
    fail(formData, 'That facility code is already in use.', '/owner/facilities')
  }
  const active = formData.get('is_active') ? 1 : 0
  const main = mainFacility(user.practiceId)
  if (!active && main?.id === facilityId) fail(formData, 'The main facility cannot be deactivated.', '/owner/facilities')
  if (!active) {
    const activeCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM branches WHERE practice_id = ? AND is_active = 1', user.practiceId)?.c ?? 0
    if (activeCount <= 1) fail(formData, 'Keep at least one active facility.', '/owner/facilities')
  }
  run(
    'UPDATE branches SET name = ?, code = ?, address = ?, phone = ?, county = ?, email = ?, is_active = ? WHERE id = ?',
    name, code, text(formData, 'address') || null, text(formData, 'phone') || null, text(formData, 'county') || null, email || null, active, facilityId,
  )
  if (!active) run('DELETE FROM user_branches WHERE branch_id = ?', facilityId)
  logActivity(user.practiceId, user, active ? 'Updated facility' : 'Deactivated facility', 'branch', facilityId, name)
  succeed(formData, `${name} saved.`, '/owner/facilities')
}

/** Owner assigns which facilities a staff member works in. Other users only ever see their assignments. */
export async function updateUserFacilities(formData: FormData) {
  const user = await requireUser()
  const returnTo = `/users?focus=${text(formData, 'user_id')}`
  if (user.role !== 'owner' || !can(user, 'users.manage')) fail(formData, 'Only the Facility Owner can assign facilities to staff.', returnTo)
  const targetId = text(formData, 'user_id')
  const target = get<{ id: string; role: string; full_name: string }>('SELECT id, role, full_name FROM users WHERE id = ? AND practice_id = ?', targetId, user.practiceId)
  if (!target) fail(formData, 'Staff member not found.', returnTo)
  if (target.role === 'owner') fail(formData, 'The Facility Owner already has access to every facility.', returnTo)
  const valid = new Set(all<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND is_active = 1', user.practiceId).map((b) => b.id))
  const selected = ids(formData, 'branch_ids').filter((id) => valid.has(id))
  if (selected.length === 0) fail(formData, 'Assign at least one facility to this staff member.', returnTo)
  run('DELETE FROM user_branches WHERE user_id = ?', targetId)
  for (const facilityId of selected) run('INSERT OR IGNORE INTO user_branches (user_id, branch_id) VALUES (?, ?)', targetId, facilityId)
  logActivity(user.practiceId, user, 'Updated facility access', 'user', targetId, target.full_name)
  succeed(formData, `${target.full_name} now works in ${selected.length} facilit${selected.length === 1 ? 'y' : 'ies'}.`, returnTo)
}
