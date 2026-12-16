'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  CheckCircle2,
  NotebookPen,
  Play,
  RefreshCw,
  Sparkles,
  Timer,
  Trophy,
  Users,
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
  TYPE_LABELS,
  accuracy,
  formatBookTitle,
  formatDuration,
  pickCards,
  shuffle,
  type GameCard,
} from '@/lib/games'
import { GradeSelect, Meter, PlayerTag, Segmented, StatChip } from './game-ui'
import { useGameCards } from './use-game-cards'
import { useWrongBook } from './use-wrong-book'
import { WrongBookDialog } from './wrong-book-dialog'
import { ResultWrongList } from './result-wrong-list'

type Mode = 'solo' | 'duel'
type Phase = 'setup' | 'playing' | 'finished'

interface MatchTile {
  key: string
  pairId: string
  kind: 'word' | 'meaning'
  card: GameCard
}

interface MatchPlayer {
  id: number
  label: string
  tiles: MatchTile[]
  matched: string[]
  selectedKey: string | null
  errors: number
  combo: number
  maxCombo: number
  penaltyMs: number
  wrongKeys: string[]
  wrongCards: GameCard[]
  startedAt: number
  finishedAt: number | null
  totalPairs: number
}

const MODE_OPTIONS: { value: Mode; label: string }[] = [
  { value: 'solo', label: '单人练习' },
  { value: 'duel', label: '双人同屏' },
]

const PAIR_OPTIONS = [
  { value: '6', label: '6 对' },
  { value: '8', label: '8 对' },
  { value: '10', label: '10 对' },
  { value: '12', label: '12 对' },
]

function buildTiles(cards: GameCard[]): MatchTile[] {
  const tiles: MatchTile[] = []
  for (const card of cards) {
    tiles.push({ key: `${card.id}:word`, pairId: card.id, kind: 'word', card })
    tiles.push({ key: `${card.id}:meaning`, pairId: card.id, kind: 'meaning', card })
  }
  return shuffle(tiles)
}

function createPlayer(id: number, label: string, cards: GameCard[], startedAt: number): MatchPlayer {
  return {
    id,
    label,
    tiles: buildTiles(cards),
    matched: [],
    selectedKey: null,
    errors: 0,
    combo: 0,
    maxCombo: 0,
    penaltyMs: 0,
    wrongKeys: [],
    wrongCards: [],
    startedAt,
    finishedAt: null,
    totalPairs: cards.length,
  }
}

function elapsedMs(player: MatchPlayer, now: number): number {
  if (player.finishedAt !== null) return player.finishedAt
  return Math.max(0, now - player.startedAt) + player.penaltyMs
}

function duelWinner(players: MatchPlayer[]): '甲胜' | '乙胜' | '平局' {
  const [a, b] = players
  if (!a || !b) return '平局'
  const at = a.finishedAt ?? Number.POSITIVE_INFINITY
  const bt = b.finishedAt ?? Number.POSITIVE_INFINITY
  if (at === bt) {
    if (a.errors === b.errors) return '平局'
    return a.errors < b.errors ? '甲胜' : '乙胜'
  }
  return at < bt ? '甲胜' : '乙胜'
}

function uniqueCards(cards: GameCard[]): GameCard[] {
  const map = new Map<string, GameCard>()
  for (const card of cards) map.set(card.id, card)
  return [...map.values()]
}

export function MatchGame() {
  const { version } = useVersion()
  const { cards, error } = useGameCards(version)
  const wrongBook = useWrongBook()

  const [phase, setPhase] = useState<Phase>('setup')
  const [resultOpen, setResultOpen] = useState(false)
  const [wrongOpen, setWrongOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('solo')
  const [grade, setGrade] = useState('all')
  const [pairs, setPairs] = useState('8')
  const [players, setPlayers] = useState<MatchPlayer[]>([])
  const [now, setNow] = useState(0)
  const [practiceCards, setPracticeCards] = useState<GameCard[] | null>(null)

  const wrongTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())

  useEffect(() => {
    setGrade('all')
  }, [version])

  useEffect(() => {
    return () => {
      wrongTimers.current.forEach((timer) => clearTimeout(timer))
      wrongTimers.current.clear()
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

  function clearWrongTimers() {
    wrongTimers.current.forEach((timer) => clearTimeout(timer))
    wrongTimers.current.clear()
  }

  function backToSetup() {
    clearWrongTimers()
    setPhase('setup')
    setResultOpen(false)
    setPlayers([])
    setPracticeCards(null)
  }

  function startGame(override?: GameCard[]) {
    const count = Number(pairs) || 8
    const source = pickCards(override ?? pool, count)
    if (source.length === 0) {
      toast.error('当前范围没有可用词卡，请换个册次试试')
      return
    }
    const startedAt = Date.now()
    const nextPlayers =
      mode === 'duel'
        ? [
            createPlayer(0, '甲', source, startedAt),
            createPlayer(1, '乙', source, startedAt),
          ]
        : [createPlayer(0, '', source, startedAt)]
    clearWrongTimers()
    setPracticeCards(override ?? null)
    setPlayers(nextPlayers)
    setNow(startedAt)
    setResultOpen(false)
    setPhase('playing')
  }

  function handleTileClick(playerId: number, key: string) {
    if (phase !== 'playing') return
    const player = players.find((item) => item.id === playerId)
    if (!player) return
    if (player.finishedAt !== null || player.wrongKeys.length > 0) return

    const clicked = player.tiles.find((tile) => tile.key === key)
    if (!clicked || player.matched.includes(clicked.pairId)) return

    let next: MatchPlayer

    if (!player.selectedKey) {
      next = { ...player, selectedKey: key }
    } else if (player.selectedKey === key) {
      next = { ...player, selectedKey: null }
    } else {
      const first = player.tiles.find((tile) => tile.key === player.selectedKey)
      if (!first) {
        next = { ...player, selectedKey: key }
      } else if (first.kind === clicked.kind) {
        next = { ...player, selectedKey: key }
      } else if (first.pairId === clicked.pairId) {
        const matched = [...player.matched, clicked.pairId]
        const combo = player.combo + 1
        const finished = matched.length >= player.totalPairs
        const stamp = Date.now()
        next = {
          ...player,
          matched,
          selectedKey: null,
          combo,
          maxCombo: Math.max(player.maxCombo, combo),
          finishedAt: finished ? stamp - player.startedAt + player.penaltyMs : null,
        }
        if (finished) setNow(stamp)
      } else {
        const penalty = mode === 'duel' ? 5000 : 0
        const wrongCards = [...player.wrongCards]
        for (const card of [first.card, clicked.card]) {
          if (!wrongCards.some((item) => item.id === card.id)) wrongCards.push(card)
        }
        next = {
          ...player,
          selectedKey: null,
          errors: player.errors + 1,
          combo: 0,
          penaltyMs: player.penaltyMs + penalty,
          wrongKeys: [first.key, clicked.key],
          wrongCards,
        }
        const existing = wrongTimers.current.get(playerId)
        if (existing) clearTimeout(existing)
        wrongTimers.current.set(
          playerId,
          setTimeout(() => {
            wrongTimers.current.delete(playerId)
            setPlayers((prev) =>
              prev.map((item) => (item.id === playerId ? { ...item, wrongKeys: [] } : item)),
            )
          }, 550),
        )
        wrongBook.addMany([first.card, clicked.card])
        toast.error(mode === 'duel' ? `${player.label}：配对错误，再想想` : '配对错误，再想想', { duration: 1500 })
      }
    }

    setPlayers((prev) => prev.map((item) => (item.id === playerId ? next : item)))
  }

  const resultWrongCards = useMemo(
    () => uniqueCards(players.flatMap((player) => player.wrongCards)),
    [players],
  )

  const subtitle =
    phase === 'setup'
      ? '把词语和它在句中的意思配成一对。词卡来自教材注释与本站知识梳理。'
      : mode === 'duel'
        ? '两位同学各一块棋盘，同时开始；用时（含罚时）短者胜。'
        : '点一张词卡，再点它对应的释义卡；全部配完即结束。'

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-brand">消消乐</h1>
            <Badge variant="secondary" className="rounded-full">
              词义配对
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
                  value={pairs}
                  onChange={setPairs}
                  options={PAIR_OPTIONS}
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
                  ? '两位同学共用一块屏幕，左右各一块棋盘，同时开始并各自计时；答错一次用时加 5 秒。'
                  : '一个人练习。答错会短暂标红并记入错题本。'}
              </p>
            </div>
            <div className="rounded-lg border bg-muted/40 p-3 text-sm text-muted-foreground">
              <p className="flex items-center gap-2 font-medium text-foreground">
                <Users className="size-4" />
                怎么玩
              </p>
              <p className="mt-1.5 leading-relaxed">
                先点一张卡，再点它对应的那一张。词语卡和释义卡配成一对后变绿；全部配完即结束。
                拿不准时先读原句，再回看词语在句中的位置。
              </p>
            </div>
          </CardContent>
          <CardFooter className="flex flex-wrap items-center gap-2">
            <Button onClick={() => startGame()} disabled={!cards || pool.length < 2}>
              <Play />
              开始游戏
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
                disabled={!cards}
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
              <MatchBoard
                key={player.id}
                player={player}
                now={now}
                duel={players.length === 2}
                onTileClick={handleTileClick}
              />
            ))}
          </div>
          {phase === 'finished' && !resultOpen ? (
            <Card>
              <CardContent className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-sm font-medium">
                  <Trophy className="size-4 text-brand" />
                  本局结束
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => startGame(practiceCards ?? undefined)}>
                    <RefreshCw />
                    再来一局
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
              {players.length === 2 ? '对战结束' : '本局结束'}
            </DialogTitle>
            <DialogDescription>
              {players.length === 2
                ? '用时（含罚时）短者胜；用时相同看失误次数。'
                : '看看本局表现，错题记得回看。'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {players.length === 2 ? (
              <DuelSummary players={players} />
            ) : players[0] ? (
              <SoloSummary player={players[0]} />
            ) : null}
            <ResultWrongList cards={resultWrongCards} emptyText="本局没有错题，全部配对正确。" />
          </div>
          <DialogFooter className="gap-2 sm:justify-between">
            <Button variant="outline" onClick={backToSetup}>
              返回设置
            </Button>
            <Button onClick={() => startGame(practiceCards ?? undefined)}>
              <RefreshCw />
              再来一局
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

function MatchBoard({
  player,
  now,
  duel,
  onTileClick,
}: {
  player: MatchPlayer
  now: number
  duel: boolean
  onTileClick: (playerId: number, key: string) => void
}) {
  const elapsed = elapsedMs(player, now)
  const finished = player.finishedAt !== null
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
              配对棋盘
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
          value={player.matched.length}
          max={player.totalPairs}
          label={`${duel ? `${player.label} ` : ''}配对进度`}
        />
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatChip label="已完成" value={`${player.matched.length}/${player.totalPairs}`} />
          <StatChip label="失误" value={player.errors} />
          <StatChip label="连击" value={player.combo} />
          <StatChip label="最高连击" value={player.maxCombo} />
        </div>
        <div
          className={cn(
            'grid gap-2',
            duel ? 'grid-cols-2 xl:grid-cols-3' : 'grid-cols-2 md:grid-cols-3',
          )}
        >
          {player.tiles.map((tile) => {
            const matched = player.matched.includes(tile.pairId)
            const selected = player.selectedKey === tile.key
            const wrong = player.wrongKeys.includes(tile.key)
            return (
              <TileButton
                key={tile.key}
                tile={tile}
                matched={matched}
                selected={selected}
                wrong={wrong}
                onClick={() => onTileClick(player.id, tile.key)}
              />
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}

function TileButton({
  tile,
  matched,
  selected,
  wrong,
  onClick,
}: {
  tile: MatchTile
  matched: boolean
  selected: boolean
  wrong: boolean
  onClick: () => void
}) {
  const card = tile.card
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={matched}
      data-card-id={card.id}
      data-kind={tile.kind}
      aria-pressed={selected}
      aria-label={
        tile.kind === 'word'
          ? `词语 ${card.word}，原句 ${card.clue}`
          : `释义 ${card.meaning}`
      }
      className={cn(
        'relative flex min-h-24 flex-col justify-between gap-2 rounded-lg border p-3 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default',
        matched &&
          'border-emerald-500/50 bg-emerald-50 text-emerald-800 opacity-60 dark:border-emerald-400/40 dark:bg-emerald-950 dark:text-emerald-200',
        selected && 'border-brand bg-brand-muted text-brand shadow-sm',
        wrong && 'border-destructive bg-destructive/10',
        !matched &&
          !selected &&
          !wrong &&
          'border-border bg-card hover:border-brand/60 hover:bg-brand-muted/40',
      )}
    >
      {matched ? (
        <CheckCircle2 className="absolute right-2 top-2 size-4" aria-hidden="true" />
      ) : null}
      {tile.kind === 'word' ? (
        <>
          <div className="min-w-0">
            <div className="flex flex-wrap items-baseline gap-x-1.5 gap-y-0.5">
              <span className="text-lg font-semibold leading-tight">{card.word}</span>
              {card.pinyin ? (
                <span className="text-[11px] text-muted-foreground">{card.pinyin}</span>
              ) : null}
            </div>
            <p className="mt-1 text-xs leading-snug text-muted-foreground">{card.clue}</p>
          </div>
          <span className="truncate text-[10px] text-muted-foreground">
            {card.grade} · {formatBookTitle(card.title)}
          </span>
        </>
      ) : (
        <>
          <p className="text-sm leading-snug">{card.meaning}</p>
          {card.type ? (
            <Badge variant="secondary" className="w-fit text-[10px]">
              {TYPE_LABELS[card.type]}
            </Badge>
          ) : (
            <span className="text-[10px] text-muted-foreground">释义</span>
          )}
        </>
      )}
    </button>
  )
}

function SoloSummary({ player }: { player: MatchPlayer }) {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      <StatChip label="用时" value={formatDuration(player.finishedAt ?? 0)} />
      <StatChip
        label="配对"
        value={`${player.matched.length}/${player.totalPairs}`}
      />
      <StatChip label="失误" value={player.errors} />
      <StatChip
        label="正确率"
        value={`${accuracy(player.totalPairs, player.totalPairs + player.errors)}%`}
      />
    </div>
  )
}

function DuelSummary({ players }: { players: MatchPlayer[] }) {
  const winner = duelWinner(players)
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {players.map((player) => {
          const isWinner = winner === `${player.label}胜`
          return (
            <div key={player.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center justify-between gap-2">
                <PlayerTag
                  active={isWinner}
                  label={player.label}
                  sublabel={isWinner ? '胜出' : undefined}
                />
                <span className="text-xs text-muted-foreground">
                  {accuracy(player.totalPairs, player.totalPairs + player.errors)}% 正确率
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <StatChip label="用时" value={formatDuration(player.finishedAt ?? 0)} />
                <StatChip label="失误" value={player.errors} />
                <StatChip
                  label="罚时"
                  value={`${Math.round(player.penaltyMs / 1000)} 秒`}
                />
              </div>
            </div>
          )
        })}
      </div>
      <p className="text-center text-sm font-medium">
        {winner === '平局' ? '平局' : `${winner}（用时短者胜；用时相同看失误）`}
      </p>
    </div>
  )
}
