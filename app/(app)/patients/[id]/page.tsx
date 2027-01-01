import Link from 'next/link'
import { notFound } from 'next/navigation'
import { allowedBranchIds, can, requirePermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { fmtDate } from '@/lib/dates'
import { fmtValue } from '@/lib/intelligence'
import type { SP } from '@/lib/params'
import { findPatient, monthsBetween, patientInitials, patientJourneyStatus, patientName } from '@/lib/patients'
import { Flash } from '@/components/flash'
import { JourneyStepper } from '@/components/journey'
import { PatientDialog } from '@/components/patient-dialog'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, btn, statusBadgeTone } from '@/components/ui'

type PlanRow = {
  id: string; plan_date: string; category: string; value: number; priority: string; status: string;
  expected_next_step: string | null; expected_next_step_date: string | null; notes: string | null;
  clinician_name: string | null; branch_name: string
}
type AppointmentRow = { id: string; scheduled_date: string; scheduled_time: string; status: string; staff_name: string | null }
type FollowUpRow = { id: string; type: string; due_date: string; status: string; outcome: string | null; reason: string | null }
type RootCanalRow = { id: string; tooth_number: string; planned_sessions: number; next_session_date: string | null; status: string; sessions_done: number }
type BracesRow = { id: string; current_stage: string; next_review_date: string | null; status: string; treatment_start_date: string; expected_duration_months: number; visits_done: number }

export default async function PatientProfilePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const user = await requirePermission('patients.manage')
  const { id } = await params
  const sp = await searchParams
  const patient = findPatient(user.practiceId, id)
  if (!patient) notFound()
  const allowed = allowedBranchIds(user)
  if (patient.home_branch_id && !allowed.includes(patient.home_branch_id)) notFound()

  const plans = all<PlanRow>(
    `SELECT tp.id, tp.plan_date, tp.category, tp.value, tp.priority, tp.status, tp.expected_next_step, tp.expected_next_step_date, tp.notes,
       u.full_name AS clinician_name, b.name AS branch_name
     FROM treatment_plans tp LEFT JOIN users u ON u.id = tp.assigned_clinician_id LEFT JOIN branches b ON b.id = tp.branch_id
     WHERE tp.practice_id = ? AND tp.patient_ref = ? ORDER BY tp.plan_date DESC, tp.created_at DESC`,
    user.practiceId, patient.reference,
  )
  const appointments = all<AppointmentRow>(
    `SELECT a.id, a.scheduled_date, a.scheduled_time, a.status, u.full_name AS staff_name
     FROM appointments a LEFT JOIN users u ON u.id = a.assigned_staff_id
     WHERE a.practice_id = ? AND a.patient_ref = ? ORDER BY a.scheduled_date DESC, a.scheduled_time DESC LIMIT 10`,
    user.practiceId, patient.reference,
  )
  const followUps = all<FollowUpRow>(
    `SELECT id, type, due_date, status, outcome, reason FROM follow_ups WHERE practice_id = ? AND patient_ref = ? ORDER BY due_date DESC LIMIT 10`,
    user.practiceId, patient.reference,
  )
  const rootCanal = all<RootCanalRow>(
    `SELECT rc.id, rc.tooth_number, rc.planned_sessions, rc.next_session_date, rc.status,
       (SELECT COUNT(*) FROM root_canal_sessions s WHERE s.case_id = rc.id) AS sessions_done
     FROM root_canal_cases rc WHERE rc.practice_id = ? AND rc.patient_ref = ? ORDER BY rc.created_at DESC`,
    user.practiceId, patient.reference,
  )
  const braces = all<BracesRow>(
    `SELECT bc.id, bc.current_stage, bc.next_review_date, bc.status, bc.treatment_start_date, bc.expected_duration_months,
       (SELECT COUNT(*) FROM braces_visits v WHERE v.case_id = bc.id) AS visits_done
     FROM braces_cases bc WHERE bc.practice_id = ? AND bc.patient_ref = ? ORDER BY bc.created_at DESC`,
    user.practiceId, patient.reference,
  )

  const journey = patientJourneyStatus(plans.map((p) => p.status))
  const totalValue = plans.reduce((sum, p) => sum + p.value, 0)
  const completedValue = plans.filter((p) => p.status === 'Completed').reduce((sum, p) => sum + p.value, 0)
  const hasDetails = Boolean(patient.first_name)
  const canTreat = can(user, 'treatment.manage')
  const canTrack = can(user, 'specialised.manage')
  const planQuery = new URLSearchParams({ patient: patient.reference, ...(patient.home_branch_id ? { branch: patient.home_branch_id } : {}) })
  const details = [
    { label: 'Phone', value: patient.phone ?? '—' },
    { label: 'Email', value: patient.email ?? '—' },
    { label: 'Date of birth', value: patient.date_of_birth ? fmtDate(patient.date_of_birth) : '—' },
    { label: 'Gender', value: patient.gender ?? '—' },
    { label: 'Payment type', value: patient.payment_type ?? '—' },
    { label: 'Home branch', value: patient.home_branch_name ?? '—' },
    { label: 'Registered', value: fmtDate(patient.created_at) },
  ]

  return (
    <div>
      <PageHeader
        eyebrow="Patient Journey"
        title={patientName(patient)}
        description={`Patient number ${patient.reference} · ${plans.length} treatment plan${plans.length === 1 ? '' : 's'} · ${journey.label}`}
        actions={
          <>
            <PatientDialog mode="edit" patient={patient} triggerLabel="Edit details" triggerVariant="secondary" returnTo={`/patients/${patient.id}`} />
            {canTreat ? <Link href={`/treatment-plans/new?${planQuery.toString()}`} className={btn.primary}>New treatment plan</Link> : null}
          </>
        }
      />
      <Flash sp={sp} />

      {!hasDetails ? (
        <Card className="mb-4 border-warning/40 bg-warning-bg/50 p-4">
          <p className="text-sm font-semibold text-foreground">This patient record only has a reference number</p>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-muted-foreground">
            It was created from another workflow such as an appointment or treatment plan. Use “Edit details” to add the patient’s name and contact details so staff can identify them across the journey.
          </p>
        </Card>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-[268px_minmax(0,1fr)] xl:grid-cols-[288px_minmax(0,1fr)]">
        <Card className="h-max p-5">
          <div className="flex flex-col items-center gap-3 text-center sm:flex-row sm:gap-4 sm:text-left lg:flex-col lg:gap-0 lg:text-center">
            <span className="flex size-16 shrink-0 items-center justify-center rounded-full bg-primary text-xl font-extrabold text-primary-foreground">{patientInitials(patient)}</span>
            <div>
              <h2 className="text-lg font-extrabold tracking-tight text-foreground">{patientName(patient)}</h2>
              <p className="font-mono text-xs text-muted-foreground">{patient.reference}</p>
              <Badge tone={journey.tone} className="mt-2">{journey.label}</Badge>
            </div>
          </div>
          <dl className="mt-4 grid grid-cols-1 gap-x-8 border-t border-border sm:grid-cols-2 lg:grid-cols-1">
            {details.map((d) => (
              <div key={d.label} className="flex items-start justify-between gap-3 border-b border-border py-2.5">
                <dt className="text-xs font-medium text-muted-foreground">{d.label}</dt>
                <dd className="max-w-[62%] break-words text-right text-sm font-semibold text-foreground">{d.value}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-4 flex flex-col gap-2">
            {canTreat ? <Link href={`/treatment-plans/new?${planQuery.toString()}`} className={`${btn.primary} w-full`}>New treatment plan</Link> : null}
            <Link href="/patients" className={`${btn.secondary} w-full`}>All patients</Link>
          </div>
        </Card>

        <div className="flex min-w-0 flex-col gap-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Treatment plans</p>
              <p className="mt-1 text-2xl font-extrabold tnum">{plans.length}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Total treatment value</p>
              <p className="mt-1 text-2xl font-extrabold tnum">{fmtValue(totalValue)}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completed value</p>
              <p className="mt-1 text-2xl font-extrabold tnum">{fmtValue(completedValue)}</p>
            </div>
          </div>

          <Card className="p-5">
            <SectionTitle
              title="Treatment journeys"
              description="Every treatment plan moves through the same six stages, from creation and presentation to the patient’s decision, booking, delivery and completion."
              action={<Link href="/treatment-plans" className={btn.ghost}>All treatment plans</Link>}
            />
            {plans.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="No treatment plans yet"
                  description="Create the first treatment plan for this patient to start their journey."
                  action={canTreat ? <Link href={`/treatment-plans/new?${planQuery.toString()}`} className={btn.primary}>New treatment plan</Link> : undefined}
                />
              </div>
            ) : (
              <ul className="mt-4 flex flex-col divide-y divide-border">
                {plans.map((plan) => (
                  <li key={plan.id} className="py-5 first:pt-0 last:pb-0">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-bold text-foreground">{plan.category}</p>
                          <Badge tone={statusBadgeTone(plan.status)}>{plan.status}</Badge>
                          <Badge tone={plan.priority === 'High' ? 'critical' : plan.priority === 'Low' ? 'neutral' : 'warning'}>{plan.priority} priority</Badge>
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          Presented {fmtDate(plan.plan_date)} · {plan.clinician_name ?? 'Unassigned clinician'} · {plan.branch_name}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="text-sm font-extrabold tnum text-foreground">{fmtValue(plan.value)}</span>
                        <Link href={`/treatment-plans/${plan.id}`} className="text-xs font-bold text-primary hover:underline">Open plan</Link>
                      </div>
                    </div>
                    <JourneyStepper status={plan.status} className="mt-4" />
                    {plan.expected_next_step || plan.notes ? (
                      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                        {plan.expected_next_step ? (
                          <>
                            <span className="font-semibold text-foreground">Next step:</span> {plan.expected_next_step}
                            {plan.expected_next_step_date ? ` · due ${fmtDate(plan.expected_next_step_date)}` : ''}
                          </>
                        ) : null}
                        {plan.notes ? <span className="mt-1 block">{plan.notes}</span> : null}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <div className="grid gap-5 lg:grid-cols-1 xl:grid-cols-2">
            <Card className="p-5">
              <SectionTitle title="Appointment history" description="Booked, attended and missed visits." action={<Link href="/appointments" className={btn.ghost}>Appointments</Link>} />
              {appointments.length === 0 ? (
                <p className="mt-4 rounded-xl bg-surface px-4 py-4 text-sm text-muted-foreground">No appointments recorded for this patient yet.</p>
              ) : (
                <ul className="mt-3 flex flex-col divide-y divide-border">
                  {appointments.map((a) => (
                    <li key={a.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="whitespace-nowrap text-sm font-semibold text-foreground">{fmtDate(a.scheduled_date)} · {a.scheduled_time}</p>
                        <p className="truncate text-xs text-muted-foreground">{a.staff_name ?? 'Unassigned clinician'}</p>
                      </div>
                      <Badge tone={statusBadgeTone(a.status)}>{a.status}</Badge>
                    </li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="p-5">
              <SectionTitle title="Follow-up history" description="Contacts made to keep treatment moving." action={<Link href="/follow-ups" className={btn.ghost}>Follow-ups</Link>} />
              {followUps.length === 0 ? (
                <p className="mt-4 rounded-xl bg-surface px-4 py-4 text-sm text-muted-foreground">No follow-ups recorded for this patient yet.</p>
              ) : (
                <ul className="mt-3 flex flex-col divide-y divide-border">
                  {followUps.map((f) => (
                    <li key={f.id} className="py-2.5">
                      <div className="flex items-start justify-between gap-3">
                        <p className="text-sm font-semibold text-foreground">{f.type}</p>
                        <Badge tone={statusBadgeTone(f.status)}>{f.status}</Badge>
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Due {fmtDate(f.due_date)}{f.outcome ? ` · Outcome: ${f.outcome}` : ''}
                      </p>
                      {f.reason ? <p className="mt-0.5 text-xs text-muted-foreground">{f.reason}</p> : null}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="p-5">
            <SectionTitle
              title="Specialised tracking"
              description="Multi-session root canal treatment and orthodontic cases for this patient."
              action={<><Link href="/root-canal" className={btn.ghost}>Root canal tracker</Link><Link href="/braces" className={btn.ghost}>Braces tracker</Link></>}
            />
            {rootCanal.length === 0 && braces.length === 0 ? (
              <p className="mt-4 rounded-xl bg-surface px-4 py-4 text-sm text-muted-foreground">
                No specialised tracking cases for this patient{canTrack ? '. Start a case from the tracker when treatment begins.' : '.'}
              </p>
            ) : (
              <ul className="mt-3 flex flex-col divide-y divide-border">
                {rootCanal.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="text-sm font-semibold text-foreground">Root canal · tooth {c.tooth_number}</p>
                      <p className="text-xs text-muted-foreground">
                        {c.sessions_done} of {c.planned_sessions} sessions logged{c.next_session_date ? ` · next ${fmtDate(c.next_session_date)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone="primary">Root canal</Badge>
                      <Badge tone={statusBadgeTone(c.status)}>{c.status}</Badge>
                    </div>
                  </li>
                ))}
                {braces.map((c) => {
                  const monthsIn = monthsBetween(c.treatment_start_date, new Date().toISOString().slice(0, 10))
                  return (
                    <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                      <div>
                        <p className="text-sm font-semibold text-foreground">Braces · {c.current_stage}</p>
                        <p className="text-xs text-muted-foreground">
                          Month {Math.min(monthsIn, c.expected_duration_months)} of {c.expected_duration_months} · {c.visits_done} review visit{c.visits_done === 1 ? '' : 's'} logged
                          {c.next_review_date ? ` · next review ${fmtDate(c.next_review_date)}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone="primary">Braces</Badge>
                        <Badge tone={statusBadgeTone(c.status)}>{c.status}</Badge>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
