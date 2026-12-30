import { parsePeriod, type Period } from './period'

export type SP = Record<string, string | string[] | undefined>

export function one(sp: SP, key: string): string | undefined {
  const value = sp[key]
  return Array.isArray(value) ? value[0] : value
}

export function periodFrom(sp: SP): Period {
  return parsePeriod({ period: one(sp, 'period'), from: one(sp, 'from'), to: one(sp, 'to') })
}

/** Query string fragment that keeps branch + period filters when linking between filter-aware pages. */
export function filterQuery(sp: SP): string {
  const keep = ['branch', 'period', 'from', 'to']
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
