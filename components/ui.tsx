import Link from 'next/link'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type { ExceptionItem, HealthStatus, Insight, Kpi, KpiStatus, TrendPoint } from '@/lib/intelligence'

export type Tone = 'good' | 'warning' | 'critical' | 'info' | 'neutral' | 'primary' | 'lime'

const toneClass: Record<Tone, string> = {
  good: 'bg-success-bg text-success',
  warning: 'bg-warning-bg text-warning',
  critical: 'bg-danger-bg text-danger',
  info: 'bg-info-bg text-info',
  neutral: 'bg-surface text-muted-foreground',
  primary: 'bg-primary-soft text-primary',
  lime: 'bg-lime text-lime-foreground',
}

const dotClass: Record<Tone, string> = {
  good: 'bg-success',
  warning: 'bg-warning',
  critical: 'bg-danger',
  info: 'bg-info',
  neutral: 'bg-muted-foreground',
  primary: 'bg-primary',
  lime: 'bg-lime',
}

export function healthTone(status: HealthStatus): Tone {
  return status === 'healthy' ? 'good' : status === 'attention' ? 'warning' : status === 'critical' ? 'critical' : 'neutral'
}

export function kpiTone(status: KpiStatus): Tone {
  return status === 'good' ? 'good' : status === 'warning' ? 'warning' : status === 'critical' ? 'critical' : 'neutral'
}

export const btn = {
  primary: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-semibold text-primary-foreground transition hover:bg-primary-deep disabled:opacity-50',
  lime: 'inline-flex items-center justify-center gap-1.5 rounded-lg bg-lime px-3.5 py-2 text-sm font-semibold text-lime-foreground transition hover:brightness-95 disabled:opacity-50',
  secondary: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-border-strong bg-card px-3.5 py-2 text-sm font-semibold text-foreground transition hover:border-primary hover:text-primary disabled:opacity-50',
  ghost: 'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-primary transition hover:bg-primary-soft disabled:opacity-50',
  danger: 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-danger/30 bg-danger-bg px-3 py-1.5 text-sm font-semibold text-danger transition hover:border-danger disabled:opacity-50',
  sm: '!px-2.5 !py-1 !text-xs',
}

export function Card({ className, children, id }: { className?: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className={cn('card', className)}>
      {children}
    </section>
  )
}

export function PageHeader({ title, description, actions, eyebrow }: { title: string; description?: ReactNode; actions?: ReactNode; eyebrow?: string }) {
  return (
    <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1 text-xs font-semibold uppercase tracking-[0.12em] text-primary">{eyebrow}</p> : null}
        <h1 className="text-2xl font-extrabold tracking-tight text-foreground md:text-[1.75rem]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-3xl text-sm leading-relaxed text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  )
}

export function SectionTitle({ title, description, action, className }: { title: string; description?: ReactNode; action?: ReactNode; className?: string }) {
  return (
    <div className={cn('flex flex-wrap items-start justify-between gap-3', className)}>
      <div>
        <h2 className="text-base font-bold text-foreground">{title}</h2>
        {description ? <p className="mt-0.5 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
    </div>
  )
}

export function Badge({ tone = 'neutral', children, dot, className }: { tone?: Tone; children: ReactNode; dot?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-semibold', toneClass[tone], className)}>
      {dot ? <span className={cn('size-1.5 rounded-full', dotClass[tone])} /> : null}
      {children}
    </span>
  )
}

export function StatusPill({ status, label, className }: { status: HealthStatus; label?: string; className?: string }) {
  const text = label ?? (status === 'healthy' ? 'Healthy' : status === 'attention' ? 'Needs attention' : status === 'critical' ? 'Action required' : 'Insufficient data')
  return (
    <Badge tone={healthTone(status)} dot className={className}>
      {text}
    </Badge>
  )
}

export function Dot({ tone }: { tone: Tone }) {
  return <span className={cn('inline-block size-2 shrink-0 rounded-full', dotClass[tone])} />
}

export function EmptyState({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border-strong bg-surface/60 px-6 py-10 text-center">
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description ? <p className="mt-1 max-w-md text-sm text-muted-foreground">{description}</p> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}

export function KpiTile({ kpi, compact }: { kpi: Kpi; compact?: boolean }) {
  const tone = kpiTone(kpi.status)
  return (
    <div className="rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{kpi.label}</p>
        <Dot tone={tone} />
      </div>
      <p className={cn('mt-2 font-extrabold tracking-tight text-foreground tnum', compact ? 'text-xl' : 'text-2xl')}>{kpi.display}</p>
      <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {kpi.targetDisplay ? <span className="font-medium text-foreground/70">Target {kpi.targetDisplay}</span> : null}
        {kpi.status === 'none' && kpi.targetDisplay ? <span className="text-muted-foreground">· {kpi.sample < kpi.minSample ? `insufficient data (${kpi.sample}/${kpi.minSample})` : 'no status'}</span> : null}
      </div>
      {!compact ? <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{kpi.hint}</p> : null}
    </div>
  )
}

export function TrendBars({ points, tone = 'primary', className }: { points: TrendPoint[]; tone?: 'primary' | 'lime'; className?: string }) {
  const max = Math.max(1, ...points.map((p) => p.value ?? 0))
  return (
    <div className={cn('flex h-14 items-end gap-1.5', className)} aria-hidden="true">
      {points.map((p) => {
        const height = p.value == null ? 6 : Math.max(6, Math.round(((p.value ?? 0) / max) * 100))
        const barTone = p.status === 'good' ? 'bg-success' : p.status === 'warning' ? 'bg-warning' : p.status === 'critical' ? 'bg-danger' : 'bg-border-strong'
        return (
          <div key={p.label} className="group flex flex-1 flex-col items-center justify-end gap-1" title={`${p.label}: ${p.display}`}>
            <div className={cn('w-full rounded-t-sm', tone === 'lime' && p.status === 'good' ? 'bg-lime' : barTone)} style={{ height: `${height}%` }} />
            <span className="text-[10px] leading-none text-muted-foreground">{p.short.split(' ')[0]}</span>
          </div>
        )
      })}
    </div>
  )
}

export function HeatBar({ value, tone = 'primary' }: { value: number; tone?: 'primary' | 'lime' | 'success' | 'warning' | 'danger' }) {
  const color = tone === 'primary' ? 'bg-primary' : tone === 'lime' ? 'bg-lime' : tone === 'success' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : 'bg-danger'
  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-surface">
      <div className={cn('h-full rounded-full', color)} style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  )
}

export function InsightList({ insights, showModule, moduleLabel }: { insights: Insight[]; showModule?: boolean; moduleLabel?: (m: string) => string }) {
  if (insights.length === 0) return <EmptyState title="No management insights for this period" description="All tracked indicators are within target and no exceptions require management attention." />
  return (
    <ul className="flex flex-col gap-3">
      {insights.map((insight, i) => {
        const tone: Tone = insight.severity === 'critical' ? 'critical' : insight.severity === 'warning' ? 'warning' : 'info'
        const query = new URLSearchParams()
        if (insight.suggestedAction) {
          query.set('prefill_title', insight.suggestedAction.title)
          query.set('prefill_description', insight.suggestedAction.description)
          query.set('module', insight.suggestedAction.module)
          query.set('source', insight.suggestedAction.source)
          query.set('priority', insight.suggestedAction.priority)
        }
        return (
          <li key={`${insight.title}-${i}`} className={cn('rounded-xl border-l-4 bg-card p-4 shadow-[0_1px_2px_rgba(28,26,34,0.04)] ring-1 ring-border', insight.severity === 'critical' ? 'border-l-danger' : insight.severity === 'warning' ? 'border-l-warning' : 'border-l-info')}>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone}>{insight.severity === 'critical' ? 'Critical' : insight.severity === 'warning' ? 'Needs attention' : 'Information'}</Badge>
              {showModule && moduleLabel ? <Badge tone="neutral">{moduleLabel(insight.module)}</Badge> : null}
            </div>
            <h3 className="mt-2 text-sm font-bold text-foreground">{insight.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-foreground/80">{insight.body}</p>
            <p className="mt-2 text-xs leading-relaxed text-muted-foreground">{insight.evidence}</p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              {insight.href ? <Link href={insight.href} className={cn(btn.ghost, btn.sm)}>View underlying data</Link> : null}
              {insight.suggestedAction ? (
                <Link href={`/actions/new?${query.toString()}`} className={cn(btn.secondary, btn.sm)}>
                  Suggest management action
                </Link>
              ) : null}
            </div>
          </li>
        )
      })}
    </ul>
  )
}

export function ExceptionList({ exceptions }: { exceptions: ExceptionItem[] }) {
  if (exceptions.length === 0) return <p className="rounded-xl bg-success-bg px-4 py-3 text-sm font-medium text-success">No exceptions in this period.</p>
  return (
    <ul className="flex flex-col divide-y divide-border">
      {exceptions.map((ex) => (
        <li key={ex.key} className="flex flex-wrap items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
          <div className="flex min-w-0 items-start gap-2.5">
            <span className="mt-1.5"><Dot tone={ex.severity === 'critical' ? 'critical' : ex.severity === 'warning' ? 'warning' : 'info'} /></span>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-foreground">
                {ex.label} <span className="ml-1 font-mono text-xs text-muted-foreground">× {ex.count}</span>
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{ex.note}</p>
            </div>
          </div>
          <Link href={ex.href} className={cn(btn.secondary, btn.sm)}>
            View records
          </Link>
        </li>
      ))}
    </ul>
  )
}

export function Stat({ label, value, hint, tone = 'neutral' }: { label: string; value: ReactNode; hint?: ReactNode; tone?: Tone }) {
  return (
    <div className="rounded-xl border border-border bg-surface/60 px-4 py-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</p>
      <p className={cn('mt-1 text-xl font-extrabold tracking-tight tnum', tone === 'critical' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'good' ? 'text-success' : 'text-foreground')}>{value}</p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  )
}

export function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 py-2 sm:flex-row sm:gap-4">
      <dt className="w-44 shrink-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm text-foreground">{children}</dd>
    </div>
  )
}

export function Tabs({ tabs, current }: { tabs: { href: string; label: string; count?: number }[]; current: string }) {
  return (
    <nav className="flex flex-wrap gap-1 overflow-x-auto rounded-xl bg-surface p-1" aria-label="Views">
      {tabs.map((tab) => {
        const active = tab.href === current
        return (
          <Link
            key={tab.href}
            href={tab.href}
            className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-sm font-semibold transition', active ? 'bg-primary text-primary-foreground shadow-sm' : 'text-muted-foreground hover:bg-card hover:text-foreground')}
          >
            {tab.label}
            {tab.count !== undefined ? <span className={cn('rounded-full px-1.5 text-[11px] font-bold tnum', active ? 'bg-lime text-lime-foreground' : 'bg-card text-muted-foreground')}>{tab.count}</span> : null}
          </Link>
        )
      })}
    </nav>
  )
}

export function withParams(path: string, params: Record<string, string | undefined | null>) {
  const sp = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') sp.set(key, value)
  }
  const qs = sp.toString()
  return qs ? `${path}?${qs}` : path
}

export function statusBadgeTone(status: string): Tone {
  const s = status.toLowerCase()
  if (['completed', 'closed', 'attended', 'resolved', 'compliant', 'followed', 'good', 'verified', 'active', 'accepted', 'booked'].some((v) => s === v)) return 'good'
  if (['cancelled', 'declined', 'no-show', 'no response', 'not followed', 'non-compliant', 'rejected'].some((v) => s === v)) return 'critical'
  if (['overdue', 'escalated', 'pending verification', 'partially compliant', 'deferred', 'awaiting resolution', 'in progress', 'under investigation', 'investigation'].some((v) => s === v)) return 'warning'
  if (['assigned', 'contacted', 'scheduled', 'confirmed', 'reminder sent', 'presented', 'open', 'new', 'due', 'under review', 'rescheduled', 'started', 'sent'].some((v) => s === v)) return 'info'
  return 'neutral'
}

export function TableShell({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('overflow-x-auto rounded-xl border border-border bg-card', className)}>{children}</div>
}
