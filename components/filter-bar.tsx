import Link from 'next/link'
import { PERIOD_TYPES, type Period } from '@/lib/period'
import { btn } from './ui'

/**
 * Period, From and To filters. They appear once, on the Facility Owner's dashboard;
 * the facility itself is chosen in the sidebar and applies to every page.
 */
export function FilterBar({
  period, hidden, path, extra,
}: {
  period: Period
  hidden?: Record<string, string | undefined | null>
  path: string
  extra?: React.ReactNode
}) {
  return (
    <form method="get" action={path} className="flex flex-wrap items-end gap-2.5 rounded-xl border border-border bg-card px-3.5 py-3">
      {Object.entries(hidden ?? {}).map(([key, value]) => (value ? <input key={key} type="hidden" name={key} value={value} /> : null))}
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
      {extra}
      <button type="submit" className={btn.primary}>Apply</button>
      <Link href={path} className={btn.ghost}>Reset</Link>
    </form>
  )
}

export function periodQuery(period: Period) {
  if (period.custom) return `from=${period.start}&to=${period.end}`
  return `period=${period.type}`
}
