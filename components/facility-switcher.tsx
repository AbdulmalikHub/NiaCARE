'use client'

import { useState } from 'react'
import { Building2, Check, ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SwitcherFacility = { id: string; name: string; isMain: boolean }
export type SwitcherBadge = { label: string; tone: 'good' | 'warning' | 'critical' | 'neutral' }

const BADGE_CLASS: Record<SwitcherBadge['tone'], string> = {
  good: 'bg-lime text-lime-foreground',
  warning: 'bg-warning-bg text-warning',
  critical: 'bg-danger-bg text-danger',
  neutral: 'bg-white/12 text-white/75',
}

function BadgeRow({ badge }: { badge?: SwitcherBadge }) {
  if (!badge) return null
  return (
    <span className={cn('mt-1 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide', BADGE_CLASS[badge.tone])}>
      <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
      {badge.label}
    </span>
  )
}

/**
 * The Facility section of the sidebar. The Facility Owner changes the active facility here and
 * every page follows the selection. Staff see the facilities assigned to them.
 */
export function FacilitySwitcher({
  accountName,
  facilities,
  active,
  canSwitch,
  switchAction,
  badge,
}: {
  accountName: string
  facilities: SwitcherFacility[]
  active: string
  canSwitch: boolean
  switchAction: (formData: FormData) => Promise<void>
  badge?: SwitcherBadge
}) {
  const [open, setOpen] = useState(false)
  const current = active === 'all' ? null : facilities.find((f) => f.id === active) ?? null
  const label = active === 'all'
    ? facilities.length > 1 ? 'All facilities' : facilities[0]?.name ?? accountName
    : current?.name ?? accountName

  if (!canSwitch) {
    const assignedLabel = facilities.length > 1 ? `${facilities.length} assigned facilities` : label
    return (
      <div className="mx-4 mb-5 rounded-xl bg-white/8 px-3.5 py-3 ring-1 ring-inset ring-white/10">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">Facility</p>
        <p className="mt-1 truncate text-sm font-semibold text-white" title={label}>{assignedLabel}</p>
        {badge ? <div><BadgeRow badge={badge} /></div> : null}
        {facilities.length > 1 ? (
          <ul className="mt-2 flex flex-col gap-0.5">
            {facilities.map((f) => (
              <li key={f.id} className="flex items-center gap-1.5 truncate text-[11px] text-white/60">
                <span className="size-1 shrink-0 rounded-full bg-lime" aria-hidden="true" />
                <span className="truncate">{f.name}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 truncate text-[11px] text-white/45">Your assigned facility</p>
        )}
      </div>
    )
  }

  return (
    <div className="mx-4 mb-5 rounded-xl bg-white/8 px-3 ring-1 ring-inset ring-white/10">
      <div className="flex items-center justify-between gap-2 pt-3">
        <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-white/45">Facility</p>
        <span className="truncate text-[10px] font-medium text-white/35" title={accountName}>{accountName}</span>
      </div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="facility-menu"
        className="mt-1 flex w-full items-center justify-between gap-2 rounded-lg py-1 text-left text-sm font-semibold text-white transition hover:text-lime"
      >
        <span className="flex min-w-0 items-center gap-2">
          <Building2 className="size-4 shrink-0 text-white/60" strokeWidth={2} />
          <span className="text-left leading-snug" title={label}>{label}</span>
        </span>
        <ChevronDown className={cn('size-4 shrink-0 text-white/60 transition-transform', open && 'rotate-180')} strokeWidth={2} />
      </button>
      {open ? (
        <ul id="facility-menu" className="mt-1 flex flex-col gap-0.5 pb-2">
          {facilities.length > 1 ? (
            <li>
              <form action={switchAction} onSubmit={() => setOpen(false)}>
                <input type="hidden" name="facility" value="all" />
                <button
                  type="submit"
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition',
                    active === 'all' ? 'bg-lime font-semibold text-lime-foreground' : 'text-white/80 hover:bg-white/10 hover:text-white',
                  )}
                >
                  <span className="truncate">All facilities</span>
                  {active === 'all' ? <Check className="ml-auto size-3.5 shrink-0" /> : null}
                </button>
              </form>
            </li>
          ) : null}
          {facilities.map((f) => (
            <li key={f.id}>
              <form action={switchAction} onSubmit={() => setOpen(false)}>
                <input type="hidden" name="facility" value={f.id} />
                <button
                  type="submit"
                  className={cn(
                    'flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[13px] transition',
                    active === f.id ? 'bg-lime font-semibold text-lime-foreground' : 'text-white/80 hover:bg-white/10 hover:text-white',
                  )}
                >
                  <span className="truncate">{f.name}</span>
                  {f.isMain ? (
                    <span className={cn('ml-auto shrink-0 rounded-full px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide', active === f.id ? 'bg-lime-foreground/10 text-lime-foreground' : 'bg-white/10 text-white/60')}>Main</span>
                  ) : active === f.id ? (
                    <Check className="ml-auto size-3.5 shrink-0" />
                  ) : null}
                </button>
              </form>
            </li>
          ))}
        </ul>
      ) : null}
      {badge ? <div className="pt-1"><BadgeRow badge={badge} /></div> : null}
      <div className="h-3" />
    </div>
  )
}
