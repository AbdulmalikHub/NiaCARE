import { all, get } from '../lib/db'
import { ensureApp } from '../lib/seed'
import { computeAllModules, computePracticeHealth } from '../lib/intelligence'
import { buildPeriod } from '../lib/period'
import { DEMO_PRACTICE_CODE } from '../lib/seed'

ensureApp()
const practice = get<{ id: string }>('SELECT id FROM practices WHERE code = ?', DEMO_PRACTICE_CODE)!
const branchIds = all<{ id: string }>('SELECT id FROM branches WHERE practice_id = ? AND is_active = 1', practice.id).map((b) => b.id)

const tables = ['practices', 'branches', 'users', 'patients', 'treatment_plans', 'appointments', 'follow_ups', 'recalls', 'feedback', 'complaints', 'safety_incidents', 'ipc_audits', 'ipc_audit_items', 'audits', 'audit_samples', 'audit_sample_checks', 'audit_findings', 'management_actions', 'notifications', 'management_insights', 'kpi_snapshots']
for (const t of tables) {
  console.log(t.padEnd(22), get<{ c: number }>(`SELECT COUNT(*) AS c FROM ${t}`)?.c)
}

for (const type of ['week', 'month', 'quarter', 'year'] as const) {
  const period = buildPeriod(type)
  const mods = computeAllModules({ practiceId: practice.id, branchIds }, period)
  const health = computePracticeHealth(mods)
  console.log(`\n=== ${type.toUpperCase()} ${period.label} | health: ${health.label} (${health.score}) ===`)
  console.log('reason:', health.reason)
  for (const key of Object.keys(mods) as (keyof typeof mods)[]) {
    const m = mods[key]
    console.log(` ${key.padEnd(13)} ${m.statusLabel.padEnd(16)} headline=${m.headline.key} ${m.headline.display} (target ${m.headline.targetDisplay}) status=${m.headline.status} | kpis:`, m.kpis.map((k) => `${k.key}=${k.display}[${k.status}]`).join(' '))
    console.log(`   exceptions: ${m.exceptions.map((e) => `${e.severity}:${e.key}:${e.count}`).join(', ') || 'none'}`)
    console.log(`   insights: ${m.insights.map((i) => `${i.severity}:${i.title}`).join(' || ') || 'none'}`)
  }
}

console.log('\n=== NOTIFICATIONS BY LEVEL ===')
for (const row of all<{ level: string; c: number; status: string }>('SELECT level, status, COUNT(*) AS c FROM notifications GROUP BY level, status ORDER BY level')) {
  console.log(row.level.padEnd(11), row.status.padEnd(9), row.c)
}
console.log('\nSample notifications:')
for (const n of all<{ level: string; title: string; message: string; trigger_key: string }>('SELECT level, title, message, trigger_key FROM notifications ORDER BY level DESC LIMIT 12')) {
  console.log(`- [${n.level}] ${n.title} :: ${n.message} (${n.trigger_key})`)
}
console.log('\n=== ACTIONS ===')
for (const a of all<{ title: string; status: string; due_date: string | null; kind: string }>('SELECT title, status, due_date, kind FROM management_actions ORDER BY status')) {
  console.log(`- ${a.status.padEnd(20)} ${a.kind.padEnd(11)} ${a.due_date ?? '—'} ${a.title}`)
}
console.log('\n=== AUDITS ===')
for (const a of all<{ period_label: string; status: string; total_samples: number; compliant_records: number; non_compliant_records: number; findings_count: number }>('SELECT period_label, status, total_samples, compliant_records, non_compliant_records, findings_count FROM audits ORDER BY period_label')) {
  console.log(`- ${a.period_label} ${a.status.padEnd(12)} samples=${a.total_samples} compliant=${a.compliant_records} non=${a.non_compliant_records} findings=${a.findings_count}`)
}
