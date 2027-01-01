'use client'

import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'

type Point = { label: string; value: number | null }

function formatTick(value: number, unit?: string) {
  if (unit === '%') return `${Math.round(value)}%`
  if (unit === 'days') return `${Math.round(value)}d`
  if (unit === 'value') return value >= 1_000_000 ? `${(value / 1_000_000).toFixed(1)}M` : value >= 1000 ? `${Math.round(value / 1000)}k` : String(value)
  return String(Math.round(value))
}

function formatValue(value: number | null | undefined, unit?: string) {
  if (value == null) return '—'
  if (unit === '%') return `${(Math.round(value * 10) / 10).toFixed(1)}%`
  if (unit === 'days') return `${Math.round(value * 10) / 10} days`
  if (unit === 'value') return new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', notation: 'compact', maximumFractionDigits: 1 }).format(value)
  return new Intl.NumberFormat('en-US').format(value)
}

export function TrendChart({ data, target, unit, height = 230, gradientId = 'niaTrendFill', compactAxis = false }: { data: Point[]; target?: number | null; unit?: string; height?: number; gradientId?: string; compactAxis?: boolean }) {
  const values = data.map((d) => d.value).filter((v): v is number => v != null)
  const max = Math.max(1, ...values, target ?? 0)
  const min = Math.min(...values, target ?? Number.POSITIVE_INFINITY, 0)
  const domain: [number, number] = [Math.max(0, Math.floor(min - max * 0.08)), Math.ceil(max + max * 0.08)]
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 14, right: 14, left: compactAxis ? -18 : -8, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3f006e" stopOpacity={0.22} />
              <stop offset="100%" stopColor="#3f006e" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5ee" vertical={false} />
          <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#6a6778' }} interval="preserveStartEnd" />
          <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#6a6778' }} width={compactAxis ? 44 : 52} domain={domain} tickFormatter={(v: number) => formatTick(v, unit)} />
          <Tooltip
            formatter={(value) => [formatValue(typeof value === 'number' ? value : Number(value), unit), 'Value']}
            contentStyle={{ borderRadius: 10, borderColor: '#e7e5ee', fontSize: 12, boxShadow: '0 4px 12px rgba(28,26,34,0.08)' }}
            labelStyle={{ fontWeight: 700, color: '#1c1a22' }}
          />
          {target != null ? <ReferenceLine y={target} stroke="#9bbf2a" strokeDasharray="4 4" strokeWidth={1.75} label={{ value: `Target ${formatTick(target, unit)}`, position: 'insideTopRight', fontSize: 10, fill: '#6a6778' }} /> : null}
          <Area type="monotone" dataKey="value" stroke="#3f006e" strokeWidth={2.5} fill={`url(#${gradientId})`} dot={{ r: 3.5, fill: '#bedf48', stroke: '#3f006e', strokeWidth: 1.5 }} activeDot={{ r: 5, fill: '#bedf48', stroke: '#3f006e', strokeWidth: 2 }} connectNulls isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}

const TONE_COLORS: Record<string, string> = { good: '#1d7a4d', warning: '#b7791f', critical: '#b3261e', neutral: '#8a86a0', info: '#3f006e' }

export function BreakdownBars({ data, height = 200 }: { data: { label: string; value: number; tone?: string }[]; height?: number }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ top: 4, right: 16, left: 8, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e7e5ee" horizontal={false} />
          <XAxis type="number" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#6a6778' }} allowDecimals={false} />
          <YAxis type="category" dataKey="label" width={140} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: '#1c1a22' }} />
          <Tooltip contentStyle={{ borderRadius: 10, borderColor: '#e7e5ee', fontSize: 12 }} cursor={{ fill: 'rgba(63,0,110,0.04)' }} />
          <Bar dataKey="value" radius={[0, 6, 6, 0]} barSize={16} isAnimationActive={false}>
            {data.map((entry) => (
              <Cell key={entry.label} fill={TONE_COLORS[entry.tone ?? 'neutral'] ?? TONE_COLORS.neutral} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
