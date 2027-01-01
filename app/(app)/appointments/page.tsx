import Link from 'next/link'
import { allowedBranchIds, branchOptions, can, requireAnyPermission } from '@/lib/auth'
import { all, get, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { addQuery, one, periodFrom, type SP } from '@/lib/params'
import { patientIdByRef } from '@/lib/patients'
import { createAppointment, sendAppointmentReminder, updateAppointmentStatus } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, Tabs, btn, statusBadgeTone } from '@/components/ui'

const VIEWS = [
  { id: 'today', label: 'Today' },
  { id: 'upcoming', label: 'Upcoming' },
  { id: 'reminders', label: 'Reminders to send' },
  { id: 'unconfirmed', label: 'Unconfirmed' },
  { id: 'missed', label: 'Cancelled & no-show' },
  { id: 'all', label: 'All in period' },
]

const TIME_SLOTS = ['08:30', '09:15', '10:00', '10:45', '11:30', '13:00', '13:45', '14:30', '15:15', '16:00']

export default async function AppointmentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requireAnyPermission(['appointments.manage', 'appointments.view_all'])
  const sp = await searchParams
  const view = one(sp, 'view') ?? 'today'
  const period = periodFrom(sp)
  const rules = getRules(user.practiceId)
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const branches = branchOptions(user).filter((b) => allowed.includes(b.id))
  const branchParam = one(sp, 'branch')
  const branchIds = branchParam && branchParam !== 'all' && allowed.includes(branchParam) ? [branchParam] : allowed
  const canManage = can(user, 'appointments.manage')
  const currentPath = addQuery('/appointments', sp)

  const where: string[] = ['a.practice_id = ?']
  const params: (string | number)[] = [user.practiceId]
  const b = inClause('a.branch_id', branchIds)
  where.push(b.sql)
  params.push(...b.params)
  let order = 'a.scheduled_date ASC, a.scheduled_time ASC'
  if (view === 'today') { where.push('a.scheduled_date = ?'); params.push(today) }
  else if (view === 'upcoming') { where.push('a.scheduled_date > ?'); params.push(today) }
  else if (view === 'reminders') {
    where.push(`a.scheduled_date >= ? AND a.scheduled_date <= ? AND a.reminder_sent_at IS NULL AND a.status IN ('Scheduled','Reminder sent','Unconfirmed')`)
    params.push(today, addDays(today, rules.reminder_lead_days))
  } else if (view === 'unconfirmed') {
    where.push(`a.scheduled_date >= ? AND a.scheduled_date <= ? AND a.confirmed_at IS NULL AND a.status IN ('Scheduled','Reminder sent','Unconfirmed')`)
    params.push(today, addDays(today, rules.appointment_unconfirmed_days))
  } else if (view === 'missed') {
    where.push(`a.status IN ('Cancelled','No-show','Rescheduled') AND a.scheduled_date >= ?`)
    params.push(addDays(today, -30))
    order = 'a.scheduled_date DESC, a.scheduled_time DESC'
  } else {
    where.push('a.scheduled_date BETWEEN ? AND ?')
    params.push(period.start, period.end)
  }

  const rows = all<{
    id: string; patient_ref: string; scheduled_date: string; scheduled_time: string; status: string; reminder_sent_at: string | null; confirmed_at: string | null;
    cancellation_reason: string | null; treatment_plan_id: string | null; plan_category: string | null; plan_status: string | null; staff_name: string | null; branch_id: string; branch_name: string;
  }>(
    `SELECT a.id, a.patient_ref, a.scheduled_date, a.scheduled_time, a.status, a.reminder_sent_at, a.confirmed_at, a.cancellation_reason, a.treatment_plan_id, a.branch_id,
       tp.category AS plan_category, tp.status AS plan_status, u.full_name AS staff_name, b.name AS branch_name
     FROM appointments a JOIN branches b ON b.id = a.branch_id LEFT JOIN treatment_plans tp ON tp.id = a.treatment_plan_id LEFT JOIN users u ON u.id = a.assigned_staff_id
     WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 120`, ...params,
  )

  const counts = get<{ today: number; upcoming: number; reminders: number; unconfirmed: number }>(
    `SELECT
       SUM(CASE WHEN scheduled_date = ? AND status NOT IN ('Cancelled','No-show','Rescheduled') THEN 1 ELSE 0 END) AS today,
       SUM(CASE WHEN scheduled_date > ? AND status NOT IN ('Cancelled','No-show','Rescheduled') THEN 1 ELSE 0 END) AS upcoming,
       SUM(CASE WHEN scheduled_date >= ? AND scheduled_date <= ? AND reminder_sent_at IS NULL AND status IN ('Scheduled','Reminder sent','Unconfirmed') THEN 1 ELSE 0 END) AS reminders,
       SUM(CASE WHEN scheduled_date >= ? AND scheduled_date <= ? AND confirmed_at IS NULL AND status IN ('Scheduled','Reminder sent','Unconfirmed') THEN 1 ELSE 0 END) AS unconfirmed
     FROM appointments WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}`,
    today, today, today, addDays(today, rules.reminder_lead_days), today, addDays(today, rules.appointment_unconfirmed_days), user.practiceId, ...inClause('branch_id', branchIds).params,
  ) ?? { today: 0, upcoming: 0, reminders: 0, unconfirmed: 0 }

  const bookablePlans = canManage
    ? all<{ id: string; patient_ref: string; category: string; branch_id: string; status: string }>(
        `SELECT id, patient_ref, category, branch_id, status FROM treatment_plans WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}
         AND status IN ('Presented','Accepted','Partially accepted','Deferred') ORDER BY plan_date DESC LIMIT 80`, user.practiceId, ...inClause('branch_id', branchIds).params,
      )
    : []
  const patientIds = patientIdByRef(user.practiceId, rows.map((r) => r.patient_ref))
  const dentists = all<{ id: string; full_name: string }>(`SELECT id, full_name FROM users WHERE practice_id = ? AND role = 'dentist' AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const tabs = VIEWS.map((v) => ({ href: addQuery('/appointments', sp, { view: v.id }), label: v.label }))

  return (
    <div>
      <PageHeader
        title="Appointments"
        description="Book appointments, confirm attendance, send reminders, record cancellations and no-shows. A no-show automatically creates a follow-up task for the Care Coordinator."
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Today</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.today ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Upcoming</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.upcoming ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reminders to send</p><p className="mt-1 text-2xl font-extrabold tnum">{counts.reminders ?? 0}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Not confirmed</p><p className={`mt-1 text-2xl font-extrabold tnum ${(counts.unconfirmed ?? 0) > 0 ? 'text-warning' : ''}`}>{counts.unconfirmed ?? 0}</p></div>
      </div>

      <div className="mb-4 flex flex-col gap-3">
        <Tabs tabs={tabs} current={currentPath} />
        <form method="get" action="/appointments" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="view" value={view} />
          {view === 'all' ? (
            <>
              <div>
                <label className="label" htmlFor="ap-period">Period</label>
                <select id="ap-period" name="period" defaultValue={period.custom ? '' : period.type} className="field !w-auto">
                  {['month', 'quarter', 'year'].map((p) => <option key={p} value={p}>{p[0].toUpperCase() + p.slice(1)}</option>)}
                </select>
              </div>
              <div><label className="label" htmlFor="ap-from">From</label><input id="ap-from" type="date" name="from" defaultValue={period.custom ? period.start : ''} className="field !w-auto" /></div>
              <div><label className="label" htmlFor="ap-to">To</label><input id="ap-to" type="date" name="to" defaultValue={period.custom ? period.end : ''} className="field !w-auto" /></div>
            </>
          ) : null}
          {branches.length > 1 ? (
            <div>
              <label className="label" htmlFor="ap-branch">Branch</label>
              <select id="ap-branch" name="branch" defaultValue={branchParam ?? 'all'} className="field !w-auto">
                <option value="all">All branches</option>
                {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          ) : null}
          <button type="submit" className={btn.secondary}>Apply</button>
        </form>
      </div>

      {canManage ? (
        <Card className="mb-4 p-5">
          <details>
            <summary className={`${btn.primary} cursor-pointer list-none`}>Book an appointment</summary>
            <div className="mt-4">
              <SectionTitle title="New appointment" description="Link an accepted or presented treatment plan to move it to Scheduled and close its booking follow-up automatically." />
              <form action={createAppointment} className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <input type="hidden" name="returnTo" value={currentPath} />
                <div>
                  <label className="label" htmlFor="ap-ref">Patient reference</label>
                  <input id="ap-ref" name="patient_ref" required placeholder="PT-1001" className="field font-mono" />
                </div>
                <div>
                  <label className="label" htmlFor="ap-branch-new">Branch</label>
                  <select id="ap-branch-new" name="branch_id" required className="field" defaultValue={branches.length === 1 ? branches[0].id : ''}>
                    <option value="" disabled>Select branch</option>
                    {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="ap-staff">Clinician</label>
                  <select id="ap-staff" name="assigned_staff_id" className="field" defaultValue="">
                    <option value="">Default dentist</option>
                    {dentists.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="ap-date">Date</label>
                  <input id="ap-date" type="date" name="scheduled_date" required min={today} defaultValue={today} className="field" />
                </div>
                <div>
                  <label className="label" htmlFor="ap-time">Time</label>
                  <select id="ap-time" name="scheduled_time" className="field" defaultValue="09:15">
                    {TIME_SLOTS.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="ap-plan">Treatment plan (optional)</label>
                  <select id="ap-plan" name="treatment_plan_id" className="field" defaultValue="">
                    <option value="">Not linked to a plan</option>
                    {bookablePlans.map((p) => <option key={p.id} value={p.id}>{p.patient_ref} · {p.category} · {p.status}</option>)}
                  </select>
                </div>
                <div className="sm:col-span-2 lg:col-span-3">
                  <SubmitButton pendingLabel="Booking…">Book appointment</SubmitButton>
                </div>
              </form>
            </div>
          </details>
        </Card>
      ) : null}

      {rows.length === 0 ? (
        <EmptyState title="No appointments in this view" description="Switch views or branch filters to see appointments." />
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((a) => {
            const closed = ['Attended', 'Cancelled', 'No-show', 'Rescheduled'].includes(a.status)
            return (
              <li key={a.id}>
                <Card className="p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {patientIds.get(a.patient_ref) ? <Link href={`/patients/${patientIds.get(a.patient_ref)}`} className="font-mono text-sm font-bold text-primary hover:underline">{a.patient_ref}</Link> : <span className="font-mono text-sm font-bold">{a.patient_ref}</span>}
                        <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                        <span className="text-sm font-semibold text-foreground">{fmtDate(a.scheduled_date)} · {a.scheduled_time}</span>
                      </div>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {a.branch_name} · {a.staff_name ?? 'Unassigned clinician'} · Reminder {a.reminder_sent_at ? 'sent' : 'not sent'} · {a.confirmed_at ? 'Confirmed' : 'Not confirmed'}
                        {a.cancellation_reason ? ` · Reason: ${a.cancellation_reason}` : ''}
                      </p>
                      {a.treatment_plan_id ? (
                        <p className="mt-1 text-xs text-muted-foreground">
                          Linked plan: <Link href={`/treatment-plans/${a.treatment_plan_id}`} className="font-semibold text-primary hover:underline">{a.plan_category} · {a.plan_status}</Link>
                        </p>
                      ) : null}
                    </div>
                    {canManage && !closed ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {!a.reminder_sent_at ? (
                          <form action={sendAppointmentReminder}>
                            <input type="hidden" name="appointment_id" value={a.id} />
                            <input type="hidden" name="returnTo" value={currentPath} />
                            <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Send reminder</SubmitButton>
                          </form>
                        ) : null}
                        {!a.confirmed_at ? (
                          <form action={updateAppointmentStatus}>
                            <input type="hidden" name="appointment_id" value={a.id} />
                            <input type="hidden" name="status" value="Confirmed" />
                            <input type="hidden" name="returnTo" value={currentPath} />
                            <SubmitButton variant="lime" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Confirm</SubmitButton>
                          </form>
                        ) : null}
                        <form action={updateAppointmentStatus}>
                          <input type="hidden" name="appointment_id" value={a.id} />
                          <input type="hidden" name="status" value="Attended" />
                          <input type="hidden" name="returnTo" value={currentPath} />
                          <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Attended</SubmitButton>
                        </form>
                        <form action={updateAppointmentStatus}>
                          <input type="hidden" name="appointment_id" value={a.id} />
                          <input type="hidden" name="status" value="No-show" />
                          <input type="hidden" name="returnTo" value={currentPath} />
                          <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">No-show</SubmitButton>
                        </form>
                        <details className="relative">
                          <summary className={`${btn.ghost} cursor-pointer list-none !px-2.5 !py-1 !text-xs`}>Reschedule</summary>
                          <form action={updateAppointmentStatus} className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-2">
                            <input type="hidden" name="appointment_id" value={a.id} />
                            <input type="hidden" name="status" value="Rescheduled" />
                            <input type="hidden" name="returnTo" value={currentPath} />
                            <div><label className="label" htmlFor={`rd-${a.id}`}>New date</label><input id={`rd-${a.id}`} type="date" name="new_date" required min={today} className="field !w-auto" /></div>
                            <div><label className="label" htmlFor={`rt-${a.id}`}>Time</label><select id={`rt-${a.id}`} name="new_time" className="field !w-auto" defaultValue={a.scheduled_time}>{TIME_SLOTS.map((t) => <option key={t} value={t}>{t}</option>)}</select></div>
                            <SubmitButton variant="primary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Move</SubmitButton>
                          </form>
                        </details>
                        <details className="relative">
                          <summary className={`${btn.ghost} cursor-pointer list-none !px-2.5 !py-1 !text-xs`}>Cancel</summary>
                          <form action={updateAppointmentStatus} className="mt-2 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-surface p-2">
                            <input type="hidden" name="appointment_id" value={a.id} />
                            <input type="hidden" name="status" value="Cancelled" />
                            <input type="hidden" name="returnTo" value={currentPath} />
                            <div><label className="label" htmlFor={`cr-${a.id}`}>Reason</label><input id={`cr-${a.id}`} name="reason" placeholder="Patient called to cancel" className="field !w-52" /></div>
                            <SubmitButton variant="danger" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Confirm cancel</SubmitButton>
                          </form>
                        </details>
                      </div>
                    ) : null}
                  </div>
                </Card>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
