'use client'

import { useState } from 'react'
import { useFormStatus } from 'react-dom'
import { cn } from '@/lib/utils'
import { btn } from './ui'

type Variant = keyof typeof btn

export function SubmitButton({ children, className, pendingLabel, variant = 'primary', title }: { children: React.ReactNode; className?: string; pendingLabel?: string; variant?: Variant; title?: string }) {
  const { pending } = useFormStatus()
  return (
    <button type="submit" disabled={pending} className={cn(btn[variant], className)} title={title}>
      {pending ? (pendingLabel ?? 'Working…') : children}
    </button>
  )
}

export function CopyButton({ value, label = 'Copy link' }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      className={cn(btn.secondary, btn.sm)}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch {
          setCopied(false)
        }
      }}
    >
      {copied ? 'Copied' : label}
    </button>
  )
}

export function RadioSubmit({ name, value, checked, label, tone = 'neutral' }: { name: string; value: string; checked: boolean; label: string; tone?: 'good' | 'critical' | 'neutral' }) {
  const { pending } = useFormStatus()
  const active = tone === 'good' ? 'bg-success text-white border-success' : tone === 'critical' ? 'bg-danger text-white border-danger' : 'bg-foreground text-white border-foreground'
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold transition', checked ? active : 'border-border-strong text-muted-foreground hover:border-foreground', pending && 'opacity-60')}>
      <input type="radio" name={name} value={value} defaultChecked={checked} className="sr-only" onChange={(event) => event.currentTarget.form?.requestSubmit()} />
      {label}
    </label>
  )
}
