export type Role = 'owner' | 'manager' | 'dentist' | 'coordinator' | 'front_office' | 'ipc' | 'super_admin'

/** Platform-level role. Not part of ROLES, so it can never be assigned inside a facility. */
export const PLATFORM_ROLE: Role = 'super_admin'

export const ROLES: { id: Role; label: string; short: string; home: string; blurb: string }[] = [
  { id: 'owner', label: 'Facility Owner', short: 'Owner', home: '/owner', blurb: 'Facility-wide intelligence & leadership' },
  { id: 'manager', label: 'Facility Manager', short: 'Manager', home: '/manager', blurb: 'Operations, audits & management actions' },
  { id: 'dentist', label: 'Dentist / Clinician', short: 'Dentist', home: '/dentist', blurb: 'Treatment plans & clinical tasks' },
  { id: 'coordinator', label: 'Care Coordinator', short: 'Coordinator', home: '/coordinator', blurb: 'Patient follow-ups & booking' },
  { id: 'front_office', label: 'Front Office / Reception', short: 'Front Office', home: '/front-office', blurb: 'Appointments, reminders & recall' },
  { id: 'ipc', label: 'IPC / Safety User', short: 'IPC / Safety', home: '/ipc', blurb: 'Incidents, IPC audits & findings' },
]

export function roleLabel(role: string) {
  if (role === PLATFORM_ROLE) return 'Super Admin / Developer'
  return ROLES.find((r) => r.id === role)?.label ?? role
}

export function roleHome(role: string) {
  if (role === PLATFORM_ROLE) return '/platform'
  return ROLES.find((r) => r.id === role)?.home ?? '/login'
}

export const PERMISSIONS: { key: string; label: string; group: string }[] = [
  { key: 'intelligence.view', label: 'View practice intelligence dashboards', group: 'Intelligence' },
  { key: 'reports.view', label: 'View and export reports', group: 'Intelligence' },
  { key: 'patients.manage', label: 'Register patients and view patient journeys', group: 'Patient Journey' },
  { key: 'treatment.view_all', label: 'View all treatment plans', group: 'Patient Journey' },
  { key: 'treatment.manage', label: 'Create and update treatment plans', group: 'Patient Journey' },
  { key: 'followups.view_all', label: 'View all follow-ups across the practice', group: 'Patient Journey' },
  { key: 'followups.manage', label: 'Record patient follow-ups', group: 'Patient Journey' },
  { key: 'appointments.view_all', label: 'View all appointments across the practice', group: 'Patient Journey' },
  { key: 'appointments.manage', label: 'Manage appointments and reminders', group: 'Patient Journey' },
  { key: 'recalls.manage', label: 'Manage recall list and contacts', group: 'Patient Journey' },
  { key: 'specialised.manage', label: 'Manage root canal and braces tracking cases', group: 'Specialised Tracking' },
  { key: 'experience.manage', label: 'Manage feedback and complaints', group: 'Patient experience' },
  { key: 'safety.view_all', label: 'View safety incidents and IPC findings', group: 'Safety & IPC' },
  { key: 'safety.manage', label: 'Report incidents, investigate and conduct IPC audits', group: 'Safety & IPC' },
  { key: 'audit.conduct', label: 'Conduct quarterly facility audits', group: 'Management' },
  { key: 'actions.manage', label: 'Assign, verify and close management actions', group: 'Management' },
  { key: 'actions.approve', label: 'Approve and close management actions', group: 'Management' },
  { key: 'finance.manage', label: 'Record patient payments and view revenue collections', group: 'Administration' },
  { key: 'billing.manage', label: 'Manage the facility subscription and billing', group: 'Administration' },
  { key: 'practice.manage', label: 'Manage practice and branches', group: 'Administration' },
  { key: 'users.manage', label: 'Manage users, roles and permissions', group: 'Administration' },
  { key: 'settings.manage', label: 'Configure rules, targets and checklists', group: 'Administration' },
]

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, string[]> = {
  owner: [
    'intelligence.view', 'reports.view', 'patients.manage', 'treatment.view_all', 'followups.view_all', 'appointments.view_all',
    'specialised.manage', 'safety.view_all', 'actions.manage', 'actions.approve', 'finance.manage', 'billing.manage', 'practice.manage', 'users.manage', 'settings.manage',
  ],
  manager: [
    'intelligence.view', 'reports.view', 'patients.manage', 'treatment.view_all', 'followups.view_all', 'appointments.view_all',
    'specialised.manage', 'experience.manage', 'safety.view_all', 'audit.conduct', 'actions.manage', 'finance.manage', 'billing.manage',
  ],
  dentist: ['patients.manage', 'treatment.manage', 'specialised.manage'],
  coordinator: ['patients.manage', 'followups.manage'],
  front_office: ['patients.manage', 'appointments.manage', 'recalls.manage', 'finance.manage'],
  ipc: ['safety.manage'],
  super_admin: [],
}

/** Permissions added after the first release. Applied once to existing practices during migration. */
export const LATE_PERMISSION_DEFAULTS = ['patients.manage', 'specialised.manage', 'finance.manage']

export const PATIENT_PAYMENT_TYPES = ['Cash', 'M-Pesa', 'SHA / NHIF', 'Private insurance', 'Corporate scheme'] as const
export const PATIENT_GENDERS = ['Female', 'Male'] as const

export const BRACES_STAGES = [
  'Initial Bonding — Stage 1', 'Alignment — Stage 2', 'Alignment — Stage 3', 'Spacing — Stage 4',
  'Bite Correction — Stage 5', 'Finishing — Stage 6', 'Debond — Stage 7', 'Retention — Stage 8',
] as const

/** Roles that can view and manage a facility's subscription and billing. */
export const BILLING_ROLES: Role[] = ['owner', 'manager']

export const PLAN_STATUSES = ['Presented', 'Accepted', 'Partially accepted', 'Scheduled', 'Started', 'Completed', 'Deferred', 'Declined'] as const
export const ACCEPTED_STATUSES = ['Accepted', 'Partially accepted', 'Scheduled', 'Started', 'Completed']
export const ACTIVE_ACCEPTED_STATUSES = ['Accepted', 'Partially accepted']
export const TREATMENT_CATEGORIES = ['Preventive', 'Restorative', 'Endodontic', 'Prosthodontic', 'Orthodontic', 'Periodontal', 'Oral surgery', 'Cosmetic']
export const PRIORITIES = ['Low', 'Medium', 'High'] as const

export const FOLLOWUP_TYPES = ['Treatment follow-up', 'No-show follow-up', 'Recall follow-up', 'Deferred treatment follow-up', 'Patient request'] as const
export const FOLLOWUP_OUTCOMES = ['Appointment booked', 'Considering', 'Deferred', 'Declined', 'No response', 'Other'] as const
export const FOLLOWUP_STATUSES = ['Open', 'In progress', 'Completed', 'Escalated', 'Cancelled'] as const

export const APPOINTMENT_STATUSES = ['Scheduled', 'Reminder sent', 'Confirmed', 'Unconfirmed', 'Attended', 'Cancelled', 'No-show', 'Rescheduled'] as const
export const RECALL_STATUSES = ['Due', 'Contacted', 'Booked', 'Deferred', 'Declined', 'No response', 'Completed', 'Overdue'] as const
export const RECALL_TYPES = ['6-month check-up', 'Annual review', 'Periodontal maintenance', 'Post-treatment review', 'Restorative review']
export const RECALL_OUTCOMES = ['Booked', 'Deferred', 'Declined', 'No response'] as const

export const FEEDBACK_CATEGORIES = ['Clinical care', 'Waiting time', 'Communication', 'Facility & cleanliness', 'Cost & billing', 'Staff conduct', 'Appointment access']
export const FEEDBACK_CHANNELS = ['In-clinic survey', 'SMS survey', 'Phone call', 'Online form', 'Comment card']

export const COMPLAINT_STATUSES = ['New', 'Under review', 'Assigned', 'Investigation', 'Awaiting resolution', 'Resolved', 'Closed'] as const
export const COMPLAINT_OPEN_STATUSES = ['New', 'Under review', 'Assigned', 'Investigation', 'Awaiting resolution']
export const COMPLAINT_CATEGORIES = ['Waiting time', 'Communication', 'Clinical care', 'Cost & billing', 'Facility & cleanliness', 'Staff conduct', 'Appointment access']

export const INCIDENT_CATEGORIES = ['Medication safety', 'Sharps injury', 'Instrument processing', 'Patient fall', 'Treatment complication', 'Consent & documentation', 'Infection control breach', 'Other']
export const INCIDENT_SEVERITIES = ['Low', 'Moderate', 'High', 'Serious'] as const
export const INVESTIGATION_STATUSES = ['Not started', 'In progress', 'Completed'] as const

export const IPC_DOMAINS = ['Hand hygiene', 'PPE', 'Sterilisation & instrument processing', 'Cleaning & disinfection', 'Waste segregation', 'Sharps safety', 'Environmental cleanliness', 'IPC supplies', 'Water & sanitation controls']

export const ACTION_STATUSES = ['Open', 'Assigned', 'In progress', 'Pending verification', 'Completed', 'Overdue', 'Closed'] as const
export const ACTION_SOURCES = ['Intelligence insight', 'Quarterly audit', 'Complaint', 'Safety incident', 'IPC finding', 'Persistent performance issue', 'Manager investigation', 'Manual'] as const
export const ACTION_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'] as const

export const NOTIFICATION_LEVELS = ['INFORMATION', 'ATTENTION', 'WARNING', 'CRITICAL'] as const

export const PAYMENT_METHODS = ['M-Pesa', 'Cash', 'Card', 'Bank transfer', 'Insurance', 'Corporate scheme'] as const

export const MODULES = [
  { key: 'treatment', label: 'Treatment Performance', card: 'Card 1', hrefOwner: '/intelligence/treatment', hrefManager: '/intelligence/treatment' },
  { key: 'appointments', label: 'Follow-up & Appointments', card: 'Card 2', hrefOwner: '/intelligence/appointments', hrefManager: '/intelligence/appointments' },
  { key: 'recall', label: 'Recall Performance', card: 'Card 3', hrefOwner: '/intelligence/recall', hrefManager: '/intelligence/recall' },
  { key: 'experience', label: 'Patient Experience', card: 'Card 4', hrefOwner: '/intelligence/experience', hrefManager: '/intelligence/experience' },
  { key: 'safety', label: 'Patient Safety & IPC', card: 'Card 5', hrefOwner: '/intelligence/safety', hrefManager: '/intelligence/safety' },
] as const

export type ModuleKey = (typeof MODULES)[number]['key']

export function moduleLabel(key: string) {
  return MODULES.find((m) => m.key === key)?.label ?? key
}
