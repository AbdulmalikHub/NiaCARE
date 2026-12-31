import Link from 'next/link'
import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import { allowedBranchIds, can, requireAnyPermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { fmtDate, fmtDateTime } from '@/lib/dates'
import { INVESTIGATION_STATUSES } from '@/lib/constants'
import { updateIncident } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, DetailRow, PageHeader, SectionTitle, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Incident · NiaCare' }

export default async function IncidentDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params
  const sp = await searchParams
  const user = await requireAnyPermission(['safety.manage', 'safety.view_all'])
  const incident = get<{
    id: string; branch_id: string; reference: string; occurred_at: string; category: string; severity: string; description: string; immediate_response: string | null;
    investigation_status: string; corrective_action_required: number; closure_date: string | null; status: string; created_at: string; reported_by: string | null;
    assigned_investigator: string | null; branch_name: string; reporter_name: string | null; investigator_name: string | null;
  }>(
    `SELECT i.*, b.name AS branch_name, r.full_name AS reporter_name, u.full_name AS investigator_name
     FROM safety_incidents i JOIN branches b ON b.id = i.branch_id LEFT JOIN users r ON r.id = i.reported_by LEFT JOIN users u ON u.id = i.assigned_investigator
     WHERE i.id = ? AND i.practice_id = ?`, id, user.practiceId,
  )
  if (!incident) notFound()
  const canManage = can(user, 'safety.manage') && allowedBranchIds(user).includes(incident.branch_id)
  const closed = incident.status === 'Closed'
  const events = all<{ id: string; kind: string; note: string | null; created_at: string; actor: string | null }>(
    `SELECT e.id, e.kind, e.note, e.created_at, u.full_name AS actor FROM incident_events e LEFT JOIN users u ON u.id = e.created_by WHERE e.incident_id = ? ORDER BY e.created_at DESC`, incident.id,
  )
  const investigators = all<{ id: string; full_name: string; role: string }>(
    `SELECT id, full_name, role FROM users WHERE practice_id = ? AND role IN ('ipc','manager','owner','dentist') AND is_active = 1 ORDER BY CASE role WHEN 'ipc' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END, full_name`, user.practiceId,
  )
  const actions = all<{ id: string; title: string; status: string; due_date: string | null; responsible_name: string | null }>(
    `SELECT m.id, m.title, m.status, m.due_date, u.full_name AS responsible_name FROM management_actions m LEFT JOIN users u ON u.id = m.responsible_id
     WHERE m.practice_id = ? AND m.source = 'Safety incident' AND m.source_ref = ? ORDER BY m.created_date DESC`, user.practiceId, incident.id,
  )
  const currentPath = `/incidents/${incident.id}`
  const actionHref = `/actions/new?source=${encodeURIComponent('Safety incident')}&module=safety&source_ref=${incident.id}&prefill_title=${encodeURIComponent(`Corrective action — incident ${incident.reference}`)}&prefill_description=${encodeURIComponent(`Corrective action from incident ${incident.reference} (${incident.category}, ${incident.severity} severity).`)}&priority=${incident.severity === 'Serious' || incident.severity === 'High' ? 'High' : 'Medium'}`

  return (
    <div>
      <PageHeader
        eyebrow={`Safety incident · ${incident.reference}`}
        title={`${incident.category} · ${incident.severity} severity`}
        description={`Occurred ${fmtDateTime(incident.occurred_at)} at ${incident.branch_name}. Reported by ${incident.reporter_name ?? '—'} on ${fmtDate(incident.created_at)}.`}
        actions={
          <>
            <Badge tone={statusBadgeTone(incident.status)} className="!px-3 !py-1 !text-sm">{incident.status}</Badge>
            <Link href="/incidents" className={btn.secondary}>All incidents</Link>
          </>
        }
      />
      <Flash sp={sp} />
      {incident.severity === 'Serious' && !closed ? (
        <div className="mb-5 rounded-xl border border-danger/25 bg-danger-bg px-4 py-3 text-sm font-medium text-danger">
          This is a serious patient safety incident. It carries the highest weight in practice health until the investigation is completed, documented and the incident is closed.
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionTitle title="Incident record" />
          <dl className="mt-3 divide-y divide-border">
            <DetailRow label="Reference"><span className="font-mono font-semibold">{incident.reference}</span></DetailRow>
            <DetailRow label="Occurred">{fmtDateTime(incident.occurred_at)}</DetailRow>
            <DetailRow label="Category / severity">{incident.category} · {incident.severity}</DetailRow>
            <DetailRow label="Description">{incident.description}</DetailRow>
            <DetailRow label="Immediate response">{incident.immediate_response ?? '—'}</DetailRow>
            <DetailRow label="Investigator">{incident.investigator_name ?? 'Not assigned'}</DetailRow>
            <DetailRow label="Investigation">{incident.investigation_status}</DetailRow>
            <DetailRow label="Corrective action required">{incident.corrective_action_required ? 'Yes' : 'No'}</DetailRow>
            <DetailRow label="Closed">{incident.closure_date ? fmtDate(incident.closure_date) : '—'}</DetailRow>
          </dl>
        </Card>

        {canManage && !closed ? (
          <Card className="p-5">
            <SectionTitle title="Investigation actions" description="Assign an investigator, update progress, add notes and close once the investigation is complete." />
            <div className="mt-4 flex flex-col gap-3">
              <form action={updateIncident} className="flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3">
                <input type="hidden" name="incident_id" value={incident.id} />
                <input type="hidden" name="action" value="assign" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <label className="label" htmlFor="inv-assignee">Assign investigator</label>
                <select id="inv-assignee" name="assigned_investigator" className="field" defaultValue={incident.assigned_investigator ?? ''}>
                  <option value="" disabled>Select investigator</option>
                  {investigators.map((u) => <option key={u.id} value={u.id}>{u.full_name}</option>)}
                </select>
                <SubmitButton variant="secondary" pendingLabel="Assigning…">Assign</SubmitButton>
              </form>
              <form action={updateIncident} className="flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3">
                <input type="hidden" name="incident_id" value={incident.id} />
                <input type="hidden" name="action" value="investigation" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <label className="label" htmlFor="inv-status">Investigation status</label>
                <select id="inv-status" name="investigation_status" className="field" defaultValue={incident.investigation_status}>
                  {INVESTIGATION_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                <input name="note" placeholder="Investigigation note (optional)" className="field" aria-label="Investigation note" />
                <SubmitButton variant="secondary" pendingLabel="Saving…">Update investigation</SubmitButton>
              </form>
              <form action={updateIncident} className="flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3">
                <input type="hidden" name="incident_id" value={incident.id} />
                <input type="hidden" name="action" value="comment" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <label className="label" htmlFor="inv-note">Add timeline note</label>
                <textarea id="inv-note" name="note" rows={2} required className="field" placeholder="Interview with clinician, evidence reviewed, etc." />
                <SubmitButton variant="secondary" pendingLabel="Adding…">Add note</SubmitButton>
              </form>
              <form action={updateIncident} className="flex flex-col gap-2 rounded-xl border border-danger/25 bg-danger-bg/50 p-3">
                <input type="hidden" name="incident_id" value={incident.id} />
                <input type="hidden" name="action" value="close" />
                <input type="hidden" name="returnTo" value={currentPath} />
                <label className="label" htmlFor="inv-close">Close incident</label>
                <textarea id="inv-close" name="note" rows={2} required className="field" placeholder="Investigation outcome, learning and follow-up required." />
                <SubmitButton variant="primary" pendingLabel="Closing…">Close incident</SubmitButton>
                <p className="text-xs text-muted-foreground">Closing marks the investigation completed and clears the serious-incident alerts.</p>
              </form>
            </div>
          </Card>
        ) : (
          <Card className="p-5">
            <SectionTitle title="Corrective actions" description="Actions linked to this incident." />
            {actions.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No corrective action linked yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border text-sm">
                {actions.map((a) => (
                  <li key={a.id} className="py-2">
                    <Link href={`/actions/${a.id}`} className="font-semibold text-foreground hover:text-primary">{a.title}</Link>
                    <p className="mt-0.5 text-xs text-muted-foreground">{a.responsible_name ?? 'Unassigned'} · due {fmtDate(a.due_date)}</p>
                    <Badge tone={statusBadgeTone(a.status)} className="mt-1">{a.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        )}
      </div>

      <Card className="mt-4 p-5">
        <SectionTitle
          title="Corrective actions for this incident"
          description="Create a corrective action so the improvement is assigned, tracked and verified in the Management Action Centre."
          action={incident.status !== 'Closed' || actions.length === 0 ? <Link href={actionHref} className={can(user, 'actions.manage') || can(user, 'audit.conduct') ? btn.primary : 'hidden'}>Create corrective action</Link> : null}
        />
        {actions.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">No corrective action has been raised for this incident yet.</p>
        ) : (
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {actions.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div>
                  <Link href={`/actions/${a.id}`} className="text-sm font-semibold text-foreground hover:text-primary">{a.title}</Link>
                  <p className="text-xs text-muted-foreground">{a.responsible_name ?? 'Unassigned'} · due {fmtDate(a.due_date)}</p>
                </div>
                <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="mt-4 p-5">
        <SectionTitle title="Investigation timeline" />
        <ol className="mt-4 flex flex-col gap-0">
          {events.map((e, i) => (
            <li key={e.id} className="relative flex gap-4 pb-4 last:pb-0">
              <div className="flex flex-col items-center">
                <span className={`mt-1 size-2.5 shrink-0 rounded-full ${i === events.length - 1 ? 'bg-border-strong' : 'bg-primary'}`} />
                {i < events.length - 1 ? <span className="mt-1 w-px flex-1 bg-border" /> : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{e.kind}</p>
                {e.note ? <p className="text-sm text-foreground/80">{e.note}</p> : null}
                <p className="text-xs text-muted-foreground">{fmtDateTime(e.created_at)} · {e.actor ?? 'System'}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  )
}
