import type { Metadata } from 'next'
import { requirePermission } from '@/lib/auth'
import { all } from '@/lib/db'
import { AUDIT_MODULES } from '@/lib/audits'
import { moduleLabel } from '@/lib/constants'
import { addAuditCriterion, deleteAuditCriterion, saveIpcItem, saveKpiTarget, saveRule, toggleIpcItem } from '@/app/actions/admin'
import { SubmitButton } from '@/components/form'
import { Flash } from '@/components/flash'
import { Badge, Card, PageHeader, SectionTitle, btn } from '@/components/ui'
import type { SP } from '@/lib/params'

export const metadata: Metadata = { title: 'Rules & Targets · NiaCare' }

export default async function SettingsPage({ searchParams }: { searchParams: Promise<SP> }) {
  const user = await requirePermission('settings.manage')
  const sp = await searchParams
  const rules = all<{ id: string; key: string; label: string; description: string; value: number; unit: string; level: string | null }>(
    'SELECT id, key, label, description, value, unit, level FROM notification_rules WHERE practice_id = ? ORDER BY sort_order', user.practiceId,
  )
  const targets = all<{ id: string; kpi_key: string; label: string; target: number; direction: string; unit: string }>(
    'SELECT id, kpi_key, label, target, direction, unit FROM kpi_targets WHERE practice_id = ? ORDER BY sort_order', user.practiceId,
  )
  const ipcItems = all<{ id: string; domain: string; name: string; description: string | null; active: number }>(
    'SELECT id, domain, name, description, active FROM ipc_checklist_items WHERE practice_id = ? ORDER BY sort_order', user.practiceId,
  )
  const criteria = all<{ id: string; module: string; code: string; label: string; used: number }>(
    `SELECT c.id, c.module, c.code, c.label, (SELECT COUNT(*) FROM audit_sample_checks k WHERE k.criterion_id = c.id) AS used
     FROM audit_criteria c WHERE c.practice_id = ? ORDER BY c.module, c.sort_order`, user.practiceId,
  )

  const nav = [
    { id: 'rules', label: 'Rules & escalation' },
    { id: 'targets', label: 'KPI targets' },
    { id: 'ipc', label: 'IPC checklist' },
    { id: 'criteria', label: 'Audit criteria' },
  ]

  return (
    <div>
      <PageHeader
        title="Rules & Targets"
        description="Configure the operational rules that drive notifications, escalations and reminder windows, the targets each intelligence card is measured against, the IPC checklist and the quarterly audit criteria."
        actions={
          <nav className="flex flex-wrap gap-1.5" aria-label="Settings sections">
            {nav.map((n) => (
              <a key={n.id} href={`#${n.id}`} className={btn.secondary + ' !px-2.5 !py-1 !text-xs'}>{n.label}</a>
            ))}
          </nav>
        }
      />
      <Flash sp={sp} />

      <section id="rules" className="mb-6 scroll-mt-20">
        <Card className="p-5">
          <SectionTitle title="Workflow rules & escalation thresholds" description="Every rule is evaluated by the engine against live records. Changing a value changes when a task is created or an alert is raised or escalated." />
          <ul className="mt-4 flex flex-col divide-y divide-border">
            {rules.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 py-3.5 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 max-w-2xl">
                  <p className="text-sm font-semibold text-foreground">{r.label} {r.level ? <Badge tone={r.level === 'CRITICAL' ? 'critical' : r.level === 'WARNING' ? 'warning' : 'info'} className="ml-1">{r.level}</Badge> : null}</p>
                  <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{r.description}</p>
                  <p className="mt-0.5 font-mono text-[10px] text-muted-foreground">{r.key}</p>
                </div>
                <form action={saveRule} className="flex shrink-0 items-end gap-2">
                  <input type="hidden" name="rule_id" value={r.id} />
                  <input type="hidden" name="returnTo" value="/settings#rules" />
                  <div>
                    <label className="label" htmlFor={`rule-${r.id}`}>Value ({r.unit})</label>
                    <input id={`rule-${r.id}`} type="number" name="value" min={0} step={1} defaultValue={r.value} required className="field !w-24 tnum" />
                  </div>
                  <SubmitButton variant="secondary" className="!py-1.5 !text-xs" pendingLabel="…">Save</SubmitButton>
                </form>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <section id="targets" className="mb-6 scroll-mt-20">
        <Card className="p-5">
          <SectionTitle title="KPI targets" description="Targets define Good, Needs attention and Action required for each KPI. Lower-is-better measures (rates you want to reduce) are marked accordingly." />
          <div className="mt-4 overflow-x-auto">
            <table className="tbl min-w-[680px]">
              <thead><tr><th>Measure</th><th>Key</th><th>Direction</th><th>Target</th><th /></tr></thead>
              <tbody>
                {targets.map((t) => (
                  <tr key={t.id}>
                    <td className="font-medium">{t.label}</td>
                    <td className="font-mono text-[11px] text-muted-foreground">{t.kpi_key}</td>
                    <td>
                      <form action={saveKpiTarget} className="flex flex-wrap items-center gap-2">
                        <input type="hidden" name="kpi_id" value={t.id} />
                        <input type="hidden" name="returnTo" value="/settings#targets" />
                        <select name="direction" defaultValue={t.direction} className="field !w-auto !py-1 !text-xs" aria-label={`${t.label} direction`}>
                          <option value="higher">Higher is better</option>
                          <option value="lower">Lower is better</option>
                        </select>
                        <input type="number" name="target" min={0} step="0.1" defaultValue={t.target} required className="field !w-24 !py-1 !text-xs tnum" aria-label={`${t.label} target`} />
                        <span className="text-xs text-muted-foreground">{t.unit}</span>
                        <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Save</SubmitButton>
                      </form>
                    </td>
                    <td className="tnum font-semibold">{t.target}{t.unit === '%' ? '%' : ''}</td>
                    <td />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      </section>

      <section id="ipc" className="mb-6 scroll-mt-20">
        <Card className="p-5">
          <SectionTitle
            title="IPC audit checklist"
            description="Checklist items are assessed in every quarterly IPC audit: Compliant, Partially compliant, Non-compliant or Not applicable. Required domains: hand hygiene, PPE, sterilisation, cleaning & disinfection, waste segregation, sharps safety, environmental cleanliness, IPC supplies and water/sanitation controls."
            action={
              <details>
                <summary className={`${btn.primary} cursor-pointer list-none`}>Add checklist item</summary>
                <form action={saveIpcItem} className="mt-3 flex w-[min(90vw,360px)] flex-col gap-3 rounded-xl border border-border bg-surface p-4">
                  <input type="hidden" name="returnTo" value="/settings#ipc" />
                  <div><label className="label" htmlFor="ipc-domain">Domain</label><input id="ipc-domain" name="domain" required className="field" placeholder="e.g. Hand hygiene" /></div>
                  <div><label className="label" htmlFor="ipc-name">Item name</label><input id="ipc-name" name="name" required className="field" placeholder="e.g. Hand hygiene compliance" /></div>
                  <div><label className="label" htmlFor="ipc-desc">Description</label><textarea id="ipc-desc" name="description" rows={2} className="field" /></div>
                  <SubmitButton pendingLabel="Adding…">Add item</SubmitButton>
                </form>
              </details>
            }
          />
          <ul className="mt-4 flex flex-col gap-2.5">
            {ipcItems.map((item) => (
              <li key={item.id} className={`rounded-xl border p-3.5 ${item.active ? 'border-border' : 'border-dashed border-border-strong bg-surface/50 opacity-70'}`}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 max-w-2xl">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="primary">{item.domain}</Badge>
                      <p className="text-sm font-bold text-foreground">{item.name}</p>
                      {!item.active ? <Badge tone="neutral">Inactive</Badge> : null}
                    </div>
                    {item.description ? <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p> : null}
                  </div>
                  <div className="flex items-center gap-2">
                    <details>
                      <summary className={`${btn.secondary} cursor-pointer list-none !px-2.5 !py-1 !text-xs`}>Edit</summary>
                      <form action={saveIpcItem} className="mt-2 flex w-[min(90vw,340px)] flex-col gap-2 rounded-xl border border-border bg-surface p-3">
                        <input type="hidden" name="item_id" value={item.id} />
                        <input type="hidden" name="returnTo" value="/settings#ipc" />
                        <div><label className="label">Domain</label><input name="domain" required defaultValue={item.domain} className="field" /></div>
                        <div><label className="label">Item name</label><input name="name" required defaultValue={item.name} className="field" /></div>
                        <div><label className="label">Description</label><textarea name="description" rows={2} defaultValue={item.description ?? ''} className="field" /></div>
                        <SubmitButton variant="secondary" pendingLabel="…">Save item</SubmitButton>
                      </form>
                    </details>
                    <form action={toggleIpcItem}>
                      <input type="hidden" name="item_id" value={item.id} />
                      <input type="hidden" name="returnTo" value="/settings#ipc" />
                      <SubmitButton variant="ghost" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">{item.active ? 'Deactivate' : 'Activate'}</SubmitButton>
                    </form>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </section>

      <section id="criteria" className="scroll-mt-20">
        <Card className="p-5">
          <SectionTitle title="Quarterly audit criteria" description="Criteria are applied to every sampled record for cards 1–4. Card 5 uses the IPC checklist above. Criteria already used in an audit sample cannot be deleted." />
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            {AUDIT_MODULES.map((module) => (
              <div key={module} className="rounded-xl border border-border p-4">
                <h3 className="text-sm font-bold text-foreground">{moduleLabel(module)}</h3>
                <ol className="mt-2 flex flex-col gap-1.5">
                  {criteria.filter((c) => c.module === module).map((c) => (
                    <li key={c.id} className="flex items-start justify-between gap-2 text-sm">
                      <span><span className="mr-1.5 font-mono text-xs font-bold text-primary">{c.code}</span>{c.label}</span>
                      {c.used === 0 ? (
                        <form action={deleteAuditCriterion}>
                          <input type="hidden" name="criterion_id" value={c.id} />
                          <input type="hidden" name="returnTo" value="/settings#criteria" />
                          <SubmitButton variant="ghost" className="!px-1.5 !py-0.5 !text-[11px]" pendingLabel="…">Remove</SubmitButton>
                        </form>
                      ) : <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">in use</span>}
                    </li>
                  ))}
                </ol>
                <form action={addAuditCriterion} className="mt-3 flex flex-wrap items-end gap-2">
                  <input type="hidden" name="module" value={module} />
                  <input type="hidden" name="returnTo" value="/settings#criteria" />
                  <div className="min-w-0 flex-1">
                    <label className="label" htmlFor={`crit-${module}`}>Add criterion</label>
                    <input id={`crit-${module}`} name="label" required minLength={5} className="field !py-1.5 !text-xs" placeholder="New criterion wording" />
                  </div>
                  <SubmitButton variant="secondary" className="!px-2.5 !py-1 !text-xs" pendingLabel="…">Add</SubmitButton>
                </form>
              </div>
            ))}
          </div>
        </Card>
      </section>
    </div>
  )
}
