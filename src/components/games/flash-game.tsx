'use client'

import Link from 'next/link'
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  NotebookPen,
  Play,
  RefreshCw,
  Sparkles,
  Timer,
  Trophy,
  Users,
  XCircle,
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
import {
  accuracy,
  buildOptions,
  cardSourceLabel,
  formatDuration,
  pickCards,
  type GameCard,
} from '@/lib/games'
import { GradeSelect, Meter, PlayerTag, Segmented, StatChip } from './game-ui'
import { ResultWrongList } from './result-wrong-list'
import { useGameCards } from './use-game-cards'
import { useWrongBook } from './use-wrong-book'
import { WrongBookDialog } from './wrong-book-dialog'

type Mode = 'solo' | 'duel'
type Phase = 'setup' | 'playing' | 'finished'

interface FlashQuestion {
  card: GameCard
  options: GameCard[]
}

interface FlashPlayer {
  id: number
  label: string
  questions: FlashQuestion[]
  index: number
  correct: number
  wrong: number
  selectedId: string | null
  revealed: boolean
  penaltyMs: number
  wrongCards: GameCard[]
  startedAt: number
  finishedAt: number | null
}

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'solo', label: '单人闯关' },
  { value: 'duel', label: '双人同屏' },
]

const COUNT_OPTIONS = [
  { value: '5', label: '5 题' },
  { value: '10', label: '10 题' },
  { value: '15', label: '15 题' },
  { value: '20', label: '20 题' },
]

function createPlayer(
  id: number,
  label: string,
  questions: FlashQuestion[],
  startedAt: number,
): FlashPlayer {
  return {
    id,
    label,
    questions,
    index: 0,
    correct: 0,
    wrong: 0,
    selectedId: null,
    revealed: false,
    penaltyMs: 0,
    wrongCards: [],
    startedAt,
    finishedAt: null,
  }
}

function elapsedMs(player: FlashPlayer, now: number): number {
  if (player.finishedAt !== null) return player.finishedAt
  return Math.max(0, now - player.startedAt) + player.penaltyMs
}

function flashWinner(players: FlashPlayer[]): '甲胜' | '乙胜' | '平局' {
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

function uniqueCards(cards: GameCard[]): GameCard[] {
  const map = new Map<string, GameCard>()
  for (const card of cards) map.set(card.id, card)
  return [...map.values()]
}

function ClueText({ clue, word }: { clue: string; word: string }) {
  if (!word || !clue.includes(word)) return <>{clue}</>
  const parts = clue.split(word)
  return (
    <>
      {parts.map((part, index) => (
        <Fragment key={index}>
          {part}
          {index < parts.length - 1 ? (
            <span className="rounded-sm bg-brand-muted px-0.5 font-medium text-brand">
              {word}
            </span>
          ) : null}
        </Fragment>
      ))}
    </>
  )
}

export function FlashGame() {
  const { version } = useVersion()
  const { cards, error } = useGameCards(version)
  const wrongBook = useWrongBook()
  const addWrong = wrongBook.add

  const [phase, setPhase] = useState<Phase>('setup')
  const [resultOpen, setResultOpen] = useState(false)
  const [wrongOpen, setWrongOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('solo')
  const [grade, setGrade] = useState('all')
  const [questionCount, setQuestionCount] = useState('10')
  const [players, setPlayers] = useState<FlashPlayer[]>([])
  const [now, setNow] = useState(0)
  const [practiceCards, setPracticeCards] = useState<GameCard[] | null>(null)

  const advanceTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  useEffect(() => {
    setGrade('all')
  }, [version])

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

  const pool = useMemo(() => {
    if (!cards) return []
    return cards.filter(
      (card) => card.version === version && (grade === 'all' || card.grade === grade),
    )
  }, [cards, version, grade])

  const hasEnoughOptions = useMemo(() => pickCards(pool, 4).length >= 4, [pool])

  function clearAdvanceTimers() {
    advanceTimers.current.forEach((timer) => clearTimeout(timer))
    advanceTimers.current.clear()
  }

  function backToSetup() {
    clearAdvanceTimers()
    setPhase('setup')
    setResultOpen(false)
    setPlayers([])
    setPracticeCards(null)
  }

  function startGame(override?: GameCard[]) {
    if (!hasEnoughOptions) {
      toast.error('当前范围词卡太少，请换个册次试试')
      return
    }
    const count = Number(questionCount) || 10
    const source = pickCards(override ?? pool, count)
    if (source.length === 0) {
      toast.error('当前范围没有可用词卡，请换个册次试试')
      return
    }
    const questions = source.map((card) => ({
      card,
      options: buildOptions(card, pool, 4),
    }))
    const startedAt = Date.now()
    const nextPlayers =
      mode === 'duel'
        ? [
            createPlayer(0, '甲', questions, startedAt),
            createPlayer(1, '乙', questions, startedAt),
          ]
        : [createPlayer(0, '', questions, startedAt)]
    clearAdvanceTimers()
    setPracticeCards(override ?? null)
    setPlayers(nextPlayers)
    setNow(startedAt)
    setResultOpen(false)
    setPhase('playing')
  }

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
          selectedId: null,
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
    (playerId: number, optionId: string) => {
      if (phase !== 'playing') return
      const player = players.find((item) => item.id === playerId)
      if (!player || player.revealed || player.finishedAt !== null) return
      const question = player.questions[player.index]
      if (!question) return
      const isCorrect = optionId === question.card.id
      const next: FlashPlayer = {
        ...player,
        selectedId: optionId,
        revealed: true,
        correct: player.correct + (isCorrect ? 1 : 0),
        wrong: player.wrong + (isCorrect ? 0 : 1),
        penaltyMs:
          player.penaltyMs + (!isCorrect && mode === 'duel' ? 5000 : 0),
        wrongCards:
          isCorrect || player.wrongCards.some((card) => card.id === question.card.id)
            ? player.wrongCards
            : [...player.wrongCards, question.card],
      }
      setPlayers((prev) => prev.map((item) => (item.id === playerId ? next : item)))
      if (!isCorrect) addWrong(question.card)
      if (mode === 'duel') scheduleAdvance(playerId, isCorrect ? 600 : 1200)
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
          answer(0, option.id)
        }
      } else if (event.key === 'Enter' && player.revealed) {
        event.preventDefault()
        advancePlayer(0)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [phase, mode, resultOpen, players, answer, advancePlayer])

  const resultWrongCards = useMemo(
    () => uniqueCards(players.flatMap((player) => player.wrongCards)),
    [players],
  )

  const subtitle =
    phase === 'setup'
      ? '看词语和原句，从四个释义里选出它在句中的意思。'
      : mode === 'duel'
        ? '两位同学同屏作答：先比正确率，再比用时（含罚时）。'
        : '看词语和原句，选出正确释义；也可以用键盘 1–4 作答。'

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand">百词斩</h1>
            <Badge variant="secondary" className="rounded-full">
              四选一
            </Badge>
          </div>
          <p className="text-sm text-muted-foreground">{subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          {phase !== 'setup' ? (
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
            <CardDescription>从当前学段的教材注释与知识梳理中随机抽题。</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <GradeSelect
                version={version}
                value={grade}
                onChange={setGrade}
                disabled={!cards}
              />
              <div className="space-y-2">
                <Label>题量</Label>
                <Segmented
                  value={questionCount}
                  onChange={setQuestionCount}
                  options={COUNT_OPTIONS}
                  ariaLabel="题量"
                  disabled={!cards}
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
                disabled={!cards}
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {mode === 'duel'
                  ? '两人共用一块屏幕、同时开始，题目相同；答错一次用时加 5 秒，先比正确率，再比用时。'
                  : '一个人练习。答错会记入错题本，结束后可以重练。'}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <Users className="size-4" />
                怎么玩
              </p>
              <p className="mt-1.5 leading-relaxed">
                题目给出词语和它所在的短句，四个选项里只有一个符合它在句中的意思。
                读原句，先判断词性，再想上下文；拿不准时不妨把四个释义都代回句子里读一遍。
              </p>
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center gap-2">
            <Button onClick={() => startGame()} disabled={!cards || !hasEnoughOptions}>
              <Play />
              开始闯关
            </Button>
            <Button
              variant="outline"
              onClick={() => setWrongOpen(true)}
              disabled={wrongBook.items.length === 0}
            >
              <NotebookPen />
              错题本
              {wrongBook.items.length > 0 ? `（${wrongBook.items.length}）` : ''}
            </Button>
            {wrongBook.items.length > 0 ? (
              <Button
                variant="ghost"
                onClick={() => startGame(wrongBook.items)}
                disabled={!cards || !hasEnoughOptions}
              >
                只练错题
              </Button>
            ) : null}
            <span className="ml-auto text-xs text-muted-foreground">
              {error
                ? error
                : cards
                  ? `当前范围 ${pool.length} 张词卡`
                  : '正在加载词卡…'}
            </span>
          </CardFooter>
        </Card>
      ) : (
        <>
          <div
            className={cn(
              'grid gap-4',
              players.length === 2 && 'lg:grid-cols-2',
            )}
          >
            {players.map((player) => (
              <FlashBoard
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
                  <Button size="sm" onClick={() => startGame(practiceCards ?? undefined)}>
                    <RefreshCw />
                    再来一轮
                  </Button>
                  <Button size="sm" variant="outline" onClick={backToSetup}>
                    返回设置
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
            <ResultWrongList cards={resultWrongCards} />
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="outline" onClick={backToSetup}>
              返回设置
            </Button>
            <Button onClick={() => startGame(practiceCards ?? undefined)}>
              <RefreshCw />
              再来一轮
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <WrongBookDialog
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

function FlashBoard({
  player,
  now,
  duel,
  onAnswer,
  onNext,
}: {
  player: FlashPlayer
  now: number
  duel: boolean
  onAnswer: (playerId: number, optionId: string) => void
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
    <Card className="gap-4" data-player={duel ? player.label : 'solo'}>
      <CardContent className="space-y-3">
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
              看词选义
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
            <div className="rounded-lg border bg-muted/40 px-4 py-3" data-card-id={question.card.id}>
              <div className="flex flex-wrap items-baseline gap-2">
                <span className="text-2xl font-semibold leading-tight">
                  {question.card.word}
                </span>
                {question.card.pinyin ? (
                  <span className="text-sm text-muted-foreground">
                    {question.card.pinyin}
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                <ClueText clue={question.card.clue} word={question.card.word} />
              </p>
            </div>
            <p className="text-xs text-muted-foreground">它在这句话里是什么意思？</p>
            <div className="grid gap-2">
              {question.options.map((option, index) => {
                const isCorrect = option.id === question.card.id
                const isSelected = player.selectedId === option.id
                return (
                  <button
                    key={option.id}
                    type="button"
                    disabled={player.revealed}
                    data-option-id={option.id}
                    onClick={() => onAnswer(player.id, option.id)}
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
                    <span className="min-w-0 flex-1 text-sm leading-snug">
                      {option.meaning}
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
              <div className="space-y-2 rounded-lg border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <p>
                  <span className="font-medium text-foreground">{question.card.word}</span>：
                  {question.card.meaning}
                </p>
                <p>{cardSourceLabel(question.card)}</p>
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
      </CardContent>
    </Card>
  )
}

function SoloSummary({ player }: { player: FlashPlayer }) {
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

function DuelSummary({ players }: { players: FlashPlayer[] }) {
  const winner = flashWinner(players)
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
