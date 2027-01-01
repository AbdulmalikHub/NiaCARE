import Link from 'next/link'
import { allowedBranchIds, requirePermission } from '@/lib/auth'
import { all, inClause } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { one, type SP } from '@/lib/params'
import { patientName } from '@/lib/patients'
import { logRootCanalSession, startRootCanalCase } from '@/app/actions/specialised'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, EmptyState, PageHeader, SectionTitle, TableShell, btn, statusBadgeTone } from '@/components/ui'

type CaseRow = {
  id: string
  patient_ref: string
  patient_id: string | null
  first_name: string | null
  last_name: string | null
  tooth_number: string
  planned_sessions: number
  next_session_date: string | null
  status: string
  notes: string | null
  created_at: string
  completed_at: string | null
  sessions_done: number
}
type SessionRow = { id: string; case_id: string; session_number: number; session_date: string; procedure_done: string; next_session_date: string | null; provider_name: string | null }

export default async function RootCanalPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('specialised.manage')
  const sp = await searchParams
  const today = todayStr()
  const allowed = allowedBranchIds(user)
  const branchIds = allowed.length ? allowed : ['__none__']
  const branchClause = inClause('rc.branch_id', branchIds)

  const cases = all<CaseRow>(
    `SELECT rc.id, rc.patient_ref, rc.tooth_number, rc.planned_sessions, rc.next_session_date, rc.status, rc.notes, rc.created_at, rc.completed_at,
       p.id AS patient_id, p.first_name, p.last_name,
       (SELECT COUNT(*) FROM root_canal_sessions s WHERE s.case_id = rc.id) AS sessions_done
     FROM root_canal_cases rc
     LEFT JOIN patients p ON p.reference = rc.patient_ref AND p.practice_id = rc.practice_id
     WHERE rc.practice_id = ? AND ${branchClause.sql}
     ORDER BY CASE rc.status WHEN 'Active' THEN 0 ELSE 1 END, COALESCE(rc.next_session_date, '9999-12-31') ASC, rc.completed_at DESC`,
    user.practiceId, ...branchClause.params,
  )

  const caseIds = cases.map((c) => c.id)
  const sessions = caseIds.length
    ? all<SessionRow>(
        `SELECT s.id, s.case_id, s.session_number, s.session_date, s.procedure_done, s.next_session_date, u.full_name AS provider_name
         FROM root_canal_sessions s LEFT JOIN users u ON u.id = s.provider_id
         WHERE s.case_id IN (${caseIds.map(() => '?').join(', ')}) ORDER BY s.session_number`,
        ...caseIds,
      )
    : []
  const sessionsByCase = new Map<string, SessionRow[]>()
  for (const s of sessions) {
    const list = sessionsByCase.get(s.case_id) ?? []
    list.push(s)
    sessionsByCase.set(s.case_id, list)
  }

  const patients = all<{ id: string; reference: string; first_name: string | null; last_name: string | null }>(
    `SELECT id, reference, first_name, last_name FROM patients WHERE practice_id = ? AND (home_branch_id IN (${branchIds.map(() => '?').join(', ')}) OR home_branch_id IS NULL)
     ORDER BY last_name, first_name LIMIT 400`,
    user.practiceId, ...branchIds,
  )
  const plans = all<{ id: string; patient_ref: string; category: string; plan_date: string }>(
    `SELECT id, patient_ref, category, plan_date FROM treatment_plans WHERE practice_id = ? AND ${inClause('branch_id', branchIds).sql}
     AND category IN ('Endodontic','Restorative') ORDER BY plan_date DESC LIMIT 120`,
    user.practiceId, ...inClause('branch_id', branchIds).params,
  )

  const active = cases.filter((c) => c.status === 'Active')
  const completed = cases.filter((c) => c.status === 'Completed')
  const overdue = active.filter((c) => c.next_session_date !== null && c.next_session_date < today)
  const nextDate = textOr(one(sp, 'next'), addDays(today, 14))

  return (
    <div>
      <PageHeader
        eyebrow="Specialised Tracking"
        title="Root Canal Tracker"
        description="Follow every multi-session root canal case by tooth, session and next appointment. Overdue sessions sit at the top so the clinical team can act before treatment stalls."
        actions={<Link href="/patients" className={btn.secondary}>Patients</Link>}
      />
      <Flash sp={sp} />

      <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Active cases</p><p className="mt-1 text-2xl font-extrabold tnum">{active.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Completed cases</p><p className="mt-1 text-2xl font-extrabold tnum">{completed.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sessions overdue</p><p className={`mt-1 text-2xl font-extrabold tnum ${overdue.length > 0 ? 'text-danger' : ''}`}>{overdue.length}</p></div>
        <div className="card p-4"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Sessions logged</p><p className="mt-1 text-2xl font-extrabold tnum">{sessions.length}</p></div>
      </div>

      <Card className="mb-5 p-5">
        <details>
          <summary className={`${btn.primary} cursor-pointer list-none`}>Start a root canal case</summary>
          <div className="mt-4">
            <SectionTitle title="New case" description="Open a tracking case when endodontic treatment starts. Each session is logged against the case until the final session closes it." />
            <form action={startRootCanalCase} className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              <input type="hidden" name="returnTo" value="/root-canal" />
              <div>
                <label htmlFor="rc-patient" className="label">Patient</label>
                <select id="rc-patient" name="patient_id" required className="field" defaultValue="">
                  <option value="" disabled>Select patient</option>
                  {patients.map((p) => <option key={p.id} value={p.id}>{patientName(p)} ({p.reference})</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="rc-tooth" className="label">Tooth number</label>
                <input id="rc-tooth" name="tooth_number" required inputMode="numeric" pattern="\d{2}" placeholder="36" className="field font-mono" />
              </div>
              <div>
                <label htmlFor="rc-planned" className="label">Planned sessions</label>
                <input id="rc-planned" name="planned_sessions" type="number" min={1} max={12} defaultValue={3} required className="field tnum" />
              </div>
              <div>
                <label htmlFor="rc-next" className="label">Next session date</label>
                <input id="rc-next" name="next_session_date" type="date" defaultValue={nextDate} className="field" />
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="rc-plan" className="label">Linked treatment plan <span className="font-normal normal-case">(optional)</span></label>
                <select id="rc-plan" name="treatment_plan_id" className="field" defaultValue="">
                  <option value="">Not linked to a plan</option>
                  {plans.map((p) => <option key={p.id} value={p.id}>{p.patient_ref} · {p.category} · {fmtDate(p.plan_date)}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label htmlFor="rc-notes" className="label">Notes <span className="font-normal normal-case">(optional)</span></label>
                <input id="rc-notes" name="notes" placeholder="Diagnosis, canals identified, consent" className="field" />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <SubmitButton pendingLabel="Starting case…">Start case</SubmitButton>
              </div>
            </form>
          </div>
        </details>
      </Card>

      {cases.length === 0 ? (
        <EmptyState title="No root canal cases yet" description="Start a case above when a patient begins multi-session endodontic treatment." />
      ) : (
        <div className="flex flex-col gap-4">
          {cases.map((c) => {
            const caseSessions = sessionsByCase.get(c.id) ?? []
            const isOverdue = c.status === 'Active' && c.next_session_date !== null && c.next_session_date < today
            const nextNumber = Math.min(c.sessions_done + 1, c.planned_sessions)
            const pct = Math.min(100, Math.round((c.sessions_done / Math.max(1, c.planned_sessions)) * 100))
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
                      <Badge tone="primary">Tooth {c.tooth_number}</Badge>
                      {isOverdue ? <Badge tone="critical">Session overdue</Badge> : null}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {c.sessions_done} of {c.planned_sessions} sessions logged
                      {c.status === 'Active'
                        ? ` · next session ${c.next_session_date ? fmtDate(c.next_session_date) : 'not scheduled'}`
                        : ` · completed ${fmtDate(c.completed_at)}`}
                    </p>
                  </div>
                  <Badge tone={statusBadgeTone(c.status)}>{c.status}</Badge>
                </div>

                <div className="px-5 pt-4">
                  <div className="h-2 w-full overflow-hidden rounded-full bg-surface" role="img" aria-label={`${pct} percent of planned sessions logged`}>
                    <div className={`h-full rounded-full ${isOverdue ? 'bg-danger' : 'bg-primary'}`} style={{ width: `${pct}%` }} />
                  </div>
                  {c.notes ? <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{c.notes}</p> : null}
                </div>

                <div className="px-5 pb-5 pt-4">
                  {caseSessions.length > 0 ? (
                    <TableShell>
                      <table className="tbl">
                        <thead><tr><th>Session</th><th>Date</th><th>Provider</th><th>Procedure done</th><th>Next session</th></tr></thead>
                        <tbody>
                          {caseSessions.map((s) => (
                            <tr key={s.id}>
                              <td className="font-semibold tnum">#{s.session_number}</td>
                              <td className="whitespace-nowrap">{fmtDate(s.session_date)}</td>
                              <td className="whitespace-nowrap text-xs">{s.provider_name ?? '—'}</td>
                              <td>{s.procedure_done}</td>
                              <td className="whitespace-nowrap">{s.next_session_date ? fmtDate(s.next_session_date) : 'Final session'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </TableShell>
                  ) : (
                    <p className="rounded-xl bg-surface px-4 py-3 text-sm text-muted-foreground">No sessions logged yet. Record the first session once it has taken place.</p>
                  )}

                  {c.status === 'Active' ? (
                    <details className="mt-4">
                      <summary className={`${btn.lime} cursor-pointer list-none`}>Log session {nextNumber}</summary>
                      <form action={logRootCanalSession} className="mt-4 grid gap-4 rounded-xl bg-surface/70 p-4 sm:grid-cols-2 lg:grid-cols-3">
                        <input type="hidden" name="case_id" value={c.id} />
                        <input type="hidden" name="returnTo" value="/root-canal" />
                        <div>
                          <label htmlFor={`rcs-date-${c.id}`} className="label">Session date</label>
                          <input id={`rcs-date-${c.id}`} name="session_date" type="date" defaultValue={today} max={today} required className="field" />
                        </div>
                        <div>
                          <label htmlFor={`rcs-next-${c.id}`} className="label">Next session date</label>
                          <input id={`rcs-next-${c.id}`} name="next_session_date" type="date" defaultValue={addDays(today, 14)} className="field" />
                        </div>
                        <div>
                          <label htmlFor={`rcs-final-${c.id}`} className="label">Is this the final session?</label>
                          <select id={`rcs-final-${c.id}`} name="final" defaultValue={nextNumber >= c.planned_sessions ? 'yes' : 'no'} className="field">
                            <option value="no">No, more sessions needed</option>
                            <option value="yes">Yes, close the case as completed</option>
                          </select>
                        </div>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <label htmlFor={`rcs-proc-${c.id}`} className="label">Procedure done</label>
                          <input id={`rcs-proc-${c.id}`} name="procedure_done" required placeholder="e.g. Canal cleaning and shaping" className="field" />
                        </div>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <label htmlFor={`rcs-notes-${c.id}`} className="label">Notes <span className="font-normal normal-case">(optional)</span></label>
                          <input id={`rcs-notes-${c.id}`} name="notes" placeholder="Patient tolerance, medication, follow-up instructions" className="field" />
                        </div>
                        <div className="sm:col-span-2 lg:col-span-3">
                          <SubmitButton pendingLabel="Saving session…">Save session</SubmitButton>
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

function textOr(value: string | undefined, fallback: string) {
  return value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : fallback
}
