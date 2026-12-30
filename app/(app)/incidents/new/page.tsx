import Link from 'next/link'
import type { Metadata } from 'next'
import { branchOptions, requirePermission } from '@/lib/auth'
import { todayStr } from '@/lib/dates'
import { INCIDENT_CATEGORIES, INCIDENT_SEVERITIES } from '@/lib/constants'
import { reportIncident } from '@/app/actions/ops'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Card, PageHeader, btn } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Report incident · NiaCare' }

export default async function NewIncidentPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('safety.manage')
  const sp = await searchParams
  const branches = branchOptions(user)
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Report a patient safety incident"
        description="Record what happened, the immediate response and whether a corrective action is required. Serious incidents notify the Owner, Practice Manager and IPC lead as soon as the report is saved."
        actions={<Link href="/incidents" className={btn.secondary}>All incidents</Link>}
      />
      <Flash sp={sp} />
      <Card className="p-6">
        <form action={reportIncident} className="grid gap-5 sm:grid-cols-2">
          <div>
            <label htmlFor="branch_id" className="label">Branch</label>
            <select id="branch_id" name="branch_id" required className="field" defaultValue={branches.length === 1 ? branches[0].id : ''}>
              <option value="" disabled>Select branch</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="category" className="label">Incident category</label>
            <select id="category" name="category" required className="field" defaultValue="">
              <option value="" disabled>Select category</option>
              {INCIDENT_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="occurred_date" className="label">Date occurred</label>
            <input id="occurred_date" type="date" name="occurred_date" required max={todayStr()} defaultValue={todayStr()} className="field" />
          </div>
          <div>
            <label htmlFor="occurred_time" className="label">Time occurred</label>
            <input id="occurred_time" type="time" name="occurred_time" required defaultValue="10:00" className="field" />
          </div>
          <div>
            <label htmlFor="severity" className="label">Severity</label>
            <select id="severity" name="severity" required className="field" defaultValue="Moderate">
              {INCIDENT_SEVERITIES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <p className="mt-1 text-xs text-muted-foreground">Serious and High incidents require an investigation before closure.</p>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm">
              <input type="checkbox" name="corrective_action_required" className="size-4 accent-[var(--primary)]" />
              Corrective action is required
            </label>
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="description" className="label">What happened?</label>
            <textarea id="description" name="description" rows={4} required className="field" placeholder="Factual description — who, what, when, where, and the outcome for the patient." />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="immediate_response" className="label">Immediate response</label>
            <textarea id="immediate_response" name="immediate_response" rows={2} className="field" placeholder="What was done straight away to keep the patient safe." />
          </div>
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <SubmitButton pendingLabel="Reporting incident…">Submit incident report</SubmitButton>
            <Link href="/incidents" className={btn.ghost}>Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  )
}
