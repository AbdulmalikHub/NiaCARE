import Link from 'next/link'
import type { Metadata } from 'next'
import { allowedBranchIds, greeting, requirePermission } from '@/lib/auth'
import { all, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, Stat, btn, statusBadgeTone } from '@/components/ui'
import { FollowUpForm } from '../follow-ups/follow-up-form'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'My Dashboard · NiaCare' }

type Row = {
  id: string; patient_ref: string; type: string; reason: string | null; due_date: string; status: string; contact_attempts: number; esc: number;
  last_contact_date: string | null; plan_status: string | null; plan_category: string | null; treatment_plan_id: string | null; assigned_to: string | null; assigned_name: string | null;
}

export default async function CoordinatorDashboard({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('followups.manage')
  const sp = await searchParams
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const mine = inClause('f.branch_id', allowed)
  const rows = all<Row>(
    `SELECT f.id, f.patient_ref, f.type, f.reason, f.due_date, f.status, f.contact_attempts, f.escalation_level AS esc, f.last_contact_date, f.assigned_to,
       tp.status AS plan_status, tp.category AS plan_category, tp.id AS treatment_plan_id, u.full_name AS assigned_name
     FROM follow_ups f LEFT JOIN treatment_plans tp ON tp.id = f.treatment_plan_id LEFT JOIN users u ON u.id = f.assigned_to
     WHERE f.practice_id = ? AND ${mine.sql} AND (f.assigned_to = ? OR f.assigned_to IS NULL) AND f.status IN ('Open','In progress','Escalated')
     ORDER BY f.due_date ASC LIMIT 200`, user.practiceId, ...mine.params, user.id,
  )
  const dueToday = rows.filter((r) => r.due_date === today)
  const overdue = rows.filter((r) => r.due_date < today)
  const upcoming = rows.filter((r) => r.due_date > today && r.due_date <= addDays(today, 7))
  const awaitingBooking = rows.filter((r) => r.type === 'Treatment follow-up' && (r.plan_status === 'Accepted' || r.plan_status === 'Partially accepted'))
  const deferred = rows.filter((r) => r.type === 'Deferred treatment follow-up' || r.plan_status === 'Deferred')
  const notStarted = rows.filter((r) => r.plan_status === 'Scheduled')
  const patientRequests = rows.filter((r) => r.type === 'Patient request' || r.type === 'No-show follow-up')
  const escalated = rows.filter((r) => r.status === 'Escalated')

  const responsibleOptions = all<{ id: string; name: string }>(`SELECT id, full_name AS name FROM users WHERE practice_id = ? AND role IN ('coordinator','manager') AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const currentPath = '/coordinator'

  const CardList = ({ title, description, list, empty }: { title: string; description: string; list: Row[]; empty: string }) => (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-foreground">{title}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>
        </div>
        <Badge tone={list.length > 0 ? 'primary' : 'neutral'}>{list.length}</Badge>
      </div>
      {list.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-2.5">
          {list.map((f) => {
            const overdueItem = f.due_date < today
            return (
              <li key={f.id} className="rounded-xl border border-border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold">{f.patient_ref}</span>
                      <Badge tone="primary">{f.type}</Badge>
                      <Badge tone={overdueItem ? 'critical' : statusBadgeTone(f.status)}>{overdueItem ? `Overdue ${fmtDate(f.due_date)}` : f.due_date === today ? 'Due today' : `Due ${fmtDate(f.due_date)}`}</Badge>
                      {f.status === 'Escalated' ? <Badge tone="critical">Escalated to manager</Badge> : null}
                    </div>
                    <p className="mt-1 text-sm text-foreground">{f.reason ?? f.type}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {f.contact_attempts} attempt{f.contact_attempts === 1 ? '' : 's'} · last contact {fmtDate(f.last_contact_date)} · {f.assigned_to ? `assigned to ${f.assigned_name}` : 'unassigned'}
                      {f.plan_category ? ` · plan: ${f.plan_category} (${f.plan_status})` : ''}
                    </p>
                  </div>
                  {f.treatment_plan_id ? <Link href={`/treatment-plans/${f.treatment_plan_id}`} className="text-xs font-bold text-primary hover:underline">Open plan →</Link> : null}
                </div>
                <details className="mt-2">
                  <summary className={`${btn.primary} cursor-pointer list-none !px-2.5 !py-1 !text-xs`}>Record follow-up</summary>
                  <div className="mt-3 rounded-xl bg-surface/70 p-3">
                    <FollowUpForm followUpId={f.id} returnTo={currentPath} responsibleOptions={responsibleOptions} />
                  </div>
                </details>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )

  return (
    <div>
      <PageHeader
        eyebrow={`${greeting()}, ${user.fullName.split(' ')[0]}`}
        title="My Follow-up Dashboard"
        description="Everyone the practice needs to get back to: accepted but unscheduled treatment, deferred treatment, missed appointments and patients who asked for later contact. Record every contact attempt so nothing is silently dropped."
        actions={<Link href="/follow-ups?view=all" className={btn.secondary}>All follow-ups</Link>}
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Stat label="Due today" value={dueToday.length} hint="Call these patients today" tone={dueToday.length > 0 ? 'warning' : 'good'} />
        <Stat label="Overdue" value={overdue.length} hint="Past the due date — escalate by recording contact" tone={overdue.length > 0 ? 'critical' : 'good'} />
        <Stat label="Escalated" value={escalated.length} hint="Overdue beyond the escalation threshold" tone={escalated.length > 0 ? 'critical' : 'good'} />
        <Stat label="Accepted — awaiting booking" value={awaitingBooking.length} hint="Book within the scheduling window" tone={awaitingBooking.length > 0 ? 'warning' : 'good'} />
        <Stat label="Next 7 days" value={upcoming.length} hint="Scheduled follow-up work" />
      </div>

      <div className="flex flex-col gap-4">
        {overdue.length > 0 ? <CardList title="Overdue follow-ups" description="These are past their due date. Record the outcome or set the next follow-up date." list={overdue} empty="" /> : null}
        <CardList title="Due today" description="Today’s calling list." list={dueToday} empty="Nothing is due today." />
        <CardList title="Accepted treatment awaiting booking" description="Patients who accepted treatment but have no appointment yet. When the appointment is booked in Appointments the follow-up closes automatically." list={awaitingBooking} empty="Every accepted treatment has an appointment." />
        <CardList title="Deferred treatment follow-up" description="Patients who deferred treatment — re-engage within the agreed window." list={deferred} empty="No deferred treatment follow-ups." />
        {notStarted.length > 0 ? <CardList title="Booked — treatment not started" description="Patients with a scheduled appointment who have not yet attended." list={notStarted} empty="" /> : null}
        <CardList title="No-show & patient request follow-ups" description="Missed appointments and patients who asked for later contact." list={patientRequests.concat(dueToday.filter(() => false))} empty="No no-show or patient-request follow-ups open." />
        {upcoming.length > 0 ? <CardList title="Coming up in the next 7 days" description="Upcoming follow-up work so you can plan the week." list={upcoming} empty="" /> : null}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">Follow-ups overdue by more than the configured threshold are escalated to the Practice Manager automatically. <Link href="/notifications" className="font-semibold text-primary hover:underline">View notifications</Link></p>
    </div>
  )
}
