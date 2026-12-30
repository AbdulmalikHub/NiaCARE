'use server'

import { redirect } from 'next/navigation'
import { allowedBranchIds, can, logActivity, requireUser, type SessionUser } from '@/lib/auth'
import { get, run } from '@/lib/db'
import { newId } from '@/lib/ids'
import { addDays, nowISO, todayStr } from '@/lib/dates'
import { ACTION_PRIORITIES, ACTION_SOURCES, MODULES, moduleLabel } from '@/lib/constants'
import { fail, isDate, safeReturn, succeed, text } from '@/lib/actions-util'
import { AUDIT_MODULES, completeAudit, sampleRecords, syncFindingFromCheck, type AuditModule } from '@/lib/audits'
import { runEngine } from '@/lib/engine'
import { pushNotification } from '@/lib/notify'

async function guardAny(permissions: string[], formData: FormData): Promise<SessionUser> {
  const user = await requireUser()
  if (!permissions.some((p) => can(user, p))) fail(formData, 'Your role does not include permission for this action.')
  return user
}

async function guard(permission: string, formData: FormData): Promise<SessionUser> {
  return guardAny([permission], formData)
}

/* -------------------------------------------------------- MANAGEMENT ACTIONS */

export async function createAction(formData: FormData) {
  const user = await guard('actions.manage', formData)
  const fallback = '/actions/new'
  const title = text(formData, 'title')
  if (title.length < 5) fail(formData, 'Enter a clear action title (at least 5 characters).', fallback)
  const source = text(formData, 'source')
  if (!ACTION_SOURCES.includes(source as (typeof ACTION_SOURCES)[number])) fail(formData, 'Select a valid action source.', fallback)
  const priority = text(formData, 'priority')
  if (!ACTION_PRIORITIES.includes(priority as (typeof ACTION_PRIORITIES)[number])) fail(formData, 'Select a priority.', fallback)
  const moduleKey = text(formData, 'module')
  const module = MODULES.some((m) => m.key === moduleKey) ? moduleKey : null
  const branchId = text(formData, 'branch_id') || null
  if (branchId && !allowedBranchIds(user).includes(branchId)) fail(formData, 'Select a branch you have access to.', fallback)
  let responsibleId = text(formData, 'responsible_id') || null
  if (responsibleId) {
    const valid = get<{ id: string }>('SELECT id FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', responsibleId, user.practiceId)
    if (!valid) fail(formData, 'Select a valid responsible person.', fallback)
  } else {
    responsibleId = null
  }
  const dueDate = text(formData, 'due_date') || null
  if (dueDate && !isDate(dueDate)) fail(formData, 'Enter a valid due date.', fallback)
  const now = nowISO()
  const id = newId('act')
  run(
    `INSERT INTO management_actions (id, practice_id, branch_id, kind, title, description, source, source_ref, module, responsible_id, priority, created_date, due_date, status, expected_improvement, created_by, updated_at)
     VALUES (?, ?, ?, 'action', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id, user.practiceId, branchId, title, text(formData, 'description') || null, source, text(formData, 'source_ref') || null, module, responsibleId, priority, now,
    dueDate, responsibleId ? 'Assigned' : 'Open', text(formData, 'expected_improvement') || null, user.id, now,
  )
  if (responsibleId) {
    pushNotification({
      practiceId: user.practiceId, branchId, userId: responsibleId, level: 'ATTENTION', module: 'actions', triggerKey: 'action_assigned', sourceRef: `${id}:${now}`,
      title: `Management action assigned — ${title}`, message: dueDate ? `Due ${dueDate}. ${text(formData, 'expected_improvement') || ''}`.trim() : 'No due date set.', dueDate,
    })
  }
  logActivity(user.practiceId, user, 'Created management action', 'management_action', id, title)
  redirect(`/actions/${id}?done=${encodeURIComponent('Management action created.')}`)
}

export async function updateAction(formData: FormData) {
  const user = await requireUser()
  const actionId = text(formData, 'action_id')
  const action = get<{ id: string; kind: string; title: string; status: string; responsible_id: string | null; branch_id: string | null; due_date: string | null }>(
    'SELECT id, kind, title, status, responsible_id, branch_id, due_date FROM management_actions WHERE id = ? AND practice_id = ?', actionId, user.practiceId,
  )
  if (!action) fail(formData, 'Management action not found.')
  const op = text(formData, 'op')
  const now = nowISO()
  let message = ''

  if (op === 'assign') {
    if (!can(user, 'actions.manage')) fail(formData, 'Only the Practice Manager or Owner can assign actions.')
    const responsibleId = text(formData, 'responsible_id')
    const responsible = get<{ id: string; full_name: string }>('SELECT id, full_name FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', responsibleId, user.practiceId)
    if (!responsible) fail(formData, 'Select a valid responsible person.')
    const dueDate = text(formData, 'due_date') || action.due_date
    if (dueDate && !isDate(dueDate)) fail(formData, 'Enter a valid due date.')
    run(`UPDATE management_actions SET responsible_id = ?, due_date = ?, status = CASE WHEN status IN ('Open','Overdue') THEN 'Assigned' ELSE status END, updated_at = ? WHERE id = ?`, responsible.id, dueDate, now, action.id)
    pushNotification({
      practiceId: user.practiceId, branchId: action.branch_id, userId: responsible.id, level: 'ATTENTION', module: 'actions', triggerKey: 'action_assigned', sourceRef: `${action.id}:${now}`,
      title: `Management action assigned — ${action.title}`, message: `Assigned by ${user.fullName}.${dueDate ? ` Due ${dueDate}.` : ''}`, dueDate,
    })
    message = `Assigned to ${responsible.full_name}.`
  } else if (op === 'start') {
    if (!can(user, 'actions.manage') && user.id !== action.responsible_id) fail(formData, 'Only the responsible person or manager can start this action.')
    if (['Completed', 'Closed', 'Pending verification'].includes(action.status)) fail(formData, 'Reopen the action before restarting work.')
    run(`UPDATE management_actions SET status = 'In progress', updated_at = ? WHERE id = ?`, now, action.id)
    message = 'Action moved to In progress.'
  } else if (op === 'complete') {
    if (!can(user, 'actions.manage') && user.id !== action.responsible_id) fail(formData, 'Only the responsible person or a manager can complete this action.')
    const notes = text(formData, 'completion_notes')
    if (notes.length < 10) fail(formData, 'Describe what was done (at least 10 characters) before marking complete.')
    run(`UPDATE management_actions SET status = 'Pending verification', completion_notes = ?, completed_at = COALESCE(completed_at, ?), updated_at = ? WHERE id = ?`, notes, now, now, action.id)
    message = 'Marked complete — waiting for manager verification.'
  } else if (op === 'verify') {
    if (!can(user, 'actions.manage')) fail(formData, 'Only the Practice Manager or Owner can verify actions.')
    if (action.status !== 'Pending verification') fail(formData, 'Only actions pending verification can be verified.')
    run(`UPDATE management_actions SET status = 'Completed', verification_status = 'Verified', verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?`, user.id, now, now, action.id)
    message = 'Action verified as completed.'
  } else if (op === 'close') {
    if (!can(user, 'actions.approve')) fail(formData, 'Only the Facility Owner can close management actions.')
    if (action.status !== 'Completed') fail(formData, 'Verify the completed action before closing it.')
    run(`UPDATE management_actions SET status = 'Closed', closed_at = ?, updated_at = ? WHERE id = ?`, now, now, action.id)
    message = 'Action closed.'
  } else if (op === 'reopen') {
    if (!can(user, 'actions.manage')) fail(formData, 'Only the Practice Manager or Owner can reopen actions.')
    run(`UPDATE management_actions SET status = 'In progress', verification_status = NULL, verified_by = NULL, verified_at = NULL, completed_at = NULL, closed_at = NULL, updated_at = ? WHERE id = ?`, now, action.id)
    message = 'Action reopened and moved to In progress.'
  } else {
    fail(formData, 'Unknown action operation.')
  }
  logActivity(user.practiceId, user, `Management action: ${op}`, 'management_action', action.id, action.title)
  runEngine(user.practiceId, new Date(), { force: true })
  succeed(formData, message, `/actions/${action.id}`)
}

/* --------------------------------------------------------- QUARTERLY AUDITS */

export async function sampleAuditModule(formData: FormData) {
  const user = await guard('audit.conduct', formData)
  const auditId = text(formData, 'audit_id')
  const module = text(formData, 'module') as AuditModule
  const audit = get<{ id: string; status: string }>('SELECT id, status FROM audits WHERE id = ? AND practice_id = ?', auditId, user.practiceId)
  if (!audit) fail(formData, 'Audit not found.')
  if (audit.status === 'Completed') fail(formData, 'This audit is completed and can no longer be changed.')
  if (!AUDIT_MODULES.includes(module)) fail(formData, 'Select a valid audit module.')
  const added = sampleRecords(audit.id, module, 5)
  if (added === 0) fail(formData, 'No further records are available to sample in this module for the audit period.')
  if (audit.status === 'Scheduled') run(`UPDATE audits SET status = 'In progress' WHERE id = ?`, audit.id)
  logActivity(user.practiceId, user, `Sampled ${added} records for ${moduleLabel(module)}`, 'audit', audit.id)
  succeed(formData, `${added} record${added === 1 ? '' : 's'} sampled. Assess each criterion as followed, not followed or not applicable.`)
}

export async function saveAuditCheck(formData: FormData) {
  const user = await guard('audit.conduct', formData)
  const checkId = text(formData, 'check_id')
  const check = get<{ id: string; sample_id: string; result: string | null; audit_id: string; audit_status: string }>(
    `SELECT c.id, c.sample_id, c.result, s.audit_id, a.status AS audit_status FROM audit_sample_checks c JOIN audit_samples s ON s.id = c.sample_id JOIN audits a ON a.id = s.audit_id
     WHERE c.id = ? AND a.practice_id = ?`, checkId, user.practiceId,
  )
  if (!check) fail(formData, 'Audit check not found.')
  if (check.audit_status === 'Completed') fail(formData, 'This audit is completed and can no longer be changed.')
  const result = text(formData, 'result')
  if (!['followed', 'not_followed', 'na'].includes(result)) fail(formData, 'Select a valid assessment.')
  const finding = text(formData, 'finding')
  const risk = ['Low', 'Medium', 'High'].includes(text(formData, 'risk_level')) ? text(formData, 'risk_level') : 'Medium'
  const now = nowISO()
  run(`UPDATE audit_sample_checks SET result = ?, finding = ?, risk_level = ?, assessed_by = ?, assessed_at = ? WHERE id = ?`,
    result, result === 'not_followed' ? finding || null : null, result === 'not_followed' ? risk : null, user.id, now, check.id)
  syncFindingFromCheck(check.id)
  if (check.audit_status === 'Scheduled') run(`UPDATE audits SET status = 'In progress' WHERE id = ?`, check.audit_id)
  succeed(formData, result === 'not_followed' ? 'Finding recorded against the sampled record.' : 'Assessment saved.')
}

export async function createActionFromFinding(formData: FormData) {
  const user = await guardAny(['actions.manage', 'audit.conduct'], formData)
  const findingId = text(formData, 'finding_id')
  const finding = get<{ id: string; audit_id: string; module: string; description: string; risk_level: string; audit_status: string }>(
    `SELECT f.id, f.audit_id, f.module, f.description, f.risk_level, a.status AS audit_status FROM audit_findings f JOIN audits a ON a.id = f.audit_id
     WHERE f.id = ? AND a.practice_id = ?`, findingId, user.practiceId,
  )
  if (!finding) fail(formData, 'Audit finding not found.')
  if (finding.audit_status !== 'Completed') fail(formData, 'Complete the audit before generating corrective actions.')
  const sourceRef = `${finding.audit_id}:${finding.id}`
  const existing = get<{ id: string }>(`SELECT id FROM management_actions WHERE practice_id = ? AND source = 'Quarterly audit' AND source_ref = ?`, user.practiceId, sourceRef)
  if (existing) fail(formData, 'A corrective action already exists for this finding.')
  const responsibleId = text(formData, 'responsible_id') || null
  if (responsibleId) {
    const valid = get<{ id: string }>('SELECT id FROM users WHERE id = ? AND practice_id = ? AND is_active = 1', responsibleId, user.practiceId)
    if (!valid) fail(formData, 'Select a valid responsible person.')
  }
  const dueDate = text(formData, 'due_date')
  if (dueDate && !isDate(dueDate)) fail(formData, 'Enter a valid due date.')
  const priority = ['Low', 'Medium', 'High', 'Critical'].includes(text(formData, 'priority')) ? text(formData, 'priority') : finding.risk_level === 'High' ? 'High' : 'Medium'
  const now = nowISO()
  run(
    `INSERT INTO management_actions (id, practice_id, branch_id, kind, title, description, source, source_ref, module, responsible_id, priority, created_date, due_date, status, expected_improvement, created_by, updated_at)
     VALUES (?, ?, NULL, 'corrective', ?, ?, 'Quarterly audit', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('act'), user.practiceId, `Corrective action: ${finding.description.slice(0, 90)}`, `Generated from a quarterly audit finding (${moduleLabel(finding.module)}): ${finding.description}`, sourceRef, finding.module,
    responsibleId, priority, now, dueDate || addDays(todayStr(), 14), responsibleId ? 'Assigned' : 'Open', 'Finding no longer present at the next quarterly audit sample', user.id, now,
  )
  logActivity(user.practiceId, user, 'Created corrective action from audit finding', 'audit', finding.audit_id, finding.description)
  succeed(formData, 'Corrective action created and linked to the finding.')
}

export async function completeAuditAction(formData: FormData) {
  const user = await guard('audit.conduct', formData)
  const auditId = text(formData, 'audit_id')
  const audit = get<{ id: string; status: string; period_label: string; ipc_audit_id: string | null }>('SELECT id, status, period_label, ipc_audit_id FROM audits WHERE id = ? AND practice_id = ?', auditId, user.practiceId)
  if (!audit) fail(formData, 'Audit not found.')
  if (audit.status === 'Completed') fail(formData, 'This audit is already completed.')
  for (const module of AUDIT_MODULES) {
    const samples = get<{ c: number }>('SELECT COUNT(*) AS c FROM audit_samples WHERE audit_id = ? AND module = ?', audit.id, module)?.c ?? 0
    if (samples === 0) fail(formData, `Sample and assess records for ${moduleLabel(module)} before completing the audit.`)
    const unassessed = get<{ c: number }>(
      `SELECT COUNT(*) AS c FROM audit_sample_checks c JOIN audit_samples s ON s.id = c.sample_id WHERE s.audit_id = ? AND s.module = ? AND (c.result IS NULL OR c.result = '')`, audit.id, module,
    )?.c ?? 0
    if (unassessed > 0) fail(formData, `${unassessed} criteria in ${moduleLabel(module)} still need an assessment before the audit can be completed.`)
  }
  if (audit.ipc_audit_id) {
    const ipc = get<{ id: string; status: string }>('SELECT id, status FROM ipc_audits WHERE id = ?', audit.ipc_audit_id)
    if (ipc && ipc.status !== 'Completed') fail(formData, 'Complete the IPC audit checklist (Card 5 within this audit) before completing the practice audit.')
  }
  completeAudit(audit.id)
  logActivity(user.practiceId, user, `Completed quarterly audit ${audit.period_label}`, 'audit', audit.id)
  runEngine(user.practiceId, new Date(), { force: true })
  redirect(`/audits/${audit.id}?done=${encodeURIComponent('Quarterly audit completed. Summary and findings are finalised.')}`)
}

/* ----------------------------------------------------------- NOTIFICATIONS */

export async function markNotificationRead(formData: FormData) {
  const user = await requireUser()
  const id = text(formData, 'notification_id')
  run('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE id = ? AND user_id = ?', nowISO(), id, user.id)
  redirect(safeReturn(formData, '/notifications'))
}

export async function markAllNotificationsRead(formData: FormData) {
  const user = await requireUser()
  run('UPDATE notifications SET read_at = COALESCE(read_at, ?) WHERE user_id = ? AND read_at IS NULL', nowISO(), user.id)
  redirect(safeReturn(formData, '/notifications'))
}

export async function resolveNotificationAction(formData: FormData) {
  const user = await requireUser()
  const id = text(formData, 'notification_id')
  run(`UPDATE notifications SET read_at = COALESCE(read_at, ?), status = 'acknowledged' WHERE id = ? AND user_id = ?`, nowISO(), id, user.id)
  redirect(safeReturn(formData, '/notifications'))
}

export async function refreshEngineAction(formData: FormData) {
  const user = await requireUser()
  runEngine(user.practiceId, new Date(), { force: true })
  succeed(formData, 'Workflow checks completed — follow-ups, escalations, reminders and insights are up to date.')
}
