import Link from 'next/link'
import { ArrowRight, CircleAlert, CircleCheck, Clock } from 'lucide-react'
import { URGENCY_META, type Decision, type DecisionUrgency, type DecisionBrief } from '@/lib/decisions'
import { btn, type Tone } from './ui'

const URGENCY_TONE: Record<DecisionUrgency, Tone> = { act: 'critical', decide: 'warning', watch: 'good' }

const URGENCY_CLASS: Record<DecisionUrgency, string> = {
  act: 'bg-danger-bg text-danger',
  decide: 'bg-warning-bg text-warning',
  watch: 'bg-success-bg text-success',
}

function urgencyIcon(urgency: DecisionUrgency) {
  if (urgency === 'act') return <CircleAlert className="size-3.5" strokeWidth={2.25} />
  if (urgency === 'decide') return <Clock className="size-3.5" strokeWidth={2.25} />
  return <CircleCheck className="size-3.5" strokeWidth={2.25} />
}

export function decisionActionHref(d: Decision) {
  const params = new URLSearchParams({
    prefill_title: d.title,
    prefill_description: `${d.evidence}\n\nRecommended decision: ${d.recommendation}\n\nExpected impact: ${d.impact}`,
    source: d.source,
    priority: d.priority,
    returnTo: '/decisions',
  })
  if (d.module !== 'finance') params.set('module', d.module)
  return `/actions/new?${params.toString()}`
}

export function UrgencyChip({ urgency, count }: { urgency: DecisionUrgency; count?: number }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide ${URGENCY_CLASS[urgency]}`}>
      {urgencyIcon(urgency)}
      {URGENCY_META[urgency].label}{typeof count === 'number' ? ` · ${count}` : ''}
    </span>
  )
}

export function DecisionCard({ decision, rank, canCreateAction }: { decision: Decision; rank?: number; canCreateAction?: boolean }) {
  return (
    <article className="card flex flex-col p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          {typeof rank === 'number' ? (
            <span className="flex size-6 items-center justify-center rounded-full bg-primary text-[11px] font-extrabold text-primary-foreground tnum">{rank}</span>
          ) : null}
          <span className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">{decision.moduleLabel}</span>
        </div>
        <UrgencyChip urgency={decision.urgency} />
      </div>

      <h3 className="mt-3 text-base font-extrabold leading-snug tracking-tight text-foreground text-pretty">{decision.title}</h3>

      <dl className="mt-4 flex flex-col gap-3 text-sm">
        <div>
          <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">What the records show</dt>
          <dd className="mt-1 leading-relaxed text-foreground/85">{decision.evidence}</dd>
        </div>
        <div className="rounded-xl bg-primary-soft px-3.5 py-3">
          <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-primary">Nia recommends</dt>
          <dd className="mt-1 leading-relaxed text-foreground">{decision.recommendation}</dd>
        </div>
        <div>
          <dt className="text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">Expected impact</dt>
          <dd className="mt-1 leading-relaxed text-foreground/85">{decision.impact}</dd>
        </div>
      </dl>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3">
        <Link href={decision.href} className="text-xs font-bold text-primary hover:underline">Review the records →</Link>
        {canCreateAction && decision.urgency !== 'watch' ? (
          <Link href={decisionActionHref(decision)} className={`${btn.primary} ${btn.sm}`}>
            Turn into action <ArrowRight className="size-3.5" />
          </Link>
        ) : null}
      </div>
    </article>
  )
}

/** The single summary banner: what Nia decided the owner should look at first. */
export function DecisionBanner({ brief, showCta = true }: { brief: DecisionBrief; showCta?: boolean }) {
  return (
    <section aria-label="Nia decision brief" className="overflow-hidden rounded-2xl bg-primary p-6 text-white">
      <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-lime">Nia decision brief · {brief.period.label}</p>
          <h2 className="mt-2 max-w-2xl text-2xl font-extrabold leading-tight tracking-tight text-balance md:text-3xl">{brief.summary.headline}</h2>
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/70 text-pretty">{brief.summary.detail}</p>
          <div className="mt-4 flex flex-wrap gap-2">
            <UrgencyChip urgency="act" count={brief.counts.act} />
            <UrgencyChip urgency="decide" count={brief.counts.decide} />
            <UrgencyChip urgency="watch" count={brief.counts.watch} />
          </div>
        </div>
        {showCta ? (
          <Link href={`/decisions${brief.period.custom ? `?from=${brief.period.start}&to=${brief.period.end}` : `?period=${brief.period.type}`}`} className={`${btn.lime} shrink-0`}>
            Open Decision Centre
          </Link>
        ) : null}
      </div>
    </section>
  )
}

export function DecisionList({ decisions, limit, canCreateAction }: { decisions: Decision[]; limit?: number; canCreateAction?: boolean }) {
  const shown = limit ? decisions.slice(0, limit) : decisions
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {shown.map((decision, i) => (
        <DecisionCard key={decision.id} decision={decision} rank={i + 1} canCreateAction={canCreateAction} />
      ))}
    </div>
  )
}

export { URGENCY_TONE, URGENCY_CLASS }
