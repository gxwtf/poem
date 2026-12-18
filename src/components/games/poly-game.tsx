'use client'

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  RefreshCw,
  Trophy,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'

import { useVersion } from '@/components/version-provider'
import useSession from '@/lib/use-session'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import { accuracy, formatDuration, shuffle } from '@/lib/games'
import { preparePolyQuestion, type PolyQuestion } from '@/lib/poly'
import { buildSharedGameBookScope, gamePoolForScope, loadGameSettings, type PolySettings } from '@/lib/game-settings'
import { useBookScope } from './use-book-scope'
import { GameScopeControl } from './game-scope-control'
import { GameProgressRow, GameSummary, GameTopBar } from './game-shell'
import { PlayerTag, StatChip } from './game-ui'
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
  const gamePool = gamePoolForScope(
    buildSharedGameBookScope(accountVersion, session.grade, sharedBooks),
    version,
  )
  const dataVersion = bookScopeLoading
    ? null
    : gamePool.versions.length === 2
      ? 'all'
      : gamePool.versions[0]
  const { questions, error } = usePolyQuestions(dataVersion)
  const wrongBook = usePolyWrongBook()
  const addWrong = wrongBook.add

  const [phase, setPhase] = useState<Phase>('loading')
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
    }
  }, [phase, players])

  function clearAdvanceTimers() {
    advanceTimers.current.forEach((timer) => clearTimeout(timer))
    advanceTimers.current.clear()
  }

  function beginGame(settings: PolySettings, override?: PolyQuestion[]) {
    const sourcePool = (questions ?? []).filter(
      (question) =>
        gamePool.versions.includes(question.version) &&
        (gamePool.books === null || gamePool.books.includes(question.grade)),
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
  }, [phase, questions, error, dataVersion, sharedBooks, sessionLoading, session.grade, session.version, bookScopeLoading])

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
    if (phase !== 'playing' || mode !== 'solo') return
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
  }, [phase, mode, players, answer, advancePlayer])

  const resultWrongQuestions = useMemo(
    () => uniqueQuestions(players.flatMap((player) => player.wrongQuestions)),
    [players],
  )

  const finished = phase === 'finished'
  const answeredOf = (player: PolyPlayer) =>
    Math.min(player.questions.length, player.index + (player.revealed ? 1 : 0))
  const total = players[0]?.questions.length ?? 0
  const progressValue = players.reduce((sum, player) => sum + answeredOf(player), 0)
  const progressMax = players.reduce((sum, player) => sum + player.questions.length, 0)
  const counterText =
    players.length === 0
      ? undefined
      : finished
        ? `共 ${total} 题`
        : players.length === 2
          ? players
              .map(
                (player) =>
                  `${player.label} ${Math.min(player.index + 1, player.questions.length)} / ${player.questions.length}`,
              )
              .join(' · ')
          : `第 ${Math.min((players[0]?.index ?? 0) + 1, total)} / ${total} 题`
  const timers = players.map((player) => ({
    label: players.length > 1 ? player.label : undefined,
    ms: elapsedMs(player, now),
  }))
  const summaryAction = (
    <Button onClick={() => startGame(practiceQuestions ?? undefined)}>
      <RefreshCw />
      再来一轮
    </Button>
  )

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <GameTopBar
        counter={counterText}
        timers={timers}
        onAbandon={phase === 'playing' ? () => startGame(practiceQuestions ?? undefined) : undefined}
        wrongBook={{ count: wrongBook.items.length, onClick: () => setWrongOpen(true) }}
      />
      <GameScopeControl />
      {players.length > 0 && !finished ? (
        <GameProgressRow value={progressValue} max={progressMax} />
      ) : null}

      {phase === 'loading' ? (
        error ? (
          <Card>
            <CardContent className="flex flex-col items-center gap-3 py-12 text-center text-sm text-muted-foreground">
              <p>题库加载失败，请稍后重试。</p>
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
      ) : finished ? (
        players.length === 2 ? (
          <GameSummary
            title="对战结束"
            icon={<Trophy className="mx-auto size-9 text-[var(--theme-color)]" />}
            actions={summaryAction}
          >
            <DuelSummary players={players} />
            <PolyResultWrongList questions={resultWrongQuestions} />
          </GameSummary>
        ) : players[0] ? (
          <GameSummary
            title="本轮完成"
            stats={[
              { label: '用时', value: formatDuration(players[0].finishedAt ?? 0) },
              { label: '答对', value: `${players[0].correct}/${total}` },
              { label: '答错', value: players[0].wrong },
              {
                label: '正确率',
                value: `${accuracy(players[0].correct, total)}%`,
              },
            ]}
            actions={summaryAction}
          >
            <PolyResultWrongList questions={resultWrongQuestions} />
          </GameSummary>
        ) : null
      ) : (
        <div className={cn('grid gap-4', players.length === 2 && 'lg:grid-cols-2')}>
          {players.map((player) => (
            <PolyBoard
              key={player.id}
              player={player}
              duel={players.length === 2}
              onAnswer={answer}
              onNext={advancePlayer}
            />
          ))}
        </div>
      )}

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
  duel,
  onAnswer,
  onNext,
}: {
  player: PolyPlayer
  duel: boolean
  onAnswer: (playerId: number, word: string) => void
  onNext: (playerId: number) => void
}) {
  const finished = player.finishedAt !== null
  const total = player.questions.length
  const answered = Math.min(total, player.index + (player.revealed ? 1 : 0))
  const question = player.questions[player.index]
  const doneCount = player.correct + player.wrong
  const acc = doneCount > 0 ? `${accuracy(player.correct, doneCount)}%` : '—'

  return (
    <div className="space-y-3" data-player={duel ? player.label : 'solo'}>
        {duel ? (
          <PlayerTag
            active={!finished}
            label={player.label}
            sublabel={finished ? '已完成' : '进行中'}
          />
        ) : null}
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
