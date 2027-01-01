import { all, get } from './db'

export type FacilityOption = { id: string; name: string; code: string; isMain: boolean; isActive: boolean }

/**
 * Facilities owned under one account. The first facility onboarded is the main facility;
 * every other facility is added under it and operates with its own name and data.
 */
export function listFacilities(practiceId: string): FacilityOption[] {
  const rows = all<{ id: string; name: string; code: string; is_active: number }>(
    'SELECT id, name, code, is_active FROM branches WHERE practice_id = ? ORDER BY created_at, name',
    practiceId,
  )
  return rows.map((row, index) => ({ id: row.id, name: row.name, code: row.code, isMain: index === 0, isActive: row.is_active === 1 }))
}

export function mainFacility(practiceId: string): FacilityOption | null {
  return listFacilities(practiceId)[0] ?? null
}

export function facilityName(practiceId: string, facilityId: string | null | undefined): string | null {
  if (!facilityId) return null
  return get<{ name: string }>('SELECT name FROM branches WHERE id = ? AND practice_id = ?', facilityId, practiceId)?.name ?? null
}
