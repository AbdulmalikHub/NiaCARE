import Link from 'next/link'
import { notFound } from 'next/navigation'
import { can, requireAnyPermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { fmtDate, fmtDateTime } from '@/lib/dates'
import { fmtValue } from '@/lib/intelligence'
import { getRules } from '@/lib/rules'
import { updateTreatmentPlanStatus } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, DetailRow, PageHeader, SectionTitle, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'
import { patientIdByRef } from '@/lib/patients'

const TRANSITIONS: Record<string, { status: string; label: string; tone: string }[]> = {
  Presented: [
    { status: 'Accepted', label: 'Record acceptance', tone: 'bg-success text-white' },
    { status: 'Partially accepted', label: 'Partially accepted', tone: 'bg-success-bg text-success' },
    { status: 'Deferred', label: 'Deferred', tone: 'bg-warning-bg text-warning' },
    { status: 'Declined', label: 'Declined', tone: 'bg-danger-bg text-danger' },
  ],
  Accepted: [
    { status: 'Started', label: 'Mark treatment started', tone: 'bg-primary text-primary-foreground' },
    { status: 'Completed', label: 'Mark completed', tone: 'bg-success text-white' },
    { status: 'Deferred', label: 'Deferred', tone: 'bg-warning-bg text-warning' },
    { status: 'Declined', label: 'Declined', tone: 'bg-danger-bg text-danger' },
  ],
  'Partially accepted': [
    { status: 'Started', label: 'Mark treatment started', tone: 'bg-primary text-primary-foreground' },
    { status: 'Completed', label: 'Mark completed', tone: 'bg-success text-white' },
    { status: 'Deferred', label: 'Deferred', tone: 'bg-warning-bg text-warning' },
    { status: 'Declined', label: 'Declined', tone: 'bg-danger-bg text-danger' },
  ],
  Deferred: [
    { status: 'Accepted', label: 'Patient now accepts', tone: 'bg-success text-white' },
    { status: 'Partially accepted', label: 'Partially accepted', tone: 'bg-success-bg text-success' },
    { status: 'Declined', label: 'Declined', tone: 'bg-danger-bg text-danger' },
  ],
  Scheduled: [
    { status: 'Started', label: 'Mark treatment started', tone: 'bg-primary text-primary-foreground' },
    { status: 'Completed', label: 'Mark completed', tone: 'bg-success text-white' },
  ],
  Started: [{ status: 'Completed', label: 'Mark completed', tone: 'bg-success text-white' }],
}

export default async function TreatmentPlanDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params
  const sp = await searchParams
  const user = await requireAnyPermission(['treatment.view_all', 'treatment.manage'])
  const plan = get<{
    id: string; branch_id: string; patient_ref: string; plan_date: string; category: string; value: number; priority: string; status: string;
    expected_next_step: string | null; expected_next_step_date: string | null; notes: string | null; created_at: string;
    accepted_at: string | null; scheduled_at: string | null; started_at: string | null; completed_at: string | null; declined_at: string | null; deferred_at: string | null;
    branch_name: string; clinician_name: string | null; assigned_clinician_id: string | null; attributed_clinician: string | null; last_status_change_at: string;
  }>(
    `SELECT tp.*, b.name AS branch_name, u.full_name AS clinician_name, c.full_name AS attributed_clinician
     FROM treatment_plans tp JOIN branches b ON b.id = tp.branch_id LEFT JOIN users u ON u.id = tp.assigned_clinician_id LEFT JOIN users c ON c.id = tp.created_by
     WHERE tp.id = ? AND tp.practice_id = ?`, id, user.practiceId,
  )
  if (!plan) notFound()
  const viewAll = can(user, 'treatment.view_all')
  if (!viewAll && plan.assigned_clinician_id !== user.id) notFound()
  const canManage = can(user, 'treatment.manage') && (viewAll || plan.assigned_clinician_id === user.id)

  const history = all<{ id: string; from_status: string | null; to_status: string; changed_at: string; note: string | null; actor: string | null }>(
    `SELECT h.id, h.from_status, h.to_status, h.changed_at, h.note, u.full_name AS actor FROM treatment_status_history h LEFT JOIN users u ON u.id = h.changed_by
     WHERE h.treatment_plan_id = ? ORDER BY h.changed_at DESC`, plan.id,
  )
  const appointments = all<{ id: string; scheduled_date: string; scheduled_time: string; status: string }>(
    'SELECT id, scheduled_date, scheduled_time, status FROM appointments WHERE treatment_plan_id = ? ORDER BY scheduled_date DESC', plan.id,
  )
  const followUps = all<{ id: string; type: string; due_date: string; status: string; assigned_name: string | null; outcome: string | null }>(
    `SELECT f.id, f.type, f.due_date, f.status, f.outcome, u.full_name AS assigned_name FROM follow_ups f LEFT JOIN users u ON u.id = f.assigned_to
     WHERE f.treatment_plan_id = ? ORDER BY f.due_date DESC`, plan.id,
  )
  const patientId = patientIdByRef(user.practiceId, [plan.patient_ref]).get(plan.patient_ref)
  const rules = getRules(user.practiceId)
  const transitions = canManage ? (TRANSITIONS[plan.status] ?? []) : []

  return (
    <div>
      <PageHeader
        eyebrow={`Treatment plan · ${plan.patient_ref}`}
        title={`${plan.category} · ${fmtValue(plan.value)}`}
        description={`Presented ${fmtDate(plan.plan_date)} at ${plan.branch_name} by ${plan.attributed_clinician ?? '—'}.`}
        actions={
          <>
            <Badge tone={statusBadgeTone(plan.status)} className="!px-3 !py-1 !text-sm">{plan.status}</Badge>
            <Link href="/treatment-plans" className={btn.secondary}>All plans</Link>
          </>
        }
      />
      <Flash sp={sp} />
      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <SectionTitle title="Plan record" description="Minimal patient reference, treatment details and progression timestamps." />
          <dl className="mt-3 divide-y divide-border">
            <DetailRow label="Patient reference">{patientId ? <Link href={`/patients/${patientId}`} className="font-mono font-semibold text-primary hover:underline">{plan.patient_ref}</Link> : <span className="font-mono font-semibold">{plan.patient_ref}</span>}</DetailRow>
            <DetailRow label="Branch">{plan.branch_name}</DetailRow>
            <DetailRow label="Responsible clinician">{plan.clinician_name ?? '—'}</DetailRow>
            <DetailRow label="Priority"><Badge tone={plan.priority === 'High' ? 'critical' : plan.priority === 'Low' ? 'neutral' : 'warning'}>{plan.priority}</Badge></DetailRow>
            <DetailRow label="Expected next step">{plan.expected_next_step ?? '—'}{plan.expected_next_step_date ? ` · by ${fmtDate(plan.expected_next_step_date)}` : ''}</DetailRow>
            <DetailRow label="Presented">{fmtDateTime(plan.created_at)}</DetailRow>
            <DetailRow label="Accepted">{plan.accepted_at ? fmtDateTime(plan.accepted_at) : '—'}</DetailRow>
            <DetailRow label="Scheduled">{plan.scheduled_at ? fmtDateTime(plan.scheduled_at) : '—'}</DetailRow>
            <DetailRow label="Started">{plan.started_at ? fmtDateTime(plan.started_at) : '—'}</DetailRow>
            <DetailRow label="Completed">{plan.completed_at ? fmtDateTime(plan.completed_at) : '—'}</DetailRow>
            <DetailRow label="Deferred / declined">{plan.deferred_at ? `Deferred ${fmtDateTime(plan.deferred_at)}` : plan.declined_at ? `Declined ${fmtDateTime(plan.declined_at)}` : '—'}</DetailRow>
            <DetailRow label="Notes">{plan.notes ?? '—'}</DetailRow>
          </dl>
        </Card>

        <div className="flex flex-col gap-4">
          <Card className="p-5">
            <SectionTitle title="Update plan status" description={canManage ? `Rules applied: accepted plans need an appointment within ${rules.accepted_unscheduled_days} days; pending plans are chased after ${rules.pending_plan_overdue_days} days.` : 'Only the responsible clinician can update this plan.'} />
            {transitions.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">{canManage ? 'No further status changes are available from this state.' : 'You can view this plan but not change it.'}</p>
            ) : (
              <div className="mt-3 flex flex-col gap-2.5">
                {transitions.map((t) => (
                  <form key={t.status} action={updateTreatmentPlanStatus} className="flex flex-col gap-2 rounded-xl border border-border bg-surface/60 p-3">
                    <input type="hidden" name="plan_id" value={plan.id} />
                    <input type="hidden" name="status" value={t.status} />
                    <input type="hidden" name="returnTo" value={`/treatment-plans/${plan.id}`} />
                    <input name="note" placeholder={`Note for “${t.status}” (optional)`} className="field" aria-label={`Note for ${t.status}`} />
                    <SubmitButton variant="secondary" pendingLabel="Updating…">{t.label}</SubmitButton>
                  </form>
                ))}
                <p className="text-xs text-muted-foreground">Booking an appointment is done by Front Office from the Appointments page; accepting here automatically creates a booking follow-up for the Care Coordinator.</p>
              </div>
            )}
          </Card>
          <Card className="p-5">
            <SectionTitle title="Linked appointments" />
            {appointments.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No appointment linked to this plan yet.</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border text-sm">
                {appointments.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                    <span>{fmtDate(a.scheduled_date)} · {a.scheduled_time}</span>
                    <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="p-5">
            <SectionTitle title="Follow-up tasks" />
            {followUps.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No follow-up tasks for this plan.</p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border text-sm">
                {followUps.map((f) => (
                  <li key={f.id} className="py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{f.type}</span>
                      <Badge tone={statusBadgeTone(f.status)}>{f.status}</Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">Due {fmtDate(f.due_date)} · {f.assigned_name ?? 'Unassigned'}{f.outcome ? ` · ${f.outcome}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card className="mt-4 p-5">
        <SectionTitle title="Status history" description="Every decision and progression step is timestamped against the plan." />
        <ol className="mt-4 flex flex-col gap-0">
          {history.map((h, i) => (
            <li key={h.id} className="relative flex gap-4 pb-4 last:pb-0">
              <div className="flex flex-col items-center">
                <span className={`mt-1 size-2.5 shrink-0 rounded-full ${i === 0 ? 'bg-primary' : 'bg-border-strong'}`} />
                {i < history.length - 1 ? <span className="mt-1 w-px flex-1 bg-border" /> : null}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{h.from_status ? `${h.from_status} → ${h.to_status}` : `Presented`}</p>
                <p className="text-xs text-muted-foreground">{fmtDateTime(h.changed_at)} · {h.actor ?? 'System'}{h.note ? ` · ${h.note}` : ''}</p>
              </div>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  )
}
