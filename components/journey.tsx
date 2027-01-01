import { Check } from 'lucide-react'
import { JOURNEY_STAGES, journeyFor } from '@/lib/patients'
import { cn } from '@/lib/utils'

/** Six-stage treatment journey for a plan status: plan created, presented, patient decision, booked, delivery, completed. */
export function JourneyStepper({ status, className }: { status: string; className?: string }) {
  const { index, blocked } = journeyFor(status)
  return (
    <ol className={cn('flex w-full items-start overflow-x-auto pt-1', className)} aria-label="Treatment journey">
      {JOURNEY_STAGES.map((label, i) => {
        const done = i < index
        const current = i === index
        const state = current ? (blocked ? 'blocked' : 'current') : done ? 'done' : 'pending'
        return (
          <li
            key={label}
            aria-current={current ? 'step' : undefined}
            className="relative flex min-w-[66px] flex-1 flex-col items-center px-0.5 text-center"
          >
            {i > 0 ? (
              <span
                aria-hidden="true"
                className={cn('absolute right-1/2 top-[10px] h-0.5 w-full -translate-y-1/2', i <= index ? 'bg-primary' : 'bg-border')}
              />
            ) : null}
            <span
              className={cn(
                'relative z-10 flex size-5 items-center justify-center rounded-full border-2 text-[10px] font-bold tnum',
                state === 'done' && 'border-primary bg-primary text-primary-foreground',
                state === 'current' && 'border-primary bg-card text-primary ring-4 ring-primary/10',
                state === 'blocked' && 'border-danger bg-danger-bg text-danger ring-4 ring-danger/10',
                state === 'pending' && 'border-border-strong bg-card text-muted-foreground',
              )}
            >
              {done ? <Check className="size-3" strokeWidth={3} aria-hidden="true" /> : i + 1}
            </span>
            <span
              className={cn(
                'mt-1.5 text-pretty text-[10.5px] leading-[1.3]',
                state === 'current' && 'font-bold text-foreground',
                state === 'blocked' && 'font-bold text-danger',
                state === 'done' && 'font-medium text-foreground/75',
                state === 'pending' && 'text-muted-foreground',
              )}
            >
              {label}
            </span>
          </li>
        )
      })}
    </ol>
  )
}
