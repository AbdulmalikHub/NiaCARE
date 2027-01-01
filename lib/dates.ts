export const MS_DAY = 86_400_000

export function nowISO() {
  return new Date().toISOString()
}

export function toDateStr(d: Date) {
  return d.toISOString().slice(0, 10)
}

export function todayStr() {
  return toDateStr(new Date())
}

export function parseDate(value: string) {
  // Treat date-only strings as UTC midnight; timestamps as-is.
  return new Date(value.length === 10 ? `${value}T00:00:00.000Z` : value)
}

/** True for a real calendar date in YYYY-MM-DD form. */
export function isDateOnly(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime())
}

export function addDays(value: string, days: number) {
  const d = parseDate(value)
  d.setUTCDate(d.getUTCDate() + days)
  return value.length === 10 ? toDateStr(d) : d.toISOString()
}

export function diffDays(from: string, to: string) {
  return Math.floor((parseDate(to).getTime() - parseDate(from).getTime()) / MS_DAY)
}

export function startOfMonth(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1))
}

export function endOfMonth(d: Date) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0))
}

export function addMonths(d: Date, months: number) {
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1))
}

export function quarterOf(d: Date) {
  return Math.floor(d.getUTCMonth() / 3) + 1
}

export function quarterLabel(d: Date) {
  return `${d.getUTCFullYear()}-Q${quarterOf(d)}`
}

export function quarterRange(year: number, quarter: number) {
  const startMonth = (quarter - 1) * 3
  const start = new Date(Date.UTC(year, startMonth, 1))
  const end = new Date(Date.UTC(year, startMonth + 3, 0))
  return { start: toDateStr(start), end: toDateStr(end) }
}

export function previousQuarter(year: number, quarter: number) {
  return quarter === 1 ? { year: year - 1, quarter: 4 } : { year, quarter: quarter - 1 }
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function fmtDate(value?: string | null) {
  if (!value) return '—'
  const d = parseDate(value)
  if (Number.isNaN(d.getTime())) return '—'
  return `${d.getUTCDate()} ${MONTHS_SHORT[d.getUTCMonth()]} ${d.getUTCFullYear()}`
}

export function fmtDateTime(value?: string | null) {
  if (!value) return '—'
  const d = parseDate(value)
  if (Number.isNaN(d.getTime())) return '—'
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${fmtDate(value)}, ${hh}:${mm}`
}

export function fmtTime(value?: string | null) {
  if (!value) return '—'
  const [h, m] = value.split(':')
  if (h === undefined) return value
  return `${h.padStart(2, '0')}:${(m ?? '00').padStart(2, '0')}`
}

export function daysBetweenLabel(from: string, to: string) {
  const n = diffDays(from.slice(0, 10), to.slice(0, 10))
  if (n === 0) return 'today'
  if (n > 0) return `${n} day${n === 1 ? '' : 's'} ago`
  const a = Math.abs(n)
  return `in ${a} day${a === 1 ? '' : 's'}`
}
