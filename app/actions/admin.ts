'use server'

import { redirect } from 'next/navigation'
import { can, hashPassword, logActivity, requireUser, verifyPassword } from '@/lib/auth'
import { all, get, run, tx } from '@/lib/db'
import { newId, newToken } from '@/lib/ids'
import { nowISO } from '@/lib/dates'
import { PERMISSIONS, ROLES } from '@/lib/constants'
import { fail, ids, isEmail, num, succeed, text } from '@/lib/actions-util'
import { AUDIT_MODULES } from '@/lib/audits'

async function guard(permission: string, formData: FormData) {
  const user = await requireUser()
  if (!can(user, permission)) fail(formData, 'Your role does not include permission for this action.')
  return user
}

function branchIdsValid(practiceId: string, list: string[]) {
  const valid = new Set(all<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND is_active = 1', practiceId).map((b) => b.id))
  return list.filter((id) => valid.has(id))
}

/* ------------------------------------------------------------------- USERS */

export async function inviteUser(formData: FormData) {
  const user = await guard('users.manage', formData)
  const email = text(formData, 'email').toLowerCase()
  const fullName = text(formData, 'full_name')
  const role = text(formData, 'role')
  if (!isEmail(email)) fail(formData, 'Enter a valid work email address.')
  if (fullName.length < 3) fail(formData, 'Enter the team member’s full name.')
  if (!ROLES.some((r) => r.id === role)) fail(formData, 'Select a valid role.')
  const existingUser = get<{ id: string }>('SELECT id FROM users WHERE email = ?', email)
  if (existingUser) fail(formData, 'A user with that email already exists.')
  const existingInvite = get<{ id: string }>(`SELECT id FROM invitations WHERE practice_id = ? AND email = ? AND status = 'pending'`, user.practiceId, email)
  if (existingInvite) fail(formData, 'A pending invitation already exists for that email. Revoke it first to create a new one.')
  const branches = branchIdsValid(user.practiceId, ids(formData, 'branch_ids'))
  if (role !== 'owner' && branches.length === 0) fail(formData, 'Assign at least one branch to the user.')
  const token = newToken()
  run(
    `INSERT INTO invitations (id, practice_id, email, full_name, role, branch_ids, token, status, expires_at, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
    newId('inv'), user.practiceId, email, fullName, role, JSON.stringify(branches), token, new Date(Date.now() + 7 * 86_400_000).toISOString(), user.id, nowISO(),
  )
  logActivity(user.practiceId, user, 'Invited team member', 'invitation', email, `${fullName} · ${role}`)
  redirect(`/users?invite=${token}`)
}

export async function revokeInvitation(formData: FormData) {
  const user = await guard('users.manage', formData)
  const id = text(formData, 'invitation_id')
  const invite = get<{ email: string; status: string }>('SELECT email, status FROM invitations WHERE id = ? AND practice_id = ?', id, user.practiceId)
  if (!invite || invite.status !== 'pending') fail(formData, 'That invitation is no longer pending.')
  run(`UPDATE invitations SET status = 'revoked' WHERE id = ?`, id)
  logActivity(user.practiceId, user, 'Revoked invitation', 'invitation', id, invite.email)
  succeed(formData, 'Invitation revoked.')
}

export async function toggleUserActive(formData: FormData) {
  const user = await guard('users.manage', formData)
  const targetId = text(formData, 'user_id')
  if (targetId === user.id) fail(formData, 'You cannot deactivate your own account.')
  const target = get<{ id: string; full_name: string; is_active: number }>('SELECT id, full_name, is_active FROM users WHERE id = ? AND practice_id = ?', targetId, user.practiceId)
  if (!target) fail(formData, 'User not found.')
  if (target.is_active) {
    const activeOwners = get<{ c: number }>(`SELECT COUNT(*) AS c FROM users WHERE practice_id = ? AND role = 'owner' AND is_active = 1`, user.practiceId)?.c ?? 0
    if (targetId === user.id && activeOwners <= 1) fail(formData, 'At least one active Facility Owner is required.')
    run('UPDATE users SET is_active = 0 WHERE id = ?', targetId)
    run('DELETE FROM sessions WHERE user_id = ?', targetId)
  } else {
    run('UPDATE users SET is_active = 1 WHERE id = ?', targetId)
  }
  logActivity(user.practiceId, user, target.is_active ? 'Deactivated user' : 'Reactivated user', 'user', targetId, target.full_name)
  succeed(formData, `${target.full_name} is now ${target.is_active ? 'deactivated' : 'active'}.`)
}

export async function createResetLink(formData: FormData) {
  const user = await guard('users.manage', formData)
  const targetId = text(formData, 'user_id')
  const target = get<{ id: string; email: string }>('SELECT id, email FROM users WHERE id = ? AND practice_id = ?', targetId, user.practiceId)
  if (!target) fail(formData, 'User not found.')
  const token = newToken()
  run('INSERT INTO password_resets (id, user_id, token, expires_at, created_at) VALUES (?, ?, ?, ?, ?)', newId('rst'), target.id, token, new Date(Date.now() + 60 * 60 * 1000).toISOString(), nowISO())
  logActivity(user.practiceId, user, 'Generated password reset link', 'user', target.id, target.email)
  redirect(`/users?reset=${token}`)
}

export async function updateRolePermissions(formData: FormData) {
  const user = await guard('users.manage', formData)
  const role = text(formData, 'role')
  if (!ROLES.some((r) => r.id === role)) fail(formData, 'Select a valid role.')
  if (role === 'owner') fail(formData, 'Facility Owner permissions are fixed so the practice always retains an administrator.')
  const selected = new Set(ids(formData, 'permissions').filter((p) => PERMISSIONS.some((perm) => perm.key === p)))
  tx(() => {
    run('DELETE FROM role_permissions WHERE practice_id = ? AND role = ?', user.practiceId, role)
    for (const p of selected) run('INSERT INTO role_permissions (practice_id, role, permission, allowed) VALUES (?, ?, ?, 1)', user.practiceId, role, p)
  })
  logActivity(user.practiceId, user, 'Updated role permissions', 'role', role, `${selected.size} permissions`)
  succeed(formData, `Permissions updated for ${ROLES.find((r) => r.id === role)?.label}.`)
}

/* -------------------------------------------------------- PRACTICE & BRANCH */

export async function savePractice(formData: FormData) {
  const user = await guard('practice.manage', formData)
  const name = text(formData, 'name')
  if (name.length < 3) fail(formData, 'Enter the practice name.')
  const email = text(formData, 'email')
  if (email && !isEmail(email)) fail(formData, 'Enter a valid practice email or leave it blank.')
  run('UPDATE practices SET name = ?, email = ?, phone = ?, address = ? WHERE id = ?', name, email || null, text(formData, 'phone') || null, text(formData, 'address') || null, user.practiceId)
  logActivity(user.practiceId, user, 'Updated practice details', 'practice', user.practiceId, name)
  succeed(formData, 'Practice details saved.')
}

export async function saveBranch(formData: FormData) {
  const user = await guard('practice.manage', formData)
  const name = text(formData, 'name')
  const code = text(formData, 'code').toUpperCase().replace(/[^A-Z0-9-]/g, '')
  if (name.length < 2) fail(formData, 'Enter the branch name.')
  if (code.length < 2) fail(formData, 'Enter a branch code of at least 2 characters (letters, numbers and dashes).')
  const branchId = text(formData, 'branch_id')
  const duplicate = get<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND code = ? AND id <> ?', user.practiceId, code, branchId || '')
  if (duplicate) fail(formData, 'That branch code is already in use.')
  if (branchId) {
    const exists = get<{ id: string }>('SELECT id FROM branches WHERE id = ? AND practice_id = ?', branchId, user.practiceId)
    if (!exists) fail(formData, 'Branch not found.')
    const active = formData.get('is_active') ? 1 : 0
    const activeCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM branches WHERE practice_id = ? AND is_active = 1', user.practiceId)?.c ?? 0
    if (!active && activeCount <= 1) fail(formData, 'A practice must keep at least one active branch.')
    run('UPDATE branches SET name = ?, code = ?, address = ?, phone = ?, is_active = ? WHERE id = ?', name, code, text(formData, 'address') || null, text(formData, 'phone') || null, active, branchId)
    logActivity(user.practiceId, user, 'Updated branch', 'branch', branchId, name)
    succeed(formData, `${name} saved.`)
  }
  const id = newId('br')
  run('INSERT INTO branches (id, practice_id, name, code, address, phone, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)', id, user.practiceId, name, code, text(formData, 'address') || null, text(formData, 'phone') || null, nowISO())
  logActivity(user.practiceId, user, 'Created branch', 'branch', id, name)
  succeed(formData, `${name} added.`)
}

/* ---------------------------------------------------------------- SETTINGS */

export async function saveRule(formData: FormData) {
  const user = await guard('settings.manage', formData)
  const id = text(formData, 'rule_id')
  const value = num(formData, 'value')
  if (value == null || value < 0 || value > 3650 || !Number.isInteger(value)) fail(formData, 'Enter a whole number between 0 and 3650.')
  const rule = get<{ label: string }>('SELECT label FROM notification_rules WHERE id = ? AND practice_id = ?', id, user.practiceId)
  if (!rule) fail(formData, 'Rule not found.')
  run('UPDATE notification_rules SET value = ? WHERE id = ?', value, id)
  logActivity(user.practiceId, user, 'Updated notification rule', 'notification_rule', id, `${rule.label} = ${value}`)
  succeed(formData, `${rule.label} set to ${value}.`)
}

export async function saveKpiTarget(formData: FormData) {
  const user = await guard('settings.manage', formData)
  const id = text(formData, 'kpi_id')
  const target = num(formData, 'target')
  if (target == null || target < 0 || target > 100000) fail(formData, 'Enter a target of zero or more.')
  if (text(formData, 'direction') !== 'higher' && text(formData, 'direction') !== 'lower') fail(formData, 'Select a valid direction.')
  const row = get<{ label: string }>('SELECT label FROM kpi_targets WHERE id = ? AND practice_id = ?', id, user.practiceId)
  if (!row) fail(formData, 'KPI target not found.')
  run('UPDATE kpi_targets SET target = ?, direction = ? WHERE id = ?', target, text(formData, 'direction'), id)
  logActivity(user.practiceId, user, 'Updated KPI target', 'kpi_target', id, `${row.label} = ${target}`)
  succeed(formData, `${row.label} target updated to ${target}.`)
}

export async function saveIpcItem(formData: FormData) {
  const user = await guard('settings.manage', formData)
  const itemId = text(formData, 'item_id')
  const domain = text(formData, 'domain')
  const name = text(formData, 'name')
  if (name.length < 3) fail(formData, 'Enter a checklist item name.')
  if (domain.length < 2) fail(formData, 'Enter the IPC domain.')
  if (itemId) {
    const exists = get<{ id: string }>('SELECT id FROM ipc_checklist_items WHERE id = ? AND practice_id = ?', itemId, user.practiceId)
    if (!exists) fail(formData, 'Checklist item not found.')
    run('UPDATE ipc_checklist_items SET domain = ?, name = ?, description = ? WHERE id = ?', domain, name, text(formData, 'description') || null, itemId)
    succeed(formData, `${name} updated. For future audits only — completed audits keep their original assessment.`)
  }
  const max = get<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM ipc_checklist_items WHERE practice_id = ?', user.practiceId)?.m ?? 0
  run('INSERT INTO ipc_checklist_items (id, practice_id, domain, name, description, sort_order, active) VALUES (?, ?, ?, ?, ?, ?, 1)', newId('ipci'), user.practiceId, domain, name, text(formData, 'description') || null, max + 1)
  logActivity(user.practiceId, user, 'Added IPC checklist item', 'ipc_checklist_item', name)
  // add the new item to the current scheduled audit so the team can assess it this quarter
  const openAudits = all<{ id: string }>(`SELECT id FROM ipc_audits WHERE practice_id = ? AND status <> 'Completed'`, user.practiceId)
  for (const audit of openAudits) {
    const item = get<{ id: string }>('SELECT id FROM ipc_checklist_items WHERE practice_id = ? ORDER BY sort_order DESC LIMIT 1', user.practiceId)
    if (item) run('INSERT INTO ipc_audit_items (id, ipc_audit_id, checklist_item_id) VALUES (?, ?, ?)', newId('ipcitem'), audit.id, item.id)
  }
  succeed(formData, `${name} added to the IPC checklist.`)
}

export async function toggleIpcItem(formData: FormData) {
  const user = await guard('settings.manage', formData)
  const item = get<{ id: string; name: string; active: number }>('SELECT id, name, active FROM ipc_checklist_items WHERE id = ? AND practice_id = ?', text(formData, 'item_id'), user.practiceId)
  if (!item) fail(formData, 'Checklist item not found.')
  run('UPDATE ipc_checklist_items SET active = ? WHERE id = ?', item.active ? 0 : 1, item.id)
  succeed(formData, `${item.name} is now ${item.active ? 'inactive (excluded from new audits)' : 'active'}.`)
}

export async function addAuditCriterion(formData: FormData) {
  const user = await guard('settings.manage', formData)
  const module = text(formData, 'module')
  const label = text(formData, 'label')
  if (!AUDIT_MODULES.includes(module as (typeof AUDIT_MODULES)[number])) fail(formData, 'Select a valid audit module.')
  if (label.length < 5) fail(formData, 'Enter the audit criterion (at least 5 characters).')
  const count = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_criteria WHERE practice_id = ? AND module = ?', user.practiceId, module)?.c ?? 0
  const prefix = module === 'treatment' ? 'T' : module === 'appointments' ? 'A' : module === 'recall' ? 'R' : 'E'
  const max = get<{ m: number | null }>('SELECT MAX(sort_order) AS m FROM audit_criteria WHERE practice_id = ?', user.practiceId)?.m ?? 0
  run('INSERT INTO audit_criteria (id, practice_id, module, code, label, sort_order) VALUES (?, ?, ?, ?, ?, ?)', newId('crit'), user.practiceId, module, `${prefix}${count + 1}`, label, max + 1)
  logActivity(user.practiceId, user, 'Added audit criterion', 'audit_criterion', module, label)
  succeed(formData, 'Audit criterion added. It applies to new samples on this and future audits.')
}

export async function deleteAuditCriterion(formData: FormData) {
  const user = await guard('settings.manage', formData)
  const id = text(formData, 'criterion_id')
  const criterion = get<{ label: string }>('SELECT label FROM audit_criteria WHERE id = ? AND practice_id = ?', id, user.practiceId)
  if (!criterion) fail(formData, 'Criterion not found.')
  const used = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_sample_checks WHERE criterion_id = ?', id)?.c ?? 0
  if (used > 0) fail(formData, 'This criterion has been used in audit samples and cannot be deleted. It can remain in place for future audits.')
  run('DELETE FROM audit_criteria WHERE id = ?', id)
  succeed(formData, 'Criterion removed.')
}

/* ----------------------------------------------------------------- PROFILE */

export async function updateProfile(formData: FormData) {
  const user = await requireUser()
  const fullName = text(formData, 'full_name')
  if (fullName.length < 3) fail(formData, 'Enter your full name.', '/profile')
  run('UPDATE users SET full_name = ? WHERE id = ?', fullName, user.id)
  logActivity(user.practiceId, user, 'Updated profile', 'user', user.id)
  succeed(formData, 'Profile updated.', '/profile')
}

export async function changePassword(formData: FormData) {
  const user = await requireUser()
  const current = text(formData, 'current_password')
  const next = text(formData, 'new_password')
  const confirm = text(formData, 'confirm_password')
  if (next.length < 8) fail(formData, 'The new password must be at least 8 characters.', '/profile')
  if (next !== confirm) fail(formData, 'The new passwords do not match.', '/profile')
  const row = get<{ password_hash: string }>('SELECT password_hash FROM users WHERE id = ?', user.id)
  if (!row || !verifyPassword(current, row.password_hash)) fail(formData, 'Your current password is incorrect.', '/profile')
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(next), user.id)
  logActivity(user.practiceId, user, 'Changed password', 'user', user.id)
  succeed(formData, 'Password updated.', '/profile')
}
