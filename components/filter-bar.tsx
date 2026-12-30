import Link from 'next/link'
import { PERIOD_TYPES, type Period } from '@/lib/period'
import { btn } from './ui'

export type BranchOption = { id: string; name: string }

export function FilterBar({
  branches, branchId, period, hidden, path, showPeriod = true, showBranch = true, extra,
}: {
  branches: BranchOption[]
  branchId?: string | null
  period?: Period
  hidden?: Record<string, string | undefined | null>
  path: string
  showPeriod?: boolean
  showBranch?: boolean
  extra?: React.ReactNode
}) {
  return (
    <form method="get" action={path} className="flex flex-wrap items-end gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3">
      {Object.entries(hidden ?? {}).map(([key, value]) => (value ? <input key={key} type="hidden" name={key} value={value} /> : null))}
      {showBranch && branches.length > 1 ? (
        <div>
          <label htmlFor="filter-branch" className="label">Branch</label>
          <select id="filter-branch" name="branch" defaultValue={branchId ?? 'all'} className="field !w-auto min-w-40">
            <option value="all">All branches</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
      ) : null}
      {showPeriod && period ? (
        <>
          <div>
            <label htmlFor="filter-period" className="label">Period</label>
            <select id="filter-period" name="period" defaultValue={period.custom ? '' : period.type} className="field !w-auto min-w-32">
              {PERIOD_TYPES.map((t) => (
                <option key={t.id} value={t.id}>{t.label}</option>
              ))}
              {period.custom ? <option value="">Custom range</option> : null}
            </select>
          </div>
          <div>
            <label htmlFor="filter-from" className="label">From</label>
            <input id="filter-from" type="date" name="from" defaultValue={period.custom ? period.start : ''} className="field !w-auto" />
          </div>
          <div>
            <label htmlFor="filter-to" className="label">To</label>
            <input id="filter-to" type="date" name="to" defaultValue={period.custom ? period.end : ''} className="field !w-auto" />
          </div>
        </>
      ) : null}
      {extra}
      <button type="submit" className={btn.primary}>Apply filters</button>
      <Link href={path} className={btn.ghost}>Reset</Link>
    </form>
  )
}

export function periodQuery(period: Period) {
  if (period.custom) return `from=${period.start}&to=${period.end}`
  return `period=${period.type}`
}
