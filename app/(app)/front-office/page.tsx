import Link from 'next/link'
import type { Metadata } from 'next'
import { allowedBranchIds, greeting, requirePermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { updateAppointmentStatus, sendAppointmentReminder } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, Stat, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: "Today's Work · NiaCare" }

type Appt = {
  id: string; patient_ref: string; scheduled_date: string; scheduled_time: string; status: string; reminder_sent_at: string | null; confirmed_at: string | null;
  staff_name: string | null; branch_name: string; treatment_plan_id: string | null; plan_category: string | null;
}

export default async function FrontOfficeDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('appointments.manage')
  const sp = await searchParams
  const rules = getRules(user.practiceId)
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const b = inClause('a.branch_id', allowed)

  const selectCols = `SELECT a.id, a.patient_ref, a.scheduled_date, a.scheduled_time, a.status, a.reminder_sent_at, a.confirmed_at, a.treatment_plan_id,
     u.full_name AS staff_name, b.name AS branch_name, tp.category AS plan_category
     FROM appointments a JOIN branches b ON b.id = a.branch_id LEFT JOIN users u ON u.id = a.assigned_staff_id LEFT JOIN treatment_plans tp ON tp.id = a.treatment_plan_id`

  const todays = all<Appt>(`${selectCols} WHERE a.practice_id = ? AND ${b.sql} AND a.scheduled_date = ? ORDER BY a.scheduled_time`, user.practiceId, ...b.params, today)
  const reminders = all<Appt>(
    `${selectCols} WHERE a.practice_id = ? AND ${b.sql} AND a.scheduled_date > ? AND a.scheduled_date <= ? AND a.reminder_sent_at IS NULL AND a.status IN ('Scheduled','Reminder sent','Unconfirmed') ORDER BY a.scheduled_date, a.scheduled_time LIMIT 12`,
    user.practiceId, ...b.params, today, addDays(today, rules.reminder_lead_days),
  )
  const unconfirmed = all<Appt>(
    `${selectCols} WHERE a.practice_id = ? AND ${b.sql} AND a.scheduled_date >= ? AND a.scheduled_date <= ? AND a.confirmed_at IS NULL AND a.status IN ('Scheduled','Reminder sent','Unconfirmed') ORDER BY a.scheduled_date, a.scheduled_time LIMIT 12`,
    user.practiceId, ...b.params, today, addDays(today, rules.reminder_lead_days),
  )
  const missed = all<Appt>(
    `${selectCols} WHERE a.practice_id = ? AND ${b.sql} AND a.status IN ('No-show','Cancelled') AND a.scheduled_date >= ? AND a.scheduled_date < ? ORDER BY a.scheduled_date DESC, a.scheduled_time DESC LIMIT 12`,
    user.practiceId, ...b.params, addDays(today, -7), today,
  )
  const subBranch = inClause('branch_id', allowed)
  const missedWithFollowUp = all<{ status: string | null; assignee: string | null; due: string | null; appointment_id: string }>(
    `SELECT f.status, f.due_date AS due, u.full_name AS assignee, f.appointment_id FROM follow_ups f LEFT JOIN users u ON u.id = f.assigned_to
     WHERE f.practice_id = ? AND ${inClause('f.branch_id', allowed).sql} AND f.appointment_id IN (SELECT id FROM appointments WHERE practice_id = ? AND ${subBranch.sql} AND status IN ('No-show','Cancelled') AND scheduled_date >= ? AND scheduled_date < ?)`,
    user.practiceId, ...inClause('f.branch_id', allowed).params, user.practiceId, ...subBranch.params, addDays(today, -7), today,
  )
  const followUpByAppt = new Map(missedWithFollowUp.map((f) => [f.appointment_id, f]))

  const recallsDue = all<{ id: string; patient_ref: string; recall_type: string; due_date: string; status: string; branch_name: string }>(
    `SELECT r.id, r.patient_ref, r.recall_type, r.due_date, r.status, b.name AS branch_name FROM recalls r JOIN branches b ON b.id = r.branch_id
     WHERE r.practice_id = ? AND ${inClause('r.branch_id', allowed).sql} AND r.due_date <= ? AND r.status IN ('Due','Contacted','Overdue') ORDER BY r.due_date LIMIT 8`,
    user.practiceId, ...inClause('r.branch_id', allowed).params, today,
  )
  const recallsDueCount = get<{ c: number }>(`SELECT COUNT(*) AS c FROM recalls WHERE practice_id = ? AND ${inClause('branch_id', allowed).sql} AND due_date <= ? AND status IN ('Due','Contacted','Overdue')`, user.practiceId, ...inClause('branch_id', allowed).params, today)?.c ?? 0
  const completedToday = todays.filter((a) => a.status === 'Attended').length
  const noShowToday = todays.filter((a) => a.status === 'No-show').length
  const currentPath = '/front-office'

  const QuickActions = ({ a }: { a: Appt }) => {
    if (['Attended', 'Cancelled', 'No-show', 'Rescheduled'].includes(a.status)) return null
    return (
      <div className="flex flex-wrap items-center gap-1.5">
        {!a.reminder_sent_at ? (
          <form action={sendAppointmentReminder}>
            <input type="hidden" name="appointment_id" value={a.id} />
            <input type="hidden" name="returnTo" value={currentPath} />
            <SubmitButton variant="secondary" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Remind</SubmitButton>
          </form>
        ) : null}
        {!a.confirmed_at ? (
          <form action={updateAppointmentStatus}>
            <input type="hidden" name="appointment_id" value={a.id} />
            <input type="hidden" name="status" value="Confirmed" />
            <input type="hidden" name="returnTo" value={currentPath} />
            <SubmitButton variant="lime" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Confirm</SubmitButton>
          </form>
        ) : null}
        <form action={updateAppointmentStatus}>
          <input type="hidden" name="appointment_id" value={a.id} />
          <input type="hidden" name="status" value="Attended" />
          <input type="hidden" name="returnTo" value={currentPath} />
          <SubmitButton variant="secondary" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Attended</SubmitButton>
        </form>
        <form action={updateAppointmentStatus}>
          <input type="hidden" name="appointment_id" value={a.id} />
          <input type="hidden" name="status" value="No-show" />
          <input type="hidden" name="returnTo" value={currentPath} />
          <SubmitButton variant="secondary" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">No-show</SubmitButton>
        </form>
      </div>
    )
  }

  const ApptLine = ({ a, children }: { a: Appt; children?: React.ReactNode }) => (
    <li className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-bold">{a.patient_ref}</span>
          <span className="text-sm font-semibold">{fmtDate(a.scheduled_date)} · {a.scheduled_time}</span>
          <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
        </div>
        <p className="mt-0.5 text-xs text-muted-foreground">
          {a.branch_name} · {a.staff_name ?? 'Unassigned'} · Reminder {a.reminder_sent_at ? 'sent' : 'not sent'} · {a.confirmed_at ? 'confirmed' : 'not confirmed'}
          {a.plan_category ? ` · plan: ${a.plan_category}` : ''}
        </p>
      </div>
      {children}
    </li>
  )

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${user.fullName.split(' ')[0]}`}
        title="Today’s Work"
        description="Today’s appointments, reminders to send, confirmations, cancellations, no-shows and recalls due. Recording a no-show automatically creates a follow-up for the Care Coordinator."
        actions={
          <>
            <Link href="/appointments" className={btn.primary}>Book appointment</Link>
            <Link href="/recalls" className={btn.secondary}>Recall list</Link>
          </>
        }
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Today’s appointments" value={todays.length} hint={`${completedToday} attended · ${noShowToday} no-show`} />
        <Stat label="Reminders to send" value={reminders.length} hint={`Within ${rules.reminder_lead_days} days of appointment`} tone={reminders.length > 0 ? 'warning' : 'good'} />
        <Stat label="Not confirmed" value={unconfirmed.length} hint={`Within ${rules.appointment_unconfirmed_days} days — call the patient`} tone={unconfirmed.length > 0 ? 'warning' : 'good'} />
        <Stat label="Missed (7 days)" value={missed.length} hint="Cancellations and no-shows needing a follow-up" tone={missed.length > 0 ? 'warning' : 'good'} />
        <Stat label="Recalls due" value={recallsDueCount} hint="Due today or overdue" tone={recallsDueCount > 0 ? 'warning' : 'good'} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-base font-bold">Today’s appointments</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Confirm attendance as patients arrive. No-shows create a follow-up automatically.</p>
          {todays.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No appointments scheduled today.</p> : (
            <ul className="mt-3 flex flex-col divide-y divide-border">
              {todays.map((a) => (
                <ApptLine key={a.id} a={a}>
                  <div className="flex flex-col items-end gap-1">
                    <QuickActions a={a} />
                    <div className="flex gap-2">
                      {a.treatment_plan_id ? <Link href={`/treatment-plans/${a.treatment_plan_id}`} className="text-[11px] font-bold text-primary hover:underline">Plan</Link> : null}
                      <Link href="/appointments?view=all" className="text-[11px] font-bold text-primary hover:underline">Reschedule</Link>
                    </div>
                  </div>
                </ApptLine>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-bold">Reminders to send</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Appointments in the next {rules.reminder_lead_days} days with no reminder sent.</p>
          {reminders.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">All reminders are sent.</p> : (
            <ul className="mt-3 flex flex-col divide-y divide-border">
              {reminders.map((a) => (
                <ApptLine key={a.id} a={a}>
                  <form action={sendAppointmentReminder}>
                    <input type="hidden" name="appointment_id" value={a.id} />
                    <input type="hidden" name="returnTo" value={currentPath} />
                    <SubmitButton variant="primary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Send reminder</SubmitButton>
                  </form>
                </ApptLine>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-bold">Confirm upcoming appointments</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Appointments in the next {rules.appointment_unconfirmed_days} days not yet confirmed by the patient.</p>
          {unconfirmed.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Every appointment in the confirmation window is confirmed.</p> : (
            <ul className="mt-3 flex flex-col divide-y divide-border">
              {unconfirmed.map((a) => (
                <ApptLine key={a.id} a={a}>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {!a.reminder_sent_at ? (
                      <form action={sendAppointmentReminder}>
                        <input type="hidden" name="appointment_id" value={a.id} />
                        <input type="hidden" name="returnTo" value={currentPath} />
                        <SubmitButton variant="secondary" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Remind</SubmitButton>
                      </form>
                    ) : null}
                    <form action={updateAppointmentStatus}>
                      <input type="hidden" name="appointment_id" value={a.id} />
                      <input type="hidden" name="status" value="Confirmed" />
                      <input type="hidden" name="returnTo" value={currentPath} />
                      <SubmitButton variant="lime" className="!px-2 !py-0.5 !text-[11px]" pendingLabel="…">Confirm</SubmitButton>
                    </form>
                  </div>
                </ApptLine>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-base font-bold">Cancellations & no-shows (last 7 days)</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Each missed appointment should have a follow-up owned by a Care Coordinator.</p>
          {missed.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No cancellations or no-shows in the last 7 days.</p> : (
            <ul className="mt-3 flex flex-col divide-y divide-border">
              {missed.map((a) => {
                const fu = followUpByAppt.get(a.id)
                return (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold">{a.patient_ref}</span>
                        <span className="text-sm">{fmtDate(a.scheduled_date)} · {a.scheduled_time}</span>
                        <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">{a.branch_name} · {a.staff_name ?? 'Unassigned'}</p>
                    </div>
                    {fu ? (
                      <div className="text-right">
                        <Badge tone={statusBadgeTone(fu.status ?? 'Open')}>Follow-up: {fu.status}</Badge>
                        <p className="mt-0.5 text-xs text-muted-foreground">{fu.assignee ?? 'Unassigned'} · due {fmtDate(fu.due)}</p>
                      </div>
                    ) : (
                      <span className="text-xs font-semibold text-danger">Follow-up pending creation</span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </Card>
      </div>

      <Card className="mt-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">Recalls needing contact</h2>
            <p className="mt-0.5 text-sm text-muted-foreground">Due today or overdue. Record outcomes from the Recall list so overdue recalls escalate correctly.</p>
          </div>
          <Link href="/recalls" className={btn.secondary}>Open recall list</Link>
        </div>
        {recallsDue.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">No recalls are due for contact.</p> : (
          <ul className="mt-3 flex flex-col divide-y divide-border">
            {recallsDue.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 first:pt-0 last:pb-0">
                <div>
                  <span className="font-mono text-sm font-bold">{r.patient_ref}</span> <span className="text-sm">{r.recall_type}</span>
                  <p className="text-xs text-muted-foreground">{r.branch_name} · due {fmtDate(r.due_date)}</p>
                </div>
                <Badge tone={r.due_date < today ? 'critical' : 'warning'}>{r.status} · due {fmtDate(r.due_date)}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}
