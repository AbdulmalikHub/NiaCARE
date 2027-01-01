import { all, get } from './db'

export type RuleDefault = { key: string; label: string; description: string; value: number; unit: string; level?: string }

export const DEFAULT_RULES: RuleDefault[] = [
  { key: 'accepted_unscheduled_days', label: 'Accepted treatment unscheduled', description: 'Notify the assigned Care Coordinator when accepted treatment has no booked appointment after this many days.', value: 7, unit: 'days', level: 'ATTENTION' },
  { key: 'accepted_unscheduled_escalate_days', label: 'Escalate unscheduled treatment', description: 'Escalate accepted treatment still unscheduled after this many days to the Facility Manager.', value: 14, unit: 'days', level: 'WARNING' },
  { key: 'pending_plan_overdue_days', label: 'Pending plan awaiting decision', description: 'Treatment plan presented but not accepted, deferred or declined after this many days is treated as overdue and a follow-up task is raised.', value: 14, unit: 'days', level: 'ATTENTION' },
  { key: 'stalled_treatment_days', label: 'Stalled treatment', description: 'In-progress treatment with no status change for this many days is flagged as stalled.', value: 21, unit: 'days', level: 'WARNING' },
  { key: 'followup_escalate_days', label: 'Follow-up escalation', description: 'A follow-up overdue by more than this many days is escalated to the Facility Manager.', value: 3, unit: 'days', level: 'WARNING' },
  { key: 'noshow_followup_due_days', label: 'No-show follow-up due', description: 'A follow-up task created for a missed appointment is due after this many days.', value: 1, unit: 'days', level: 'ATTENTION' },
  { key: 'noshow_escalate_days', label: 'No-show escalation', description: 'A no-show follow-up overdue by more than this many days is escalated to the Facility Manager.', value: 2, unit: 'days', level: 'WARNING' },
  { key: 'reminder_lead_days', label: 'Appointment reminder window', description: 'Appointments due within this many days without a reminder sent appear on the reminder work list.', value: 3, unit: 'days' },
  { key: 'appointment_unconfirmed_days', label: 'Unconfirmed appointment alert', description: 'Appointments still unconfirmed within this many days of the appointment date raise an alert for Front Office.', value: 2, unit: 'days', level: 'ATTENTION' },
  { key: 'recall_interval_months', label: 'Default recall interval', description: 'Default interval used when creating new recall records.', value: 6, unit: 'months' },
  { key: 'recall_overdue_escalate_days', label: 'Recall overdue escalation', description: 'Recalls overdue by more than this many days are escalated to the Facility Manager.', value: 7, unit: 'days', level: 'WARNING' },
  { key: 'complaint_target_days', label: 'Complaint resolution target', description: 'Target number of days to resolve a patient complaint.', value: 14, unit: 'days' },
  { key: 'complaint_escalate_days', label: 'Complaint escalation', description: 'Complaints unresolved this many days past target are escalated to the Facility Manager and Owner.', value: 3, unit: 'days', level: 'WARNING' },
  { key: 'complaint_recurring_count', label: 'Recurring complaint threshold', description: 'Number of complaints in the same category within a quarter that flags a recurring theme.', value: 3, unit: 'count', level: 'WARNING' },
  { key: 'corrective_escalate_days', label: 'Corrective action escalation', description: 'Corrective actions overdue by more than this many days are escalated to the Practice Owner.', value: 7, unit: 'days', level: 'CRITICAL' },
  { key: 'high_risk_ipc_days', label: 'High-risk IPC gap escalation', description: 'A high-risk IPC gap open for more than this many days escalates to the Owner as critical.', value: 2, unit: 'days', level: 'CRITICAL' },
  { key: 'persistent_periods', label: 'Persistent problem periods', description: 'Consecutive reporting periods a KPI must be below target before it is treated as a persistent problem.', value: 3, unit: 'periods', level: 'WARNING' },
  { key: 'min_sample_size', label: 'Minimum sample size', description: 'Minimum number of records required before a KPI is reported. Below this the dashboard shows an insufficient-data state.', value: 5, unit: 'records' },
]

export const DEFAULT_KPI_TARGETS: { kpi_key: string; label: string; target: number; direction: 'higher' | 'lower'; unit: string }[] = [
  { kpi_key: 'treatment_acceptance_rate', label: 'Treatment acceptance rate', target: 70, direction: 'higher', unit: '%' },
  { kpi_key: 'treatment_unscheduled_rate', label: 'Accepted treatment awaiting scheduling', target: 10, direction: 'lower', unit: '%' },
  { kpi_key: 'appointment_attendance_rate', label: 'Appointment attendance rate', target: 90, direction: 'higher', unit: '%' },
  { kpi_key: 'appointment_no_show_rate', label: 'No-show rate', target: 8, direction: 'lower', unit: '%' },
  { kpi_key: 'appointment_cancellation_rate', label: 'Cancellation rate', target: 6, direction: 'lower', unit: '%' },
  { kpi_key: 'recall_completion_rate', label: 'Recall completion rate', target: 75, direction: 'higher', unit: '%' },
  { kpi_key: 'recall_conversion_rate', label: 'Recall conversion rate', target: 55, direction: 'higher', unit: '%' },
  { kpi_key: 'experience_positive_rate', label: 'Positive feedback rate', target: 80, direction: 'higher', unit: '%' },
  { kpi_key: 'complaint_resolution_rate', label: 'Complaint resolution rate', target: 85, direction: 'higher', unit: '%' },
  { kpi_key: 'ipc_compliance_rate', label: 'IPC compliance rate', target: 90, direction: 'higher', unit: '%' },
  { kpi_key: 'incident_investigation_rate', label: 'Incident investigation completion', target: 85, direction: 'higher', unit: '%' },
]

export const DEFAULT_AUDIT_CRITERIA: { module: string; code: string; label: string }[] = [
  { module: 'treatment', code: 'T1', label: 'Treatment plan documented with category, value and priority' },
  { module: 'treatment', code: 'T2', label: 'Acceptance decision recorded with date and status history' },
  { module: 'treatment', code: 'T3', label: 'Follow-up task exists for accepted or deferred treatment' },
  { module: 'treatment', code: 'T4', label: 'Accepted treatment progressed to a booked appointment' },
  { module: 'treatment', code: 'T5', label: 'Pending or overdue plan has evidence of patient contact' },
  { module: 'appointments', code: 'A1', label: 'Appointment booked with date, time, patient reference and branch' },
  { module: 'appointments', code: 'A2', label: 'Reminder sent before the appointment date' },
  { module: 'appointments', code: 'A3', label: 'Confirmation status recorded before the appointment date' },
  { module: 'appointments', code: 'A4', label: 'No-show or cancellation managed with a follow-up task' },
  { module: 'appointments', code: 'A5', label: 'Rebooking or treatment progression completed after cancellation' },
  { module: 'recall', code: 'R1', label: 'Recall record has an accurate due date for the configured interval' },
  { module: 'recall', code: 'R2', label: 'Recall contact attempt recorded against the recall' },
  { module: 'recall', code: 'R3', label: 'Booking or outcome recorded against the recall' },
  { module: 'recall', code: 'R4', label: 'Overdue recall has documented follow-up' },
  { module: 'recall', code: 'R5', label: 'Recall marked completed only after attendance' },
  { module: 'experience', code: 'E1', label: 'Feedback or complaint captured with date, category and branch' },
  { module: 'experience', code: 'E2', label: 'Complaint categorised and assigned an owner' },
  { module: 'experience', code: 'E3', label: 'Response provided within the resolution target' },
  { module: 'experience', code: 'E4', label: 'Resolution documented and communicated' },
  { module: 'experience', code: 'E5', label: 'Escalation and recurring themes reviewed' },
]

export const DEFAULT_IPC_ITEMS: { domain: string; name: string; description: string }[] = [
  { domain: 'Hand hygiene', name: 'Hand hygiene compliance', description: 'Hand hygiene performed at the five moments of patient care; hand rub available at every chair.' },
  { domain: 'PPE', name: 'Personal protective equipment', description: 'Gloves, masks, eye protection and gowns available and worn correctly for every clinical procedure.' },
  { domain: 'Sterilisation & instrument processing', name: 'Sterilisation and instrument processing', description: 'Instruments cleaned, inspected, packaged and sterilised with validated autoclave cycles and traceability logs.' },
  { domain: 'Cleaning & disinfection', name: 'Cleaning and disinfection', description: 'Clinical surfaces, spittoons and equipment decontaminated between patients and per the cleaning schedule.' },
  { domain: 'Waste segregation', name: 'Waste segregation', description: 'Clinical, infectious and domestic waste separated, labelled, stored and collected correctly.' },
  { domain: 'Sharps safety', name: 'Sharps safety', description: 'Sharps handled safely, never recapped by hand, and disposed in puncture-proof containers below fill line.' },
  { domain: 'Environmental cleanliness', name: 'Environmental cleanliness', description: 'Clinical and reception areas clean, uncluttered and fit for patient care.' },
  { domain: 'IPC supplies', name: 'IPC supplies', description: 'Hand rub, PPE, disinfectants, waste bags and sharps containers stocked to defined minimum levels.' },
  { domain: 'Water & sanitation controls', name: 'Water and sanitation controls', description: 'Dental unit waterlines flushed and tested, handwashing facilities and sanitation maintained.' },
]

const FALLBACK_RULES = Object.fromEntries(DEFAULT_RULES.map((r) => [r.key, r.value]))

export function getRules(practiceId: string): Record<string, number> {
  const rows = all<{ key: string; value: number }>('SELECT key, value FROM notification_rules WHERE practice_id = ?', practiceId)
  const out: Record<string, number> = { ...FALLBACK_RULES }
  for (const row of rows) out[row.key] = row.value
  return out
}

export type KpiTarget = { target: number; direction: 'higher' | 'lower'; unit: string; label: string }

export function getTargets(practiceId: string): Record<string, KpiTarget> {
  const rows = all<{ kpi_key: string; label: string; target: number; direction: string; unit: string }>(
    'SELECT kpi_key, label, target, direction, unit FROM kpi_targets WHERE practice_id = ?',
    practiceId,
  )
  const out: Record<string, KpiTarget> = {}
  for (const row of rows) out[row.kpi_key] = { target: row.target, direction: row.direction === 'lower' ? 'lower' : 'higher', unit: row.unit, label: row.label }
  return out
}

export function getRuleRow(practiceId: string, key: string) {
  return get<{ id: string; label: string; description: string; value: number; unit: string }>(
    'SELECT id, label, description, value, unit FROM notification_rules WHERE practice_id = ? AND key = ?',
    practiceId,
    key,
  )
}
