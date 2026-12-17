'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CheckCircle2,
  Loader2,
  NotebookPen,
  RefreshCw,
  Sparkles,
  Timer,
  Trophy,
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
import {
  TYPE_LABELS,
  accuracy,
  formatBookTitle,
  formatDuration,
  pickCards,
  shuffle,
  type GameCard,
} from '@/lib/games'
import { buildSharedGameBookScope, effectiveBooksForVersion, loadGameSettings, type MatchSettings } from '@/lib/game-settings'
import { useBookScope } from './use-book-scope'
import { GameScopeControl } from './game-scope-control'
import { Meter, PlayerTag, StatChip } from './game-ui'
import { useGameCards } from './use-game-cards'
import { useWrongBook } from './use-wrong-book'
import { WrongBookDialog } from './wrong-book-dialog'
import { ResultWrongList } from './result-wrong-list'

type Mode = 'solo' | 'duel'
type Phase = 'loading' | 'playing' | 'finished'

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
  const { session, isLoading: sessionLoading } = useSession()
  const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
  const bookScope = useBookScope()
  const sharedBooks = bookScope.books ?? []
  const bookScopeLoading = bookScope.isLoading
  const { cards, error } = useGameCards(version)
  const wrongBook = useWrongBook()

  const [phase, setPhase] = useState<Phase>('loading')
  const [resultOpen, setResultOpen] = useState(false)
  const [wrongOpen, setWrongOpen] = useState(false)
  const [mode, setMode] = useState<Mode>('solo')
  const [pairs, setPairs] = useState('8')
  const [players, setPlayers] = useState<MatchPlayer[]>([])
  const [now, setNow] = useState(0)
  const [practiceCards, setPracticeCards] = useState<GameCard[] | null>(null)

  const wrongTimers = useRef<Map<number, ReturnType<typeof setTimeout>>>(new Map())
  const autoStarted = useRef(false)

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

  function clearWrongTimers() {
    wrongTimers.current.forEach((timer) => clearTimeout(timer))
    wrongTimers.current.clear()
  }

  function beginGame(settings: MatchSettings, override?: GameCard[]) {
    const scope = buildSharedGameBookScope(accountVersion, session.grade, sharedBooks)
    const contentBooks = effectiveBooksForVersion(scope, version)
    const sourcePool = (cards ?? []).filter(
      (card) =>
        card.version === version &&
        (contentBooks === null || contentBooks.includes(card.grade)),
    )
    const count = settings.pairs || 8
    const source = pickCards(override ?? sourcePool, count)
    if (source.length === 0) {
      toast.error('当前范围没有可用词卡，请返回游戏中心调整范围')
      return false
    }
    const startedAt = Date.now()
    const nextPlayers =
      settings.mode === 'duel'
        ? [
            createPlayer(0, '甲', source, startedAt),
            createPlayer(1, '乙', source, startedAt),
          ]
        : [createPlayer(0, '', source, startedAt)]
    clearWrongTimers()
    setMode(settings.mode)
    setPairs(String(settings.pairs))
    setPracticeCards(override ?? null)
    setPlayers(nextPlayers)
    setNow(startedAt)
    setResultOpen(false)
    setPhase('playing')
    return true
  }

  function startGame(override?: GameCard[]) {
    void beginGame(
      { mode, pairs: Number(pairs) || 8 },
      override,
    )
  }

  useEffect(() => {
    if (autoStarted.current) return
    if (phase !== 'loading' || !cards || error || sessionLoading || bookScopeLoading) return
    autoStarted.current = true
    const saved = loadGameSettings().match
    void beginGame({
      mode: saved.mode,
      pairs: saved.pairs,
    })
  }, [phase, cards, error, version, sessionLoading, session.grade, session.version, bookScopeLoading])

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
    mode === 'duel'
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
              <p>词卡加载失败，请稍后重试。</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/games">返回游戏中心</Link>
              </Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" />
              正在准备棋盘…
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
            <Button variant="outline" asChild>
              <Link href="/games">游戏中心</Link>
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
    </div>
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
