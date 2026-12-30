import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { can, requireUser } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { addDays, fmtDate, fmtDateTime, todayStr } from '@/lib/dates'
import { moduleLabel } from '@/lib/constants'
import { updateAction } from '@/app/actions/management'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, DetailRow, PageHeader, SectionTitle, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Management action · NiaCare' }

export default async function ActionDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params
  const sp = await searchParams
  const user = await requireUser()
  const action = get<{
    id: string; branch_id: string | null; kind: string; title: string; description: string | null; source: string; source_ref: string | null; module: string | null;
    responsible_id: string | null; priority: string; created_date: string; due_date: string | null; status: string; expected_improvement: string | null;
    completion_notes: string | null; verification_status: string | null; verified_at: string | null; completed_at: string | null; closed_at: string | null;
    created_by: string | null; responsible_name: string | null; verifier_name: string | null; creator_name: string | null; branch_name: string | null;
  }>(
    `SELECT m.*, r.full_name AS responsible_name, v.full_name AS verifier_name, c.full_name AS creator_name, b.name AS branch_name
     FROM management_actions m LEFT JOIN users r ON r.id = m.responsible_id LEFT JOIN users v ON v.id = m.verified_by LEFT JOIN users c ON c.id = m.created_by LEFT JOIN branches b ON b.id = m.branch_id
     WHERE m.id = ? AND m.practice_id = ?`, id, user.practiceId,
  )
  if (!action) notFound()
  const isResponsible = action.responsible_id === user.id
  const manage = can(user, 'actions.manage')
  const approve = can(user, 'actions.approve')
  const canView = manage || approve || can(user, 'safety.manage') || isResponsible
  if (!canView) notFound()

  const people = all<{ id: string; full_name: string; role: string }>(`SELECT id, full_name, role FROM users WHERE practice_id = ? AND is_active = 1 ORDER BY full_name`, user.practiceId)

  let sourceHref: string | null = null
  if (action.source === 'Safety incident' && action.source_ref) sourceHref = `/incidents/${action.source_ref}`
  else if (action.source === 'Quarterly audit' && action.source_ref) sourceHref = `/audits/${action.source_ref.split(':')[0]}`
  else if (action.source === 'Complaint') sourceHref = '/experience'
  else if (action.source === 'IPC finding' && action.source_ref) {
    const ipc = get<{ ipc_audit_id: string }>('SELECT ipc_audit_id FROM ipc_audit_items WHERE id = ?', action.source_ref)
    if (ipc) sourceHref = `/ipc-audits/${ipc.ipc_audit_id}`
  } else if (action.source === 'Persistent performance issue' || action.source === 'Intelligence insight') sourceHref = action.module ? `/intelligence/${action.module}` : '/owner'

  const currentPath = `/actions/${action.id}`
  const status = action.status
  const open = !['Completed', 'Closed'].includes(status)

  return (
    <div>
      <PageHeader
        eyebrow={`${action.kind === 'corrective' ? 'Corrective action' : 'Management action'} · ${action.source}`}
        title={action.title}
        description={action.description ?? undefined}
        actions={
          <>
            <Badge tone={statusBadgeTone(status)} className="!px-3 !py-1 !text-sm">{status}</Badge>
            <Link href="/actions" className={btn.secondary}>All actions</Link>
          </>
        }
      />
      <Flash sp={sp} />

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionTitle title="Action record" />
          <dl className="mt-3 divide-y divide-border">
            <DetailRow label="Type">{action.kind === 'corrective' ? 'Corrective action' : 'Management action'}</DetailRow>
            <DetailRow label="Source">
              {action.source}{sourceHref ? <> · <Link href={sourceHref} className="font-semibold text-primary hover:underline">Open source record</Link></> : null}
            </DetailRow>
            <DetailRow label="Intelligence card">{action.module ? <Link href={`/intelligence/${action.module}`} className="font-semibold text-primary hover:underline">{moduleLabel(action.module)}</Link> : '—'}</DetailRow>
            <DetailRow label="Branch">{action.branch_name ?? 'Practice-wide (all branches)'}</DetailRow>
            <DetailRow label="Priority"><Badge tone={action.priority === 'Critical' ? 'critical' : action.priority === 'High' ? 'warning' : action.priority === 'Low' ? 'neutral' : 'info'}>{action.priority}</Badge></DetailRow>
            <DetailRow label="Responsible person">{action.responsible_name ?? 'Unassigned'}{isResponsible ? ' (you)' : ''}</DetailRow>
            <DetailRow label="Created">{fmtDateTime(action.created_date)} · {action.creator_name ?? 'System'}</DetailRow>
            <DetailRow label="Due">{fmtDate(action.due_date)}{action.due_date && action.due_date < todayStr() && open ? <span className="ml-2 font-semibold text-danger">Past due</span> : null}</DetailRow>
            <DetailRow label="Expected improvement">{action.expected_improvement ?? '—'}</DetailRow>
            <DetailRow label="Completion evidence">{action.completion_notes ?? '—'}</DetailRow>
            <DetailRow label="Verification">
              {action.verification_status ? `${action.verification_status} by ${action.verifier_name ?? '—'} on ${fmtDate(action.verified_at)}` : 'Not yet verified'}
            </DetailRow>
            <DetailRow label="Completed">{fmtDate(action.completed_at)}</DetailRow>
            <DetailRow label="Closed">{fmtDate(action.closed_at)}</DetailRow>
          </dl>
          {action.module ? (
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href={`/intelligence/${action.module}`} className={btn.secondary}>View card for this action</Link>
              <Link href={`/reports?module=${action.module}`} className={btn.secondary}>Open report</Link>
            </div>
          ) : null}
        </Card>

        <Card className="p-5">
          <SectionTitle title="Progress the action" description="Actions follow: assigned → in progress → pending verification → completed → closed." />
          <div className="mt-4 flex flex-col gap-3">
            {manage && open ? (
              <form action={updateAction} className="flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3">
                <input type="hidden" name="action_id" value={action.id} />
                <input type="hidden" name="op" value="assign" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <label className="label" htmlFor="ac-resp">Assign responsible person</label>
                <select id="ac-resp" name="responsible_id" className="field" defaultValue={action.responsible_id ?? ''} required>
                  <option value="" disabled>Select responsible person</option>
                  {people.map((p) => <option key={p.id} value={p.id}>{p.full_name} · {p.role.replace('_', ' ')}</option>)}
                </select>
                <label className="label" htmlFor="ac-due">Due date</label>
                <input id="ac-due" type="date" name="due_date" defaultValue={action.due_date ?? addDays(todayStr(), 14)} className="field" />
                <SubmitButton variant="secondary" pendingLabel="Assigning…">Assign / reassign</SubmitButton>
              </form>
            ) : null}

            {(manage || isResponsible) && ['Assigned', 'Overdue', 'Open', 'In progress'].includes(status) ? (
              <form action={updateAction}>
                <input type="hidden" name="action_id" value={action.id} />
                <input type="hidden" name="op" value="start" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <SubmitButton variant="secondary" className="w-full" pendingLabel="Saving…">Mark in progress</SubmitButton>
              </form>
            ) : null}

            {(manage || isResponsible) && ['Assigned', 'Overdue', 'Open', 'In progress', 'Pending verification'].includes(status) ? (
              <form action={updateAction} className="flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3">
                <input type="hidden" name="action_id" value={action.id} />
                <input type="hidden" name="op" value="complete" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <label className="label" htmlFor="ac-notes">Completion evidence</label>
                <textarea id="ac-notes" name="completion_notes" rows={3} required className="field" defaultValue={action.completion_notes ?? ''} placeholder="What was done, when, and how completion was checked." />
                <SubmitButton variant="lime" pendingLabel="Saving…">Mark complete for verification</SubmitButton>
              </form>
            ) : null}

            {manage && status === 'Pending verification' ? (
              <form action={updateAction} className="flex flex-col gap-2 rounded-xl border border-success/25 bg-success-bg/40 p-3">
                <input type="hidden" name="action_id" value={action.id} />
                <input type="hidden" name="op" value="verify" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <p className="text-xs text-muted-foreground">Review the completion evidence. Verifying marks the action completed; the Owner closes it.</p>
                <SubmitButton variant="primary" pendingLabel="Verifying…">Verify completion</SubmitButton>
              </form>
            ) : null}

            {approve && status === 'Completed' ? (
              <form action={updateAction} className="flex flex-col gap-2 rounded-xl border border-success/25 bg-success-bg/40 p-3">
                <input type="hidden" name="action_id" value={action.id} />
                <input type="hidden" name="op" value="close" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <p className="text-xs text-muted-foreground">Owner checkpoint: confirm the action was verified and close it.</p>
                <SubmitButton variant="primary" pendingLabel="Closing…">Approve and close action</SubmitButton>
              </form>
            ) : null}

            {manage && ['Pending verification', 'Completed', 'Closed'].includes(status) ? (
              <form action={updateAction}>
                <input type="hidden" name="action_id" value={action.id} />
                <input type="hidden" name="op" value="reopen" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <SubmitButton variant="secondary" className="w-full" pendingLabel="Reopening…">Reopen action</SubmitButton>
              </form>
            ) : null}

            {!manage && !isResponsible ? <p className="text-sm text-muted-foreground">You can view this action. Only the responsible person, Practice Manager or Owner can progress it.</p> : null}
          </div>
        </Card>
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Source: {action.source}{action.source_ref ? ` · reference ${action.source_ref}` : ''} · Created {fmtDate(action.created_date)}</p>
    </div>
  )
}
