import type { Metadata } from 'next'
import { requirePermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { savePractice, saveBranch } from '@/app/actions/admin'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, SectionTitle, Stat, btn } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Practice & Branches · NiaCare' }

export default async function PracticePage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('practice.manage')
  const sp = await searchParams
  const practice = get<{ id: string; name: string; code: string; email: string | null; phone: string | null; address: string | null; created_at: string }>(
    'SELECT id, name, code, email, phone, address, created_at FROM practices WHERE id = ?', user.practiceId,
  )!
  const branches = all<{ id: string; name: string; code: string; address: string | null; phone: string | null; is_active: number; created_at: string }>(
    'SELECT id, name, code, address, phone, is_active, created_at FROM branches WHERE practice_id = ? ORDER BY created_at, name', user.practiceId,
  )
  const today = todayStr()
  const stats = {
    users: get<{ c: number }>('SELECT COUNT(*) AS c FROM users WHERE practice_id = ? AND is_active = 1', user.practiceId)?.c ?? 0,
    patients: get<{ c: number }>('SELECT COUNT(*) AS c FROM patients WHERE practice_id = ?', user.practiceId)?.c ?? 0,
    plans: get<{ c: number }>('SELECT COUNT(*) AS c FROM treatment_plans WHERE practice_id = ?', user.practiceId)?.c ?? 0,
    appointments: get<{ c: number }>('SELECT COUNT(*) AS c FROM appointments WHERE practice_id = ?', user.practiceId)?.c ?? 0,
  }
  const branchStats = new Map(branches.map((b) => [b.id, {
    staff: get<{ c: number }>(`SELECT COUNT(*) AS c FROM user_branches ub JOIN users u ON u.id = ub.user_id WHERE ub.branch_id = ? AND u.is_active = 1`, b.id)?.c ?? 0,
    activePlans: get<{ c: number }>(`SELECT COUNT(*) AS c FROM treatment_plans WHERE branch_id = ? AND status IN ('Presented','Accepted','Partially accepted','Scheduled','Started')`, b.id)?.c ?? 0,
    appts30: get<{ c: number }>(`SELECT COUNT(*) AS c FROM appointments WHERE branch_id = ? AND scheduled_date BETWEEN ? AND ?`, b.id, addDays(today, -30), today)?.c ?? 0,
    overdueFollowUps: get<{ c: number }>(`SELECT COUNT(*) AS c FROM follow_ups WHERE branch_id = ? AND status IN ('Open','In progress','Escalated') AND due_date < ?`, b.id, today)?.c ?? 0,
  }]))

  return (
    <div>
      <PageHeader
        title="Practice & Branches"
        description="Practice profile and branch network. Every operational record is scoped to a practice and a branch; branch-level performance flows into the owner’s branch comparison."
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Branches" value={branches.length} hint={`${branches.filter((b) => b.is_active).length} active`} />
        <Stat label="Active team members" value={stats.users} />
        <Stat label="Patient references" value={stats.patients} hint="Minimal identifiers only" />
        <Stat label="Operational records" value={stats.plans + stats.appointments} hint={`${stats.plans} treatment plans · ${stats.appointments} appointments`} />
      </div>

      <Card className="mb-5 p-5">
        <SectionTitle title="Practice profile" description={`Practice code ${practice.code} · created ${fmtDate(practice.created_at)}. The code is fixed and identifies the practice in exports.`} />
        <form action={savePractice} className="mt-4 grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="p-name" className="label">Practice name</label>
            <input id="p-name" name="name" required defaultValue={practice.name} className="field" />
          </div>
          <div>
            <label htmlFor="p-email" className="label">Practice email</label>
            <input id="p-email" name="email" type="email" defaultValue={practice.email ?? ''} className="field" />
          </div>
          <div>
            <label htmlFor="p-phone" className="label">Phone</label>
            <input id="p-phone" name="phone" defaultValue={practice.phone ?? ''} className="field" />
          </div>
          <div>
            <label htmlFor="p-address" className="label">Address</label>
            <input id="p-address" name="address" defaultValue={practice.address ?? ''} className="field" />
          </div>
          <div className="sm:col-span-2"><SubmitButton pendingLabel="Saving…">Save practice details</SubmitButton></div>
        </form>
      </Card>

      <SectionTitle title="Branches" description="Each branch carries its own workflow records, staff assignments and performance. Deactivating a branch hides it from filters and new records while keeping its history." className="mb-3" />
      <div className="mb-5 flex flex-col gap-4">
        {branches.map((b) => {
          const s = branchStats.get(b.id)
          return (
            <Card key={b.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold">{b.name}</h2>
                    <Badge tone="neutral">{b.code}</Badge>
                    <Badge tone={b.is_active ? 'good' : 'neutral'}>{b.is_active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">{s?.staff ?? 0} assigned staff · {s?.activePlans ?? 0} active treatment plans · {s?.appts30 ?? 0} appointments (last 30 days) · {s?.overdueFollowUps ?? 0} overdue follow-ups</p>
                </div>
              </div>
              <details className="mt-3">
                <summary className={`${btn.secondary} cursor-pointer list-none`}>Edit branch</summary>
                <form action={saveBranch} className="mt-3 grid gap-4 rounded-xl bg-surface/70 p-4 sm:grid-cols-2">
                  <input type="hidden" name="branch_id" value={b.id} />
                  <div><label className="label" htmlFor={`bn-${b.id}`}>Branch name</label><input id={`bn-${b.id}`} name="name" required defaultValue={b.name} className="field" /></div>
                  <div><label className="label" htmlFor={`bc-${b.id}`}>Code</label><input id={`bc-${b.id}`} name="code" required defaultValue={b.code} className="field font-mono uppercase" /></div>
                  <div><label className="label" htmlFor={`ba-${b.id}`}>Address</label><input id={`ba-${b.id}`} name="address" defaultValue={b.address ?? ''} className="field" /></div>
                  <div><label className="label" htmlFor={`bp-${b.id}`}>Phone</label><input id={`bp-${b.id}`} name="phone" defaultValue={b.phone ?? ''} className="field" /></div>
                  <label className="flex items-center gap-2 text-sm sm:col-span-2">
                    <input type="checkbox" name="is_active" defaultChecked={b.is_active === 1} className="size-4 accent-[var(--primary)]" />
                    Active — include in filters and allow new records
                  </label>
                  <div className="sm:col-span-2"><SubmitButton variant="secondary" pendingLabel="Saving…">Save branch</SubmitButton></div>
                </form>
              </details>
            </Card>
          )
        })}
      </div>

      <Card className="p-5">
        <details>
          <summary className={`${btn.primary} cursor-pointer list-none`}>Add a branch</summary>
          <div className="mt-4">
            <SectionTitle title="New branch" description="The branch code must be unique within the practice (for example BR-NTH)." />
            <form action={saveBranch} className="mt-3 grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="returnTo" value="/practice" />
              <div><label className="label" htmlFor="nb-name">Branch name</label><input id="nb-name" name="name" required className="field" placeholder="Northgate Clinic" /></div>
              <div><label className="label" htmlFor="nb-code">Branch code</label><input id="nb-code" name="code" required className="field font-mono uppercase" placeholder="BR-NTH" /></div>
              <div><label className="label" htmlFor="nb-address">Address</label><input id="nb-address" name="address" className="field" /></div>
              <div><label className="label" htmlFor="nb-phone">Phone</label><input id="nb-phone" name="phone" className="field" /></div>
              <div className="sm:col-span-2"><SubmitButton pendingLabel="Adding…">Add branch</SubmitButton></div>
            </form>
          </div>
        </details>
      </Card>
    </div>
  )
}
