import Link from 'next/link'
import { branchOptions, can, requirePermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { todayStr } from '@/lib/dates'
import { patientIdByRef } from '@/lib/patients'
import { one, type SP } from '@/lib/params'
import { PRIORITIES, TREATMENT_CATEGORIES } from '@/lib/constants'
import { createTreatmentPlan } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Card, PageHeader, btn } from '@/components/ui'

export default async function NewTreatmentPlanPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('treatment.manage')
  const sp = await searchParams
  const presetPatientRef = one(sp, 'patient') ?? ''
  const presetBranch = one(sp, 'branch') ?? ''
  const patient = presetPatientRef
    ? get<{ reference: string; first_name: string | null; last_name: string | null }>(
        'SELECT reference, first_name, last_name FROM patients WHERE practice_id = ? AND reference = ?', user.practiceId, presetPatientRef.toUpperCase(),
      )
    : undefined
  const patientRecordId = patient ? patientIdByRef(user.practiceId, [patient.reference]).get(patient.reference) : undefined
  const branches = branchOptions(user)
  const clinicians = all<{ id: string; full_name: string; role: string }>(
    `SELECT id, full_name, role FROM users WHERE practice_id = ? AND role IN ('dentist','manager') AND is_active = 1 ORDER BY CASE role WHEN 'dentist' THEN 0 ELSE 1 END, full_name`, user.practiceId,
  )
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="New treatment plan"
        description="Record a presented treatment plan. Once saved it enters the Presented state and appears in the clinician’s task list and treatment intelligence."
        actions={<Link href={patientRecordId ? `/patients/${patientRecordId}` : '/treatment-plans'} className={btn.secondary}>{patientRecordId ? 'Back to patient' : 'Back to plans'}</Link>}
      />
      <Card className="p-6">
        <form action={createTreatmentPlan} className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="patient_ref" className="label">Patient reference</label>
            <input id="patient_ref" name="patient_ref" required placeholder="PT-1001" className="field font-mono" autoComplete="off" defaultValue={patient?.reference ?? presetPatientRef} />
            <p className="mt-1 text-xs text-muted-foreground">
              {patient
                ? `Creating a plan for ${patient.first_name ?? ''} ${patient.last_name ?? ''}`.trim() + ` (${patient.reference}).`
                : 'Use the patient number shown on the patient record, for example PT-1001.'}
            </p>
          </div>
          <div>
            <label htmlFor="branch_id" className="label">Facility</label>
            <select id="branch_id" name="branch_id" required className="field" defaultValue={presetBranch && branches.some((b) => b.id === presetBranch) ? presetBranch : branches.length === 1 ? branches[0].id : ''}>
              <option value="" disabled>Select facility</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="plan_date" className="label">Date presented</label>
            <input id="plan_date" name="plan_date" type="date" required defaultValue={todayStr()} max={todayStr()} className="field" />
          </div>
          <div>
            <label htmlFor="category" className="label">Treatment category</label>
            <select id="category" name="category" required className="field" defaultValue="">
              <option value="" disabled>Select category</option>
              {TREATMENT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="value" className="label">Treatment value (KES)</label>
            <input id="value" name="value" type="number" min="0" step="500" required placeholder="250000" className="field tnum" />
          </div>
          <div>
            <label htmlFor="priority" className="label">Priority</label>
            <select id="priority" name="priority" className="field" defaultValue="Medium">
              {PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="assigned_clinician_id" className="label">Responsible clinician</label>
            <select id="assigned_clinician_id" name="assigned_clinician_id" className="field" defaultValue={can(user, 'treatment.view_all') ? user.id : user.id}>
              {clinicians.map((c) => <option key={c.id} value={c.id}>{c.full_name}{c.id === user.id ? ' (you)' : ''}</option>)}
              {!clinicians.some((c) => c.id === user.id) ? <option value={user.id}>{user.fullName}</option> : null}
            </select>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="notes" className="label">Notes (optional)</label>
            <textarea id="notes" name="notes" rows={3} className="field" placeholder="What was discussed with the patient about options, risks and costs." />
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <SubmitButton pendingLabel="Saving plan…">Save treatment plan</SubmitButton>
            <Link href="/treatment-plans" className={btn.ghost}>Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  )
}
