import { all, inClause } from './db'
import { MODULES, type ModuleKey } from './constants'
import {
  computeAllModules, computePracticeHealth, fmtCount, fmtValue, fmtValueCompact,
  type HealthStatus, type ModuleResult, type PracticeHealth, type Scope,
} from './intelligence'
import type { Period } from './period'

/** act = decide today · decide = decide this period · watch = keep an eye on it */
export type DecisionUrgency = 'act' | 'decide' | 'watch'

export type Decision = {
  id: string
  urgency: DecisionUrgency
  module: ModuleKey | 'finance'
  moduleLabel: string
  title: string
  evidence: string
  recommendation: string
  impact: string
  href: string
  source: string
  priority: 'Low' | 'Medium' | 'High' | 'Critical'
}

export type FinanceFacts = {
  collectedPeriod: number
  collectedAllTime: number
  acceptedValue: number
  outstanding: number
  collectionRate: number
  paymentCount: number
}

export type DecisionBrief = {
  period: Period
  modules: Record<ModuleKey, ModuleResult>
  health: PracticeHealth
  decisions: Decision[]
  counts: Record<DecisionUrgency, number>
  summary: { status: HealthStatus; headline: string; detail: string }
  finance: FinanceFacts
}

export const URGENCY_META: Record<DecisionUrgency, { label: string; blurb: string }> = {
  act: { label: 'Decide now', blurb: 'High impact and time-bound — decide today.' },
  decide: { label: 'Decide this period', blurb: 'Worth a decision before the period closes.' },
  watch: { label: 'Watch', blurb: 'On track. No decision needed unless it changes.' },
}

function plural(n: number, word: string, pluralWord?: string) {
  return `${fmtCount(n)} ${n === 1 ? word : pluralWord ?? `${word}s`}`
}

function moduleLabelOf(key: ModuleKey) {
  return MODULES.find((m) => m.key === key)?.label ?? key
}

function financeFacts(scope: Scope, period: Period): FinanceFacts {
  const b = inClause('branch_id', scope.branchIds)
  const collectedPeriod = all<{ total: number }>(
    `SELECT COALESCE(SUM(amount_kes), 0) AS total FROM patient_payments WHERE practice_id = ? AND ${b.sql} AND received_date BETWEEN ? AND ?`,
    scope.practiceId, ...b.params, period.start, period.end,
  )[0]?.total ?? 0
  const allTime = all<{ total: number; count: number }>(
    `SELECT COALESCE(SUM(amount_kes), 0) AS total, COUNT(*) AS count FROM patient_payments WHERE practice_id = ? AND ${b.sql}`,
    scope.practiceId, ...b.params,
  )[0] ?? { total: 0, count: 0 }
  const acceptedValue = all<{ total: number }>(
    `SELECT COALESCE(SUM(value), 0) AS total FROM treatment_plans WHERE practice_id = ? AND ${b.sql}
       AND status IN ('Accepted','Partially accepted','Scheduled','Started','Completed')`,
    scope.practiceId, ...b.params,
  )[0]?.total ?? 0
  const outstanding = Math.max(0, acceptedValue - allTime.total)
  return {
    collectedPeriod,
    collectedAllTime: allTime.total,
    acceptedValue,
    outstanding,
    collectionRate: acceptedValue > 0 ? Math.min(1, allTime.total / acceptedValue) : 0,
    paymentCount: allTime.count,
  }
}

function treatmentDecision(m: ModuleResult): Decision | null {
  const f = m.facts
  if (f.overdue_pending > 0) {
    return {
      id: 'treatment-overdue', urgency: 'act', module: 'treatment', moduleLabel: moduleLabelOf('treatment'),
      title: `Decide the plan for ${plural(f.overdue_pending, 'treatment plan')} past the decision window`,
      evidence: `${fmtCount(f.pending_count)} plans worth ${fmtValue(f.pending_value)} are still at Presented; ${fmtCount(f.overdue_pending)} worth ${fmtValue(f.overdue_pending_value)} are past the decision window.`,
      recommendation: 'Assign each waiting patient to a care coordinator today, call them and record a decision: accepted, declined or deferred. A plan with no recorded decision can never be scheduled.',
      impact: `Half of the overdue value is ${fmtValueCompact(f.overdue_pending_value / 2)} of treatment that can enter the schedule.`,
      href: '/treatment-plans?filter=pending_overdue', source: 'Intelligence insight', priority: 'Critical',
    }
  }
  if (f.pending_count > 0 && m.headline.status !== 'good') {
    return {
      id: 'treatment-pending', urgency: 'decide', module: 'treatment', moduleLabel: moduleLabelOf('treatment'),
      title: `Decide how to clear ${plural(f.pending_count, 'undecided treatment plan')} worth ${fmtValueCompact(f.pending_value)}`,
      evidence: `${fmtCount(f.pending_patients)} patient${f.pending_patients === 1 ? ' has' : 's have'} a presented plan with no recorded decision. ${m.headline.label}: ${m.headline.display}.`,
      recommendation: 'Give the coordinator a daily list of undecided plans and a 3-day callback rule so every patient hears back with a clear next step.',
      impact: 'Earlier decisions lift acceptance and bring forward scheduled treatment value.',
      href: '/treatment-plans?filter=pending', source: 'Intelligence insight', priority: 'High',
    }
  }
  if (f.unscheduled_count > 0 && f.overdue_unscheduled > 0) {
    return {
      id: 'treatment-unscheduled', urgency: 'decide', module: 'treatment', moduleLabel: moduleLabelOf('treatment'),
      title: `Decide who books ${plural(f.overdue_unscheduled, 'accepted plan')} that were never scheduled`,
      evidence: `${fmtCount(f.unscheduled_count)} accepted plans worth ${fmtValue(f.unscheduled_value)} have no appointment; ${fmtCount(f.overdue_unscheduled)} are past the scheduling window.`,
      recommendation: 'Front office books every accepted plan within 48 hours. Review the unscheduled list in the weekly team huddle until it is empty.',
      impact: 'Accepted but unscheduled treatment is the largest revenue leak in most dental facilities.',
      href: '/treatment-plans?filter=unscheduled', source: 'Intelligence insight', priority: 'High',
    }
  }
  return null
}

function appointmentsDecision(m: ModuleResult): Decision | null {
  const f = m.facts
  const overdue = (f.overdue_followups ?? 0) + (f.overdue_noshow ?? 0)
  if (overdue > 0) {
    return {
      id: 'appointments-overdue', urgency: (f.escalated_followups ?? 0) > 0 ? 'act' : 'decide', module: 'appointments', moduleLabel: moduleLabelOf('appointments'),
      title: `Decide who calls ${plural(overdue, 'overdue follow-up')} before the day ends`,
      evidence: `${fmtCount(f.overdue_followups)} treatment follow-ups and ${fmtCount(f.overdue_noshow)} no-show follow-ups are past their due date. ${m.headline.label}: ${m.headline.display}.`,
      recommendation: 'Split the overdue queue between the coordinator and front office this morning, call each patient and record the outcome in the same visit.',
      impact: 'Same-day contact recovers no-shows before the patient books elsewhere.',
      href: '/follow-ups', source: 'Intelligence insight', priority: 'High',
    }
  }
  if ((m.headline.status === 'critical' || m.headline.status === 'warning') && m.headline.value != null) {
    return {
      id: 'appointments-headline', urgency: m.headline.status === 'critical' ? 'act' : 'decide', module: 'appointments', moduleLabel: moduleLabelOf('appointments'),
      title: `Decide how to move ${m.headline.label.toLowerCase()} from ${m.headline.display} to ${m.headline.targetDisplay ?? 'target'}`,
      evidence: `${m.statusReason} Over the period the facility recorded ${fmtCount(f.total)} appointments, ${fmtCount(f.attended)} attended and ${fmtCount(f.no_show)} no-shows.`,
      recommendation: 'Confirm every appointment 24 hours ahead by SMS and M-Pesa-style phone reminder, and rebook any cancellation before the patient leaves the desk.',
      impact: 'Fewer empty chairs and more completed treatment per clinical hour.',
      href: '/intelligence/appointments', source: 'Intelligence insight', priority: m.headline.status === 'critical' ? 'Critical' : 'High',
    }
  }
  return null
}

function recallDecision(m: ModuleResult): Decision | null {
  const f = m.facts
  if (f.overdue > 0) {
    return {
      id: 'recall-overdue', urgency: f.overdue_escalated > 0 ? 'act' : 'decide', module: 'recall', moduleLabel: moduleLabelOf('recall'),
      title: `Decide the recovery plan for ${plural(f.overdue, 'overdue recall')}`,
      evidence: `${fmtCount(f.due_count)} recalls fell due; ${fmtCount(f.completed)} were completed and ${fmtCount(f.overdue)} are overdue${f.overdue_escalated > 0 ? `, ${fmtCount(f.overdue_escalated)} already escalated` : ''}.`,
      recommendation: 'Call escalated recalls personally and book them before ending the call. Send the remaining overdue list a booking SMS with two time options.',
      impact: 'Recalls protect continuing care and fill the diary without new patient acquisition.',
      href: '/recalls', source: 'Intelligence insight', priority: f.overdue_escalated > 0 ? 'High' : 'Medium',
    }
  }
  if (m.headline.status === 'critical' || m.headline.status === 'warning') {
    return {
      id: 'recall-headline', urgency: 'decide', module: 'recall', moduleLabel: moduleLabelOf('recall'),
      title: `Decide how to raise recall completion from ${m.headline.display} to ${m.headline.targetDisplay ?? 'target'}`,
      evidence: m.statusReason,
      recommendation: 'Contact due patients at the start of the month rather than in the last week, and record every contact attempt.',
      impact: 'Higher recall completion keeps preventive and review treatment on schedule.',
      href: '/intelligence/recall', source: 'Intelligence insight', priority: 'Medium',
    }
  }
  return null
}

function experienceDecision(m: ModuleResult): Decision | null {
  const f = m.facts
  if ((f.escalated_open ?? 0) > 0 || (f.overdue_open ?? 0) > 0) {
    return {
      id: 'experience-complaints', urgency: (f.escalated_open ?? 0) > 0 ? 'act' : 'decide', module: 'experience', moduleLabel: moduleLabelOf('experience'),
      title: `Decide the resolution owner for ${plural((f.overdue_open ?? 0) + (f.escalated_open ?? 0), 'complaint')} past target or escalated`,
      evidence: `${fmtCount(f.open_complaints)} complaints are open; ${fmtCount(f.overdue_open)} are past target and ${fmtCount(f.escalated_open)} are escalated.`,
      recommendation: 'Name one owner per open complaint, agree the resolution date with the patient and close the loop in writing.',
      impact: 'Fast complaint resolution protects the facility reputation and prevents repeat complaints.',
      href: '/experience', source: 'Complaint', priority: 'High',
    }
  }
  if ((f.recurring_top_count ?? 0) >= 2) {
    return {
      id: 'experience-theme', urgency: 'decide', module: 'experience', moduleLabel: moduleLabelOf('experience'),
      title: `Decide a permanent fix for the recurring complaint theme (${plural(f.recurring_top_count, 'complaint')})`,
      evidence: `${fmtCount(f.complaints_received)} complaints were received and the same theme repeats ${fmtCount(f.recurring_top_count)} times.`,
      recommendation: 'Treat the repeated theme as a process problem, not a people problem: change the step that causes it and track the category for the next period.',
      impact: 'Removing the root cause reduces complaints at source.',
      href: '/experience', source: 'Complaint', priority: 'Medium',
    }
  }
  if (m.headline.status === 'critical' || m.headline.status === 'warning') {
    return {
      id: 'experience-headline', urgency: 'decide', module: 'experience', moduleLabel: moduleLabelOf('experience'),
      title: `Decide how to improve ${m.headline.label.toLowerCase()} (${m.headline.display} vs ${m.headline.targetDisplay ?? 'target'})`,
      evidence: `${fmtCount(f.feedback_count)} feedback responses: ${fmtCount(f.positive)} positive and ${fmtCount(f.negative)} negative. ${m.statusReason}`,
      recommendation: 'Ask every patient for feedback at checkout and act on the negative themes in the weekly huddle.',
      impact: 'Patient experience drives referrals and review ratings.',
      href: '/intelligence/experience', source: 'Intelligence insight', priority: 'Medium',
    }
  }
  return null
}

function safetyDecision(m: ModuleResult): Decision | null {
  const f = m.facts
  if ((f.serious_open ?? 0) > 0 || (f.overdue_corrective ?? 0) > 0 || (f.high_risk_open ?? 0) > 0) {
    const priority: Decision['priority'] = (f.serious_open ?? 0) > 0 ? 'Critical' : 'High'
    return {
      id: 'safety-risk', urgency: (f.serious_open ?? 0) > 0 ? 'act' : 'decide', module: 'safety', moduleLabel: moduleLabelOf('safety'),
      title: (f.serious_open ?? 0) > 0
        ? `Decide the investigation owner for ${plural(f.serious_open ?? 0, 'open serious incident')}`
        : `Decide who closes the open high-risk IPC findings and overdue corrective actions`,
      evidence: `${plural(f.open_incidents, 'incident')} ${f.open_incidents === 1 ? 'is' : 'are'} open (${fmtCount(f.serious_open)} serious), ${plural(f.high_risk_open, 'high-risk IPC finding')} ${f.high_risk_open === 1 ? 'is' : 'are'} open and ${plural(f.overdue_corrective, 'corrective action')} ${f.overdue_corrective === 1 ? 'is' : 'are'} overdue.`,
      recommendation: 'Assign a named investigator to every serious incident, set a closure date, and stop the affected process until the corrective action is verified.',
      impact: 'Patient safety events are the highest-weighted risk in the facility health score.',
      href: '/intelligence/safety', source: 'Safety incident', priority,
    }
  }
  if (f.compliance_rate >= 0 && (m.headline.status === 'critical' || m.headline.status === 'warning')) {
    return {
      id: 'safety-ipc', urgency: 'decide', module: 'safety', moduleLabel: moduleLabelOf('safety'),
      title: `Decide the IPC action plan for ${m.headline.label.toLowerCase()} at ${m.headline.display}`,
      evidence: `${fmtCount(f.assessed_items)} IPC checklist items were assessed with ${fmtCount(f.compliant_items)} compliant. ${m.statusReason}`,
      recommendation: 'Re-audit the failing domains within two weeks and brief the team on the specific items that failed.',
      impact: 'IPC compliance protects patients and the facility licence.',
      href: '/ipc/findings', source: 'IPC finding', priority: 'Medium',
    }
  }
  return null
}

function financeDecision(fin: FinanceFacts): Decision | null {
  if (fin.outstanding > 0) {
    return {
      id: 'finance-collections', urgency: fin.collectionRate < 0.45 && fin.collectedAllTime > 0 ? 'act' : 'decide', module: 'finance', moduleLabel: 'Revenue & Collections',
      title: `Decide who collects ${fmtValueCompact(fin.outstanding)} of accepted treatment value still uncollected`,
      evidence: `Accepted treatment is worth ${fmtValue(fin.acceptedValue)} and ${fmtValue(fin.collectedAllTime)} has been received (${Math.round(fin.collectionRate * 100)}% collected).`,
      recommendation: 'Reconcile every accepted plan against payments, ask for a deposit at booking and send a polite payment reminder for the balance before the next visit.',
      impact: `Collecting the outstanding balance strengthens cash flow by up to ${fmtValueCompact(fin.outstanding)}.`,
      href: '/finance', source: 'Persistent performance issue', priority: fin.collectionRate < 0.45 && fin.collectedAllTime > 0 ? 'High' : 'Medium',
    }
  }
  return null
}

const URGENCY_RANK: Record<DecisionUrgency, number> = { act: 0, decide: 1, watch: 2 }
const PRIORITY_RANK: Record<Decision['priority'], number> = { Critical: 0, High: 1, Medium: 2, Low: 3 }

/** Turns the five intelligence cards and revenue collections into the decisions a facility owner has to make. */
export function buildDecisionBrief(scope: Scope, period: Period): DecisionBrief {
  const modules = computeAllModules(scope, period, { trendCount: 6 })
  const health = computePracticeHealth(modules)
  const finance = financeFacts(scope, period)

  const candidates: (Decision | null)[] = [
    treatmentDecision(modules.treatment),
    appointmentsDecision(modules.appointments),
    recallDecision(modules.recall),
    experienceDecision(modules.experience),
    safetyDecision(modules.safety),
    financeDecision(finance),
  ]
  const decisions = candidates.filter((d): d is Decision => d !== null).sort(
    (a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
  )

  // A healthy card still gets a "watch" line so the owner can see it was reviewed.
  for (const meta of MODULES) {
    const m = modules[meta.key]
    if (m.status === 'healthy' && !decisions.some((d) => d.module === meta.key)) {
      decisions.push({
        id: `${meta.key}-watch`, urgency: 'watch', module: meta.key, moduleLabel: moduleLabelOf(meta.key),
        title: `${m.label} is on target at ${m.headline.display}`,
        evidence: m.statusReason,
        recommendation: `Keep the current routine for ${m.headline.label.toLowerCase()}. Nia will raise a decision if it slips below target.`,
        impact: 'No action needed this period.',
        href: `/intelligence/${meta.key}`, source: 'Intelligence insight', priority: 'Low',
      })
    }
  }
  decisions.sort((a, b) => URGENCY_RANK[a.urgency] - URGENCY_RANK[b.urgency] || PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority])

  const counts: Record<DecisionUrgency, number> = {
    act: decisions.filter((d) => d.urgency === 'act').length,
    decide: decisions.filter((d) => d.urgency === 'decide').length,
    watch: decisions.filter((d) => d.urgency === 'watch').length,
  }

  const top = decisions.filter((d) => d.urgency !== 'watch')
  const headline =
    counts.act > 0 ? `${counts.act} decision${counts.act === 1 ? '' : 's'} need${counts.act === 1 ? 's' : ''} your call now`
      : counts.decide > 0 ? `${counts.decide} decision${counts.decide === 1 ? '' : 's'} to make this period`
        : 'No decisions needed — every card is on target'
  const detail = top.length > 0
    ? `Start with: ${top[0].title}.`
    : 'Nia reviewed every operating record for this period and found nothing outside target.'

  return {
    period,
    modules,
    health,
    decisions,
    counts,
    summary: { status: health.status, headline, detail },
    finance,
  }
}
