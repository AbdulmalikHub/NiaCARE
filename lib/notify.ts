import { newId } from './ids'
import { nowISO } from './dates'
import { all, run } from './db'

export type NotificationInput = {
  practiceId: string
  branchId?: string | null
  userId: string
  role?: string | null
  level: 'INFORMATION' | 'ATTENTION' | 'WARNING' | 'CRITICAL'
  module: string
  title: string
  message: string
  triggerKey: string
  sourceRef: string
  dueDate?: string | null
}

export function pushNotification(input: NotificationInput) {
  run(
    `INSERT OR IGNORE INTO notifications (id, practice_id, branch_id, user_id, recipient_role, level, module, title, message, trigger_key, source_ref, due_date, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('ntf'), input.practiceId, input.branchId ?? null, input.userId, input.role ?? null, input.level, input.module, input.title, input.message,
    input.triggerKey, input.sourceRef, input.dueDate ?? null, nowISO(),
  )
}

export function branchRoleUsers(practiceId: string, role: string, branchId?: string | null) {
  if (branchId) {
    return all<{ id: string; role: string }>(
      `SELECT u.id, u.role FROM users u WHERE u.practice_id = ? AND u.role = ? AND u.is_active = 1
       AND (NOT EXISTS (SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id) OR EXISTS (SELECT 1 FROM user_branches ub WHERE ub.user_id = u.id AND ub.branch_id = ?))`,
      practiceId, role, branchId,
    )
  }
  return all<{ id: string; role: string }>('SELECT id, role FROM users WHERE practice_id = ? AND role = ? AND is_active = 1', practiceId, role)
}

export function notifyRole(practiceId: string, role: string, branchId: string | null | undefined, data: Omit<NotificationInput, 'practiceId' | 'userId' | 'role'>) {
  for (const u of branchRoleUsers(practiceId, role, branchId)) pushNotification({ ...data, practiceId, userId: u.id, role, branchId: branchId ?? null })
}

export function resolveBySource(practiceId: string, triggerKeys: string[], sourceRef: string) {
  for (const key of triggerKeys) {
    run(`UPDATE notifications SET status = 'resolved', resolved_at = ? WHERE practice_id = ? AND trigger_key = ? AND source_ref = ? AND status <> 'resolved'`, nowISO(), practiceId, key, sourceRef)
  }
}
