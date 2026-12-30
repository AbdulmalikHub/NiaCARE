import { redirect } from 'next/navigation'
import { newId } from './ids'
import { nowISO } from './dates'
import { get, run } from './db'

export function text(formData: FormData, key: string): string {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

export function num(formData: FormData, key: string): number | null {
  const value = text(formData, key)
  if (value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

export function int(formData: FormData, key: string): number | null {
  const n = num(formData, key)
  return n == null ? null : Math.round(n)
}

export function safeReturn(formData: FormData, fallback = '/'): string {
  const value = formData.get('returnTo')
  if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')) return value
  return fallback
}

export function withMessage(target: string, key: 'error' | 'done', message: string): never {
  const [path, qs] = target.split('?')
  const params = new URLSearchParams(qs ?? '')
  params.delete('error')
  params.delete('done')
  params.set(key, message)
  redirect(`${path}?${params.toString()}`)
}

export function fail(formData: FormData, message: string, fallback = '/'): never {
  return withMessage(safeReturn(formData, fallback), 'error', message)
}

export function succeed(formData: FormData, message: string, fallback = '/'): never {
  return withMessage(safeReturn(formData, fallback), 'done', message)
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
export function isEmail(value: string) {
  return EMAIL_RE.test(value)
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
export function isDate(value: string) {
  return DATE_RE.test(value) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
}

export function normalizePatientRef(value: string) {
  return value.trim().toUpperCase().replace(/\s+/g, '-').slice(0, 24)
}

/** Ensures a patient reference exists for the practice (minimal patient record: reference only). */
export function ensurePatient(practiceId: string, reference: string, branchId?: string | null) {
  const ref = normalizePatientRef(reference)
  const existing = get<{ id: string }>('SELECT id FROM patients WHERE practice_id = ? AND reference = ?', practiceId, ref)
  if (!existing) {
    run('INSERT INTO patients (id, practice_id, reference, home_branch_id, created_at) VALUES (?, ?, ?, ?, ?)', newId('pat'), practiceId, ref, branchId ?? null, nowISO())
  }
  return ref
}

export function ids(formData: FormData, key: string): string[] {
  return formData.getAll(key).filter((v): v is string => typeof v === 'string' && v.length > 0)
}
