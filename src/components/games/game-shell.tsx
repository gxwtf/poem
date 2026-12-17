'use client'

import Link from 'next/link'
import type { ReactNode } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Clock3,
  NotebookPen,
  RotateCcw,
} from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { formatDuration } from '@/lib/games'

export interface GameTimer {
  label?: string
  ms: number
}

export interface GameTopBarProps {
  /** 题目编号，例如「第 1 / 5 题」；不传则不显示 */
  counter?: ReactNode
  timers?: GameTimer[]
  onAbandon?: () => void
  abandonLabel?: string
  wrongBook?: { count: number; onClick: () => void }
  backHref?: string
  backLabel?: string
  className?: string
}

/** 完胜默写同款顶栏：返回游戏中心 + 错题本 / 放弃重来 / 题目编号 / 计时 */
export function GameTopBar({
  counter,
  timers = [],
  onAbandon,
  abandonLabel = '放弃重来',
  wrongBook,
  backHref = '/games',
  backLabel = '返回游戏中心',
  className,
}: GameTopBarProps) {
  return (
    <div className={cn('flex flex-wrap items-center justify-between gap-2', className)}>
      <Button variant="ghost" size="sm" asChild className="text-muted-foreground">
        <Link href={backHref}>
          <ArrowLeft className="size-4" />
          {backLabel}
        </Link>
      </Button>
      <div className="flex flex-wrap items-center justify-end gap-1 sm:gap-2">
        {wrongBook ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={wrongBook.onClick}
            disabled={wrongBook.count === 0}
            className="text-muted-foreground"
            aria-label="打开错题本"
          >
            <NotebookPen className="size-4" />
            <span className="hidden sm:inline">错题本</span>
            {wrongBook.count > 0 ? (
              <span className="text-xs tabular-nums">{wrongBook.count}</span>
            ) : null}
          </Button>
        ) : null}
        {onAbandon ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={onAbandon}
            className="text-muted-foreground"
            aria-label={abandonLabel}
          >
            <RotateCcw className="size-4" />
            <span className="hidden sm:inline">{abandonLabel}</span>
          </Button>
        ) : null}
        {counter ? (
          <span className="whitespace-nowrap text-sm text-muted-foreground">{counter}</span>
        ) : null}
        {timers.map((timer, index) => (
          <span
            key={`${timer.label ?? 'timer'}-${index}`}
            className="flex items-center gap-1 whitespace-nowrap text-sm tabular-nums text-muted-foreground"
          >
            {timer.label ? <span className="text-xs">{timer.label}</span> : null}
            <Clock3 className="size-4" />
            {formatDuration(timer.ms)}
          </span>
        ))}
      </div>
    </div>
  )
}

export interface GameProgressProps {
  value: number
  max: number
  label?: string
  className?: string
}

/** 完胜默写同款进度行，单独占一行 */
export function GameProgressRow({ value, max, label = '进度', className }: GameProgressProps) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0
  const rounded = Math.round(pct)
  return (
    <div className={cn('space-y-2', className)}>
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span>{label}</span>
        <span>{rounded}%</span>
      </div>
      <div
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={rounded}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className="h-full rounded-full bg-[var(--theme-color)] transition-all duration-300"
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  )
}

export interface GameSummaryStat {
  label: string
  value: ReactNode
}

export interface GameSummaryProps {
  title: ReactNode
  subtitle?: ReactNode
  icon?: ReactNode
  stats?: GameSummaryStat[]
  actions?: ReactNode
  children?: ReactNode
  className?: string
}

/** 完胜默写「本组完成」同款的最终状态卡 */
export function GameSummary({
  title,
  subtitle,
  icon,
  stats = [],
  actions,
  children,
  className,
}: GameSummaryProps) {
  return (
    <Card className={className}>
      <CardContent className="space-y-5 p-5 sm:p-8">
        <div className="space-y-2 text-center">
          {icon ?? <CheckCircle2 className="mx-auto size-9 text-[var(--theme-color)]" />}
          <h1 className="text-xl font-semibold">{title}</h1>
          {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
        </div>
        {stats.length > 0 ? (
          <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
            {stats.map((stat) => (
              <div key={stat.label} className="rounded-lg bg-muted/50 py-2">
                <p className="text-lg font-semibold">{stat.value}</p>
                <p className="text-xs text-muted-foreground">{stat.label}</p>
              </div>
            ))}
          </div>
        ) : null}
        {children}
        {actions ? (
          <div className="flex flex-col gap-2 pt-1 sm:flex-row sm:justify-center">{actions}</div>
        ) : null}
      </CardContent>
    </Card>
  )
}
