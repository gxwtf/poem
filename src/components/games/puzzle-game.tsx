'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  Eraser,
  Eye,
  Play,
  RefreshCw,
  Sparkles,
  Trophy,
} from 'lucide-react'
import { toast } from 'sonner'

import { useVersion } from '@/components/version-provider'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import { formatBookTitle, formatDuration, shuffle } from '@/lib/games'
import {
  createPuzzle,
  puzzleKey,
  type GeneratedPuzzle,
  type PlacedWord,
  type PuzzleCell,
} from '@/lib/puzzles'
import { GradeSelect, Meter, Segmented, StatChip } from './game-ui'
import { usePuzzles } from './use-puzzles'

type Mode = 'easy' | 'hard'
type Phase = 'setup' | 'playing'
type Status = 'playing' | 'solved' | 'revealed'

interface Tile {
  id: number
  ch: string
}

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'easy', label: '入门 · 字块' },
  { value: 'hard', label: '挑战 · 输入' },
]

const COUNT_OPTIONS = [
  { value: '4', label: '4 句' },
  { value: '5', label: '5 句' },
]

const ACTIVE_RING = 'ring-2 ring-inset ring-brand/50'
const CORRECT_CELL =
  'border-emerald-500/50 bg-emerald-50 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-950 dark:text-emerald-200'
const WRONG_CELL = 'border-destructive bg-destructive/10 text-destructive'
const GIVEN_CELL = 'border-border bg-secondary text-muted-foreground'
const DEFAULT_CELL = 'border-border bg-background'

function isCommonHan(char: string): boolean {
  return /^[\u4e00-\u9fff]$/u.test(char)
}

export function PuzzleGame() {
  const { version } = useVersion()
  const { puzzles, error } = usePuzzles(version)

  const [phase, setPhase] = useState<Phase>('setup')
  const [mode, setMode] = useState<Mode>('easy')
  const [grade, setGrade] = useState('all')
  const [wordCount, setWordCount] = useState('5')

  const [puzzle, setPuzzle] = useState<GeneratedPuzzle | null>(null)
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [placements, setPlacements] = useState<Record<string, number>>({})
  const [tiles, setTiles] = useState<Tile[]>([])
  const [selectedTileId, setSelectedTileId] = useState<number | null>(null)
  const [activeWord, setActiveWord] = useState<number | null>(null)
  const [status, setStatus] = useState<Status>('playing')
  const [checked, setChecked] = useState(false)
  const [startedAt, setStartedAt] = useState(0)
  const [now, setNow] = useState(0)
  const [finalMs, setFinalMs] = useState<number | null>(null)
  const [answerOpen, setAnswerOpen] = useState(false)

  const boardRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    setGrade('all')
  }, [version])

  useEffect(() => {
    if (phase !== 'playing' || status !== 'playing') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [phase, status])

  const pool = useMemo(() => {
    if (!puzzles) return []
    return puzzles.filter(
      (item) =>
        item.version === version && (grade === 'all' || item.grade === grade),
    )
  }, [puzzles, version, grade])

  const editableKeys = useMemo(
    () => (puzzle ? puzzle.cells.filter((cell) => !cell.given).map((cell) => cell.key) : []),
    [puzzle],
  )
  const totalEditable = editableKeys.length
  const filledCount = editableKeys.reduce((count, key) => count + (inputs[key] ? 1 : 0), 0)
  const correctCount = editableKeys.reduce(
    (count, key) => count + (inputs[key] === puzzle?.cellByKey[key]?.ch ? 1 : 0),
    0,
  )
  const allFilled = totalEditable > 0 && filledCount === totalEditable
  const allCorrect = allFilled && correctCount === totalEditable
  const usedTileIds = useMemo(() => new Set(Object.values(placements)), [placements])
  const elapsed =
    status === 'playing' ? Math.max(0, now - startedAt) : finalMs ?? 0

  // 所有空格都填上后自动核对；全部正确则结束本局
  useEffect(() => {
    if (phase !== 'playing' || !puzzle || status !== 'playing') return
    const keys = puzzle.cells.filter((cell) => !cell.given).map((cell) => cell.key)
    const filled = keys.every((key) => Boolean(inputs[key]))
    if (checked !== filled) setChecked(filled)
    if (filled && keys.every((key) => inputs[key] === puzzle.cellByKey[key].ch)) {
      setStatus('solved')
      setFinalMs(Date.now() - startedAt)
    }
  }, [phase, puzzle, status, inputs, checked, startedAt])

  function startGame() {
    const target = Number(wordCount) || 5
    const generated = createPuzzle(pool, target, { maxDim: 13, maxAttempts: 24 })
    if (!generated) {
      toast.error('没能拼出合适的棋盘，请再试一次')
      return
    }
    const emptyCells = generated.cells.filter((cell) => !cell.given)
    const nextTiles: Tile[] =
      mode === 'easy'
        ? shuffle(emptyCells.map((cell, index) => ({ id: index, ch: cell.ch })))
        : []
    setPuzzle(generated)
    setInputs({})
    setPlacements({})
    setTiles(nextTiles)
    setSelectedTileId(null)
    setActiveWord(null)
    setStatus('playing')
    setChecked(false)
    setStartedAt(Date.now())
    setNow(Date.now())
    setFinalMs(null)
    setAnswerOpen(false)
    setPhase('playing')
  }

  function backToSetup() {
    setPhase('setup')
    setPuzzle(null)
    setInputs({})
    setPlacements({})
    setTiles([])
    setSelectedTileId(null)
    setActiveWord(null)
    setStatus('playing')
    setChecked(false)
    setFinalMs(null)
    setAnswerOpen(false)
  }

  function clearBoard() {
    if (status !== 'playing') return
    setInputs({})
    setPlacements({})
    setSelectedTileId(null)
    setChecked(false)
  }

  function revealAnswer() {
    if (!puzzle || status !== 'playing') return
    const nextInputs: Record<string, string> = {}
    for (const cell of puzzle.cells) {
      if (!cell.given) nextInputs[cell.key] = cell.ch
    }
    setInputs(nextInputs)
    setPlacements({})
    setSelectedTileId(null)
    setStatus('revealed')
    setFinalMs(Date.now() - startedAt)
    setChecked(true)
    setAnswerOpen(false)
  }

  function updateHardInput(key: string, raw: string) {
    if (status !== 'playing') return
    const char = Array.from(raw).find(isCommonHan) ?? ''
    setInputs((prev) => {
      const next = { ...prev }
      if (char) next[key] = char
      else delete next[key]
      return next
    })
  }

  function handleCellClick(cell: PuzzleCell) {
    if (status !== 'playing' || cell.given) return
    setActiveWord(cell.words[0] ?? null)
    if (mode !== 'easy') return
    if (inputs[cell.key]) {
      setInputs((prev) => {
        const next = { ...prev }
        delete next[cell.key]
        return next
      })
      setPlacements((prev) => {
        const next = { ...prev }
        delete next[cell.key]
        return next
      })
      setSelectedTileId(null)
      return
    }
    if (selectedTileId === null) return
    const tile = tiles.find((item) => item.id === selectedTileId)
    if (!tile || usedTileIds.has(tile.id)) {
      setSelectedTileId(null)
      return
    }
    setInputs((prev) => ({ ...prev, [cell.key]: tile.ch }))
    setPlacements((prev) => ({ ...prev, [cell.key]: tile.id }))
    setSelectedTileId(null)
  }

  function handleTileClick(id: number) {
    if (status !== 'playing' || usedTileIds.has(id)) return
    setSelectedTileId((prev) => (prev === id ? null : id))
  }

  function handleCellKeyDown(
    event: ReactKeyboardEvent<HTMLInputElement>,
    cell: PuzzleCell,
  ) {
    if (status !== 'playing' || !puzzle) return
    const directions: Record<string, [number, number]> = {
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
    }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    const board = boardRef.current
    if (!board) return
    let x = cell.x + direction[0]
    let y = cell.y + direction[1]
    while (x >= 0 && x < puzzle.W && y >= 0 && y < puzzle.H) {
      const target = puzzle.cellByKey[puzzleKey(x, y)]
      if (target && !target.given) {
        const input = board.querySelector<HTMLInputElement>(
          `input[data-cell-key="${target.key}"]`,
        )
        if (input) {
          input.focus()
          return
        }
      }
      x += direction[0]
      y += direction[1]
    }
  }

  function isWordGiven(word: PlacedWord): boolean {
    if (!puzzle) return false
    return word.cellKeys.every((key) => puzzle.cellByKey[key].given)
  }

  function isWordCorrect(word: PlacedWord): boolean {
    if (!puzzle) return false
    return word.cellKeys.every((key) => {
      const cell = puzzle.cellByKey[key]
      return cell.given || inputs[key] === cell.ch
    })
  }

  const showReview = Boolean(
    puzzle && (status !== 'playing' || (checked && allFilled)),
  )

  function renderCell(cell: PuzzleCell) {
    if (!puzzle) return null
    const display = cell.given ? cell.ch : inputs[cell.key] ?? ''
    const wrong = !cell.given && Boolean(display) && display !== cell.ch
    const correct = !cell.given && Boolean(display) && display === cell.ch
    const active = activeWord !== null && cell.words.includes(activeWord)
    const position = `第 ${cell.y + 1} 行第 ${cell.x + 1} 列`
    const stateClass = cell.given
      ? GIVEN_CELL
      : correct
        ? CORRECT_CELL
        : wrong
          ? WRONG_CELL
          : DEFAULT_CELL
    const baseClass = cn(
      'relative flex aspect-square items-center justify-center rounded-[3px] border transition-colors',
      stateClass,
      active && ACTIVE_RING,
    )
    const number =
      cell.label > 0 ? (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0.5 top-0 text-[8px] leading-none text-muted-foreground sm:text-[10px]"
        >
          {cell.label}
        </span>
      ) : null

    if (!cell.given && mode === 'hard') {
      return (
        <div
          key={cell.key}
          className={cn(baseClass, 'focus-within:ring-2 focus-within:ring-inset focus-within:ring-brand/50')}
        >
          {number}
          <input
            type="text"
            value={display}
            readOnly={status !== 'playing'}
            tabIndex={status === 'playing' ? undefined : -1}
            maxLength={1}
            inputMode="text"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
            data-cell-key={cell.key}
            data-answer={cell.ch}
            aria-label={`${position}${cell.given ? '，已给出' : ''}`}
            onFocus={() => setActiveWord(cell.words[0] ?? null)}
            onChange={(event) => updateHardInput(cell.key, event.target.value)}
            onKeyDown={(event) => handleCellKeyDown(event, cell)}
            className="h-full w-full min-w-0 bg-transparent px-0 pb-0 pt-1 text-center text-sm font-medium text-current outline-none sm:text-base"
          />
        </div>
      )
    }

    if (!cell.given && mode === 'easy') {
      return (
        <button
          key={cell.key}
          type="button"
          disabled={status !== 'playing'}
          onClick={() => handleCellClick(cell)}
          data-cell-key={cell.key}
          data-answer={cell.ch}
          aria-label={`${position}${display ? `，已填 ${display}` : '，空格'}`}
          className={cn(
            baseClass,
            'p-0',
            status === 'playing' ? 'cursor-pointer hover:border-brand/60' : 'cursor-default',
            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          )}
        >
          {number}
          <span className="mt-1 text-sm font-medium sm:text-base">{display}</span>
        </button>
      )
    }

    return (
      <div key={cell.key} className={baseClass}>
        {number}
        <span className="mt-1 select-none text-sm font-medium sm:text-base">
          {cell.given ? cell.ch : display}
        </span>
      </div>
    )
  }

  function renderClueItem(word: PlacedWord, index: number) {
    const active = activeWord === index
    const givenAll = isWordGiven(word)
    const correct = !givenAll && isWordCorrect(word)
    const length = Array.from(word.line).length
    return (
      <button
        key={`${word.id}-${word.dir}-${word.num}`}
        type="button"
        onClick={() => setActiveWord((prev) => (prev === index ? null : index))}
        className={cn(
          'flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          active && 'bg-brand-muted text-brand',
        )}
      >
        <span className="w-5 shrink-0 text-xs font-medium tabular-nums text-muted-foreground">
          {word.num}.
        </span>
        <span className="min-w-0 flex-1">
          <span className="font-medium">{formatBookTitle(word.title)}</span>
          <span className="ml-1 whitespace-nowrap text-xs text-muted-foreground">
            （{length} 字）
          </span>
          {givenAll ? (
            <span className="ml-1 whitespace-nowrap text-xs text-muted-foreground">已给出</span>
          ) : correct ? (
            <CheckCircle2
              className="ml-1 inline size-3.5 align-[-2px] text-emerald-600 dark:text-emerald-400"
              aria-label="已填出"
            />
          ) : null}
        </span>
      </button>
    )
  }

  function renderReview() {
    if (!puzzle) return null
    return (
      <div className="space-y-2">
        <h3 className="text-sm font-medium">
          {status === 'playing' ? '原文对照 · 标红的字请照原文改正' : '原文对照'}
        </h3>
        <ul className="space-y-2">
          {puzzle.words.map((word) => {
            const chars = Array.from(word.line)
            return (
              <li key={`${word.id}-${word.dir}-${word.num}`} className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="text-xs text-muted-foreground">{word.num}.</span>
                  <span className="font-medium">{formatBookTitle(word.title)}</span>
                  <span className="text-xs text-muted-foreground">
                    {chars.length} 字 · {word.dir === 'h' ? '横向' : '纵向'}
                  </span>
                  {isWordGiven(word) ? (
                    <span className="text-xs text-muted-foreground">已给出</span>
                  ) : null}
                </div>
                <p className="mt-1 text-base leading-relaxed tracking-wide">
                  {chars.map((char, index) => {
                    const cell = puzzle.cellByKey[word.cellKeys[index]]
                    const userChar = cell.given ? cell.ch : inputs[cell.key] ?? ''
                    const wrong = userChar !== '' && userChar !== char
                    return (
                      <span
                        key={index}
                        className={wrong ? 'rounded bg-destructive/10 px-0.5 text-destructive' : undefined}
                      >
                        {char}
                      </span>
                    )
                  })}
                </p>
                {word.marks.length > 0 ? (
                  <p className="mt-1 text-xs leading-snug text-muted-foreground">
                    易错字：
                    {word.marks.map((mark) => `${mark.w}→${mark.r}（${mark.n}）`).join('；')}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>
      </div>
    )
  }

  const subtitle =
    phase === 'setup'
      ? '把散落的字填回诗句里，横向和纵向交叉处共用一个字。'
      : mode === 'easy'
        ? '先点字盘里的字，再点棋盘空格；点已填的格子可以取回字块。'
        : '直接点格子输入汉字，方向键可以换格；填满后会自动核对。'

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand">诗文填字</h1>
            <Badge variant="secondary" className="rounded-full">
              纵横填字
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {phase === 'playing' ? (
            <Button variant="outline" size="sm" onClick={backToSetup}>
              <ArrowLeft />
              返回设置
            </Button>
          ) : null}
          <Button asChild variant="ghost" size="sm">
            <Link href="/games">全部游戏</Link>
          </Button>
        </div>
      </div>

      {phase === 'setup' ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Sparkles className="size-5 text-brand" />
              开局设置
            </CardTitle>
            <CardDescription>从当前学段的课文原文里抽句，交叉排成棋盘。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <GradeSelect
                version={version}
                value={grade}
                onChange={setGrade}
                disabled={!puzzles}
              />
              <div className="space-y-2">
                <Label>句数</Label>
                <Segmented
                  value={wordCount}
                  onChange={setWordCount}
                  options={COUNT_OPTIONS}
                  ariaLabel="句数"
                  disabled={!puzzles}
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>玩法</Label>
              <Segmented
                value={mode}
                onChange={setMode}
                options={MODE_OPTIONS}
                ariaLabel="玩法"
                disabled={!puzzles}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {mode === 'easy'
                  ? '棋盘上先给出一整句和其余各句的个别字；从字盘里点字填入空格。'
                  : '棋盘上先给出一整句和其余各句的个别字；直接点格子输入汉字。'}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <Sparkles className="size-4" />
                怎么玩
              </p>
              <p className="mt-1.5 leading-relaxed">
                横向、纵向各有若干句诗文，交叉的格子共用同一个字。每句的线索是篇名和字数。
                填满后会自动核对；全部填对即完成。想不起来可以点“显示答案”，对照原文再读一遍。
              </p>
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center gap-2">
            <Button onClick={startGame} disabled={!puzzles || pool.length < 4}>
              <Play />
              开始填字
            </Button>
            <span className="ml-auto text-xs text-muted-foreground">
              {error ? error : puzzles ? `当前范围 ${pool.length} 句` : '正在加载题库…'}
            </span>
          </CardFooter>
        </Card>
      ) : puzzle ? (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="space-y-4">
            <Card className="gap-4">
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="rounded-full">
                      {mode === 'easy' ? '入门 · 字块' : '挑战 · 输入'}
                    </Badge>
                    <span className="text-sm text-muted-foreground">共 {puzzle.words.length} 句</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {status === 'playing' ? (
                      <>
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={clearBoard}
                          disabled={filledCount === 0 && selectedTileId === null}
                        >
                          <Eraser />
                          清空
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setAnswerOpen(true)}>
                          <Eye />
                          显示答案
                        </Button>
                      </>
                    ) : null}
                  </div>
                </div>
                <Meter value={filledCount} max={totalEditable} label="已填进度" />
                <div className="grid grid-cols-3 gap-2">
                  <StatChip label="已填" value={`${filledCount}/${totalEditable}`} />
                  <StatChip label="用时" value={formatDuration(elapsed)} />
                  <StatChip label="句子" value={puzzle.words.length} />
                </div>

                {status === 'solved' ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:border-emerald-400/30 dark:bg-emerald-950 dark:text-emerald-200">
                    <span className="flex items-center gap-2">
                      <Trophy className="size-4" />
                      全部填对！用时 {formatDuration(finalMs ?? 0)}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={startGame}>
                        <RefreshCw />
                        再来一局
                      </Button>
                      <Button size="sm" variant="outline" onClick={backToSetup}>
                        返回设置
                      </Button>
                    </div>
                  </div>
                ) : status === 'revealed' ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed bg-muted/40 px-3 py-2 text-sm text-muted-foreground">
                    <span className="flex items-center gap-2">
                      <Eye className="size-4" />
                      已显示答案，用时 {formatDuration(finalMs ?? 0)}
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" onClick={startGame}>
                        <RefreshCw />
                        再来一局
                      </Button>
                      <Button size="sm" variant="outline" onClick={backToSetup}>
                        返回设置
                      </Button>
                    </div>
                  </div>
                ) : checked && allFilled && !allCorrect ? (
                  <div className="rounded-lg border border-dashed px-3 py-2 text-sm text-muted-foreground">
                    共 {puzzle.words.length} 句，全对 {puzzle.words.filter(isWordCorrect).length} 句，
                    有误 {puzzle.words.filter((word) => !isWordCorrect(word)).length} 句。改对后会自动完成。
                  </div>
                ) : null}

                <div className="overflow-x-auto">
                  <div
                    ref={boardRef}
                    data-puzzle-board
                    className="mx-auto grid w-full gap-px"
                    style={{
                      gridTemplateColumns: `repeat(${puzzle.W}, minmax(1.35rem, 1fr))`,
                      maxWidth: `${puzzle.W * 2.75}rem`,
                    }}
                  >
                    {Array.from({ length: puzzle.W * puzzle.H }, (_, index) => {
                      const x = index % puzzle.W
                      const y = Math.floor(index / puzzle.W)
                      const key = puzzleKey(x, y)
                      const cell = puzzle.cellByKey[key]
                      if (!cell) {
                        return <div key={key} className="aspect-square" aria-hidden="true" />
                      }
                      return renderCell(cell)
                    })}
                  </div>
                </div>

                {mode === 'easy' && status === 'playing' ? (
                  <div className="space-y-2 rounded-lg border bg-muted/20 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-sm font-medium">字盘</h3>
                      <span className="text-xs text-muted-foreground">
                        {tiles.filter((tile) => !usedTileIds.has(tile.id)).length} 个未使用
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {tiles.map((tile) => {
                        const used = usedTileIds.has(tile.id)
                        const selected = selectedTileId === tile.id
                        return (
                          <button
                            key={tile.id}
                            type="button"
                            disabled={used}
                            aria-pressed={selected}
                            data-tile-id={tile.id}
                            data-tile-char={tile.ch}
                            onClick={() => handleTileClick(tile.id)}
                            className={cn(
                              'flex size-10 items-center justify-center rounded-md border bg-background text-base font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                              used && 'cursor-default opacity-25',
                              selected && 'border-brand bg-brand-muted text-brand',
                              !used && !selected && 'border-border hover:border-brand/60 hover:bg-brand-muted/40',
                            )}
                          >
                            {tile.ch}
                          </button>
                        )
                      })}
                    </div>
                    {selectedTileId !== null ? (
                      <p className="text-xs text-muted-foreground">
                        已选中「{tiles.find((tile) => tile.id === selectedTileId)?.ch}」，点一个空格填入；再点一次取消。
                      </p>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        先点一个字，再点棋盘里的空格；点已填的格子可以取回。
                      </p>
                    )}
                  </div>
                ) : null}

                {showReview ? renderReview() : null}
              </CardContent>
            </Card>
          </div>

          <div className="space-y-4">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">线索</CardTitle>
                <CardDescription>点一条线索可以高亮对应的格子。</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                {puzzle.words.some((word) => word.dir === 'h') ? (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-medium tracking-wide text-muted-foreground">
                      横向 →
                    </h3>
                    {puzzle.words.map((word, index) =>
                      word.dir === 'h' ? renderClueItem(word, index) : null,
                    )}
                  </div>
                ) : null}
                {puzzle.words.some((word) => word.dir === 'v') ? (
                  <div className="space-y-1.5">
                    <h3 className="text-xs font-medium tracking-wide text-muted-foreground">
                      纵向 ↓
                    </h3>
                    {puzzle.words.map((word, index) =>
                      word.dir === 'v' ? renderClueItem(word, index) : null,
                    )}
                  </div>
                ) : null}
              </CardContent>
            </Card>
          </div>
        </div>
      ) : null}

      <Dialog open={answerOpen} onOpenChange={setAnswerOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>显示答案？</DialogTitle>
            <DialogDescription>
              本局会填入正确答案并结束，无法继续作答。
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:justify-end">
            <Button variant="outline" onClick={() => setAnswerOpen(false)}>
              再想想
            </Button>
            <Button onClick={revealAnswer}>显示答案</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
