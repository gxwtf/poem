'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  BookOpenText,
  Eye,
  EyeOff,
  Loader2,
  RefreshCw,
  SkipForward,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { Meta } from '@/components/poem-meta'
import useSession from '@/lib/use-session'
import {
  buildSharedGameBookScope,
  gamePoolForScope,
  loadGameSettings,
  type StrandsMode,
  type StrandsSettings,
} from '@/lib/game-settings'
import { formatBookTitle, formatDuration } from '@/lib/games'
import {
  buildStrandBoardWithSolutions,
  filterStrandsForScope,
  getStrandsForPoem,
  pickStrandsPuzzles,
  STRANDS_MIXED_SOURCE_DESCRIPTIONS,
  type StrandBoard,
  type StrandLineSource,
  type StrandPuzzle,
  type StrandsMixedSource,
} from '@/lib/strands'
import { useVersion } from '@/components/version-provider'
import { GameScopeControl } from './game-scope-control'
import { useBookScope } from './use-book-scope'
import { useStrands } from './use-strands'
import { StrandsBoard } from './strands-board'
import { GameTopBar } from './game-shell'

type Phase = 'loading' | 'error' | 'playing' | 'solved' | 'finished'

interface RoundRecord {
  puzzleId: string
  ms: number
  errors: number
  skipped: boolean
}

type FixedPoem = {
  version: 'junior' | 'senior'
  title: string
}

function LoadingState({
  error,
  onRetry,
}: {
  error?: string | null
  onRetry?: () => void
}) {
  if (error) {
    return (
      <div className="flex min-h-64 flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
        <p>{error}</p>
        {onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="size-4" />
            重新加载
          </Button>
        ) : null}
      </div>
    )
  }
  return (
    <div className="flex min-h-64 items-center justify-center gap-2 text-sm text-muted-foreground">
      <Loader2 className="size-4 animate-spin" />
      正在铺开字笺…
    </div>
  )
}

function PoemLines({ lines }: { lines: string[] }) {
  return (
    <div
      data-strand-original
      className="mx-auto max-w-xl space-y-1 text-center text-lg leading-8 text-foreground sm:text-xl"
    >
      {lines.map((line, index) => (
        <p key={`${index}-${line}`} data-strand-line={index}>
          {line}
        </p>
      ))}
    </div>
  )
}

function MixedPoemLines({
  lines,
  lineSources,
}: {
  lines: string[]
  lineSources?: StrandLineSource[]
}) {
  return (
    <div className="mx-auto max-w-xl space-y-3 text-center">
      {lines.map((line, index) => {
        const source = lineSources?.[index]
        return (
          <div key={`${index}-${line}`}>
            <p data-strand-line={index} className="text-lg leading-8 text-foreground sm:text-xl">
              {line}
            </p>
            {source ? (
              <p className="text-xs text-muted-foreground">
                {source.title}
                {source.author ? ` · ${source.author}` : ''}
              </p>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function FoundPoemLines({
  lines,
  found,
  lineSources,
}: {
  lines: string[]
  found: number[]
  lineSources?: StrandLineSource[]
}) {
  if (found.length === 0) return null
  return (
    <div className="mx-auto w-full max-w-xl space-y-1.5">
      <p className="text-center text-xs text-muted-foreground">已连成 · 按连线顺序</p>
      <ol className="space-y-1.5 text-center" data-found-lines>
        {found.map((lineIndex, order) => {
          const source = lineSources?.[lineIndex]
          return (
            <li
              key={`${order}-${lineIndex}`}
              data-found-line={lineIndex}
              className="flex flex-wrap items-baseline justify-center gap-x-2 text-base leading-7 sm:text-lg"
            >
              <span className="text-xs tabular-nums text-muted-foreground">
                {order + 1}.
              </span>
              <span>{lines[lineIndex]}</span>
              {source ? (
                <span className="text-xs text-muted-foreground">
                  {source.title}
                  {source.author ? ` · ${source.author}` : ''}
                </span>
              ) : null}
            </li>
          )
        })}
      </ol>
    </div>
  )
}

export function StrandsGame({ fixedPoem }: { fixedPoem?: FixedPoem }) {
  const { version: contextVersion } = useVersion()
  const version = fixedPoem?.version ?? contextVersion
  const { session, isLoading: sessionLoading } = useSession()
  const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
  const bookScope = useBookScope()
  const sharedBooks = bookScope.books ?? []
  const bookScopeLoading = bookScope.isLoading
  const gamePool = useMemo(() => {
    const scope = buildSharedGameBookScope(accountVersion, session.grade, sharedBooks)
    return gamePoolForScope(scope, version)
  }, [accountVersion, session.grade, sharedBooks, version])
  const dataVersion = gamePool.versions.length === 2 ? 'all' : gamePool.versions[0]
  const { items, error: dataError } = useStrands(
    fixedPoem ? version : bookScopeLoading ? null : dataVersion,
  )

  const [phase, setPhase] = useState<Phase>('loading')
  const [phaseError, setPhaseError] = useState<string | null>(null)
  const [sessionMode, setSessionMode] = useState<StrandsMode>('practice')
  const [sessionMixedSource, setSessionMixedSource] = useState<StrandsMixedSource>('all')
  const [requestedCount, setRequestedCount] = useState(1)
  const [rounds, setRounds] = useState<StrandPuzzle[]>([])
  const [roundIndex, setRoundIndex] = useState(0)
  const [board, setBoard] = useState<StrandBoard | null>(null)
  const [solutions, setSolutions] = useState<number[][] | null>(null)
  const [boardKey, setBoardKey] = useState(0)
  const [found, setFound] = useState<number[]>([])
  const [errors, setErrors] = useState(0)
  const [records, setRecords] = useState<RoundRecord[]>([])
  const [puzzleStartedAt, setPuzzleStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [roundComplete, setRoundComplete] = useState(false)

  const autoStarted = useRef(false)
  const finishedRef = useRef<string | null>(null)
  const sessionRequestRef = useRef(0)
  const puzzle = rounds[roundIndex] ?? null
  const isChallenge = sessionMode === 'challenge' && !fixedPoem
  const isMixed = sessionMode === 'mixed' && !fixedPoem

  const scopedBooks = useCallback((): string[] | null => {
    return gamePool.books
  }, [gamePool])

  const poolForCurrentScope = useCallback((): StrandPuzzle[] => {
    if (!items) return []
    if (fixedPoem) return getStrandsForPoem(items, fixedPoem.version, fixedPoem.title)
    return filterStrandsForScope(items, gamePool.versions, gamePool.books)
  }, [fixedPoem, items, gamePool])

  const beginSession = useCallback(
    (
      settings: StrandsSettings,
      options?: { excludeIds?: string[]; excludeTitleKeys?: string[] },
    ) => {
      const requestId = ++sessionRequestRef.current
      const mode: StrandsMode = fixedPoem ? 'practice' : settings.mode

      if (mode === 'mixed') {
        // 混合模式按来源和共享册次由接口随机选 8 句，句库（1.4MB）不进入首屏下载。
        void (async () => {
          setPhase('loading')
          setPhaseError(null)
          try {
            const search = new URLSearchParams({
              source: settings.mixedSource,
              version: dataVersion,
            })
            const books = scopedBooks()
            if (books !== null) search.set('books', books.join(','))
            const response = await fetch(`/api/games/strands/mixed?${search.toString()}`, {
              headers: { accept: 'application/json' },
            })
            const payload = (await response.json().catch(() => null)) as
              | (StrandPuzzle & { error?: string })
              | { error?: string }
              | null
            if (requestId !== sessionRequestRef.current) return
            if (!response.ok) {
              throw new Error(
                (payload as { error?: string } | null)?.error ||
                  '混合题目加载失败，请重试。',
              )
            }
            const mixedPuzzle = payload as StrandPuzzle
            if (
              !mixedPuzzle ||
              mixedPuzzle.kind !== 'mixed' ||
              !Array.isArray(mixedPuzzle.lines) ||
              mixedPuzzle.lines.length === 0
            ) {
              throw new Error('混合题目格式不正确，请重试。')
            }

            const nextBoard = buildStrandBoardWithSolutions(mixedPuzzle.lines)
            const started = Date.now()
            setSessionMode('mixed')
            setSessionMixedSource(settings.mixedSource)
            setRequestedCount(1)
            setRounds([mixedPuzzle])
            setRoundIndex(0)
            setBoard(nextBoard)
            setSolutions(nextBoard.solutions)
            setBoardKey((key) => key + 1)
            setFound([])
            setErrors(0)
            setRecords([])
            setRevealed(false)
            setRoundComplete(false)
            setPuzzleStartedAt(started)
            setNow(started)
            setPhaseError(null)
            setPhase('playing')
            finishedRef.current = null
          } catch (error) {
            if (requestId !== sessionRequestRef.current) return
            console.error('Error loading mixed strand puzzle:', error)
            const message =
              error instanceof Error && error.message
                ? error.message
                : '混合题目加载失败，请重试。'
            setPhase('error')
            setPhaseError(message)
            toast.error(message)
          }
        })()
        return
      }

      const pool = poolForCurrentScope()
      if (pool.length === 0) {
        const message = fixedPoem
          ? '这篇暂时没有可用的连字题，请回原篇看看。'
          : '当前考察范围没有可用的连字题，请回游戏中心调整册次。'
        setPhase('error')
        setPhaseError(message)
        toast.error(message)
        return
      }

      const wanted = mode === 'challenge' ? Math.max(1, settings.count) : 1
      let candidates = pool
      if (options?.excludeTitleKeys && options.excludeTitleKeys.length > 0) {
        const excludedTitles = new Set(options.excludeTitleKeys)
        const withoutRecentTitle = pool.filter(
          (item) => !excludedTitles.has(`${item.version}|${item.title}`),
        )
        if (withoutRecentTitle.length > 0) candidates = withoutRecentTitle
      }

      let selected = pickStrandsPuzzles(candidates, wanted, options?.excludeIds ?? [])
      if (selected.length === 0 && (options?.excludeIds?.length ?? 0) > 0) {
        selected = pickStrandsPuzzles(pool, wanted)
      }
      if (selected.length === 0) {
        setPhase('error')
        setPhaseError('没有找到可用的连字题，请稍后重试。')
        return
      }

      try {
        const nextBoard = buildStrandBoardWithSolutions(selected[0].lines)
        const started = Date.now()
        setSessionMode(mode)
        setRequestedCount(wanted)
        setRounds(selected)
        setRoundIndex(0)
        setBoard(nextBoard)
        setSolutions(nextBoard.solutions)
        setBoardKey((key) => key + 1)
        setFound([])
        setErrors(0)
        setRecords([])
        setRevealed(false)
        setRoundComplete(false)
        setPuzzleStartedAt(started)
        setNow(started)
        setPhaseError(null)
        setPhase('playing')
        finishedRef.current = null
      } catch (error) {
        console.error('Error building strand board:', error)
        setPhase('error')
        setPhaseError('棋盘铺设失败，请重试。')
      }
    },
    [dataVersion, fixedPoem, poolForCurrentScope, scopedBooks],
  )

  // 进入页面：沿用游戏中心的玩法设置与共享册次。
  useEffect(() => {
    if (autoStarted.current) return
    if (phase !== 'loading' || !items || dataError || sessionLoading) return
    if (!fixedPoem && bookScopeLoading) return
    autoStarted.current = true
    const saved = loadGameSettings().strands
    beginSession(saved)
  }, [
    beginSession,
    bookScopeLoading,
    dataError,
    fixedPoem,
    items,
    phase,
    sessionLoading,
  ])

  useEffect(() => {
    if (phase !== 'playing' || roundComplete) return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [phase, roundComplete, roundIndex, puzzleStartedAt])

  // 所有句子收完后停在棋盘上：记录本首成绩，但不切走棋盘。
  useEffect(() => {
    if (phase !== 'playing' || !puzzle || !board || roundComplete) return
    if (found.length < puzzle.lines.length) return
    const key = `${roundIndex}:${puzzle.id}:${puzzleStartedAt}`
    if (finishedRef.current === key) return
    finishedRef.current = key

    const record: RoundRecord = {
      puzzleId: puzzle.id,
      ms: Math.max(0, Date.now() - puzzleStartedAt),
      errors,
      skipped: false,
    }
    setRecords((previous) => [...previous, record])
    setRoundComplete(true)
  }, [
    board,
    errors,
    found.length,
    phase,
    puzzle,
    puzzleStartedAt,
    roundComplete,
    roundIndex,
  ])

  const handleFound = useCallback((lineIndex: number) => {
    setFound((previous) =>
      previous.includes(lineIndex) ? previous : [...previous, lineIndex],
    )
  }, [])

  const handleUndo = useCallback(
    (lineIndex: number) => {
      setFound((previous) => previous.filter((item) => item !== lineIndex))
      if (!roundComplete) return

      const lastRecord = records[records.length - 1]
      setRoundComplete(false)
      finishedRef.current = null
      if (lastRecord) {
        setRecords((previous) => previous.slice(0, -1))
        // 撤销最后一条后继续计时：从完成时的用时接着走。
        setPuzzleStartedAt(Date.now() - lastRecord.ms)
        setNow(Date.now())
      }
    },
    [records, roundComplete],
  )

  const handleMistake = useCallback(() => {
    setErrors((value) => value + 1)
  }, [])

  function loadRound(nextIndex: number) {
    const next = rounds[nextIndex]
    if (!next) return
    try {
      const nextBoard = buildStrandBoardWithSolutions(next.lines)
      setRoundIndex(nextIndex)
      setBoard(nextBoard)
      setSolutions(nextBoard.solutions)
      setBoardKey((key) => key + 1)
      setFound([])
      setErrors(0)
      setRevealed(false)
      setRoundComplete(false)
      setPuzzleStartedAt(Date.now())
      setNow(Date.now())
      setPhaseError(null)
      setPhase('playing')
      finishedRef.current = null
    } catch (error) {
      console.error('Error building strand board:', error)
      setPhase('error')
      setPhaseError('棋盘铺设失败，请重试。')
    }
  }

  function goToNextChallenge() {
    if (roundIndex < rounds.length - 1) loadRound(roundIndex + 1)
  }

  function startNextPractice() {
    if (!puzzle) return
    beginSession(
      { mode: 'practice', count: 1, mixedSource: sessionMixedSource },
      {
        excludeIds: [puzzle.id],
        excludeTitleKeys: [`${puzzle.version}|${puzzle.title}`],
      },
    )
  }

  function restartCurrent() {
    if (!puzzle) return
    try {
      const nextBoard = buildStrandBoardWithSolutions(puzzle.lines)
      setBoard(nextBoard)
      setSolutions(nextBoard.solutions)
      setBoardKey((key) => key + 1)
      setFound([])
      setErrors(0)
      setRevealed(false)
      setRoundComplete(false)
      setRecords([])
      setPuzzleStartedAt(Date.now())
      setNow(Date.now())
      setPhase('playing')
      finishedRef.current = null
    } catch (error) {
      console.error('Error rebuilding strand board:', error)
      toast.error('重排失败，请重试')
    }
  }

  function skipCurrent() {
    if (!isChallenge || !puzzle || phase !== 'playing') return
    const record: RoundRecord = {
      puzzleId: puzzle.id,
      ms: Math.max(0, Date.now() - puzzleStartedAt),
      errors,
      skipped: true,
    }
    setRecords((previous) => [...previous, record])
    if (roundIndex >= rounds.length - 1) {
      finishedRef.current = `${roundIndex}:${puzzle.id}:${puzzleStartedAt}`
      setPhase('finished')
    } else {
      loadRound(roundIndex + 1)
    }
  }

  function startFresh() {
    if (fixedPoem) {
      beginSession({ mode: 'practice', count: 1, mixedSource: sessionMixedSource })
      return
    }
    beginSession({
      mode: sessionMode,
      count: requestedCount,
      mixedSource: sessionMixedSource,
    })
  }

  const completedMs = records.reduce((sum, record) => sum + record.ms, 0)
  const currentElapsed =
    phase === 'playing' && !roundComplete ? Math.max(0, now - puzzleStartedAt) : 0
  const timerMs = isChallenge
    ? completedMs + currentElapsed
    : roundComplete || phase !== 'playing'
      ? (records[records.length - 1]?.ms ?? 0)
      : currentElapsed
  const hasStarted =
    phase === 'playing' || phase === 'solved' || phase === 'finished'
  const timers = hasStarted ? [{ label: isChallenge ? '总用时' : '用时', ms: timerMs }] : []
  const counter =
    isChallenge && hasStarted ? `第 ${roundIndex + 1} / ${rounds.length} 首` : undefined

  function renderFinished() {
    const totalMs = records.reduce((sum, record) => sum + record.ms, 0)
    const completed = records.filter((record) => !record.skipped).length
    const skipped = records.length - completed
    const totalErrors = records.reduce((sum, record) => sum + record.errors, 0)
    const lastRecord = records[records.length - 1]

    if (isMixed) {
      if (!puzzle || !lastRecord) return null
      const sourceCount = new Set(puzzle.lineSources?.map((source) => source.title) ?? []).size
      return (
        <div className="mx-auto w-full max-w-2xl space-y-5 py-4 text-center">
          <div className="space-y-1">
            <Sparkles className="mx-auto size-6 text-[var(--theme-color)]" />
            <h1 className="text-2xl font-semibold">混合连成</h1>
            <p className="text-sm text-muted-foreground">{puzzle.title}</p>
          </div>
          <p className="text-sm text-muted-foreground">
            用时 {formatDuration(lastRecord.ms)} · {puzzle.lines.length} 句 ·{' '}
            {sourceCount} 篇 · 失误 {lastRecord.errors}
          </p>
          <MixedPoemLines lines={puzzle.lines} lineSources={puzzle.lineSources} />
          <div className="flex flex-col justify-center gap-2 sm:flex-row">
            <Button onClick={startFresh}>
              <RefreshCw />
              再混一局
            </Button>
            <Button variant="outline" onClick={restartCurrent}>
              重排此局
            </Button>
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {puzzle.mixedSource ? STRANDS_MIXED_SOURCE_DESCRIPTIONS[puzzle.mixedSource] : ''}
          </p>
        </div>
      )
    }

    if (!isChallenge) {
      if (!puzzle || !lastRecord) return null
      return (
        <div className="mx-auto w-full max-w-2xl space-y-5 py-4 text-center">
          <div className="space-y-1">
            <Sparkles className="mx-auto size-6 text-[var(--theme-color)]" />
            <h1 className="text-2xl font-semibold">
              {puzzle.kind === 'full' ? '全篇连成' : '节选连成'}
            </h1>
            <p className="text-sm text-muted-foreground">
              {formatBookTitle(puzzle.title)} · {puzzle.author}
            </p>
          </div>
          <p className="text-sm text-muted-foreground">
            用时 {formatDuration(lastRecord.ms)} · {puzzle.lines.length} 句 · 失误{' '}
            {lastRecord.errors}
          </p>
          <PoemLines lines={puzzle.lines} />
          <div className="flex flex-col justify-center gap-2 sm:flex-row">
            {fixedPoem ? (
              <>
                <Button onClick={restartCurrent}>
                  <RefreshCw />
                  重排此篇
                </Button>
                <Button variant="outline" asChild>
                  <Link href={`/poem/${puzzle.version}/${puzzle.title}`}>
                    <BookOpenText />
                    返回原篇
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <Button onClick={startNextPractice}>
                  下一首
                  <ArrowRight />
                </Button>
                <Button variant="outline" onClick={restartCurrent}>
                  <RefreshCw />
                  重排此篇
                </Button>
              </>
            )}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {puzzle.kind === 'full'
              ? '全篇已按原顺序连成。'
              : '这一局取自原篇的连续句段。'}
            {' '}
            <Link
              className="underline underline-offset-2"
              href={`/poem/${puzzle.version}/${puzzle.title}`}
            >
              去读原篇
            </Link>
          </p>
        </div>
      )
    }

    return (
      <div className="mx-auto w-full max-w-2xl space-y-6 py-4">
        <div className="space-y-1 text-center">
          <Trophy className="mx-auto size-6 text-[var(--theme-color)]" />
          <h1 className="text-2xl font-semibold">连闯完成</h1>
          <p className="text-sm text-muted-foreground">
            总用时 {formatDuration(totalMs)} · 完成 {completed} / {rounds.length} · 跳过{' '}
            {skipped} · 失误 {totalErrors}
          </p>
        </div>
        <ol className="mx-auto max-w-xl divide-y text-sm">
          {rounds.map((round, index) => {
            const record = records[index]
            return (
              <li
                key={`${round.id}-${index}`}
                className="flex items-center justify-between gap-3 py-2"
              >
                <span className="min-w-0 truncate" title={formatBookTitle(round.title)}>
                  {index + 1}. {formatBookTitle(round.title)}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {record?.skipped ? '跳过' : '完成'} · {formatDuration(record?.ms ?? 0)}
                </span>
              </li>
            )
          })}
        </ol>
        <div className="flex flex-col justify-center gap-2 sm:flex-row">
          <Button onClick={startFresh}>
            <RefreshCw />
            再来一轮
          </Button>
          <Button variant="outline" asChild>
            <Link href="/games">返回游戏中心</Link>
          </Button>
        </div>
      </div>
    )
  }

  function renderSolvedMiddle() {
    if (!puzzle) return null
    const record = records[records.length - 1]
    return (
      <div className="mx-auto w-full max-w-2xl space-y-5 py-4 text-center">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold">
            第 {roundIndex + 1} / {rounds.length} 首完成
          </h1>
          <p className="text-sm text-muted-foreground">
            {formatBookTitle(puzzle.title)} · {puzzle.author}
          </p>
        </div>
        <p className="text-sm text-muted-foreground">
          本首用时 {formatDuration(record?.ms ?? 0)} · 失误 {record?.errors ?? 0}
        </p>
        <PoemLines lines={puzzle.lines} />
        <Button onClick={goToNextChallenge}>
          下一首
          <ArrowRight />
        </Button>
        {puzzle.kind === 'excerpt' ? (
          <p className="text-xs text-muted-foreground">本首取自原篇的连续句段。</p>
        ) : null}
      </div>
    )
  }

  function renderPlaying() {
    if (!puzzle || !board || phase !== 'playing') return null
    const isMixedPuzzle = puzzle.kind === 'mixed'
    const percent = puzzle.lines.length > 0
      ? Math.round((found.length / puzzle.lines.length) * 100)
      : 0
    return (
      <div className="space-y-5 pb-8">
        {isMixedPuzzle ? (
          <header className="space-y-1 text-center">
            <p className="text-xs text-muted-foreground">混合模式</p>
            <h1 className="break-words text-2xl font-semibold tracking-tight sm:text-3xl">
              {puzzle.title}
            </h1>
            <p className="text-sm text-muted-foreground">
              来自 {new Set(puzzle.lineSources?.map((source) => source.title) ?? []).size} 篇诗文
            </p>
          </header>
        ) : (
          <Meta title={puzzle.title} author={puzzle.author} dynasty={puzzle.dynasty} />
        )}

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>已连成</span>
            <span>
              {found.length} / {puzzle.lines.length} 句
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="连字进度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="h-1 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-brand transition-[width] duration-300"
              style={{ width: `${percent}%` }}
            />
          </div>
        </div>

        <div className="mx-auto w-full max-w-[560px]">
          <StrandsBoard
            key={`${puzzle.id}-${boardKey}`}
            board={board}
            lines={puzzle.lines}
            found={found}
            solutions={solutions ?? []}
            onFound={handleFound}
            onUndo={handleUndo}
            onMistake={handleMistake}
          />
        </div>

        {!roundComplete ? (
          <div className="flex justify-center">
            {isChallenge ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                onClick={skipCurrent}
              >
                <SkipForward className="size-4" />
                跳过本首
              </Button>
            ) : (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-muted-foreground"
                aria-pressed={revealed}
                onClick={() => setRevealed((value) => !value)}
              >
                {revealed ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                {revealed ? '收起提示' : '提示'}
              </Button>
            )}
          </div>
        ) : null}

        {revealed && !roundComplete ? <PoemLines lines={puzzle.lines} /> : null}

        <FoundPoemLines
          lines={puzzle.lines}
          found={found}
          lineSources={isMixedPuzzle ? puzzle.lineSources : undefined}
        />

        {roundComplete ? (
          <div className="mx-auto w-full max-w-2xl space-y-3 text-center">
            <div className="space-y-1">
              <h2 className="text-xl font-semibold">
                {isMixedPuzzle
                  ? '混合连成'
                  : isChallenge
                    ? `第 ${roundIndex + 1} / ${rounds.length} 首完成`
                    : puzzle.kind === 'full'
                      ? '全篇连成'
                      : '节选连成'}
              </h2>
              <p className="text-sm text-muted-foreground">
                用时 {formatDuration(records[records.length - 1]?.ms ?? 0)} ·{' '}
                {puzzle.lines.length} 句 · 失误{' '}
                {records[records.length - 1]?.errors ?? 0}
              </p>
            </div>
            <div className="flex flex-col justify-center gap-2 sm:flex-row">
              {isMixedPuzzle ? (
                <>
                  <Button onClick={startFresh}>
                    <RefreshCw />
                    再混一局
                  </Button>
                  <Button variant="outline" onClick={restartCurrent}>
                    重排此局
                  </Button>
                </>
              ) : isChallenge ? (
                roundIndex < rounds.length - 1 ? (
                  <Button onClick={goToNextChallenge}>
                    下一首
                    <ArrowRight />
                  </Button>
                ) : (
                  <Button onClick={() => setPhase('finished')}>完成挑战</Button>
                )
              ) : fixedPoem ? (
                <>
                  <Button onClick={restartCurrent}>
                    <RefreshCw />
                    重排此篇
                  </Button>
                  <Button variant="outline" asChild>
                    <Link href={`/poem/${puzzle.version}/${puzzle.title}`}>
                      <BookOpenText />
                      返回原篇
                    </Link>
                  </Button>
                </>
              ) : (
                <>
                  <Button onClick={startNextPractice}>
                    下一首
                    <ArrowRight />
                  </Button>
                  <Button variant="outline" onClick={restartCurrent}>
                    <RefreshCw />
                    重排此篇
                  </Button>
                </>
              )}
            </div>
            {!isMixedPuzzle && !isChallenge ? (
              <p className="text-xs text-muted-foreground">
                <Link
                  className="underline underline-offset-2"
                  href={`/poem/${puzzle.version}/${puzzle.title}`}
                >
                  去读原篇
                </Link>
              </p>
            ) : null}
            {isMixedPuzzle && puzzle.mixedSource ? (
              <p className="text-xs text-muted-foreground">
                {STRANDS_MIXED_SOURCE_DESCRIPTIONS[puzzle.mixedSource]}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    )
  }

  const displayError =
    phase === 'error' ? phaseError : phase === 'loading' ? dataError : null

  return (
    <div
      className={`mx-auto w-full space-y-5 ${
        fixedPoem ? 'max-w-4xl' : 'max-w-3xl'
      }`}
    >
      {!fixedPoem ? (
        <GameTopBar
          counter={counter}
          timers={timers}
          onAbandon={phase === 'playing' ? startFresh : undefined}
        />
      ) : null}
      {!fixedPoem ? <GameScopeControl /> : null}

      <div className="space-y-5">
        {phase === 'loading' || phase === 'error' ? (
          <LoadingState
            error={displayError}
            onRetry={displayError ? () => window.location.reload() : undefined}
          />
        ) : phase === 'playing' ? (
          renderPlaying()
        ) : phase === 'solved' ? (
          renderSolvedMiddle()
        ) : (
          renderFinished()
        )}
      </div>
    </div>
  )
}
