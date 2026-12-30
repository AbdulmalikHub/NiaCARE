import Link from 'next/link'
import type { Metadata } from 'next'
import { greeting, requirePermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { getRules } from '@/lib/rules'
import { fmtValue } from '@/lib/intelligence'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, Stat, btn, statusBadgeTone } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'My Treatment Tasks · NiaCare' }

type PlanRow = {
  id: string; patient_ref: string; plan_date: string; category: string; value: number; priority: string; status: string;
  expected_next_step: string | null; expected_next_step_date: string | null; accepted_at: string | null; deferred_at: string | null; completed_at: string | null;
  branch_name: string; next_appt_date: string | null; next_appt_status: string | null;
}

export default async function DentistDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('treatment.manage')
  const sp = await searchParams
  const rules = getRules(user.practiceId)
  const today = todayStr()
  const rows = all<PlanRow>(
    `SELECT tp.id, tp.patient_ref, tp.plan_date, tp.category, tp.value, tp.priority, tp.status, tp.expected_next_step, tp.expected_next_step_date, tp.accepted_at, tp.deferred_at, tp.completed_at,
       b.name AS branch_name,
       (SELECT a.scheduled_date FROM appointments a WHERE a.treatment_plan_id = tp.id AND a.status NOT IN ('Cancelled','No-show','Rescheduled') ORDER BY a.scheduled_date DESC LIMIT 1) AS next_appt_date,
       (SELECT a.status FROM appointments a WHERE a.treatment_plan_id = tp.id AND a.status NOT IN ('Cancelled','No-show','Rescheduled') ORDER BY a.scheduled_date DESC LIMIT 1) AS next_appt_status
     FROM treatment_plans tp JOIN branches b ON b.id = tp.branch_id
     WHERE tp.practice_id = ? AND tp.assigned_clinician_id = ? ORDER BY tp.plan_date DESC LIMIT 300`, user.practiceId, user.id,
  )
  const by = (fn: (p: PlanRow) => boolean) => rows.filter(fn)
  const needsUpdate = by((p) => p.status === 'Presented' && (p.plan_date <= addDays(today, -7) || (p.expected_next_step_date != null && p.expected_next_step_date <= today)))
  const awaitingBooking = by((p) => p.status === 'Accepted' || p.status === 'Partially accepted')
  const deferred = by((p) => p.status === 'Deferred')
  const scheduled = by((p) => p.status === 'Scheduled')
  const started = by((p) => p.status === 'Started')
  const overdue = by((p) => !['Completed', 'Declined'].includes(p.status) && p.expected_next_step_date != null && p.expected_next_step_date < today)
  const completedRecent = by((p) => p.status === 'Completed' && p.completed_at != null && p.completed_at.slice(0, 10) >= addDays(today, -30))

  const Section = ({ title, description, plans, empty }: { title: string; description: string; plans: PlanRow[]; empty: string }) => (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">{title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
        <Badge tone={plans.length > 0 ? 'primary' : 'neutral'}>{plans.length}</Badge>
      </div>
      {plans.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-border">
          {plans.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <Link href={`/treatment-plans/${p.id}`} className="text-sm font-semibold text-foreground hover:text-primary">
                  <span className="font-mono">{p.patient_ref}</span> · {p.category} · {fmtValue(p.value)}
                </Link>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Presented {fmtDate(p.plan_date)} · {p.branch_name}
                  {p.accepted_at ? ` · accepted ${fmtDate(p.accepted_at)}` : ''}
                  {p.next_appt_date ? ` · appointment ${fmtDate(p.next_appt_date)} (${p.next_appt_status})` : ' · no appointment booked'}
                  {p.expected_next_step_date ? ` · next step by ${fmtDate(p.expected_next_step_date)}` : ''}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={p.priority === 'High' ? 'critical' : p.priority === 'Low' ? 'neutral' : 'warning'}>{p.priority}</Badge>
                <Badge tone={statusBadgeTone(p.status)}>{p.status}</Badge>
                <Link href={`/treatment-plans/${p.id}`} className="text-xs font-bold text-primary hover:underline">Update →</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${user.fullName.split(' ')[0]}`}
        title="My Treatment Tasks"
        description="Your treatment plans that need a status update or a next step. Front Office books appointments; Care Coordinators chase patients on your behalf — you keep the clinical status accurate."
        actions={<Link href="/treatment-plans/new" className={btn.primary}>New treatment plan</Link>}
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Require my update" value={needsUpdate.length} hint="Presented plans without a recorded decision" tone={needsUpdate.length > 0 ? 'warning' : 'good'} />
        <Stat label="Accepted — awaiting booking" value={awaitingBooking.length} hint="Coordinator is chasing the appointment" />
        <Stat label="Deferred" value={deferred.length} hint="Patients to re-engage at follow-up" />
        <Stat label="Scheduled / in treatment" value={scheduled.length + started.length} hint={`${scheduled.length} scheduled · ${started.length} started`} />
        <Stat label="Overdue next steps" value={overdue.length} hint="Past the expected next-step date" tone={overdue.length > 0 ? 'critical' : 'good'} />
      </div>

      <div className="flex flex-col gap-4">
        <Section title="Plans requiring my update" description={`Presented plans waiting for a recorded decision for more than 7 days (window: ${rules.pending_plan_overdue_days} days before the coordinator is asked to chase).`} plans={needsUpdate} empty="No treatment plans are waiting for your decision." />
        {overdue.length > 0 ? <Section title="Overdue next steps" description="These plans are past the expected next-step date." plans={overdue} empty="" /> : null}
        <Section title="Accepted — appointment not yet booked" description="The Care Coordinator has a follow-up task for each of these. Booking an appointment completes it automatically." plans={awaitingBooking} empty="Every accepted plan has an appointment booked." />
        <Section title="Scheduled treatment" description="Upcoming appointments — mark treatment started when the patient attends." plans={scheduled} empty="No scheduled treatment." />
        {started.length > 0 ? <Section title="Treatment in progress" description="Started treatments that are not yet marked complete." plans={started} empty="" /> : null}
        <Section title="Deferred treatment" description="The Care Coordinator owns the re-engagement follow-up; update the plan if the patient changes their mind." plans={deferred} empty="No deferred treatment plans." />
        <Section title="Recently completed" description="Completed in the last 30 days." plans={completedRecent} empty="No plans completed in the last 30 days." />
      </div>
    </div>
  )
}
