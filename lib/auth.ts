import { cache } from 'react'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import crypto from 'node:crypto'
import { all, get, run } from './db'
import { newId, newToken } from './ids'
import { nowISO } from './dates'
import { PLATFORM_ROLE, roleHome, type Role } from './constants'

export const SESSION_COOKIE = 'nia_session'
const SESSION_DAYS = 14

export type SessionUser = {
  id: string
  practiceId: string
  practiceName: string
  practiceCode: string
  email: string
  fullName: string
  role: Role
  title: string | null
  branchIds: string[]
  permissions: string[]
}

export function hashPassword(password: string) {
  const salt = crypto.randomBytes(16).toString('hex')
  const hash = crypto.scryptSync(password, salt, 64).toString('hex')
  return `${salt}:${hash}`
}

export function verifyPassword(password: string, stored: string) {
  const [salt, hash] = stored.split(':')
  if (!salt || !hash) return false
  const candidate = crypto.scryptSync(password, salt, 64)
  const expected = Buffer.from(hash, 'hex')
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected)
}

export function loadUserContext(userId: string): SessionUser | null {
  const row = get<{
    id: string; practice_id: string; practice_name: string; practice_code: string; email: string; full_name: string;
    role: string; title: string | null; is_active: number
  }>(
    `SELECT u.id, u.practice_id, p.name AS practice_name, p.code AS practice_code, u.email, u.full_name, u.role, u.title, u.is_active
     FROM users u JOIN practices p ON p.id = u.practice_id WHERE u.id = ?`,
    userId,
  )
  if (!row || !row.is_active) return null
  const branchIds = all<{ branch_id: string }>('SELECT branch_id FROM user_branches WHERE user_id = ?', userId).map((r) => r.branch_id)
  const perms = all<{ permission: string }>('SELECT permission FROM role_permissions WHERE practice_id = ? AND role = ? AND allowed = 1', row.practice_id, row.role).map((r) => r.permission)
  return {
    id: row.id,
    practiceId: row.practice_id,
    practiceName: row.practice_name,
    practiceCode: row.practice_code,
    email: row.email,
    fullName: row.full_name,
    role: row.role as Role,
    title: row.title,
    branchIds,
    permissions: perms,
  }
}

export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  if (!token) return null
  const session = get<{ user_id: string; expires_at: string }>('SELECT user_id, expires_at FROM sessions WHERE id = ?', token)
  if (!session) return null
  if (new Date(session.expires_at).getTime() < Date.now()) {
    run('DELETE FROM sessions WHERE id = ?', token)
    return null
  }
  return loadUserContext(session.user_id)
})

export async function createSession(userId: string) {
  const token = newToken()
  const now = new Date()
  const expires = new Date(now.getTime() + SESSION_DAYS * 86_400_000)
  run('INSERT INTO sessions (id, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)', token, userId, expires.toISOString(), now.toISOString())
  run('UPDATE users SET last_login_at = ? WHERE id = ?', now.toISOString(), userId)
  const store = await cookies()
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  })
}

export async function destroySession() {
  const store = await cookies()
  const token = store.get(SESSION_COOKIE)?.value
  if (token) run('DELETE FROM sessions WHERE id = ?', token)
  store.delete(SESSION_COOKIE)
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser()
  if (!user) redirect('/login')
  return user
}

export function can(user: SessionUser, permission: string) {
  return user.permissions.includes(permission)
}

export async function requirePermission(permission: string): Promise<SessionUser> {
  const user = await requireUser()
  if (!can(user, permission)) redirect('/forbidden')
  return user
}

export async function requireAnyPermission(permissions: string[]): Promise<SessionUser> {
  const user = await requireUser()
  if (!permissions.some((p) => can(user, p))) redirect('/forbidden')
  return user
}

export function isPlatformAdmin(user: SessionUser) {
  return user.role === PLATFORM_ROLE
}

/** Platform console access. Super Admins belong to the NiaCare platform, never to a facility. */
export async function requirePlatformAdmin(): Promise<SessionUser> {
  const user = await requireUser()
  if (!isPlatformAdmin(user)) redirect(roleHome(user.role))
  return user
}

/** Facility billing access, granted to the Facility Owner and Facility Manager. */
export function canManageBilling(user: SessionUser) {
  return !isPlatformAdmin(user) && can(user, 'billing.manage')
}

/** Cookie holding the facility the Facility Owner has selected in the sidebar. */
export const FACILITY_COOKIE = 'nia_facility'
export const ALL_FACILITIES = 'all'

/** Facility ids the user may read. The Facility Owner sees every active facility; everyone else only the facilities assigned to them. */
export function allowedBranchIds(user: SessionUser): string[] {
  const rows = all<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND is_active = 1', user.practiceId)
  if (user.role === 'owner') return rows.map((r) => r.id)
  const active = new Set(rows.map((r) => r.id))
  return user.branchIds.filter((id) => active.has(id))
}

export type ActiveScope = {
  /** Facility ids every query should read. */
  branchIds: string[]
  /** Set when exactly one facility is in scope. */
  branchId: string | null
  /** Every facility the user is allowed to read. */
  allowed: string[]
  /** True when more than one facility is in scope. */
  all: boolean
}

/**
 * The single facility scope used by every page. The Facility Owner picks a facility once in the
 * sidebar and the whole system follows that selection. Other users always work within the
 * facilities assigned to them.
 */
export async function getScope(user: SessionUser): Promise<ActiveScope> {
  const allowed = allowedBranchIds(user)
  if (user.role === 'owner') {
    const store = await cookies()
    const selected = store.get(FACILITY_COOKIE)?.value
    if (selected && selected !== ALL_FACILITIES && allowed.includes(selected)) {
      return { branchIds: [selected], branchId: selected, allowed, all: false }
    }
    return { branchIds: allowed, branchId: allowed.length === 1 ? allowed[0] : null, allowed, all: allowed.length > 1 }
  }
  return { branchIds: allowed, branchId: allowed.length === 1 ? allowed[0] : null, allowed, all: allowed.length > 1 }
}

export function assertBranchAccess(user: SessionUser, branchId: string) {
  const allowed = allowedBranchIds(user)
  if (!allowed.includes(branchId)) throw new Error('You do not have access to this branch.')
}

export function branchOptions(user: SessionUser) {
  const allowed = new Set(allowedBranchIds(user))
  return all<{ id: string; name: string }>('SELECT id, name FROM branches WHERE practice_id = ? AND is_active = 1 ORDER BY created_at, name', user.practiceId).filter((b) => allowed.has(b.id))
}

export function greeting() {
  const hour = new Date().getUTCHours()
  if (hour < 12) return 'Good morning'
  if (hour < 17) return 'Good afternoon'
  return 'Good evening'
}

export function logActivity(practiceId: string, actor: { id: string; fullName: string } | null, action: string, entity?: string, entityId?: string, detail?: string) {
  run(
    'INSERT INTO activity_logs (id, practice_id, user_id, actor_name, action, entity, entity_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    newId('log'), practiceId, actor?.id ?? null, actor?.fullName ?? 'System', action, entity ?? null, entityId ?? null, detail ?? null, nowISO(),
  )
}
