import Link from 'next/link'
import { allowedBranchIds, requirePermission } from '@/lib/auth'
import { all, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { BRACES_STAGES } from '@/lib/constants'
import type { SP } from '@/lib/params'
import { monthsBetween, patientName } from '@/lib/patients'
import { logBracesVisit, startBracesCase } from '@/app/actions/specialised'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, TableShell, btn, statusBadgeTone } from '@/components/ui'

type CaseRow = {
  id: string
  patient_ref: string
  patient_id: string | null
  first_name: string | null
  last_name: string | null
  treatment_start_date: string
  expected_duration_months: number
  current_stage: string
  next_review_date: string | null
  status: string
  notes: string | null
  completed_at: string | null
  visits_done: number
}
type VisitRow = { id: string; case_id: string; visit_date: string; adjustment_performed: string; next_review_date: string | null; provider_name: string | null }

export default async function BracesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('specialised.manage')
  const sp = await searchParams
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const branchIds = allowed.length ? allowed : ['__none__']
  const branchClause = inClause('bc.branch_id', branchIds)

  const cases = all<CaseRow>(
    `SELECT bc.id, bc.patient_ref, bc.treatment_start_date, bc.expected_duration_months, bc.current_stage, bc.next_review_date, bc.status, bc.notes, bc.completed_at,
       p.id AS patient_id, p.first_name, p.last_name,
       (SELECT COUNT(*) FROM braces_visits v WHERE v.case_id = bc.id) AS visits_done
     FROM braces_cases bc
     LEFT JOIN patients p ON p.reference = bc.patient_ref AND p.practice_id = bc.practice_id
     WHERE bc.practice_id = ? AND ${branchClause.sql}
     ORDER BY CASE bc.status WHEN 'Active' THEN 0 ELSE 1 END, COALESCE(bc.next_review_date, '9999-12-31') ASC, bc.completed_at DESC`,
    user.practiceId, ...branchClause.params,
  )

  const caseIds = cases.map((c) => c.id)
  const visits = caseIds.length
    ? all<VisitRow>(
        `SELECT v.id, v.case_id, v.visit_date, v.adjustment_performed, v.next_review_date, u.full_name AS provider_name
         FROM braces_visits v LEFT JOIN users u ON u.id = v.provider_id
         WHERE v.case_id IN (${caseIds.map(() => '?').join(', ')}) ORDER BY v.visit_date, v.created_at`,
        ...caseIds,
      )
    : []
  const visitsByCase = new Map<string, VisitRow[]>()
  for (const v of visits) {
    const list = visitsByCase.get(v.case_id) ?? []
    list.push(v)
    visitsByCase.set(v.case_id, list)
  }

  const patients = all<{ id: string; reference: string; first_name: string | null; last_name: string | null }>(
    `SELECT id, reference, first_name, last_name FROM patients WHERE practice_id = ? AND (home_branch_id IN (${branchIds.map(() => '?').join(', ')}) OR home_branch_id IS NULL)
     ORDER BY last_name, first_name LIMIT 400`,
    user.practiceId, ...branchIds,
  )
  const plans = all<{ id: string; patient_ref: string; category: string; plan_date: string }>(
    `SELECT id, patient_ref, category, plan_date FROM treatment_plans WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}
     AND category = 'Orthodontic' ORDER BY plan_date DESC LIMIT 120`,
    user.practiceId, ...inClause('branch_id', branchIds).params,
  )

  const active = cases.filter((c) => c.status === 'Active')
  const completed = cases.filter((c) => c.status === 'Completed')
  const overdue = active.filter((c) => c.next_review_date !== null && c.next_review_date < today)

  return (
    <div>
      <PageHeader
        eyebrow="Specialised Tracking"
        title="Braces Tracker"
        description="Follow orthodontic cases through their stages and monthly review cycle. Progress is measured against the expected treatment duration so overdue reviews are visible immediately."
        actions={<Link href="/patients" className={btn.secondary}>Patients</Link>}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Active cases</p><p className="mt-1 text-2xl font-extrabold tnum">{active.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completed cases</p><p className="mt-1 text-2xl font-extrabold tnum">{completed.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Reviews overdue</p><p className={`mt-1 text-2xl font-extrabold tnum ${overdue.length > 0 ? 'text-danger' : ''}`}>{overdue.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Visits logged</p><p className="mt-1 text-2xl font-extrabold tnum">{visits.length}</p></div>
      </div>

      <Card className="mb-5 p-5">
        <details>
          <summary className={`${btn.primary} cursor-pointer list-none`}>Start a braces case</summary>
          <div className="mt-4">
            <SectionTitle title="New case" description="Open a tracking case when orthodontic treatment starts. Each review visit records the adjustment and updates the stage and next review date." />
            <form action={startBracesCase} className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <input type="hidden" name="returnTo" value="/braces" />
              <div className="lg:col-span-2">
                <label htmlFor="bc-patient" className="label">Patient</label>
                <select id="bc-patient" name="patient_id" required className="field" defaultValue="">
                  <option value="" disabled>Select patient</option>
                  {patients.map((p) => <option key={p.id} value={p.id}>{patientName(p)} ({p.reference})</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="bc-plan" className="label">Linked treatment plan <span className="font-normal normal-case">(optional)</span></label>
                <select id="bc-plan" name="treatment_plan_id" className="field" defaultValue="">
                  <option value="">Not linked to a plan</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.patient_ref} · {fmtDate(p.plan_date)}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="bc-start" className="label">Treatment start date</label>
                <input id="bc-start" name="treatment_start_date" type="date" defaultValue={today} max={today} required className="field" />
              </div>
              <div>
                <label htmlFor="bc-duration" className="label">Expected duration (months)</label>
                <input id="bc-duration" name="expected_duration_months" type="number" min={3} max={48} defaultValue={18} required className="field tnum" />
              </div>
              <div>
                <label htmlFor="bc-stage" className="label">Current stage</label>
                <input id="bc-stage" name="current_stage" list="braces-stages" required defaultValue={BRACES_STAGES[0]} className="field" />
                <datalist id="braces-stages">
                  {BRACES_STAGES.map((s) => <option key={s} value={s} />)}
                </datalist>
              </div>
              <div>
                <label htmlFor="bc-review" className="label">Next review date</label>
                <input id="bc-review" name="next_review_date" type="date" defaultValue={addDays(today, 30)} className="field" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="bc-notes" className="label">Notes <span className="font-normal normal-case">(optional)</span></label>
                <input id="bc-notes" name="notes" placeholder="Appliance type, bite assessment, consent" className="field" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <SubmitButton pendingLabel="Starting case…">Start case</SubmitButton>
              </div>
            </form>
          </div>
        </details>
      </Card>

      {cases.length === 0 ? (
        <EmptyState title="No braces cases yet" description="Start a case above when a patient begins orthodontic treatment." />
      ) : (
        <div className="flex flex-col gap-4">
          {cases.map((c) => {
            const caseVisits = visitsByCase.get(c.id) ?? []
            const isOverdue = c.status === 'Active' && c.next_review_date !== null && c.next_review_date < today
            const monthsIn = Math.max(0, monthsBetween(c.treatment_start_date, today))
            const pct = Math.min(100, Math.round((monthsIn / Math.max(1, c.expected_duration_months)) * 100))
            return (
              <Card key={c.id} className="overflow-hidden">
                <div className="flex flex-wrap items-start justify-between gap-3 px-5 pt-5">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      {c.patient_id ? (
                        <Link href={`/patients/${c.patient_id}`} className="text-base font-bold text-foreground hover:text-primary hover:underline">
                          {patientName(c)}
                        </Link>
                      ) : (
                        <span className="text-base font-bold text-foreground">{patientName(c)}</span>
                      )}
                      <span className="font-mono text-xs text-muted-foreground">{c.patient_ref}</span>
                      <Badge tone="primary">{c.current_stage}</Badge>
                      {isOverdue ? <Badge tone="critical">Review overdue</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Started {fmtDate(c.treatment_start_date)} · month {Math.min(monthsIn, c.expected_duration_months)} of {c.expected_duration_months}
                      {c.status === 'Active'
                        ? ` · next review ${c.next_review_date ? fmtDate(c.next_review_date) : 'not scheduled'}`
                        : ` · completed ${fmtDate(c.completed_at)}`}
                    </p>
                  </div>
                  <Badge tone={statusBadgeTone(c.status)}>{c.status}</Badge>
                </div>

                <div className="px-5 pt-4">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface" role="img" aria-label={`${pct} percent of expected treatment duration elapsed`}>
                    <div className={`h-full rounded-full ${isOverdue ? 'bg-danger' : 'bg-lime'}`} style={{ width: `${pct}%` }} />
                  </div>
                  {c.notes ? <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{c.notes}</p> : null}
                </div>

                <div className="px-5 pb-5 pt-4">
                  {caseVisits.length > 0 ? (
                    <TableShell>
                      <table className="tbl">
                        <thead><tr><th>Date</th><th>Provider</th><th>Adjustment performed</th><th>Next review</th></tr></thead>
                        <tbody>
                          {caseVisits.map((v) => (
                            <tr key={v.id}>
                              <td className="whitespace-nowrap font-semibold">{fmtDate(v.visit_date)}</td>
                              <td className="whitespace-nowrap text-xs">{v.provider_name ?? '—'}</td>
                              <td>{v.adjustment_performed}</td>
                              <td className="whitespace-nowrap">{v.next_review_date ? fmtDate(v.next_review_date) : 'Final visit'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableShell>
                  ) : (
                    <p className="rounded-xl bg-surface px-4 py-3 text-sm text-muted-foreground">No review visits logged yet. Record the first review once it has taken place.</p>
                  )}

                  {c.status === 'Active' ? (
                    <details className="mt-4">
                      <summary className={`${btn.lime} cursor-pointer list-none`}>Log review visit</summary>
                      <form action={logBracesVisit} className="mt-4 grid gap-4 rounded-xl bg-surface/70 p-4 sm:grid-cols-2 lg:grid-cols-3">
                        <input type="hidden" name="case_id" value={c.id} />
                        <input type="hidden" name="returnTo" value="/braces" />
                        <div>
                          <label htmlFor={`bv-date-${c.id}`} className="label">Visit date</label>
                          <input id={`bv-date-${c.id}`} name="visit_date" type="date" defaultValue={today} max={today} required className="field" />
                        </div>
                        <div>
                          <label htmlFor={`bv-stage-${c.id}`} className="label">Current stage</label>
                          <input id={`bv-stage-${c.id}`} name="current_stage" list="braces-stages" defaultValue={c.current_stage} required className="field" />
                        </div>
                        <div>
                          <label htmlFor={`bv-next-${c.id}`} className="label">Next review date</label>
                          <input id={`bv-next-${c.id}`} name="next_review_date" type="date" defaultValue={addDays(today, 30)} className="field" />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`bv-adj-${c.id}`} className="label">Adjustment performed</label>
                          <input id={`bv-adj-${c.id}`} name="adjustment_performed" required placeholder="e.g. Archwire tension adjustment" className="field" />
                        </div>
                        <div>
                          <label htmlFor={`bv-final-${c.id}`} className="label">Close the case?</label>
                          <select id={`bv-final-${c.id}`} name="final" defaultValue="no" className="field">
                            <option value="no">No, continue treatment</option>
                            <option value="yes">Yes, braces removed — mark completed</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <label htmlFor={`bv-notes-${c.id}`} className="label">Notes <span className="font-normal normal-case">(optional)</span></label>
                          <input id={`bv-notes-${c.id}`} name="notes" placeholder="Patient progress, discomfort, next appointment instructions" className="field" />
                        </div>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <SubmitButton pendingLabel="Saving visit…">Save visit</SubmitButton>
                        </div>
                      </form>
                    </details>
                  ) : null}
                </div>
              </Card>
            )
          })}
        </div>
      )}
    </div>
  )
}
