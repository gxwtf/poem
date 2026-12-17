'use client'

import Link from 'next/link'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  NotebookPen,
  RefreshCw,
  Sparkles,
  Timer,
  Trophy,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'

import { useVersion } from '@/components/version-provider'
import useSession from '@/lib/use-session'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { accuracy, formatDuration, shuffle } from '@/lib/games'
import { preparePolyQuestion, type PolyQuestion } from '@/lib/poly'
import { buildSharedGameBookScope, effectiveBooksForVersion, loadGameSettings, type PolySettings } from '@/lib/game-settings'
import { useBookScope } from './use-book-scope'
import { GameScopeControl } from './game-scope-control'
import { Meter, PlayerTag, StatChip } from './game-ui'
import { PolyWrongBookDialog } from './poly-wrong-book-dialog'
import { usePolyQuestions } from './use-poly-questions'
import { usePolyWrongBook } from './use-poly-wrong-book'

type Mode = 'solo' | 'duel'
type Phase = 'loading' | 'playing' | 'finished'

interface PolyPlayer {
  id: number
  label: string
  questions: PolyQuestion[]
  index: number
  correct: number
  wrong: number
  selectedWord: string | null
  revealed: boolean
  penaltyMs: number
  wrongQuestions: PolyQuestion[]
  startedAt: number
  finishedAt: number | null
}

function createPlayer(
  id: number,
  label: string,
  questions: PolyQuestion[],
  startedAt: number,
): PolyPlayer {
  return {
    id,
    label,
    questions,
    index: 0,
    correct: 0,
    wrong: 0,
    selectedWord: null,
    revealed: false,
    penaltyMs: 0,
    wrongQuestions: [],
    startedAt,
    finishedAt: null,
  }
}

function elapsedMs(player: PolyPlayer, now: number): number {
  if (player.finishedAt !== null) return player.finishedAt
  return Math.max(0, now - player.startedAt) + player.penaltyMs
}

function polyWinner(players: PolyPlayer[]): '甲胜' | '乙胜' | '平局' {
  const [a, b] = players
  if (!a || !b) return '平局'
  const total = a.questions.length
  const accA = accuracy(a.correct, total)
  const accB = accuracy(b.correct, total)
  if (accA !== accB) return accA > accB ? '甲胜' : '乙胜'
  const at = a.finishedAt ?? Number.POSITIVE_INFINITY
  const bt = b.finishedAt ?? Number.POSITIVE_INFINITY
  if (at !== bt) return at < bt ? '甲胜' : '乙胜'
  if (a.wrong !== b.wrong) return a.wrong < b.wrong ? '甲胜' : '乙胜'
  return '平局'
}

function uniqueQuestions(questions: PolyQuestion[]): PolyQuestion[] {
  const map = new Map<string, PolyQuestion>()
  for (const question of questions) map.set(question.id, question)
  return [...map.values()]
}

function HighlightChar({ text, char }: { text: string; char: string }) {
  if (!char || !text.includes(char)) return <>{text}</>
  const parts = text.split(char)
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? (
            <span className="rounded-sm bg-brand-muted px-0.5 font-semibold text-brand">
              {char}
            </span>
          ) : null}
        </Fragment>
      ))}
    </>
  )
}

export function PolyGame() {
  const { version } = useVersion()
  const { session, isLoading: sessionLoading } = useSession()
  const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
  const bookScope = useBookScope()
  const sharedBooks = bookScope.books ?? []
  const bookScopeLoading = bookScope.isLoading
  const { questions, error } = usePolyQuestions(version)
  const wrongBook = usePolyWrongBook()
  const addWrong = wrongBook.add

  const [phase, setPhase] = useState<Phase>('loading')
  const [resultOpen, setResultOpen] = useState(false)
  const [wrongOpen, setWrongOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('solo')
  const [questionCount, setQuestionCount] = useState('10')
  const [players, setPlayers] = useState<PolyPlayer[]>([])
  const [now, setNow] = useState(0)
  const [practiceQuestions, setPracticeQuestions] = useState<PolyQuestion[] | null>(null)

  const advanceTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())
  const autoStarted = useRef(false)

  useEffect(() => {
    return () => {
      advanceTimers.current.forEach((timer) => clearTimeout(timer))
      advanceTimers.current.clear()
    }
  }, [])

  useEffect(() => {
    if (phase !== 'playing') return
    setNow(Date.now())
    const timer = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [phase])

  useEffect(() => {
    if (phase !== 'playing' || players.length === 0) return
    if (players.every((player) => player.finishedAt !== null)) {
      setPhase('finished')
      setResultOpen(true)
    }
  }, [phase, players])

  function clearAdvanceTimers() {
    advanceTimers.current.forEach((timer) => clearTimeout(timer))
    advanceTimers.current.clear()
  }

  function beginGame(settings: PolySettings, override?: PolyQuestion[]) {
    const scope = buildSharedGameBookScope(accountVersion, session.grade, sharedBooks)
    const contentBooks = effectiveBooksForVersion(scope, version)
    const sourcePool = (questions ?? []).filter(
      (question) =>
        question.version === version &&
        (contentBooks === null || contentBooks.includes(question.grade)),
    )
    const count = settings.count || 10
    const source = shuffle(override ?? sourcePool).slice(0, count)
    if (source.length === 0) {
      toast.error('当前范围没有题目，请返回游戏中心调整范围')
      return false
    }
    if (!override && source.length < count) {
      toast.info(`本范围共 ${source.length} 道题，已按实际题量出题`)
    }
    const prepared = source.map(preparePolyQuestion)
    const startedAt = Date.now()
    const nextPlayers =
      settings.mode === 'duel'
        ? [
            createPlayer(0, '甲', prepared, startedAt),
            createPlayer(1, '乙', prepared, startedAt),
          ]
        : [createPlayer(0, '', prepared, startedAt)]
    clearAdvanceTimers()
    setMode(settings.mode)
    setQuestionCount(String(settings.count))
    setPracticeQuestions(override ?? null)
    setPlayers(nextPlayers)
    setNow(startedAt)
    setResultOpen(false)
    setPhase('playing')
    return true
  }

  function startGame(override?: PolyQuestion[]) {
    void beginGame(
      {
        mode,
        count: Number(questionCount) || 10,
      },
      override,
    )
  }

  useEffect(() => {
    if (autoStarted.current) return
    if (phase !== 'loading' || !questions || error || sessionLoading || bookScopeLoading) return
    autoStarted.current = true
    const saved = loadGameSettings().poly
    void beginGame({
      mode: saved.mode,
      count: saved.count,
    })
  }, [phase, questions, error, version, sessionLoading, session.grade, session.version, bookScopeLoading])

  const advancePlayer = useCallback((playerId: number) => {
    const pending = advanceTimers.current.get(playerId)
    if (pending) {
      clearTimeout(pending)
      advanceTimers.current.delete(playerId)
    }
    setPlayers((prev) => {
      const player = prev.find((item) => item.id === playerId)
      if (!player || !player.revealed) return prev
      const nextIndex = player.index + 1
      const finished = nextIndex >= player.questions.length
      return prev.map((item) => {
        if (item.id !== playerId) return item
        return {
          ...item,
          index: nextIndex,
          revealed: false,
          selectedWord: null,
          finishedAt: finished
            ? Date.now() - item.startedAt + item.penaltyMs
            : item.finishedAt,
        }
      })
    })
  }, [])

  const scheduleAdvance = useCallback(
    (playerId: number, delay: number) => {
      const pending = advanceTimers.current.get(playerId)
      if (pending) clearTimeout(pending)
      advanceTimers.current.set(
        playerId,
        setTimeout(() => {
          advanceTimers.current.delete(playerId)
          advancePlayer(playerId)
        }, delay),
      )
    },
    [advancePlayer],
  )

  const answer = useCallback(
    (playerId: number, word: string) => {
      if (phase !== 'playing') return
      const player = players.find((item) => item.id === playerId)
      if (!player || player.revealed || player.finishedAt !== null) return
      const question = player.questions[player.index]
      if (!question) return
      const isCorrect = word === question.answer.w
      const next: PolyPlayer = {
        ...player,
        selectedWord: word,
        revealed: true,
        correct: player.correct + (isCorrect ? 1 : 0),
        wrong: player.wrong + (isCorrect ? 0 : 1),
        penaltyMs:
          player.penaltyMs + (!isCorrect && mode === 'duel' ? 5000 : 0),
        wrongQuestions:
          isCorrect || player.wrongQuestions.some((item) => item.id === question.id)
            ? player.wrongQuestions
            : [...player.wrongQuestions, question],
      }
      setPlayers((prev) => prev.map((item) => (item.id === playerId ? next : item)))
      if (!isCorrect) addWrong(question)
      if (mode === 'duel') scheduleAdvance(playerId, isCorrect ? 600 : 1500)
    },
    [phase, players, mode, addWrong, scheduleAdvance],
  )

  useEffect(() => {
    if (phase !== 'playing' || mode !== 'solo' || resultOpen) return
    function onKeyDown(event: KeyboardEvent) {
      const player = players[0]
      if (!player || player.finishedAt !== null) return
      const question = player.questions[player.index]
      if (!question) return
      if (event.key >= '1' && event.key <= '4') {
        if (player.revealed) return
        const option = question.options[Number(event.key) - 1]
        if (option) {
          event.preventDefault()
          answer(0, option.w)
        }
      } else if (event.key === 'Enter' && player.revealed) {
        event.preventDefault()
        advancePlayer(0)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [phase, mode, resultOpen, players, answer, advancePlayer])

  const resultWrongQuestions = useMemo(
    () => uniqueQuestions(players.flatMap((player) => player.wrongQuestions)),
    [players],
  )

  const subtitle =
    mode === 'duel'
      ? '两位同学同屏作答：先比正确率，再比用时（含罚时）。'
      : '读句子，判断加点字的意思，再在成语里找同一个义项。'

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand">一词多义</h1>
            <Badge variant="secondary" className="rounded-full">
              成语选义
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
          <GameScopeControl />
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setWrongOpen(true)}
            disabled={wrongBook.items.length === 0}
          >
            <NotebookPen />
            错题本
            {wrongBook.items.length > 0 ? `（${wrongBook.items.length}）` : ''}
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/games">游戏中心</Link>
          </Button>
        </div>
      </div>

      {phase === 'loading' ? (
        error ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-sm text-muted-foreground">
              <p>题库加载失败，请稍后重试。</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/games">返回游戏中心</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              正在准备题目…
            </CardContent>
          </Card>
        )
      ) : (
        <>
          <div
            className={cn(
              'grid gap-4',
              players.length === 2 && 'lg:grid-cols-2',
            )}
          >
            {players.map((player) => (
              <PolyBoard
                key={player.id}
                player={player}
                now={now}
                duel={players.length === 2}
                onAnswer={answer}
                onNext={advancePlayer}
              />
            ))}
          </div>
          {phase === 'finished' && !resultOpen ? (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Trophy className="size-4 text-brand" />
                  本轮结束
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    onClick={() => startGame(practiceQuestions ?? undefined)}
                  >
                    <RefreshCw />
                    再来一轮
                  </Button>
                  <Button size="sm" variant="outline" asChild>
                    <Link href="/games">游戏中心</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}
        </>
      )}

      <Dialog open={resultOpen} onOpenChange={setResultOpen}>
        <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Trophy className="size-5 text-brand" />
              {players.length === 2 ? '对战结束' : '本轮结束'}
            </DialogTitle>
            <DialogDescription>
              {players.length === 2
                ? '先比正确率，再比用时（含罚时），最后比失误次数。'
                : '看看本轮的掌握情况，错题记得回看。'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {players.length === 2 ? (
              <DuelSummary players={players} />
            ) : players[0] ? (
              <SoloSummary player={players[0]} />
            ) : null}
            <PolyResultWrongList questions={resultWrongQuestions} />
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="outline" asChild>
              <Link href="/games">游戏中心</Link>
            </Button>
            <Button onClick={() => startGame(practiceQuestions ?? undefined)}>
              <RefreshCw />
              再来一轮
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <PolyWrongBookDialog
        open={wrongOpen}
        onOpenChange={setWrongOpen}
        items={wrongBook.items}
        onRemove={wrongBook.remove}
        onClear={wrongBook.clear}
        onPractice={() => {
          setWrongOpen(false)
          startGame(wrongBook.items)
        }}
      />
    </div>
  )
}

function PolyBoard({
  player,
  now,
  duel,
  onAnswer,
  onNext,
}: {
  player: PolyPlayer
  now: number
  duel: boolean
  onAnswer: (playerId: number, word: string) => void
  onNext: (playerId: number) => void
}) {
  const finished = player.finishedAt !== null
  const elapsed = elapsedMs(player, now)
  const total = player.questions.length
  const answered = Math.min(total, player.index + (player.revealed ? 1 : 0))
  const question = player.questions[player.index]
  const doneCount = player.correct + player.wrong
  const acc = doneCount > 0 ? `${accuracy(player.correct, doneCount)}%` : '—'

  return (
    <div className="space-y-3" data-player={duel ? player.label : 'solo'}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          {duel ? (
            <PlayerTag
              active={!finished}
              label={player.label}
              sublabel={finished ? '已完成' : '进行中'}
            />
          ) : (
            <div className="flex items-center gap-2 text-sm font-medium">
              <Sparkles className="size-4 text-brand" />
              成语辨析
            </div>
          )}
          <div className="flex items-center gap-1.5 text-sm tabular-nums text-muted-foreground">
            <Timer className="size-4" />
            {formatDuration(elapsed)}
            {player.penaltyMs > 0 ? (
              <span className="text-xs">（含罚时 {Math.round(player.penaltyMs / 1000)} 秒）</span>
            ) : null}
          </div>
        </div>
        <Meter
          value={answered}
          max={total}
          label={`${duel ? `${player.label} ` : ''}答题进度`}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatChip label="进度" value={`${answered}/${total}`} />
          <StatChip label="答对" value={player.correct} />
          <StatChip label="答错" value={player.wrong} />
          <StatChip label="正确率" value={acc} />
        </div>

        {finished || !question ? (
          <div className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
            {duel
              ? `${player.label}已完成，共答对 ${player.correct}/${total} 题。`
              : `本轮完成，共答对 ${player.correct}/${total} 题。`}
          </div>
        ) : (
          <>
            <div
              className="rounded-lg border bg-muted/40 px-4 py-3"
              data-question-id={question.id}
            >
              <p className="text-base leading-relaxed">
                <HighlightChar text={question.clue} char={question.ch} />
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-muted px-2 py-0.5 font-medium text-brand">
                  加点字：{question.ch}
                </span>
                <span>{question.source}</span>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">
              下列成语中，加点字与句中加点字意思相同的一项是：
            </p>
            <div className="grid gap-2">
              {question.options.map((option, index) => {
                const isCorrect = option.w === question.answer.w
                const isSelected = player.selectedWord === option.w
                return (
                  <button
                    key={option.w}
                    type="button"
                    disabled={player.revealed}
                    data-option-id={option.w}
                    onClick={() => onAnswer(player.id, option.w)}
                    className={cn(
                      'flex w-full items-start gap-3 rounded-lg border px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
                      !player.revealed &&
                        'border-border bg-card hover:border-brand/60 hover:bg-brand-muted/40',
                      player.revealed &&
                        isCorrect &&
                        'border-emerald-500/60 bg-emerald-50 text-emerald-800 dark:border-emerald-400/40 dark:bg-emerald-950 dark:text-emerald-200',
                      player.revealed &&
                        !isCorrect &&
                        isSelected &&
                        'border-destructive bg-destructive/10 text-destructive',
                      player.revealed &&
                        !isCorrect &&
                        !isSelected &&
                        'border-border bg-muted/40 text-muted-foreground opacity-60',
                    )}
                  >
                    <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded border bg-background text-[11px] text-muted-foreground">
                      {index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-base font-medium leading-snug">
                        <HighlightChar text={option.w} char={question.ch} />
                      </span>
                    </span>
                    {player.revealed && isCorrect ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    ) : null}
                    {player.revealed && !isCorrect && isSelected ? (
                      <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                    ) : null}
                  </button>
                )
              })}
            </div>
            {player.revealed ? (
              <div className="space-y-1.5 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">句中「{question.ch}」</span>：
                  {question.note}
                </p>
                <p>
                  <span className="font-medium text-foreground">正确成语</span>：
                  {question.answer.w} —— {question.answer.d}
                </p>
                <p>{question.source}</p>
                {!duel ? (
                  <div className="flex justify-end pt-1">
                    <Button size="sm" onClick={() => onNext(player.id)}>
                      {player.index + 1 >= total ? '查看结果' : '下一题'}
                      <ArrowRight />
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : !duel ? (
              <p className="text-center text-xs text-muted-foreground">
                也可以按键盘 1–4 作答，回车进入下一题
              </p>
            ) : null}
          </>
        )}
    </div>
  )
}

function SoloSummary({ player }: { player: PolyPlayer }) {
  const total = player.questions.length
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <StatChip label="用时" value={formatDuration(player.finishedAt ?? 0)} />
      <StatChip label="答对" value={`${player.correct}/${total}`} />
      <StatChip label="答错" value={player.wrong} />
      <StatChip label="正确率" value={`${accuracy(player.correct, total)}%`} />
    </div>
  )
}

function DuelSummary({ players }: { players: PolyPlayer[] }) {
  const winner = polyWinner(players)
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {players.map((player) => {
          const isWinner = winner === `${player.label}胜`
          const total = player.questions.length
          return (
            <div key={player.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <PlayerTag
                  active={isWinner}
                  label={player.label}
                  sublabel={isWinner ? '胜出' : undefined}
                />
                <span className="text-xs text-muted-foreground">
                  {accuracy(player.correct, total)}% 正确率
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <StatChip label="答对" value={`${player.correct}/${total}`} />
                <StatChip label="答错" value={player.wrong} />
                <StatChip label="用时" value={formatDuration(player.finishedAt ?? 0)} />
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-center text-sm font-medium">
        {winner === '平局' ? '平局' : `${winner}（先比正确率，再比用时，最后比失误）`}
      </p>
    </div>
  )
}

function PolyResultWrongList({ questions }: { questions: PolyQuestion[] }) {
  if (questions.length === 0) {
    return (
      <div className="rounded-lg border border-dashed px-4 py-3 text-center text-sm text-muted-foreground">
        本局没有错题，全部答对了。
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">本局错题</h3>
        <span className="text-xs text-muted-foreground">
          {questions.length} 条已收入错题本
        </span>
      </div>
      <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
        {questions.map((question) => (
          <li key={question.id} className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium text-brand">{question.ch}</span>
              <span className="min-w-0 break-words">{question.clue}</span>
              <span className="ml-auto text-xs text-muted-foreground">
                {question.source}
              </span>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              句中「{question.ch}」：{question.note} · 正确成语：{question.answer.w}
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}
