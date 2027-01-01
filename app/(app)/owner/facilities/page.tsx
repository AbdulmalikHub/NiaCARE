import { redirect } from 'next/navigation'
import { requirePermission } from '@/lib/auth'
import { all, get } from '@/lib/db'
import { addDays, fmtDate, todayStr } from '@/lib/dates'
import { createFacility, updateFacility } from '@/app/actions/facility'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, SectionTitle, Stat, btn } from '@/components/ui'
import type { SP } from '@/lib/params'

type FacilityRow = {
  id: string; name: string; code: string; address: string | null; phone: string | null; county: string | null; email: string | null;
  is_active: number; created_at: string
}

export default async function OwnerFacilitiesPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('practice.manage')
  const sp = await searchParams
  if (user.role !== 'owner') redirect('/forbidden')

  const facilities = all<FacilityRow>(
    'SELECT id, name, code, address, phone, county, email, is_active, created_at FROM branches WHERE practice_id = ? ORDER BY created_at, name',
    user.practiceId,
  )
  const today = todayStr()
  const stats = new Map(facilities.map((f) => [f.id, {
    staff: get<{ c: number }>(`SELECT COUNT(*) AS c FROM user_branches ub JOIN users u ON u.id = ub.user_id WHERE ub.branch_id = ? AND u.is_active = 1`, f.id)?.c ?? 0,
    patients: get<{ c: number }>('SELECT COUNT(*) AS c FROM patients WHERE home_branch_id = ?', f.id)?.c ?? 0,
    plans: get<{ c: number }>(`SELECT COUNT(*) AS c FROM treatment_plans WHERE branch_id = ? AND status IN ('Presented','Accepted','Partially accepted','Scheduled','Started')`, f.id)?.c ?? 0,
    appts30: get<{ c: number }>('SELECT COUNT(*) AS c FROM appointments WHERE branch_id = ? AND scheduled_date BETWEEN ? AND ?', f.id, addDays(today, -30), today)?.c ?? 0,
  }]))
  const activeCount = facilities.filter((f) => f.is_active).length
  const totalStaff = get<{ c: number }>('SELECT COUNT(*) AS c FROM users WHERE practice_id = ? AND is_active = 1 AND role <> \'owner\'', user.practiceId)?.c ?? 0
  const main = facilities[0]

  return (
    <div>
      <PageHeader
        eyebrow="Facility Owner"
        title="My facilities"
        description={`${user.practiceName} started with ${main?.name ?? 'your main facility'}. Add more facilities under it: each one keeps its own name, records, staff and performance, and only you can add, rename or deactivate them.`}
      />
      <Flash sp={sp} />

      <div className="mb-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Facilities" value={facilities.length} hint={`${activeCount} active`} />
        <Stat label="Main facility" value={main?.name ?? '—'} hint="First facility onboarded" />
        <Stat label="Staff with access" value={totalStaff} hint="Assigned from Team & Roles" />
        <Stat label="Patients registered" value={Array.from(stats.values()).reduce((sum, s) => sum + (s?.patients ?? 0), 0)} />
      </div>

      <SectionTitle
        title="Facilities under this account"
        description="Each facility operates with its own name. Deactivating a facility hides it from the sidebar and new records while keeping its history."
        className="mb-3"
      />
      <div className="mb-6 flex flex-col gap-4">
        {facilities.map((f) => {
          const s = stats.get(f.id)
          return (
            <Card key={f.id} className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-base font-bold text-foreground">{f.name}</h2>
                    {f.id === main?.id ? <Badge tone="primary">Main facility</Badge> : null}
                    <Badge tone="neutral">{f.code}</Badge>
                    <Badge tone={f.is_active ? 'good' : 'neutral'}>{f.is_active ? 'Active' : 'Inactive'}</Badge>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {[f.county, f.address].filter(Boolean).join(' · ') || 'No location recorded'}{f.phone ? ` · ${f.phone}` : ''}{f.email ? ` · ${f.email}` : ''}
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {s?.staff ?? 0} staff · {s?.patients ?? 0} patients · {s?.plans ?? 0} open treatment plans · {s?.appts30 ?? 0} appointments (last 30 days) · added {fmtDate(f.created_at)}
                  </p>
                </div>
              </div>
              <details className="mt-3">
                <summary className={`${btn.secondary} cursor-pointer list-none`}>Edit facility</summary>
                <form action={updateFacility} className="mt-3 grid gap-4 rounded-xl bg-surface/70 p-4 sm:grid-cols-2">
                  <input type="hidden" name="facility_id" value={f.id} />
                  <input type="hidden" name="returnTo" value="/owner/facilities" />
                  <div><label className="label" htmlFor={`fn-${f.id}`}>Facility name</label><input id={`fn-${f.id}`} name="name" required defaultValue={f.name} className="field" /></div>
                  <div><label className="label" htmlFor={`fc-${f.id}`}>Facility code</label><input id={`fc-${f.id}`} name="code" required defaultValue={f.code} className="field font-mono uppercase" /></div>
                  <div><label className="label" htmlFor={`fcounty-${f.id}`}>County</label><input id={`fcounty-${f.id}`} name="county" defaultValue={f.county ?? ''} className="field" placeholder="Nairobi" /></div>
                  <div><label className="label" htmlFor={`fp-${f.id}`}>Phone</label><input id={`fp-${f.id}`} name="phone" defaultValue={f.phone ?? ''} className="field" placeholder="+254 7XX XXX XXX" /></div>
                  <div><label className="label" htmlFor={`fe-${f.id}`}>Email</label><input id={`fe-${f.id}`} name="email" type="email" defaultValue={f.email ?? ''} className="field" /></div>
                  <div><label className="label" htmlFor={`fa-${f.id}`}>Address</label><input id={`fa-${f.id}`} name="address" defaultValue={f.address ?? ''} className="field" /></div>
                  <label className="flex items-center gap-2 text-sm sm:col-span-2">
                    <input type="checkbox" name="is_active" defaultChecked={f.is_active === 1} disabled={f.id === main?.id} className="size-4 accent-[var(--primary)]" />
                    Active — show in the sidebar and allow new records{f.id === main?.id ? ' (the main facility always stays active)' : ''}
                  </label>
                  <div className="sm:col-span-2"><SubmitButton variant="secondary" pendingLabel="Saving…">Save facility</SubmitButton></div>
                </form>
              </details>
            </Card>
          )
        })}
      </div>

      <Card className="p-5">
        <details open={facilities.length < 2}>
          <summary className={`${btn.primary} cursor-pointer list-none`}>Add another facility</summary>
          <div className="mt-4">
            <SectionTitle
              title="New facility"
              description="The new facility sits under your main facility. Its code must be unique in your account (for example NIA-WST). Assign staff to it from Team & Roles."
            />
            <form action={createFacility} className="mt-3 grid gap-4 sm:grid-cols-2">
              <input type="hidden" name="returnTo" value="/owner/facilities" />
              <div><label className="label" htmlFor="nf-name">Facility name</label><input id="nf-name" name="name" required className="field" placeholder="Nia Dental — Westlands" /></div>
              <div><label className="label" htmlFor="nf-code">Facility code</label><input id="nf-code" name="code" required className="field font-mono uppercase" placeholder="NIA-WST" /></div>
              <div><label className="label" htmlFor="nf-county">County</label><input id="nf-county" name="county" className="field" placeholder="Nairobi" /></div>
              <div><label className="label" htmlFor="nf-phone">Phone</label><input id="nf-phone" name="phone" className="field" placeholder="+254 7XX XXX XXX" /></div>
              <div><label className="label" htmlFor="nf-email">Email</label><input id="nf-email" name="email" type="email" className="field" /></div>
              <div><label className="label" htmlFor="nf-address">Address</label><input id="nf-address" name="address" className="field" /></div>
              <div className="sm:col-span-2"><SubmitButton pendingLabel="Adding…">Add facility</SubmitButton></div>
            </form>
          </div>
        </details>
      </Card>
    </div>
  )
}
