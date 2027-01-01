import type { SessionUser } from './auth'

export type NavItem = {
  href: string
  label: string
  icon: string
  /** Any one of these permissions grants access to the section. Omit for sections every signed-in user can open. */
  permissions?: string[]
}
export type NavGroup = { title: string; items: NavItem[] }

const INTELLIGENCE = ['intelligence.view']
const ACTIONS = ['actions.manage', 'actions.approve', 'safety.manage']
const AUDITS = ['audit.conduct', 'intelligence.view']
const SAFETY_VIEW = ['safety.manage', 'safety.view_all']
const PATIENTS = ['patients.manage']
const SPECIALISED = ['specialised.manage']
const TREATMENT = ['treatment.view_all', 'treatment.manage']
const FOLLOWUPS = ['followups.view_all', 'followups.manage']
const APPOINTMENTS = ['appointments.view_all', 'appointments.manage']
const RECALLS = ['recalls.manage']

const notifications: NavItem = { href: '/notifications', label: 'Notifications', icon: 'bell' }
const profile: NavItem = { href: '/profile', label: 'My Profile', icon: 'user' }

/* Patient Journey: every section that follows a patient from registration to completed treatment. */
const patientJourney: NavItem[] = [
  { href: '/patients', label: 'Patients', icon: 'patients', permissions: PATIENTS },
  { href: '/treatment-plans', label: 'Treatment Plans', icon: 'clipboardList', permissions: TREATMENT },
  { href: '/appointments', label: 'Appointments', icon: 'calendar', permissions: APPOINTMENTS },
  { href: '/follow-ups', label: 'Follow-Up Queue', icon: 'phone', permissions: FOLLOWUPS },
  { href: '/recalls', label: 'Recalls', icon: 'refresh', permissions: RECALLS },
]

/* Specialised Tracking: multi-session clinical programmes that need their own tracker. */
const specialisedTracking: NavItem[] = [
  { href: '/root-canal', label: 'Root Canal Tracker', icon: 'rootcanal', permissions: SPECIALISED },
  { href: '/braces', label: 'Braces Tracker', icon: 'braces', permissions: SPECIALISED },
]

const intelligence: NavItem[] = [
  { href: '/intelligence/treatment', label: 'Treatment Performance', icon: 'stethoscope', permissions: INTELLIGENCE },
  { href: '/intelligence/appointments', label: 'Follow-up & Appointments', icon: 'calendarClock', permissions: INTELLIGENCE },
  { href: '/intelligence/recall', label: 'Recall Performance', icon: 'refresh', permissions: INTELLIGENCE },
  { href: '/intelligence/experience', label: 'Patient Experience', icon: 'message', permissions: INTELLIGENCE },
  { href: '/intelligence/safety', label: 'Patient Safety & IPC', icon: 'shieldAlert', permissions: INTELLIGENCE },
]

function groupsFor(user: SessionUser): NavGroup[] {
  if (user.role === 'super_admin') {
    return [
      {
        title: 'Platform',
        items: [
          { href: '/platform', label: 'Platform Overview', icon: 'dashboard' },
          { href: '/platform/facilities', label: 'Facilities', icon: 'buildings' },
          { href: '/platform/onboard', label: 'Onboard Facility', icon: 'plus' },
          { href: '/platform/revenue', label: 'Revenue & Targets', icon: 'trend' },
        ],
      },
    ]
  }

  if (user.role === 'owner') {
    return [
      {
        title: 'Workspace',
        items: [
          { href: '/decisions', label: 'Decision Centre', icon: 'target', permissions: INTELLIGENCE },
          { href: '/owner', label: 'Facility Overview', icon: 'dashboard', permissions: INTELLIGENCE },
          notifications,
        ],
      },
      { title: 'Patient Journey', items: patientJourney },
      { title: 'Specialised Tracking', items: specialisedTracking },
      { title: 'Intelligence', items: intelligence },
      {
        title: 'Leadership',
        items: [
          { href: '/actions', label: 'Management Actions', icon: 'listChecks', permissions: ACTIONS },
          { href: '/audits', label: 'Quarterly Audits', icon: 'clipboardCheck', permissions: AUDITS },
          { href: '/reports', label: 'Reports', icon: 'chart', permissions: ['reports.view'] },
        ],
      },
      {
        title: 'Administration',
        items: [
          { href: '/owner/facilities', label: 'My Facilities', icon: 'buildings', permissions: ['practice.manage'] },
          { href: '/finance', label: 'Revenue & Payments', icon: 'coins', permissions: ['finance.manage'] },
          { href: '/billing', label: 'Billing & Subscription', icon: 'wallet', permissions: ['billing.manage'] },
          { href: '/users', label: 'Team & Roles', icon: 'users', permissions: ['users.manage'] },
          { href: '/settings', label: 'Rules & Targets', icon: 'settings', permissions: ['settings.manage'] },
        ],
      },
      { title: 'Account', items: [profile] },
    ]
  }

  if (user.role === 'manager') {
    return [
      {
        title: 'Workspace',
        items: [
          { href: '/decisions', label: 'Decision Centre', icon: 'target', permissions: INTELLIGENCE },
          { href: '/manager', label: 'Facility Operations', icon: 'dashboard', permissions: INTELLIGENCE },
          notifications,
        ],
      },
      { title: 'Patient Journey', items: patientJourney },
      { title: 'Specialised Tracking', items: specialisedTracking },
      {
        title: 'Operations',
        items: [
          { href: '/experience', label: 'Complaints', icon: 'message', permissions: ['experience.manage'] },
          { href: '/incidents', label: 'Safety Incidents', icon: 'alert', permissions: SAFETY_VIEW },
          { href: '/ipc-audits', label: 'IPC Audits', icon: 'clipboardCheck', permissions: SAFETY_VIEW },
          { href: '/ipc/findings', label: 'IPC Findings', icon: 'shieldAlert', permissions: SAFETY_VIEW },
        ],
      },
      { title: 'Intelligence', items: intelligence },
      {
        title: 'Leadership',
        items: [
          { href: '/audits', label: 'Quarterly Audits', icon: 'clipboardCheck', permissions: AUDITS },
          { href: '/actions', label: 'Management Actions', icon: 'listChecks', permissions: ACTIONS },
          { href: '/reports', label: 'Reports', icon: 'chart', permissions: ['reports.view'] },
          { href: '/finance', label: 'Revenue & Payments', icon: 'coins', permissions: ['finance.manage'] },
          { href: '/billing', label: 'Billing & Subscription', icon: 'wallet', permissions: ['billing.manage'] },
        ],
      },
      { title: 'Account', items: [profile] },
    ]
  }

  if (user.role === 'dentist') {
    return [
      { title: 'Workspace', items: [{ href: '/dentist', label: 'My Treatment Tasks', icon: 'dashboard', permissions: ['treatment.manage'] }, notifications] },
      { title: 'Patient Journey', items: patientJourney },
      { title: 'Specialised Tracking', items: specialisedTracking },
      { title: 'Account', items: [profile] },
    ]
  }

  if (user.role === 'coordinator') {
    return [
      { title: 'Workspace', items: [{ href: '/coordinator', label: 'My Dashboard', icon: 'dashboard', permissions: ['followups.manage'] }, notifications] },
      { title: 'Patient Journey', items: patientJourney },
      { title: 'Account', items: [profile] },
    ]
  }

  if (user.role === 'front_office') {
    return [
      {
        title: 'Workspace',
        items: [
          { href: '/front-office', label: "Today's Work", icon: 'dashboard', permissions: ['appointments.manage'] },
          { href: '/finance', label: 'Revenue & Payments', icon: 'coins', permissions: ['finance.manage'] },
          notifications,
        ],
      },
      { title: 'Patient Journey', items: patientJourney },
      { title: 'Account', items: [profile] },
    ]
  }

  return [
    {
      title: 'Safety & IPC',
      items: [
        { href: '/ipc', label: 'Safety Dashboard', icon: 'dashboard', permissions: ['safety.manage'] },
        { href: '/incidents/new', label: 'Report Incident', icon: 'plus', permissions: ['safety.manage'] },
        { href: '/incidents', label: 'Incidents & Investigations', icon: 'alert', permissions: SAFETY_VIEW },
        { href: '/ipc-audits', label: 'IPC Audits', icon: 'clipboardCheck', permissions: SAFETY_VIEW },
        { href: '/ipc/findings', label: 'IPC Findings', icon: 'shieldAlert', permissions: SAFETY_VIEW },
        { href: '/actions?kind=corrective', label: 'Corrective Actions', icon: 'listChecks', permissions: ACTIONS },
        notifications,
      ],
    },
    { title: 'Account', items: [profile] },
  ]
}

/** Only expose sections the user can actually open, so a sidebar click never lands on the access-denied page. */
export function navFor(user: SessionUser): NavGroup[] {
  return groupsFor(user)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => !item.permissions || item.permissions.some((p) => user.permissions.includes(p))),
    }))
    .filter((group) => group.items.length > 0)
}
