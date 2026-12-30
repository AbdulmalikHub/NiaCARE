import type { SessionUser } from './auth'

export type NavItem = { href: string; label: string; icon: string; exact?: boolean }
export type NavGroup = { title: string; items: NavItem[] }

const intelligence: NavItem[] = [
  { href: '/intelligence/treatment', label: 'Treatment Performance', icon: 'stethoscope' },
  { href: '/intelligence/appointments', label: 'Follow-up & Appointments', icon: 'calendarClock' },
  { href: '/intelligence/recall', label: 'Recall Performance', icon: 'refresh' },
  { href: '/intelligence/experience', label: 'Patient Experience', icon: 'message' },
  { href: '/intelligence/safety', label: 'Patient Safety & IPC', icon: 'shieldAlert' },
]

export function navFor(user: SessionUser): NavGroup[] {
  const has = (p: string) => user.permissions.includes(p)
  const notifications: NavItem = { href: '/notifications', label: 'Notifications', icon: 'bell' }
  const hasIntelligence = has('intelligence.view')

  if (user.role === 'owner') {
    return [
      { title: 'Overview', items: [{ href: '/owner', label: 'Practice Overview', icon: 'dashboard' }, notifications] },
      ...(hasIntelligence ? [{ title: 'Intelligence', items: intelligence }] : []),
      {
        title: 'Leadership',
        items: [
          { href: '/actions', label: 'Management Actions', icon: 'listChecks' },
          { href: '/audits', label: 'Quarterly Audits', icon: 'clipboardCheck' },
          { href: '/reports', label: 'Reports', icon: 'chart' },
        ],
      },
      {
        title: 'Administration',
        items: [
          { href: '/practice', label: 'Practice & Branches', icon: 'building' },
          { href: '/users', label: 'Users & Roles', icon: 'users' },
          { href: '/settings', label: 'Rules & Targets', icon: 'settings' },
        ],
      },
      { title: 'Account', items: [{ href: '/profile', label: 'My Profile', icon: 'user' }] },
    ]
  }

  if (user.role === 'manager') {
    return [
      { title: 'Overview', items: [{ href: '/manager', label: 'Operations Dashboard', icon: 'dashboard' }, notifications] },
      ...(hasIntelligence ? [{ title: 'Intelligence', items: intelligence }] : []),
      {
        title: 'Operations',
        items: [
          { href: '/treatment-plans', label: 'Treatment Plans', icon: 'clipboardList' },
          { href: '/follow-ups', label: 'Follow-ups', icon: 'phone' },
          { href: '/appointments', label: 'Appointments', icon: 'calendar' },
          { href: '/recalls', label: 'Recalls', icon: 'refresh' },
          { href: '/experience', label: 'Complaints', icon: 'message' },
          { href: '/incidents', label: 'Safety Incidents', icon: 'alert' },
          { href: '/ipc-audits', label: 'IPC Audits', icon: 'clipboardCheck' },
          { href: '/ipc/findings', label: 'IPC Findings', icon: 'shieldAlert' },
        ],
      },
      {
        title: 'Management',
        items: [
          { href: '/audits', label: 'Quarterly Audits', icon: 'clipboardCheck' },
          { href: '/actions', label: 'Management Actions', icon: 'listChecks' },
          { href: '/reports', label: 'Reports', icon: 'chart' },
        ],
      },
      { title: 'Account', items: [{ href: '/profile', label: 'My Profile', icon: 'user' }] },
    ]
  }

  if (user.role === 'dentist') {
    return [
      { title: 'My Work', items: [{ href: '/dentist', label: 'My Treatment Tasks', icon: 'dashboard' }, { href: '/treatment-plans', label: 'Treatment Plans', icon: 'clipboardList' }, notifications] },
      { title: 'Account', items: [{ href: '/profile', label: 'My Profile', icon: 'user' }] },
    ]
  }

  if (user.role === 'coordinator') {
    return [
      { title: 'My Work', items: [{ href: '/coordinator', label: 'My Dashboard', icon: 'dashboard' }, { href: '/follow-ups', label: 'Follow-ups', icon: 'phone' }, notifications] },
      { title: 'Account', items: [{ href: '/profile', label: 'My Profile', icon: 'user' }] },
    ]
  }

  if (user.role === 'front_office') {
    return [
      {
        title: 'My Work',
        items: [
          { href: '/front-office', label: "Today's Work", icon: 'dashboard' },
          { href: '/appointments', label: 'Appointments', icon: 'calendar' },
          { href: '/recalls', label: 'Recall List', icon: 'refresh' },
          notifications,
        ],
      },
      { title: 'Account', items: [{ href: '/profile', label: 'My Profile', icon: 'user' }] },
    ]
  }

  return [
    {
      title: 'Safety & IPC',
      items: [
        { href: '/ipc', label: 'Safety Dashboard', icon: 'dashboard' },
        { href: '/incidents/new', label: 'Report Incident', icon: 'plus' },
        { href: '/incidents', label: 'Incidents & Investigations', icon: 'alert' },
        { href: '/ipc-audits', label: 'IPC Audits', icon: 'clipboardCheck' },
        { href: '/ipc/findings', label: 'IPC Findings', icon: 'shieldAlert' },
        { href: '/actions?kind=corrective', label: 'Corrective Actions', icon: 'listChecks' },
        notifications,
      ],
    },
    { title: 'Account', items: [{ href: '/profile', label: 'My Profile', icon: 'user' }] },
  ]
}
