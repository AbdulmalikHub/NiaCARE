import Link from 'next/link'
import type { Metadata } from 'next'
import { branchOptions, requirePermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { addDays, todayStr } from '@/lib/dates'
import { ACTION_PRIORITIES, ACTION_SOURCES, MODULES } from '@/lib/constants'
import { createAction } from '@/app/actions/management'
import { SubmitButton } from '@/components/form'
import { Card, PageHeader, btn } from '@/components/ui'
import { one, periodFrom, type SP } from '@/lib/params'

export const metadata: Metadata = { title: 'New management action · NiaCare' }

export default async function NewActionPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('actions.manage')
  const sp = await searchParams
  const branches = branchOptions(user)
  const people = all<{ id: string; full_name: string; role: string }>(`SELECT id, full_name, role FROM users WHERE practice_id = ? AND is_active = 1 ORDER BY full_name`, user.practiceId)
  const prefillTitle = one(sp, 'prefill_title') ?? ''
  const prefillDescription = one(sp, 'prefill_description') ?? ''
  const moduleParam = one(sp, 'module') ?? ''
  const sourceParam = one(sp, 'source') ?? ''
  const priorityParam = one(sp, 'priority') ?? 'Medium'
  const sourceRef = one(sp, 'source_ref') ?? ''
  const period = periodFrom(sp)
  const goBack = one(sp, 'returnTo') ?? (moduleParam ? `/intelligence/${moduleParam}` : '/actions')

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        eyebrow="Management Action Centre"
        title="Create a management action"
        description="Assign one responsible person, agree a due date and define the expected improvement so the action can be verified rather than just closed."
        actions={<Link href={goBack} className={btn.secondary}>Cancel</Link>}
      />
      <Card className="p-6">
        <form action={createAction} className="grid gap-5 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="title" className="label">Action title</label>
            <input id="title" name="title" required minLength={5} defaultValue={prefillTitle} className="field" placeholder="e.g. Reduce no-show rate with reminder calls" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="description" className="label">What needs to happen</label>
            <textarea id="description" name="description" rows={4} defaultValue={prefillDescription} className="field" placeholder="Specific steps, owner context and evidence the action is complete." />
          </div>
          <div>
            <label htmlFor="source" className="label">Source</label>
            <select id="source" name="source" className="field" defaultValue={sourceParam || 'Intelligence insight'}>
              {ACTION_SOURCES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="module" className="label">Intelligence card</label>
            <select id="module" name="module" className="field" defaultValue={moduleParam}>
              <option value="">Not linked to a card</option>
              {MODULES.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="branch_id" className="label">Branch</label>
            <select id="branch_id" name="branch_id" className="field" defaultValue="">
              <option value="">Practice-wide (all branches)</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="responsible_id" className="label">Responsible person</label>
            <select id="responsible_id" name="responsible_id" className="field" defaultValue="">
              <option value="">Unassigned — assign later</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.full_name} · {p.role.replace('_', ' ')}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="priority" className="label">Priority</label>
            <select id="priority" name="priority" className="field" defaultValue={priorityParam}>
              {ACTION_PRIORITIES.map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="due_date" className="label">Due date</label>
            <input id="due_date" type="date" name="due_date" min={todayStr()} defaultValue={addDays(todayStr(), 14)} className="field" />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="expected_improvement" className="label">Expected improvement</label>
            <input id="expected_improvement" name="expected_improvement" className="field" placeholder="e.g. No-show rate below 8% for two consecutive months" />
            <p className="mt-1 text-xs text-muted-foreground">Stated in measurable terms so the result can be verified against the intelligence card for {period.label} and later periods.</p>
          </div>
          <input type="hidden" name="source_ref" value={sourceRef} />
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <SubmitButton pendingLabel="Creating action…">Create management action</SubmitButton>
            <Link href={goBack} className={btn.ghost}>Cancel</Link>
          </div>
        </form>
      </Card>
    </div>
  )
}
