import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

const ACCENT_CLASS = {
  default: 'text-foreground',
  primary: 'text-primary',
  good: 'text-success',
  warning: 'text-warning',
  critical: 'text-danger',
} as const

export function StatCard({
  label, value, foot, accent = 'default', tone, className, size = 'lg',
}: {
  label: string
  value: ReactNode
  foot?: ReactNode
  accent?: keyof typeof ACCENT_CLASS
  tone?: 'good' | 'warning' | 'critical'
  className?: string
  size?: 'lg' | 'md'
}) {
  return (
    <div className={cn('card flex flex-col justify-between p-4', className)}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-muted-foreground">{label}</p>
        {tone ? (
          <span
            aria-hidden="true"
            className={cn('size-2 rounded-full', tone === 'good' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : 'bg-danger')}
          />
        ) : null}
      </div>
      <p className={cn('mt-2 font-extrabold tracking-tight tnum', size === 'lg' ? 'text-2xl' : 'text-xl', ACCENT_CLASS[accent])}>{value}</p>
      {foot ? <div className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{foot}</div> : null}
    </div>
  )
}

export function Progress({ value, tone = 'primary', className }: { value: number; tone?: 'primary' | 'good' | 'warning'; className?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(value)))
  const fill = tone === 'good' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : 'bg-primary'
  return (
    <div
      className={cn('h-2 w-full overflow-hidden rounded-full bg-surface ring-1 ring-inset ring-border', className)}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
    >
      <div className={cn('h-full rounded-full transition-[width] duration-500', fill)} style={{ width: `${pct}%` }} />
    </div>
  )
}

export function subscriptionTone(status: 'active' | 'grace' | 'locked'): 'good' | 'warning' | 'critical' {
  return status === 'active' ? 'good' : status === 'grace' ? 'warning' : 'critical'
}

/** Small status dot + label used beside revenue figures and footnotes. */
export function FootDot({ tone = 'neutral', children }: { tone?: 'good' | 'warning' | 'critical' | 'neutral'; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden="true"
        className={cn('size-1.5 rounded-full', tone === 'good' ? 'bg-success' : tone === 'warning' ? 'bg-warning' : tone === 'critical' ? 'bg-danger' : 'bg-muted-foreground')}
      />
      {children}
    </span>
  )
}
