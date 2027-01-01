import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import path from 'node:path'
import { SCHEMA_SQL, ensureSchemaUpgrades } from './schema'

type Param = string | number | null | undefined | boolean

declare global {
  // eslint-disable-next-line no-var
  var __niacareDb: DatabaseSync | undefined
  // eslint-disable-next-line no-var
  var __niacareSchemaReady: boolean | undefined
}

function openDb(): DatabaseSync {
  const file = process.env.NIACARE_DB_PATH || path.join(process.cwd(), '.data', 'niacare.db')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const database = new DatabaseSync(file)
  database.exec('PRAGMA journal_mode = WAL')
  database.exec('PRAGMA foreign_keys = ON')
  return database
}

export function getDb(): DatabaseSync {
  if (!globalThis.__niacareDb) globalThis.__niacareDb = openDb()
  if (!globalThis.__niacareSchemaReady) {
    globalThis.__niacareDb.exec(SCHEMA_SQL)
    ensureSchemaUpgrades(globalThis.__niacareDb)
    globalThis.__niacareSchemaReady = true
  }
  return globalThis.__niacareDb
}

function normalize(params: Param[]): (string | number | null)[] {
  return params.map((p) => (p === undefined ? null : typeof p === 'boolean' ? (p ? 1 : 0) : p))
}

export function all<T = Record<string, unknown>>(sql: string, ...params: Param[]): T[] {
  const rows = getDb().prepare(sql).all(...normalize(params)) as object[]
  return rows.map((row) => ({ ...row })) as T[]
}

export function get<T = Record<string, unknown>>(sql: string, ...params: Param[]): T | undefined {
  const row = getDb().prepare(sql).get(...normalize(params)) as object | undefined
  return row ? ({ ...row } as T) : undefined
}

export function run(sql: string, ...params: Param[]) {
  const result = getDb().prepare(sql).run(...normalize(params))
  return { changes: Number(result.changes), lastInsertRowid: Number(result.lastInsertRowid) }
}

export function exec(sql: string) {
  getDb().exec(sql)
}

export function tx<T>(fn: () => T): T {
  const database = getDb()
  database.exec('BEGIN')
  try {
    const result = fn()
    database.exec('COMMIT')
    return result
  } catch (error) {
    database.exec('ROLLBACK')
    throw error
  }
}

export function placeholders(count: number) {
  return Array.from({ length: count }, () => '?').join(', ')
}

export function inClause(column: string, values: string[]) {
  if (values.length === 0) return { sql: '1 = 0', params: [] as string[] }
  return { sql: `${column} IN (${placeholders(values.length)})`, params: values }
}

export function bool(value: unknown) {
  return value === 1 || value === true
}
