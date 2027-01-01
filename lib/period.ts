import { addDays, diffDays, parseDate, quarterLabel, quarterRange, quarterOf, startOfMonth, endOfMonth, addMonths, toDateStr, todayStr } from './dates'

export type PeriodType = 'week' | 'month' | 'quarter' | 'year'

export const PERIOD_TYPES: { id: PeriodType; label: string }[] = [
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'quarter', label: 'Quarter' },
  { id: 'year', label: 'Year' },
]

export type Period = {
  type: PeriodType
  start: string
  end: string
  label: string
  short: string
  prevStart: string
  prevEnd: string
  prevLabel: string
  custom: boolean
}

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function isoWeek(date: Date) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
  const day = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7)
}

function previousRange(type: PeriodType, start: string) {
  if (type === 'week') {
    const s = addDays(start, -7)
    return { start: s, end: addDays(s, 6) }
  }
  if (type === 'month') {
    const d = parseDate(start)
    const prev = addMonths(d, -1)
    return { start: toDateStr(prev), end: toDateStr(endOfMonth(prev)) }
  }
  if (type === 'quarter') {
    const d = parseDate(start)
    const q = quarterOf(d)
    const prev = q === 1 ? { y: d.getUTCFullYear() - 1, q: 4 } : { y: d.getUTCFullYear(), q: q - 1 }
    return quarterRange(prev.y, prev.q)
  }
  const y = parseDate(start).getUTCFullYear() - 1
  return { start: `${y}-01-01`, end: `${y}-12-31` }
}

export function labelFor(type: PeriodType, start: string) {
  const s = parseDate(start)
  if (type === 'week') return `Week ${isoWeek(s)} · ${s.getUTCDate()} ${MONTH_SHORT[s.getUTCMonth()]} ${s.getUTCFullYear()}`
  if (type === 'month') return `${MONTH_NAMES[s.getUTCMonth()]} ${s.getUTCFullYear()}`
  if (type === 'quarter') return `${quarterLabel(s).replace('-', ' ')}`
  return `${s.getUTCFullYear()}`
}

export function shortLabelFor(type: PeriodType, start: string) {
  const s = parseDate(start)
  if (type === 'week') return `W${isoWeek(s)}`
  if (type === 'month') return `${MONTH_SHORT[s.getUTCMonth()]} ${String(s.getUTCFullYear()).slice(2)}`
  if (type === 'quarter') return quarterLabel(s).replace('-', ' ')
  return String(s.getUTCFullYear())
}

export function buildPeriod(type: PeriodType, anchor: Date = new Date()): Period {
  let start: string
  let end: string
  if (type === 'week') {
    const day = anchor.getUTCDay()
    const offset = (day + 6) % 7 // Monday start
    start = addDays(toDateStr(anchor), -offset)
    end = addDays(start, 6)
  } else if (type === 'month') {
    start = toDateStr(startOfMonth(anchor))
    end = toDateStr(endOfMonth(anchor))
  } else if (type === 'quarter') {
    const q = quarterRange(anchor.getUTCFullYear(), quarterOf(anchor))
    start = q.start
    end = q.end
  } else {
    start = `${anchor.getUTCFullYear()}-01-01`
    end = `${anchor.getUTCFullYear()}-12-31`
  }
  const prev = previousRange(type, start)
  return {
    type,
    start,
    end,
    label: labelFor(type, start),
    short: shortLabelFor(type, start),
    prevStart: prev.start,
    prevEnd: prev.end,
    prevLabel: labelFor(type, prev.start),
    custom: false,
  }
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(parseDate(value).getTime())
}

function shortDate(value: string) {
  const d = parseDate(value)
  return `${d.getUTCDate()} ${MONTH_SHORT[d.getUTCMonth()]}`
}

export function parsePeriod(params: { period?: string; from?: string; to?: string }): Period {
  if (isDateString(params.from) && isDateString(params.to) && params.from <= params.to) {
    const span = Math.max(0, diffDays(params.from, params.to))
    const prevEnd = addDays(params.from, -1)
    const prevStart = addDays(prevEnd, -span)
    return {
      type: 'month',
      start: params.from,
      end: params.to,
      label: `${params.from} → ${params.to}`,
      short: shortDate(params.from),
      prevStart,
      prevEnd,
      prevLabel: `${prevStart} → ${prevEnd}`,
      custom: true,
    }
  }
  const type = (['week', 'month', 'quarter', 'year'] as const).find((t) => t === params.period) ?? 'month'
  return buildPeriod(type)
}

/** The period `steps` periods before the current one (0 = current). Works for custom ranges by equal-length windows. */
export function shiftPeriod(period: Period, steps: number): Period {
  if (period.custom) {
    const span = diffDays(period.start, period.end) + 1
    const start = addDays(period.start, -span * steps)
    const end = addDays(period.end, -span * steps)
    return { ...period, start, end, prevStart: addDays(start, -span), prevEnd: addDays(start, -1), label: `${start} → ${end}`, short: shortDate(start) }
  }
  let p: Period = period
  for (let i = 0; i < steps; i++) {
    p = {
      ...period,
      start: p.prevStart,
      end: p.prevEnd,
      label: labelFor(period.type, p.prevStart),
      short: shortLabelFor(period.type, p.prevStart),
      prevStart: previousRange(period.type, p.prevStart).start,
      prevEnd: previousRange(period.type, p.prevStart).end,
      prevLabel: labelFor(period.type, previousRange(period.type, p.prevStart).start),
    }
  }
  return p
}

export function recentPeriods(period: Period, count: number): Period[] {
  const out: Period[] = []
  for (let i = count - 1; i >= 0; i--) out.push(shiftPeriod(period, i))
  return out
}

export function periodForQuarter(year: number, quarter: number): Period {
  const range = quarterRange(year, quarter)
  const prev = quarter === 1 ? { y: year - 1, q: 4 } : { y: year, q: quarter - 1 }
  const prevRange = quarterRange(prev.y, prev.q)
  return {
    type: 'quarter',
    start: range.start,
    end: range.end,
    label: `${year} Q${quarter}`,
    short: `${year} Q${quarter}`,
    prevStart: prevRange.start,
    prevEnd: prevRange.end,
    prevLabel: `${prev.y} Q${prev.q}`,
    custom: false,
  }
}

export function today() {
  return todayStr()
}
