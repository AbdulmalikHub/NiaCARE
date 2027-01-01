import Link from 'next/link'
import { all, get } from '@/lib/db'
import { fmtDate, addDays, todayStr } from '@/lib/dates'
import { saveIpcItem } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Badge, btn, statusBadgeTone } from '@/components/ui'

const RESULTS = ['Compliant', 'Partially compliant', 'Non-compliant', 'NA'] as const

export function IpcChecklist({ ipcAuditId, returnTo, canEdit, staffOptions }: { ipcAuditId: string; returnTo: string; canEdit: boolean; staffOptions: { id: string; full_name: string }[] }) {
  const audit = get<{ id: string; status: string; period_label: string }>('SELECT id, status, period_label FROM ipc_audits WHERE id = ?', ipcAuditId)
  if (!audit) return <p className="text-sm text-muted-foreground">IPC audit not found.</p>
  const items = all<{
    id: string; domain: string; name: string; description: string | null; result: string | null; finding: string | null; risk_level: string | null;
    corrective_action_required: number; assigned_to: string | null; due_date: string | null; assessed_at: string | null; assessor_name: string | null;
  }>(
    `SELECT i.id, c.domain, c.name, c.description, i.result, i.finding, i.risk_level, i.corrective_action_required, i.assigned_to, i.due_date, i.assessed_at, u.full_name AS assessor_name
     FROM ipc_audit_items i JOIN ipc_checklist_items c ON c.id = i.checklist_item_id LEFT JOIN users u ON u.id = i.assessed_by
     WHERE i.ipc_audit_id = ? ORDER BY c.sort_order`, ipcAuditId,
  )
  const actions = all<{ id: string; title: string; source_ref: string; status: string; due_date: string | null; responsible_name: string | null }>(
    `SELECT m.id, m.title, m.source_ref, m.status, m.due_date, u.full_name AS responsible_name FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
     WHERE m.source = 'IPC finding' AND m.source_ref IN (SELECT id FROM ipc_audit_items WHERE ipc_audit_id = ?)`, ipcAuditId,
  )
  const actionByItem = new Map(actions.map((a) => [a.source_ref, a]))
  const editable = canEdit && audit.status !== 'Completed'
  const defaultDue = addDays(todayStr(), 14)

  return (
    <ul className="flex flex-col gap-3">
      {items.map((item) => {
        const action = actionByItem.get(item.id)
        const finding = item.result === 'Non-compliant' || item.result === 'Partially compliant'
        return (
          <li key={item.id} className={`rounded-xl border p-4 ${item.result === 'Non-compliant' ? 'border-danger/30 bg-danger-bg/30' : item.result === 'Partially compliant' ? 'border-warning/30 bg-warning-bg/30' : 'border-border bg-card'}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">{item.domain}</p>
                <h3 className="mt-0.5 text-sm font-bold text-foreground">{item.name}</h3>
                {item.description ? <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">{item.description}</p> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {item.result ? <Badge tone={statusBadgeTone(item.result === 'Non-compliant' ? 'Non-compliant' : item.result === 'Partially compliant' ? 'Partially compliant' : item.result)}>{item.result === 'NA' ? 'Not applicable' : item.result}</Badge> : <Badge tone="neutral">Not assessed</Badge>}
                {item.risk_level && finding ? <Badge tone={item.risk_level === 'High' ? 'critical' : 'warning'}>{item.risk_level} risk</Badge> : null}
              </div>
            </div>

            {item.finding ? <p className="mt-2 rounded-lg bg-card px-3 py-2 text-sm text-foreground ring-1 ring-border"><span className="font-semibold">Finding:</span> {item.finding}</p> : null}
            {item.assessed_at ? <p className="mt-1 text-xs text-muted-foreground">Assessed by {item.assessor_name ?? '—'} on {fmtDate(item.assessed_at)}</p> : null}

            {action ? (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-xs ring-1 ring-border">
                <span>
                  Corrective action: <Link href={`/actions/${action.id}`} className="font-semibold text-primary hover:underline">{action.title}</Link> · {action.responsible_name ?? 'Unassigned'} · due {fmtDate(action.due_date)}
                </span>
                <Badge tone={statusBadgeTone(action.status)}>{action.status}</Badge>
              </div>
            ) : finding ? (
              <p className="mt-2 text-xs font-semibold text-danger">No corrective action linked yet.</p>
            ) : null}

            {editable ? (
              <details className="mt-3">
                <summary className={`${btn.secondary} cursor-pointer list-none`}>{item.result ? 'Change assessment' : 'Assess this item'}</summary>
                <form action={saveIpcItem} className="mt-3 grid gap-3 rounded-xl bg-surface/70 p-4 sm:grid-cols-2 lg:grid-cols-4">
                  <input type="hidden" name="item_id" value={item.id} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <div>
                    <label className="label" htmlFor={`res-${item.id}`}>Result</label>
                    <select id={`res-${item.id}`} name="result" className="field" defaultValue={item.result ?? 'Compliant'}>
                      {RESULTS.map((r) => <option key={r} value={r}>{r === 'NA' ? 'Not applicable' : r}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor={`risk-${item.id}`}>Risk level</label>
                    <select id={`risk-${item.id}`} name="risk_level" className="field" defaultValue={item.risk_level ?? 'Medium'}>
                      {['Low', 'Medium', 'High'].map((r) => <option key={r} value={r}>{r}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor={`asg-${item.id}`}>Assign corrective action to</label>
                    <select id={`asg-${item.id}`} name="assigned_to" className="field" defaultValue={item.assigned_to ?? ''}>
                      <option value="">Assessor</option>
                      {staffOptions.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor={`due-${item.id}`}>Due date</label>
                    <input id={`due-${item.id}`} type="date" name="due_date" defaultValue={item.due_date ?? defaultDue} className="field" />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <label className="label" htmlFor={`find-${item.id}`}>Finding (required for non-compliant)</label>
                    <textarea id={`find-${item.id}`} name="finding" rows={2} defaultValue={item.finding ?? ''} className="field" placeholder="What was observed, where, and why it matters." />
                  </div>
                  <div className="sm:col-span-2 lg:col-span-4">
                    <SubmitButton pendingLabel="Saving assessment…">Save assessment</SubmitButton>
                    <p className="mt-1.5 text-xs text-muted-foreground">A non-compliant or partially compliant item automatically raises a corrective action if none exists.</p>
                  </div>
                </form>
              </details>
            ) : null}
          </li>
        )
      })}
    </ul>
  )
}
