'use client'

import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { GRADES, GRADE_NAMES, type GameVersion } from '@/lib/games'

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  ariaLabel,
  className,
  disabled,
}: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
  ariaLabel: string
  className?: string
  disabled?: boolean
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={cn('inline-flex w-full rounded-lg bg-muted p-1', className)}
    >
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={cn(
              'flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50',
              active
                ? 'bg-background text-foreground shadow-sm'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}

export function GradeSelect({
  version,
  value,
  onChange,
  id = 'game-grade',
  disabled,
  counts,
}: {
  version: GameVersion
  value: string
  onChange: (value: string) => void
  id?: string
  disabled?: boolean
  /** 可选：每个册次的题量，用于在选项里展示并禁用空册次 */
  counts?: Record<string, number>
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>册次</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">
            全部册次{counts ? `（${counts.all ?? 0} 题）` : ''}
          </SelectItem>
          {GRADES[version].map((grade) => (
            <SelectItem
              key={grade}
              value={grade}
              disabled={counts ? (counts[grade] ?? 0) === 0 : undefined}
            >
              {grade} · {GRADE_NAMES[grade]}
              {counts ? `（${counts[grade] ?? 0} 题）` : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

export function StatChip({
  label,
  value,
  className,
}: {
  label: string
  value: ReactNode
  className?: string
}) {
  return (
    <div className={cn('min-w-0 rounded-lg border bg-background/60 px-3 py-2', className)}>
      <div className="text-[11px] leading-none text-muted-foreground">{label}</div>
      <div className="mt-1.5 text-base font-semibold leading-none tabular-nums">{value}</div>
    </div>
  )
}

export function Meter({
  value,
  max,
  className,
  label,
}: {
  value: number
  max: number
  className?: string
  label: string
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
      className={cn('h-2 w-full overflow-hidden rounded-full bg-muted', className)}
    >
      <div
        className="h-full rounded-full bg-brand transition-[width] duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  )
}

export function PlayerTag({
  active,
  label,
  sublabel,
}: {
  active?: boolean
  label: string
  sublabel?: string
}) {
  return (
    <div className="flex items-center gap-2">
      <span
        className={cn(
          'inline-flex size-7 items-center justify-center rounded-full border text-xs font-semibold',
          active
            ? 'border-brand bg-brand-muted text-brand'
            : 'border-border bg-muted text-muted-foreground',
        )}
      >
        {label}
      </span>
      {sublabel ? <span className="text-sm text-muted-foreground">{sublabel}</span> : null}
    </div>
  )
}
