import { parsePeriod, type Period } from './period'
import { addDays, todayStr } from './dates'

export type SP = Record<string, string | string[] | undefined>

export function one(sp: SP, key: string): string | undefined {
  const value = sp[key]
  return Array.isArray(value) ? value[0] : value
}

/**
 * The period every page reads. With nothing selected the system looks at the last 30 days
 * of records, so a dashboard is never nearly empty on the first day of a month.
 */
export function periodFrom(sp: SP): Period {
  const explicit = one(sp, 'period') || one(sp, 'from') || one(sp, 'to')
  if (!explicit) {
    const today = todayStr()
    return parsePeriod({ from: addDays(today, -29), to: today })
  }
  return parsePeriod({ period: one(sp, 'period'), from: one(sp, 'from'), to: one(sp, 'to') })
}

/** Query string fragment that keeps the period filters when linking between pages. The facility lives in the sidebar. */
export function filterQuery(sp: SP): string {
  const keep = ['period', 'from', 'to']
  const out = new URLSearchParams()
  for (const key of keep) {
    const value = one(sp, key)
    if (value) out.set(key, value)
  }
  return out.toString()
}

export function addQuery(path: string, sp: SP, extra?: Record<string, string | undefined>) {
  const params = new URLSearchParams(filterQuery(sp))
  for (const [k, v] of Object.entries(extra ?? {})) {
    if (v) params.set(k, v)
  }
  const qs = params.toString()
  return qs ? `${path}?${qs}` : path
}
