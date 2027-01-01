'use server'

import crypto from 'node:crypto'
import { redirect } from 'next/navigation'
import { get, run } from '@/lib/db'
import { newId, newToken } from '@/lib/ids'
import { nowISO } from '@/lib/dates'
import { roleHome } from '@/lib/constants'
import { createSession, destroySession, hashPassword, logActivity, verifyPassword } from '@/lib/auth'
import { ensureApp } from '@/lib/seed'
import { DEFAULT_DEV_ACCESS_CODE } from '@/lib/platform-seed'

export type AuthState = { error?: string; link?: string; message?: string; ok?: boolean }

function clean(value: FormDataEntryValue | null) {
  return typeof value === 'string' ? value.trim() : ''
}

export async function loginAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  ensureApp()
  const email = clean(formData.get('email')).toLowerCase()
  const password = clean(formData.get('password'))
  if (!email || !password) return { error: 'Enter your email and password.' }
  const user = get<{ id: string; password_hash: string; role: string; is_active: number; practice_id: string; full_name: string }>(
    'SELECT id, password_hash, role, is_active, practice_id, full_name FROM users WHERE email = ?', email,
  )
  if (!user || !verifyPassword(password, user.password_hash)) return { error: 'Email or password is incorrect.' }
  if (!user.is_active) return { error: 'This account has been deactivated. Contact your Practice Owner.' }
  await createSession(user.id)
  logActivity(user.practice_id, { id: user.id, fullName: user.full_name }, 'Signed in', 'user', user.id)
  redirect(roleHome(user.role))
}

export async function quickDemoLogin(formData: FormData): Promise<void> {
  ensureApp()
  const email = clean(formData.get('email')).toLowerCase()
  const user = get<{ id: string; role: string; is_active: number; practice_id: string; full_name: string; is_demo: number }>(
    `SELECT u.id, u.role, u.is_active, u.practice_id, u.full_name, p.is_demo FROM users u JOIN practices p ON p.id = u.practice_id WHERE u.email = ?`, email,
  )
  if (!user || !user.is_active || !user.is_demo) return
  await createSession(user.id)
  logActivity(user.practice_id, { id: user.id, fullName: user.full_name }, 'Signed in with demo account', 'user', user.id)
  redirect(roleHome(user.role))
}

export async function signOutAction(): Promise<void> {
  await destroySession()
  redirect('/login')
}

/**
 * Hidden developer console sign-in. The platform account is separate from every
 * facility and is only reachable with the access code, not from the staff picker.
 */
export async function developerLoginAction(_prev: AuthState, formData: FormData): Promise<AuthState> {
  ensureApp()
  const email = clean(formData.get('email')).toLowerCase()
  const code = clean(formData.get('code'))
  if (!email || !code) return { error: 'Enter the developer email and access code.' }

  const expected = process.env.PLATFORM_ACCESS_CODE || DEFAULT_DEV_ACCESS_CODE
  const given = crypto.createHash('sha256').update(code).digest()
  const wanted = crypto.createHash('sha256').update(expected).digest()
  const codeMatches = crypto.timingSafeEqual(given, wanted)

  const user = get<{ id: string; is_active: number; practice_id: string; full_name: string }>(
    `SELECT id, is_active, practice_id, full_name FROM users WHERE email = ? AND role = 'super_admin'`, email,
  )
  if (!codeMatches || !user || !user.is_active) return { error: 'Incorrect developer email or access code.' }

  await createSession(user.id)
  logActivity(user.practice_id, { id: user.id, fullName: user.full_name }, 'Signed in to the developer console', 'user', user.id)
  redirect('/platform')
}

export async function requestPasswordReset(_prev: AuthState, formData: FormData): Promise<AuthState> {
  ensureApp()
  const email = clean(formData.get('email')).toLowerCase()
  if (!email) return { error: 'Enter your email address.' }
  const user = get<{ id: string; practice_id: string; full_name: string }>('SELECT id, practice_id, full_name FROM users WHERE email = ? AND is_active = 1', email)
  if (!user) return { ok: true, message: 'If an account exists for that email, a reset link has been generated.' }
  const token = newToken()
  run('INSERT INTO password_resets (id, user_id, token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', newId('rst'), user.id, token, new Date(Date.now() + 60 * 60 * 1000).toISOString(), nowISO())
  logActivity(user.practice_id, { id: user.id, fullName: user.full_name }, 'Requested a password reset', 'user', user.id)
  return { ok: true, link: `/reset-password?token=${token}`, message: 'Email delivery is not configured in this environment, so use the secure link below to set a new password.' }
}

export async function resetPassword(_prev: AuthState, formData: FormData): Promise<AuthState> {
  ensureApp()
  const token = clean(formData.get('token'))
  const password = clean(formData.get('password'))
  const confirm = clean(formData.get('confirm'))
  if (password.length < 8) return { error: 'Password must be at least 8 characters.' }
  if (password !== confirm) return { error: 'Passwords do not match.' }
  const reset = get<{ id: string; user_id: string; expires_at: string; used_at: string | null }>('SELECT id, user_id, expires_at, used_at FROM password_resets WHERE token = ?', token)
  if (!reset || reset.used_at || new Date(reset.expires_at).getTime() < Date.now()) return { error: 'This reset link is invalid or has expired.' }
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(password), reset.user_id)
  run('UPDATE password_resets SET used_at = ? WHERE id = ?', nowISO(), reset.id)
  run('DELETE FROM sessions WHERE user_id = ?', reset.user_id)
  redirect('/login?reset=1')
}

export async function activateAccount(_prev: AuthState, formData: FormData): Promise<AuthState> {
  ensureApp()
  const token = clean(formData.get('token'))
  const password = clean(formData.get('password'))
  const confirm = clean(formData.get('confirm'))
  if (password.length < 8) return { error: 'Password must be at least 8 characters.' }
  if (password !== confirm) return { error: 'Passwords do not match.' }
  const invite = get<{ id: string; practice_id: string; email: string; full_name: string; role: string; branch_ids: string; status: string; expires_at: string }>(
    'SELECT id, practice_id, email, full_name, role, branch_ids, status, expires_at FROM invitations WHERE token = ?', token,
  )
  if (!invite || invite.status !== 'pending' || new Date(invite.expires_at).getTime() < Date.now()) {
    return { error: 'This account creation link is invalid, expired, or already used.' }
  }
  const existing = get<{ id: string }>('SELECT id FROM users WHERE email = ?', invite.email)
  if (existing) return { error: 'An account already exists for this email address.' }
  const userId = newId('usr')
  run('INSERT INTO users (id, practice_id, email, password_hash, full_name, role, title, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)',
    userId, invite.practice_id, invite.email, hashPassword(password), invite.full_name, invite.role, nowISO())
  const branchIds: string[] = JSON.parse(invite.branch_ids || '[]')
  for (const branchId of branchIds) run('INSERT OR IGNORE INTO user_branches (user_id, branch_id) VALUES (?, ?)', userId, branchId)
  run(`UPDATE invitations SET status = 'accepted', accepted_at = ? WHERE id = ?`, nowISO(), invite.id)
  logActivity(invite.practice_id, { id: userId, fullName: invite.full_name }, 'Activated account from invitation', 'user', userId)
  await createSession(userId)
  redirect(roleHome(invite.role))
}
