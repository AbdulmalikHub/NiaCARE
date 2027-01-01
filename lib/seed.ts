import { all, get, run, tx } from './db'
import { addDays, MS_DAY, nowISO, quarterOf, toDateStr } from './dates'
import { AUDIT_MODULES, getOrCreateIpcAudit, getOrCreatePracticeAudit, recalcAudit, sampleRecords, syncFindingFromCheck } from './audits'
import { newId } from './ids'
import {
  DEFAULT_ROLE_PERMISSIONS, FEEDBACK_CATEGORIES, FEEDBACK_CHANNELS, PRIORITIES,
  RECALL_TYPES, ROLES, TREATMENT_CATEGORIES, type Role,
} from './constants'
import { DEFAULT_AUDIT_CRITERIA, DEFAULT_IPC_ITEMS, DEFAULT_KPI_TARGETS, DEFAULT_RULES } from './rules'
import { hashPassword } from './auth'
import { runEngine } from './engine'
import { seedPlatformLayer } from './platform-seed'
import { applyFinancePermission, applyLatePermissionDefaults, backfillPatientDemographics, generateDemographics, seedDemoSpecialisedCases } from './patient-seed'

export const DEMO_PASSWORD = 'NiaCare#2026'
export const DEMO_PRACTICE_CODE = 'NIA-DEMO'

function mulberry32(seed: number) {
  let a = seed
  return () => {
    a |= 0
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function insert(table: string, row: Record<string, unknown>) {
  const keys = Object.keys(row)
  run(`INSERT INTO ${table} (${keys.join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`, ...keys.map((k) => row[k] as string | number | null))
}

const positiveComments = ['Felt listened to and the treatment options were explained clearly.', 'Appointment started on time and the team was welcoming.', 'Clean clinic and the dentist was gentle throughout.', 'The reminder message made it easy to attend on time.']
const negativeComments = ['Waited over an hour past my appointment time.', 'Had to call three times to get my treatment plan cost.', 'Reception could not confirm my appointment on the phone.', 'The sterilisation pouch seal was open when I was seated.']
const neutralComments = ['Good care overall but parking is difficult.', 'Clinician was helpful; billing process took a while.']
const complaintDescriptions: Record<string, string> = {
  'Waiting time': 'Patient reports waiting well beyond the appointment time before being seen.',
  Communication: 'Patient was not informed that the clinician was running behind schedule.',
  'Clinical care': 'Patient reports pain returning after a restoration and wants a review.',
  'Cost & billing': 'Patient says the quoted treatment cost differed from the amount requested at reception.',
  'Facility & cleanliness': 'Patient raised a concern about the cleanliness of the waiting area.',
  'Staff conduct': 'Patient reported that a staff member was dismissive during a phone enquiry.',
  'Appointment access': 'Patient could not get an appointment within two weeks despite pain.',
}
const incidentDescriptions: Record<string, string> = {
  'Medication safety': 'Local anaesthetic cartridge dose was checked twice before administration after an inconsistent label reading.',
  'Sharps injury': 'Used needle punctured a glove while transferring instruments to the tray.',
  'Instrument processing': 'Autoclave cycle log was missing for one morning load.',
  'Patient fall': 'Patient slipped near the reception threshold after standing up quickly.',
  'Treatment complication': 'Post-extraction bleeding reported by phone the evening after the procedure.',
  'Consent & documentation': 'Consent form was signed but the planned procedure was not written on it.',
  'Infection control breach': 'Clinical waste bag was found in the domestic waste bin at the end of the day.',
  Other: 'Raised by staff during the morning huddle.',
}

export function seedDemo() {
  const now = new Date()
  const rnd = mulberry32(20261230)
  const rand = () => rnd()
  const randInt = (min: number, max: number) => Math.floor(rnd() * (max - min + 1)) + min
  const pick = <T,>(list: readonly T[]): T => list[Math.floor(rnd() * list.length)]
  const chance = (p: number) => rnd() < p
  const dayStr = (daysAgo: number) => toDateStr(new Date(now.getTime() - daysAgo * MS_DAY))
  const stamp = (daysAgo: number, hour = 10, minute = 0) => {
    const d = new Date(now.getTime() - daysAgo * MS_DAY)
    d.setUTCHours(hour, minute, 0, 0)
    return d.toISOString()
  }
  const monthAgo = (daysAgo: number) => Math.min(12, Math.floor(daysAgo / 30))
  const acceptanceRate = (daysAgo: number) => 0.55 + ((12 - monthAgo(daysAgo)) / 12) * 0.17 // 55% -> 72% raw acceptance probability
  const noShowRate = (daysAgo: number) => 0.18 - ((12 - monthAgo(daysAgo)) / 12) * 0.09 // 18% -> 9%
  const recallCompletion = (daysAgo: number) => 0.54 + ((12 - monthAgo(daysAgo)) / 12) * 0.24 // 54% -> 78%
  const positiveRate = (daysAgo: number) => 0.74 + ((12 - monthAgo(daysAgo)) / 12) * 0.1

  const patientRefs = Array.from({ length: 90 }, (_, i) => `PT-${1001 + i}`)
  const slots = ['08:30', '09:15', '10:00', '10:45', '11:30', '13:00', '13:45', '14:30', '15:15', '16:00']

  tx(() => {
    const practiceId = newId('prc')
    insert('practices', {
      id: practiceId, name: 'Nia Dental Group', code: DEMO_PRACTICE_CODE, email: 'hello@niadental.co.ke', phone: '+254 720 600 000',
      address: 'Kimathi Street, Nairobi CBD', county: 'Nairobi', is_demo: 1, created_at: stamp(400),
    })

    const central = newId('br')
    const west = newId('br')
    insert('branches', { id: central, practice_id: practiceId, name: 'Nia Dental — Nairobi CBD', code: 'NIA-CBD', address: 'Kimathi Street, Nairobi CBD', phone: '+254 720 600 001', is_active: 1, created_at: stamp(400) })
    insert('branches', { id: west, practice_id: practiceId, name: 'Nia Dental — Westlands', code: 'NIA-WST', address: 'Waiyaki Way, Westlands', phone: '+254 720 600 002', is_active: 1, created_at: stamp(400) })
    const branchIds = [central, west]
    const branchFor = (i: number) => branchIds[i % 2]

    const passwordHash = hashPassword(DEMO_PASSWORD)
    const usersSpec: { key: string; email: string; name: string; role: Role; title: string; branches: string[] }[] = [
      { key: 'owner', email: 'owner@niadental.co.ke', name: 'Wanjiru Kamau', role: 'owner', title: 'Facility Owner', branches: branchIds },
      { key: 'manager', email: 'manager@niadental.co.ke', name: 'Brian Otieno', role: 'manager', title: 'Facility Manager', branches: branchIds },
      { key: 'dentist', email: 'dentist@niadental.co.ke', name: 'Dr. Peter Kamau', role: 'dentist', title: 'Lead Dentist', branches: [central, west] },
      { key: 'dentist2', email: 'aisha@niadental.co.ke', name: 'Dr. Aisha Mohamed', role: 'dentist', title: 'Dentist', branches: [west] },
      { key: 'coordinator', email: 'coordinator@niadental.co.ke', name: 'Mercy Wambui', role: 'coordinator', title: 'Care Coordinator', branches: [central, west] },
      { key: 'coordinator2', email: 'faith@niadental.co.ke', name: 'Faith Njeri', role: 'coordinator', title: 'Care Coordinator', branches: [west] },
      { key: 'frontoffice', email: 'frontoffice@niadental.co.ke', name: 'Kevin Mwangi', role: 'front_office', title: 'Front Office Lead', branches: [central, west] },
      { key: 'frontoffice2', email: 'cynthia@niadental.co.ke', name: 'Cynthia Achieng', role: 'front_office', title: 'Receptionist', branches: [west] },
      { key: 'ipc', email: 'ipc@niadental.co.ke', name: 'Joseph Kiptoo', role: 'ipc', title: 'IPC & Safety Officer', branches: [central, west] },
    ]
    const uid: Record<string, string> = {}
    for (const spec of usersSpec) {
      const id = newId('usr')
      uid[spec.key] = id
      insert('users', {
        id, practice_id: practiceId, email: spec.email, password_hash: passwordHash, full_name: spec.name, role: spec.role,
        title: spec.title, is_active: 1, created_at: stamp(390),
      })
      for (const b of spec.branches) insert('user_branches', { user_id: id, branch_id: b })
    }

    for (const role of ROLES) {
      for (const perm of DEFAULT_ROLE_PERMISSIONS[role.id]) {
        insert('role_permissions', { practice_id: practiceId, role: role.id, permission: perm, allowed: 1 })
      }
    }
    DEFAULT_RULES.forEach((r, i) => insert('notification_rules', {
      id: newId('rule'), practice_id: practiceId, key: r.key, label: r.label, description: r.description, value: r.value, unit: r.unit, level: r.level ?? null, sort_order: i,
    }))
    DEFAULT_KPI_TARGETS.forEach((t, i) => insert('kpi_targets', {
      id: newId('kpi'), practice_id: practiceId, kpi_key: t.kpi_key, label: t.label, target: t.target, direction: t.direction, unit: t.unit, sort_order: i,
    }))
    DEFAULT_AUDIT_CRITERIA.forEach((c, i) => insert('audit_criteria', {
      id: newId('crit'), practice_id: practiceId, module: c.module, code: c.code, label: c.label, sort_order: i,
    }))
    const ipcItems: { id: string; domain: string }[] = []
    DEFAULT_IPC_ITEMS.forEach((item, i) => {
      const id = newId('ipci')
      ipcItems.push({ id, domain: item.domain })
      insert('ipc_checklist_items', { id, practice_id: practiceId, domain: item.domain, name: item.name, description: item.description, sort_order: i, active: 1 })
    })

    const patients: { ref: string; branch: string }[] = []
    for (const ref of patientRefs) {
      const branch = branchFor(randInt(0, 1))
      patients.push({ ref, branch })
      insert('patients', {
        id: newId('pat'), practice_id: practiceId, reference: ref, ...generateDemographics(`demo:${ref}`),
        home_branch_id: branch, created_at: stamp(randInt(60, 420)),
      })
    }
    const patientAt = (branch: string) => {
      const options = patients.filter((p) => p.branch === branch)
      return pick(options.length ? options : patients).ref
    }
    const clinicianAt = (branch: string) => (branch === central ? uid.dentist : chance(0.7) ? uid.dentist2 : uid.dentist)
    const coordinatorAt = (branch: string) => (branch === central ? uid.coordinator : chance(0.6) ? uid.coordinator : uid.coordinator2)
    const frontOfficeAt = (branch: string) => (branch === central ? uid.frontoffice : chance(0.65) ? uid.frontoffice : uid.frontoffice2)

    const valueByCategory: Record<string, [number, number]> = {
      Preventive: [40000, 120000], Restorative: [90000, 450000], Endodontic: [220000, 600000], Prosthodontic: [420000, 1700000],
      Orthodontic: [800000, 2200000], Periodontal: [110000, 480000], 'Oral surgery': [160000, 950000], Cosmetic: [210000, 1300000],
    }

    // ---------- helpers to write workflow records ----------
    let appointmentSeq = 0
    function addAppointment(input: {
      branch: string; ref: string; date: string; time?: string; status: string; planId?: string | null; staff?: string;
      reminderSentAt?: string | null; confirmedAt?: string | null; cancelledReason?: string | null; createdAt: string; createdBy?: string | null;
      historyFrom?: string | null;
    }) {
      const id = newId('apt')
      appointmentSeq++
      insert('appointments', {
        id, practice_id: practiceId, branch_id: input.branch, patient_ref: input.ref, treatment_plan_id: input.planId ?? null,
        scheduled_date: input.date, scheduled_time: input.time ?? slots[appointmentSeq % slots.length], assigned_staff_id: input.staff ?? clinicianAt(input.branch),
        status: input.status, reminder_sent_at: input.reminderSentAt ?? null, confirmed_at: input.confirmedAt ?? null,
        attended_at: input.status === 'Attended' ? `${input.date}T${(input.time ?? '09:00')}:00.000Z` : null,
        cancelled_at: input.status === 'Cancelled' || input.status === 'Rescheduled' || input.status === 'No-show' ? `${input.date}T17:00:00.000Z` : null,
        cancellation_reason: input.cancelledReason ?? null, created_by: input.createdBy ?? uid.frontoffice,
        created_at: input.createdAt, updated_at: input.createdAt,
      })
      insert('appointment_status_history', { id: newId('ah'), appointment_id: id, from_status: input.historyFrom ?? null, to_status: 'Scheduled', changed_by: input.createdBy ?? uid.frontoffice, changed_at: input.createdAt, note: 'Appointment booked' })
      if (input.status !== 'Scheduled') {
        insert('appointment_status_history', { id: newId('ah'), appointment_id: id, from_status: 'Scheduled', to_status: input.status, changed_by: uid.frontoffice, changed_at: input.reminderSentAt ?? input.createdAt, note: null })
      }
      return id
    }

    function addFollowUp(input: {
      branch: string; ref: string; type: string; reason: string; source: string; planId?: string | null; apptId?: string | null;
      assignee: string; dueDate: string; status: string; createdAt: string; lastContactDate?: string | null; outcome?: string | null;
      completedAt?: string | null; escalationLevel?: number; escalatedAt?: string | null; attempts?: number; requiredAction?: string;
    }) {
      const id = newId('fu')
      insert('follow_ups', {
        id, practice_id: practiceId, branch_id: input.branch, patient_ref: input.ref, treatment_plan_id: input.planId ?? null, appointment_id: input.apptId ?? null,
        type: input.type, reason: input.reason, source: input.source, last_contact_date: input.lastContactDate ?? null,
        required_action: input.requiredAction ?? 'Contact patient and record outcome', assigned_to: input.assignee, due_date: input.dueDate,
        status: input.status, contact_attempts: input.attempts ?? (input.status === 'Completed' ? 1 : 0), outcome: input.outcome ?? null,
        escalation_level: input.escalationLevel ?? 0, escalated_at: input.escalatedAt ?? null, completed_at: input.completedAt ?? null,
        created_by: uid.coordinator, created_at: input.createdAt, updated_at: input.completedAt ?? input.createdAt,
      })
      if (input.status === 'Completed' || input.status === 'Escalated') {
        insert('follow_up_events', {
          id: newId('fue'), follow_up_id: id, contact_status: chance(0.85) ? 'Successful' : 'Attempted', outcome: input.outcome ?? 'Appointment booked',
          note: null, next_follow_up_date: null, next_responsible_id: null, created_by: input.assignee, created_at: input.completedAt ?? input.createdAt,
        })
      }
      return id
    }

    // ---------- daily operational history ----------
    let plansCreated = 0
    const recentPlans: { id: string; branch: string; ref: string; value: number }[] = []

    for (let daysAgo = 365; daysAgo >= 1; daysAgo--) {
      const date = dayStr(daysAgo)

      // baseline appointments not tied to a treatment plan
      const apptCount = randInt(1, 2)
      for (let k = 0; k < apptCount; k++) {
        const branch = branchFor(randInt(0, 1))
        const r = rand()
        const ns = noShowRate(daysAgo)
        const status = r < ns ? 'No-show' : r < ns + 0.055 ? (chance(0.35) ? 'Rescheduled' : 'Cancelled') : 'Attended'
        const ref = patientAt(branch)
        const apptId = addAppointment({
          branch, ref, date, status, createdAt: stamp(daysAgo + randInt(3, 12), randInt(8, 15)),
          reminderSentAt: chance(0.9) ? stamp(daysAgo + 2, 9) : null, confirmedAt: chance(0.8) ? stamp(daysAgo + 1, 11) : null,
          cancelledReason: status === 'Rescheduled' ? 'Patient requested a new date' : status === 'Cancelled' ? pick(['Work commitment', 'Feeling unwell', 'Transport issue']) : null,
        })
        if (status === 'No-show' && daysAgo > 2) {
          const completed = daysAgo > 25 ? true : !chance(0.22)
          const outcome = pick(['Appointment booked', 'Appointment booked', 'Appointment booked', 'No response', 'Considering'])
          addFollowUp({
            branch, ref, type: 'No-show follow-up', reason: 'Missed appointment requires follow-up and rebooking', source: 'No-show appointment', apptId,
            assignee: coordinatorAt(branch), dueDate: addDays(date, 1), status: completed ? 'Completed' : 'Open', createdAt: stamp(daysAgo - 1, 9),
            completedAt: completed ? stamp(Math.max(0, daysAgo - 2), 14) : null, outcome: completed ? outcome : null,
            lastContactDate: completed ? dayStr(Math.max(0, daysAgo - 2)) : null,
          })
        }
      }

      // treatment plans
      if (chance(0.9)) {
        plansCreated++
        const branch = branchFor(randInt(0, 1))
        const ref = patientAt(branch)
        const category = pick(TREATMENT_CATEGORIES)
        const [lo, hi] = valueByCategory[category]
        const value = Math.round((lo + rand() * (hi - lo)) / 5) * 5
        const priority = pick(PRIORITIES)
        const clinician = clinicianAt(branch)
        const planId = newId('tp')
        const presentedAt = stamp(daysAgo, 9, 15)
        const acc = acceptanceRate(daysAgo)
        const decided = daysAgo > 45 || chance(0.78)
        let status = 'Presented'
        let acceptedAt: string | null = null
        let declinedAt: string | null = null
        let deferredAt: string | null = null
        let decisionDelta = 0
        if (decided) {
          const decisionSpan = acc + (1 - acc) * 0.65
          const r = rand() * decisionSpan
          decisionDelta = randInt(0, 3)
          if (r < acc) acceptedAt = stamp(Math.max(0, daysAgo - decisionDelta), 11)
          else if (r < acc + (1 - acc) * 0.45) declinedAt = stamp(Math.max(0, daysAgo - decisionDelta), 11)
          else deferredAt = stamp(Math.max(0, daysAgo - decisionDelta), 11)
        }

        let scheduledAt: string | null = null
        let startedAt: string | null = null
        let completedAt: string | null = null
        let lastChange = presentedAt
        let apptDate: string | null = null
        let apptPlan: { date: string; status: string; apptDaysAgo: number } | null = null
        let bookingFollowUp: { completedAt: string; lastContactDate: string } | null = null
        let deferredFollowUp: { dueDate: string; createdAt: string; status: string; completedAt: string | null; lastContactDate: string | null } | null = null

        if (acceptedAt) {
          status = 'Accepted'
          lastChange = acceptedAt
          const acceptedDaysAgo = Math.max(0, daysAgo - decisionDelta)
          const wantsSchedule = daysAgo > 60 ? true : daysAgo > 20 ? chance(0.95) : chance(0.7)
          if (wantsSchedule) {
            const gap = randInt(2, 16)
            const apptDaysAgo = acceptedDaysAgo - gap
            if (apptDaysAgo > -1) {
              apptDate = dayStr(apptDaysAgo)
              const attended = apptDaysAgo >= 1 && (apptDaysAgo > 40 || chance(0.88))
              const apptStatus = apptDaysAgo <= 0 ? (chance(0.5) ? 'Confirmed' : 'Scheduled') : attended ? 'Attended' : pick(['No-show', 'Cancelled'])
              apptPlan = { date: apptDate, status: apptStatus, apptDaysAgo }
              if (apptStatus === 'Attended') {
                scheduledAt = acceptedAt
                status = 'Scheduled'
                if (apptDaysAgo <= 21) {
                  startedAt = stamp(apptDaysAgo, 10)
                  status = 'Started'
                  lastChange = startedAt
                  if (!(apptDaysAgo > 16 && chance(0.4))) {
                    status = 'Completed'
                    completedAt = stamp(apptDaysAgo, 16)
                    lastChange = completedAt
                  }
                } else {
                  status = 'Completed'
                  startedAt = stamp(apptDaysAgo, 10)
                  completedAt = stamp(Math.max(0, apptDaysAgo - 1), 16)
                  lastChange = completedAt
                }
                bookingFollowUp = { completedAt: stamp(Math.max(0, acceptedDaysAgo - 1), 12), lastContactDate: dayStr(Math.max(0, acceptedDaysAgo - 1)) }
              } else if (apptDaysAgo <= 0) {
                scheduledAt = acceptedAt
                status = 'Scheduled'
              } else if (apptDaysAgo <= 21) {
                // recent missed / cancelled appointment -> plan returns to accepted, awaiting rebooking
                status = 'Accepted'
              } else {
                // older missed appointments were eventually rebooked and completed
                scheduledAt = acceptedAt
                status = 'Completed'
                startedAt = stamp(apptDaysAgo, 10)
                completedAt = stamp(Math.max(0, apptDaysAgo - 3), 16)
                lastChange = completedAt
                bookingFollowUp = { completedAt: stamp(Math.max(0, acceptedDaysAgo - 4), 12), lastContactDate: dayStr(Math.max(0, acceptedDaysAgo - 4)) }
              }
            }
          }
        } else if (declinedAt) {
          status = 'Declined'
          lastChange = declinedAt
        } else if (deferredAt) {
          status = 'Deferred'
          lastChange = deferredAt
          const deferredDaysAgo = Math.max(0, daysAgo - randInt(0, 2))
          const dueDaysAgo = deferredDaysAgo - 21
          const completed = dueDaysAgo > 1 && (dueDaysAgo > 45 || chance(0.6))
          deferredFollowUp = {
            dueDate: dayStr(dueDaysAgo), createdAt: stamp(deferredDaysAgo, 12),
            status: dueDaysAgo > 1 ? (completed ? 'Completed' : 'Open') : 'Open',
            completedAt: completed ? stamp(Math.max(0, dueDaysAgo - 1), 13) : null,
            lastContactDate: dueDaysAgo > 1 ? dayStr(Math.max(0, dueDaysAgo - 1)) : null,
          }
        }

        const created = presentedAt
        insert('treatment_plans', {
          id: planId, practice_id: practiceId, branch_id: branch, patient_ref: ref, plan_date: date, category, value, priority, status,
          expected_next_step: status === 'Accepted' ? 'Schedule appointment' : status === 'Presented' ? 'Record patient decision' : status === 'Deferred' ? 'Re-engage at follow-up' : status === 'Declined' ? 'None' : status === 'Scheduled' || status === 'Started' ? 'Attend scheduled appointment' : 'Treatment completed',
          expected_next_step_date: status === 'Presented' ? addDays(date, 14) : status === 'Accepted' ? addDays(acceptedAt!.slice(0, 10), 7) : apptDate ?? null,
          assigned_clinician_id: clinician, notes: chance(0.35) ? 'Discussed options, risks and costs with patient.' : null,
          created_by: clinician, created_at: created, updated_at: lastChange ?? created,
          accepted_at: acceptedAt, scheduled_at: scheduledAt, started_at: startedAt, completed_at: completedAt, declined_at: declinedAt, deferred_at: deferredAt,
          last_status_change_at: lastChange ?? created,
        })
        insert('treatment_status_history', { id: newId('th'), treatment_plan_id: planId, from_status: null, to_status: 'Presented', changed_by: clinician, changed_at: created, note: 'Treatment plan presented' })
        if (status !== 'Presented') insert('treatment_status_history', { id: newId('th'), treatment_plan_id: planId, from_status: 'Presented', to_status: acceptedAt ? 'Accepted' : declinedAt ? 'Declined' : 'Deferred', changed_by: clinician, changed_at: acceptedAt ?? declinedAt ?? deferredAt!, note: null })
        if (scheduledAt) insert('treatment_status_history', { id: newId('th'), treatment_plan_id: planId, from_status: 'Accepted', to_status: 'Scheduled', changed_by: clinician, changed_at: scheduledAt, note: 'Appointment booked' })
        if (startedAt) insert('treatment_status_history', { id: newId('th'), treatment_plan_id: planId, from_status: 'Scheduled', to_status: 'Started', changed_by: clinician, changed_at: startedAt, note: null })
        if (completedAt) insert('treatment_status_history', { id: newId('th'), treatment_plan_id: planId, from_status: 'Started', to_status: 'Completed', changed_by: clinician, changed_at: completedAt, note: 'Treatment completed' })

        if (apptPlan && acceptedAt) {
          const apptDaysAgo = apptPlan.apptDaysAgo
          addAppointment({
            branch, ref, date: apptPlan.date, status: apptPlan.status, planId, staff: clinician, createdAt: acceptedAt,
            reminderSentAt: apptPlan.status === 'Scheduled' ? null : stamp(Math.max(0, apptDaysAgo + 2), 9),
            confirmedAt: apptPlan.status === 'Confirmed' || apptPlan.status === 'Attended' ? stamp(Math.max(0, apptDaysAgo + 1), 10) : null,
            cancelledReason: apptPlan.status === 'Cancelled' ? 'Patient rescheduled by phone' : apptPlan.status === 'No-show' ? 'Did not attend' : null,
          })
          if (bookingFollowUp) {
            addFollowUp({
              branch, ref, type: 'Treatment follow-up', reason: `Accepted treatment awaiting scheduling — ${category}`, source: 'Accepted treatment', planId,
              assignee: coordinatorAt(branch), dueDate: addDays(acceptedAt.slice(0, 10), 7), status: 'Completed', createdAt: acceptedAt,
              completedAt: bookingFollowUp.completedAt, outcome: 'Appointment booked', lastContactDate: bookingFollowUp.lastContactDate,
              requiredAction: 'Book appointment for accepted treatment',
            })
          }
        }
        if (deferredFollowUp) {
          addFollowUp({
            branch, ref, type: 'Deferred treatment follow-up', reason: `Patient deferred ${category} treatment`, source: 'Deferred treatment', planId,
            assignee: coordinatorAt(branch), dueDate: deferredFollowUp.dueDate, createdAt: deferredFollowUp.createdAt, status: deferredFollowUp.status,
            completedAt: deferredFollowUp.completedAt, outcome: 'Considering', lastContactDate: deferredFollowUp.lastContactDate,
            requiredAction: 'Re-engage patient on deferred treatment',
          })
        }

        if (daysAgo <= 30 && status === 'Accepted') recentPlans.push({ id: planId, branch, ref, value })
      }

      // recalls
      if (chance(0.42)) {
        const branch = branchFor(randInt(0, 1))
        const ref = patientAt(branch)
        const type = pick(RECALL_TYPES)
        const dueDate = date
        const rc = recallCompletion(daysAgo)
        let status = 'Completed'
        let completedAt: string | null = null
        let bookedAppt: string | null = null
        let attempts = 0
        let lastContact: string | null = null
        let outcomeNote: string | null = null
        if (chance(rc)) {
          status = 'Completed'
          const attendedDaysAgo = Math.max(0, daysAgo - randInt(0, 12))
          completedAt = stamp(attendedDaysAgo, 15)
          attempts = randInt(1, 2)
          lastContact = dayStr(attendedDaysAgo + randInt(1, 5))
          bookedAppt = addAppointment({ branch, ref, date: dayStr(attendedDaysAgo), status: 'Attended', createdAt: stamp(attendedDaysAgo + randInt(4, 10), 10) })
        } else {
          const r = rand()
          if (daysAgo <= 45 && r < 0.32) {
            status = 'Booked'
            attempts = randInt(1, 2)
            lastContact = dayStr(Math.max(0, daysAgo - randInt(1, 5)))
            const apptDaysAgo = daysAgo - randInt(2, 9) // negative -> future
            bookedAppt = addAppointment({
              branch, ref, date: dayStr(apptDaysAgo), status: apptDaysAgo <= 0 ? (chance(0.5) ? 'Confirmed' : 'Reminder sent') : 'Confirmed',
              createdAt: stamp(Math.max(0, daysAgo - 1), 11), reminderSentAt: stamp(Math.max(0, daysAgo - 2), 9), confirmedAt: stamp(Math.max(0, daysAgo - 3), 10),
            })
            outcomeNote = 'Recall booked over the phone'
          } else if (r < 0.45) {
            status = 'Deferred'; attempts = randInt(1, 2); lastContact = dayStr(Math.max(0, daysAgo - randInt(0, 4)))
          } else if (r < 0.62) {
            status = 'Declined'; attempts = 1; lastContact = dayStr(Math.max(0, daysAgo - randInt(0, 4)))
          } else if (r < 0.86 || daysAgo > 45) {
            status = 'No response'; attempts = randInt(2, 4); lastContact = dayStr(Math.max(0, daysAgo - randInt(1, 6)))
          } else {
            status = daysAgo > 9 ? 'Overdue' : 'Contacted'; attempts = daysAgo > 9 ? randInt(0, 1) : 1; lastContact = daysAgo > 9 ? null : dayStr(Math.max(0, daysAgo - 1))
          }
        }
        insert('recalls', {
          id: newId('rc'), practice_id: practiceId, branch_id: branch, patient_ref: ref, recall_type: type, due_date: dueDate, status,
          contact_attempts: attempts, last_contact_at: lastContact, booked_appointment_id: bookedAppt, assigned_to: frontOfficeAt(branch),
          notes: outcomeNote, created_at: stamp(daysAgo + 30, 9), updated_at: completedAt ?? lastContact ?? stamp(daysAgo, 9), completed_at: completedAt,
        })
      }

      // feedback
      if (chance(0.55)) {
        const branch = branchFor(randInt(0, 1))
        const pos = chance(positiveRate(daysAgo))
        const neg = !pos && chance(0.75)
        const sentiment = pos ? 'positive' : neg ? 'negative' : 'neutral'
        insert('feedback', {
          id: newId('fb'), practice_id: practiceId, branch_id: branch, patient_ref: patientAt(branch), received_date: date,
          channel: pick(FEEDBACK_CHANNELS), sentiment, rating: pos ? randInt(4, 5) : neg ? randInt(1, 2) : 3,
          category: pick(FEEDBACK_CATEGORIES), comment: pos ? pick(positiveComments) : neg ? pick(negativeComments) : pick(neutralComments), created_at: stamp(daysAgo, 16),
        })
      }
    }

    // recalls due in the coming weeks (so the recall work queue is populated)
    for (let daysFromNow = 1; daysFromNow <= 30; daysFromNow++) {
      if (chance(0.3)) {
        const branch = branchFor(randInt(0, 1))
        insert('recalls', {
          id: newId('rc'), practice_id: practiceId, branch_id: branch, patient_ref: patientAt(branch), recall_type: pick(RECALL_TYPES),
          due_date: dayStr(-daysFromNow), status: 'Due', contact_attempts: 0, last_contact_at: null, booked_appointment_id: null,
          assigned_to: frontOfficeAt(branch), notes: null, created_at: stamp(30, 9), updated_at: stamp(30, 9), completed_at: null,
        })
      }
    }
    // a couple of recalls due today for the front office queue
    for (let i = 0; i < 2; i++) {
      const branch = branchFor(i)
      insert('recalls', {
        id: newId('rc'), practice_id: practiceId, branch_id: branch, patient_ref: patientAt(branch), recall_type: pick(RECALL_TYPES),
        due_date: dayStr(0), status: 'Due', contact_attempts: 0, last_contact_at: null, booked_appointment_id: null,
        assigned_to: frontOfficeAt(branch), notes: null, created_at: stamp(30, 9), updated_at: stamp(30, 9), completed_at: null,
      })
    }

    // today's appointments for the front office work list
    const today = dayStr(0)
    const todayAppts: { branch: string; time: string; status: string; reminder?: boolean; confirmed?: boolean }[] = [
      { branch: central, time: '08:30', status: 'Attended', reminder: true, confirmed: true },
      { branch: central, time: '09:15', status: 'No-show', reminder: true },
      { branch: central, time: '10:00', status: 'Confirmed', reminder: true, confirmed: true },
      { branch: west, time: '10:45', status: 'Reminder sent', reminder: true },
      { branch: west, time: '13:00', status: 'Unconfirmed' },
      { branch: central, time: '14:30', status: 'Scheduled' },
      { branch: west, time: '15:15', status: 'Confirmed', reminder: true, confirmed: true },
      { branch: west, time: '16:00', status: 'Unconfirmed' },
    ]
    for (const a of todayAppts) {
      addAppointment({
        branch: a.branch, ref: patientAt(a.branch), date: today, time: a.time, status: a.status,
        reminderSentAt: a.reminder ? stamp(1, 9) : null, confirmedAt: a.confirmed ? stamp(1, 11) : null,
        createdAt: stamp(randInt(4, 14), 10), cancelledReason: a.status === 'No-show' ? 'Did not attend' : null,
      })
    }
    // upcoming appointments over the next 10 days with mixed confirmation states
    for (let d = 1; d <= 10; d++) {
      const count = d <= 3 ? 3 : 2
      for (let k = 0; k < count; k++) {
        const branch = branchFor(randInt(0, 1))
        const withinWindow = d <= 3
        const status = withinWindow
          ? pick(['Confirmed', 'Confirmed', 'Reminder sent', 'Unconfirmed', 'Scheduled'])
          : pick(['Scheduled', 'Scheduled', 'Confirmed'])
        addAppointment({
          branch, ref: patientAt(branch), date: dayStr(-d), status,
          reminderSentAt: status === 'Scheduled' || status === 'Unconfirmed' ? null : stamp(1, 9),
          confirmedAt: status === 'Confirmed' ? stamp(1, 10) : null,
          createdAt: stamp(randInt(2, 12), 10),
        })
      }
    }

    // ---------- feedback-driven complaints ----------
    const complaintPlan: { daysAgo: number; status: string; category: string; escalated?: boolean; recurring?: boolean; owner?: string | null; resolution?: string | null; resolvedDaysAgo?: number }[] = [
      { daysAgo: 150, status: 'Closed', category: 'Waiting time', resolution: 'Reception triage process updated and waiting time target shared with team.', resolvedDaysAgo: 140, owner: uid.manager },
      { daysAgo: 132, status: 'Closed', category: 'Cost & billing', resolution: 'Cost breakdown provided and discussed with patient.', resolvedDaysAgo: 122, owner: uid.manager },
      { daysAgo: 118, status: 'Resolved', category: 'Communication', resolution: 'Clinician called patient to explain the treatment plan.', resolvedDaysAgo: 109, owner: uid.manager },
      { daysAgo: 101, status: 'Closed', category: 'Facility & cleanliness', resolution: 'Cleaning schedule revised and verified.', resolvedDaysAgo: 88, owner: uid.manager },
      { daysAgo: 92, status: 'Resolved', category: 'Waiting time', resolution: 'Patient apologised to; slot booking adjusted.', resolvedDaysAgo: 80, owner: uid.manager },
      { daysAgo: 74, status: 'Closed', category: 'Staff conduct', resolution: 'Front office coaching completed.', resolvedDaysAgo: 63, owner: uid.manager },
      { daysAgo: 61, status: 'Resolved', category: 'Appointment access', resolution: 'Urgent care slot introduced on weekday mornings.', resolvedDaysAgo: 50, owner: uid.manager },
      { daysAgo: 47, status: 'Resolved', category: 'Waiting time', resolution: 'Patient rebooked to a quieter slot and offered apology.', resolvedDaysAgo: 39, owner: uid.manager, recurring: true },
      { daysAgo: 33, status: 'Awaiting resolution', category: 'Cost & billing', owner: uid.manager, resolution: 'Refund review in progress with accounts.' },
      { daysAgo: 26, status: 'Awaiting resolution', category: 'Waiting time', owner: uid.manager, recurring: true },
      { daysAgo: 15, status: 'Investigation', category: 'Waiting time', owner: uid.manager, recurring: true, escalated: true },
      { daysAgo: 9, status: 'Assigned', category: 'Communication', owner: uid.manager },
      { daysAgo: 3, status: 'New', category: 'Clinical care', owner: null },
    ]
    for (const c of complaintPlan) {
      const branch = branchFor(randInt(0, 1))
      const id = newId('cmp')
      const received = dayStr(c.daysAgo)
      insert('complaints', {
        id, practice_id: practiceId, branch_id: branch, patient_ref: patientAt(branch), category: c.category, description: complaintDescriptions[c.category],
        received_date: received, owner_id: c.owner ?? null, status: c.status, investigation_status: c.status === 'Investigation' ? 'In progress' : c.status === 'New' ? null : c.status === 'Closed' || c.status === 'Resolved' ? 'Completed' : 'Not started',
        resolution_summary: c.resolution ?? null, target_date: addDays(received, 14),
        resolved_at: c.resolvedDaysAgo !== undefined ? stamp(c.resolvedDaysAgo, 15) : null,
        closed_at: c.status === 'Closed' && c.resolvedDaysAgo !== undefined ? stamp(c.resolvedDaysAgo - 2, 15) : null,
        escalated: c.escalated ? 1 : 0, escalated_at: c.escalated ? stamp(c.daysAgo - 5, 10) : null, recurring: c.recurring ? 1 : 0,
        created_by: uid.frontoffice, created_at: stamp(c.daysAgo, 10), updated_at: stamp(Math.max(0, c.daysAgo - 1), 12),
      })
      insert('complaint_events', { id: newId('ce'), complaint_id: id, kind: 'Received', note: 'Complaint logged at reception', created_by: uid.frontoffice, created_at: stamp(c.daysAgo, 10) })
      if (c.owner) insert('complaint_events', { id: newId('ce'), complaint_id: id, kind: 'Assigned', note: 'Assigned to Facility Manager for review', created_by: uid.manager, created_at: stamp(Math.max(0, c.daysAgo - 1), 9) })
      if (c.resolution) insert('complaint_events', { id: newId('ce'), complaint_id: id, kind: 'Resolution', note: c.resolution, created_by: uid.manager, created_at: stamp(c.resolvedDaysAgo ?? Math.max(0, c.daysAgo - 2), 14) })
    }

    // ---------- safety incidents ----------
    const incidentPlan: { daysAgo: number; severity: string; category: string; status: string; inv: string; closedDaysAgo?: number }[] = [
      { daysAgo: 210, severity: 'Low', category: 'Sharps injury', status: 'Closed', inv: 'Completed', closedDaysAgo: 200 },
      { daysAgo: 180, severity: 'Moderate', category: 'Instrument processing', status: 'Closed', inv: 'Completed', closedDaysAgo: 165 },
      { daysAgo: 150, severity: 'Low', category: 'Consent & documentation', status: 'Closed', inv: 'Completed', closedDaysAgo: 142 },
      { daysAgo: 121, severity: 'Moderate', category: 'Patient fall', status: 'Closed', inv: 'Completed', closedDaysAgo: 104 },
      { daysAgo: 96, severity: 'Low', category: 'Medication safety', status: 'Closed', inv: 'Completed', closedDaysAgo: 90 },
      { daysAgo: 77, severity: 'High', category: 'Infection control breach', status: 'Closed', inv: 'Completed', closedDaysAgo: 58 },
      { daysAgo: 52, severity: 'Low', category: 'Sharps injury', status: 'Closed', inv: 'Completed', closedDaysAgo: 45 },
      { daysAgo: 38, severity: 'Moderate', category: 'Treatment complication', status: 'Closed', inv: 'Completed', closedDaysAgo: 24 },
      { daysAgo: 19, severity: 'High', category: 'Instrument processing', status: 'Under investigation', inv: 'In progress' },
      { daysAgo: 5, severity: 'Serious', category: 'Treatment complication', status: 'Under investigation', inv: 'In progress' },
      { daysAgo: 1, severity: 'Low', category: 'Other', status: 'Open', inv: 'Not started' },
    ]
    incidentPlan.forEach((inc, idx) => {
      const branch = branchFor(idx % 2)
      const id = newId('inc')
      const occurred = stamp(inc.daysAgo, randInt(9, 16))
      insert('safety_incidents', {
        id, practice_id: practiceId, branch_id: branch, reference: `INC-${String(1000 + idx + 1)}`, occurred_at: occurred, category: inc.category, severity: inc.severity,
        description: incidentDescriptions[inc.category], immediate_response: inc.severity === 'Serious' ? 'Patient stabilised, clinician attended immediately, patient referred for review the same day.' : 'Area made safe and clinician informed; details recorded in the incident log.',
        reported_by: uid.ipc, assigned_investigator: inc.status === 'Open' ? null : uid.ipc, investigation_status: inc.inv,
        corrective_action_required: inc.severity === 'High' || inc.severity === 'Serious' || inc.category === 'Instrument processing' ? 1 : 0,
        closure_date: inc.closedDaysAgo !== undefined ? dayStr(inc.closedDaysAgo) : null, status: inc.status,
        created_at: occurred, updated_at: inc.closedDaysAgo !== undefined ? stamp(inc.closedDaysAgo, 12) : occurred,
      })
      insert('incident_events', { id: newId('ie'), incident_id: id, kind: 'Reported', note: 'Incident reported through NiaCare', created_by: uid.ipc, created_at: occurred })
      if (inc.status !== 'Open') insert('incident_events', { id: newId('ie'), incident_id: id, kind: 'Investigation', note: `Investigation ${inc.inv.toLowerCase()}`, created_by: uid.ipc, created_at: stamp(Math.max(0, inc.daysAgo - 1), 11) })
      if (inc.closedDaysAgo !== undefined) insert('incident_events', { id: newId('ie'), incident_id: id, kind: 'Closed', note: 'Investigation completed and corrective learning recorded', created_by: uid.ipc, created_at: stamp(inc.closedDaysAgo, 12) })
    })

    // ---------- previous quarters: completed IPC audits and facility audits ----------
    const nowYear = now.getUTCFullYear()
    const nowQuarter = quarterOf(now)
    const prevQuarterInfo = (back: number) => {
      let y = nowYear
      let q = nowQuarter - back
      while (q <= 0) { q += 4; y -= 1 }
      return { year: y, quarter: q }
    }
    const ipcFindingRefs: { autoclave?: string; sharps?: string } = {}
    const complianceByBack: Record<number, { findings: { domain: string; result: string; risk: string }[] }> = {
      3: { findings: [{ domain: 'Sterilisation & instrument processing', result: 'Non-compliant', risk: 'High' }, { domain: 'Waste segregation', result: 'Non-compliant', risk: 'Medium' }, { domain: 'Water & sanitation controls', result: 'Partially compliant', risk: 'Low' }] },
      2: { findings: [{ domain: 'Sharps safety', result: 'Non-compliant', risk: 'High' }, { domain: 'Hand hygiene', result: 'Non-compliant', risk: 'Medium' }, { domain: 'IPC supplies', result: 'Partially compliant', risk: 'Medium' }] },
      1: { findings: [{ domain: 'Sterilisation & instrument processing', result: 'Non-compliant', risk: 'High' }] },
    }
    const ipcFindingTexts = ['Cycle log missing for one morning load', 'Sharps container overfilled at one chair', 'Hand hygiene compliance not observed for one clinician', 'IPC supplies below minimum stock in one surgery', 'Environmental cleanliness check not signed']
    const auditFindingTexts = ['Decision date missing from the treatment plan record', 'Reminder not recorded before the appointment', 'Follow-up recorded without an outcome', 'Complaint owner not recorded at intake', 'Contact attempt not documented against the recall']

    for (const back of [3, 2, 1]) {
      const { year, quarter } = prevQuarterInfo(back)
      const endDaysAgo = back === 1 ? 92 : back === 2 ? 183 : 274
      const auditDate = dayStr(endDaysAgo)
      const ipc = getOrCreateIpcAudit(practiceId, year, quarter)
      const rows = all<{ id: string; domain: string }>(
        `SELECT i.id, c.domain FROM ipc_audit_items i JOIN ipc_checklist_items c ON c.id = i.checklist_item_id WHERE i.ipc_audit_id = ? ORDER BY c.sort_order`, ipc.id,
      )
      const findingDomains = new Map(complianceByBack[back].findings.map((f) => [f.domain, f]))
      rows.forEach((row, idx) => {
        const f = findingDomains.get(row.domain)
        if (f) {
          const findingText = ipcFindingTexts[idx % ipcFindingTexts.length]
          run('UPDATE ipc_audit_items SET result = ?, finding = ?, risk_level = ?, assessed_by = ?, assessed_at = ?, updated_at = ? WHERE id = ?',
            f.result, findingText, f.risk, uid.ipc, stamp(endDaysAgo, 15), stamp(endDaysAgo, 15), row.id)
          if (back === 1 && f.domain === 'Sterilisation & instrument processing') ipcFindingRefs.autoclave = row.id
          if (back === 2 && f.domain === 'Sharps safety') ipcFindingRefs.sharps = row.id
          if (back >= 2 && f.result === 'Non-compliant') {
            insert('management_actions', {
              id: newId('act'), practice_id: practiceId, branch_id: null, kind: 'corrective', title: `IPC corrective action — ${row.domain}`,
              description: `Corrective action raised from the ${year}-Q${quarter} IPC audit finding: ${findingText}.`, source: 'IPC finding', source_ref: row.id, module: 'safety',
              responsible_id: uid.ipc, priority: f.risk === 'High' ? 'High' : 'Medium', created_date: stamp(endDaysAgo, 16), due_date: dayStr(endDaysAgo - 14), status: 'Closed',
              expected_improvement: null, completion_notes: 'Completed and verified at the next IPC review.', verification_status: 'Verified', verified_by: uid.manager,
              verified_at: stamp(Math.max(0, endDaysAgo - 8), 12), created_by: uid.ipc, completed_at: stamp(Math.max(0, endDaysAgo - 10), 12),
              closed_at: stamp(Math.max(0, endDaysAgo - 8), 12), updated_at: stamp(Math.max(0, endDaysAgo - 8), 12),
            })
          }
        } else {
          run('UPDATE ipc_audit_items SET result = ?, assessed_by = ?, assessed_at = ?, updated_at = ? WHERE id = ?', 'Compliant', uid.ipc, stamp(endDaysAgo, 15), stamp(endDaysAgo, 15), row.id)
        }
      })
      run(`UPDATE ipc_audits SET status = 'Completed', performed_by = ?, audit_date = ?, completed_at = ? WHERE id = ?`, uid.ipc, auditDate, stamp(endDaysAgo, 16), ipc.id)

      const audit = getOrCreatePracticeAudit(practiceId, year, quarter)
      for (const m of AUDIT_MODULES) sampleRecords(audit.id, m, 5)
      const checks = all<{ id: string }>(`SELECT c.id FROM audit_sample_checks c JOIN audit_samples s ON s.id = c.sample_id WHERE s.audit_id = ?`, audit.id)
      for (const chk of checks) {
        const bad = chance(back === 1 ? 0.04 : back === 2 ? 0.07 : 0.06)
        run('UPDATE audit_sample_checks SET result = ?, finding = ?, risk_level = ?, assessed_by = ?, assessed_at = ? WHERE id = ?',
          bad ? 'not_followed' : 'followed', bad ? pick(auditFindingTexts) : null, bad ? pick(['Medium', 'Medium', 'High']) : null, uid.manager, stamp(endDaysAgo, 14), chk.id)
        syncFindingFromCheck(chk.id)
      }
      recalcAudit(audit.id)
      run(`UPDATE audits SET status = 'Completed', audit_date = ?, completed_at = ? WHERE id = ?`, auditDate, stamp(endDaysAgo, 16), audit.id)
    }
    const lastQuarter = prevQuarterInfo(1)
    const lastQuarterAudit = get<{ id: string }>('SELECT id FROM audits WHERE practice_id = ? AND period_label = ?', practiceId, `${lastQuarter.year}-Q${lastQuarter.quarter}`)
    const lastQuarterFinding = lastQuarterAudit
      ? get<{ id: string }>('SELECT id FROM audit_findings WHERE audit_id = ? ORDER BY created_at LIMIT 1', lastQuarterAudit.id)
      : undefined

    // ---------- management actions (seed) ----------
    const action = (input: {
      kind?: string; title: string; description: string; source: string; module?: string; branch?: string | null; responsible?: string | null;
      priority: string; createdDaysAgo: number; dueInDays: number | null; status: string; expected?: string; notes?: string; completedDaysAgo?: number;
      closedDaysAgo?: number; verified?: boolean; createdBy?: string; sourceRef?: string;
    }) => {
      const id = newId('act')
      const created = stamp(input.createdDaysAgo, 10)
      insert('management_actions', {
        id, practice_id: practiceId, branch_id: input.branch ?? null, kind: input.kind ?? 'action', title: input.title, description: input.description,
        source: input.source, source_ref: input.sourceRef ?? null, module: input.module ?? null, responsible_id: input.responsible ?? null, priority: input.priority,
        created_date: created, due_date: input.dueInDays === null ? null : dayStr(-input.dueInDays), status: input.status, expected_improvement: input.expected ?? null,
        completion_notes: input.notes ?? null, verification_status: input.verified ? 'Verified' : null, verified_by: input.verified ? uid.manager : null,
        verified_at: input.verified && input.completedDaysAgo !== undefined ? stamp(input.completedDaysAgo, 16) : null,
        created_by: input.createdBy ?? uid.manager, completed_at: input.completedDaysAgo !== undefined ? stamp(input.completedDaysAgo, 15) : null,
        closed_at: input.closedDaysAgo !== undefined ? stamp(input.closedDaysAgo, 16) : null, updated_at: stamp(Math.max(0, (input.closedDaysAgo ?? input.completedDaysAgo ?? input.createdDaysAgo) - 0), 12),
      })
      return id
    }
    action({
      title: 'Reduce missed appointments with reminder calls and SMS confirmation', description: 'No-show rate was persistently above target. Front office to call patients 48 hours before appointments and send an SMS reminder with confirmation request.',
      source: 'Persistent performance issue', module: 'appointments', priority: 'High', createdDaysAgo: 165, dueInDays: -100, status: 'Closed',
      expected: 'Reduce no-show rate from 18% to below 10% within one quarter', completedDaysAgo: 108, closedDaysAgo: 98, verified: true,
      notes: 'Reminder calls and SMS confirmation running for all appointments. No-show rate tracked monthly in reports.',
    })
    action({
      title: 'Review waiting time complaints and reception triage', description: 'Three complaints about waiting time in the quarter. Review appointment scheduling and patient communication when clinics run late.',
      source: 'Complaint', module: 'experience', priority: 'High', createdDaysAgo: 20, dueInDays: 10, status: 'In progress', responsible: uid.manager,
      expected: 'No more than one waiting time complaint per quarter',
    })
    action({
      title: 'Serious incident investigation — post-extraction bleeding', description: 'Investigate the serious incident reported after an extraction, document findings and confirm the aftercare instructions process.',
      source: 'Safety incident', module: 'safety', priority: 'Critical', createdDaysAgo: 4, dueInDays: 6, status: 'In progress', responsible: uid.ipc, createdBy: uid.ipc,
      expected: 'Investigation completed and aftercare process confirmed',
    })
    action({
      kind: 'corrective', title: 'Reinstate autoclave cycle logging for every load', description: 'Corrective action from IPC audit: cycle log missing for one morning load. Daily sign-off to be completed by the closing nurse.',
      source: 'IPC finding', module: 'safety', priority: 'High', createdDaysAgo: 40, dueInDays: -12, status: 'Overdue', responsible: uid.ipc, createdBy: uid.ipc,
      expected: 'Zero missing autoclave cycle logs at next audit', sourceRef: ipcFindingRefs.autoclave,
    })
    action({
      kind: 'corrective', title: 'Sharps containers placed at every chair and replaced at fill line', description: 'Corrective action from IPC audit finding on sharps safety. Order additional containers and brief the team.',
      source: 'IPC finding', module: 'safety', priority: 'Medium', createdDaysAgo: 18, dueInDays: 9, status: 'In progress', responsible: uid.ipc, createdBy: uid.ipc,
      expected: 'Sharps containers available at every chair, no overfilled containers at next audit', sourceRef: ipcFindingRefs.sharps,
    })
    action({
      kind: 'corrective', title: 'Update consent documentation checklist', description: 'Corrective action from audit finding: planned procedure not written on consent form. Update the consent checklist and re-brief clinicians.',
      source: 'Quarterly audit', module: 'safety', priority: 'Medium', createdDaysAgo: 24, dueInDays: -1, status: 'Pending verification', responsible: uid.manager,
      expected: '100% of sampled consent forms include the planned procedure', notes: 'Checklist updated and shared at clinical meeting.',
      sourceRef: lastQuarterAudit ? `${lastQuarterAudit.id}:${lastQuarterFinding?.id ?? 'finding'}` : undefined,
    })
    action({
      title: 'Recall completion improvement plan', description: 'Recall completion has been below target for three consecutive months. Introduce a weekly overdue recall work block and review contact scripts.',
      source: 'Intelligence insight', module: 'recall', priority: 'High', createdDaysAgo: 26, dueInDays: 14, status: 'Assigned', responsible: uid.frontoffice,
      expected: 'Recall completion rate above 70% within one quarter',
    })
    action({
      title: 'Close treatment documentation gaps found in last quarterly audit', description: 'Sample review found accepted plans without recorded decision dates. Reinforce status updates in NiaCare at the weekly clinical huddle.',
      source: 'Quarterly audit', module: 'treatment', priority: 'Medium', createdDaysAgo: 30, dueInDays: 20, status: 'Open',
      expected: 'All sampled treatment plans show status history and decision dates',
    })
    action({
      title: 'Write off review of deferred prosthodontic cases', description: 'Six patients deferred prosthodontic treatment over 60 days ago with no recorded re-engagement. Assign a coordinator to contact each patient.',
      source: 'Manager investigation', module: 'treatment', priority: 'Low', createdDaysAgo: 45, dueInDays: -6, status: 'Overdue', responsible: uid.coordinator,
      expected: 'Deferred cases re-engaged and outcomes recorded',
    })
    action({
      title: 'Introduce daily huddle for overdue follow-ups', description: 'Follow-up tasks were slipping past due dates. Coordinator to review the overdue list each morning with the Facility Manager.',
      source: 'Intelligence insight', module: 'appointments', priority: 'Medium', createdDaysAgo: 75, dueInDays: -40, status: 'Closed', responsible: uid.coordinator,
      expected: 'Fewer follow-ups past due date', verified: true, completedDaysAgo: 48, closedDaysAgo: 41, notes: 'Huddle running daily since implementation.',
    })

    // ---------- activity log seeds ----------
    const activitySeed: [number, string, string, string, string][] = [
      [30, 'Quarterly audit completed for previous quarter', 'audit', 'audits', 'Facility Manager'],
      [26, 'Management action created from intelligence insight', 'action', 'management_actions', 'Facility Manager'],
      [20, 'Complaint assigned to Facility Manager', 'complaint', 'complaints', 'Facility Manager'],
      [18, 'IPC corrective action created', 'action', 'management_actions', 'IPC / Safety Officer'],
      [5, 'Serious safety incident reported', 'incident', 'safety_incidents', 'IPC / Safety Officer'],
      [4, 'Management action created from safety incident', 'action', 'management_actions', 'IPC / Safety Officer'],
      [2, 'Invitation accepted and account activated', 'user', 'users', 'System'],
    ]
    for (const [daysAgo, detail, entity, entityId, actor] of activitySeed) {
      insert('activity_logs', { id: newId('log'), practice_id: practiceId, user_id: null, actor_name: actor, action: detail, entity, entity_id: entityId, detail, created_at: stamp(daysAgo, 11) })
    }
  })
}

declare global {
  // eslint-disable-next-line no-var
  var __niacareSeeded: boolean | undefined
}

export function ensureApp() {
  if (!globalThis.__niacareSeeded) {
    const row = get<{ c: number }>('SELECT COUNT(*) AS c FROM practices WHERE is_platform = 0')
    if (!row || row.c === 0) {
      seedDemo()
      const practice = get<{ id: string }>('SELECT id FROM practices WHERE code = ?', DEMO_PRACTICE_CODE)
      if (practice) runEngine(practice.id, new Date())
    }
    globalThis.__niacareSeeded = true
  }
  // Idempotent platform layer; it runs once after each reload.
  seedPlatformLayer()
  // Idempotent, each guarded by its own app_meta flag so it runs once per database.
  applyLatePermissionDefaults()
  applyFinancePermission()
  backfillPatientDemographics()
  seedDemoSpecialisedCases()
}

export function nowStamp() {
  return nowISO()
}
