'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import {
  Grid3x3,
  Layers,
  LayoutGrid,
  Play,
  Scissors,
  Settings2,
  Shuffle,
  Waypoints,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import { toast } from 'sonner'

import useSession from '@/lib/use-session'
import { syncVersionPreference, useVersion } from '@/components/version-provider'
import { BookScopePicker, scopeRangeLabel } from '@/components/dictation-book-scope'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardFooter } from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  DEFAULT_GAME_SETTINGS,
  GRID_SIZE_OPTIONS,
  MATCH_PAIR_OPTIONS,
  PRACTICE_MODE_OPTIONS,
  PUZZLE_MODE_OPTIONS,
  PUZZLE_WORD_OPTIONS,
  QUIZ_COUNT_OPTIONS,
  STRANDS_COUNT_OPTIONS,
  STRANDS_MIXED_SOURCE_OPTIONS,
  STRANDS_MODE_OPTIONS,
  buildSharedGameBookScope,
  cloneGameSettings,
  gameSettingsSummary,
  loadGameSettings,
  normalizeGameSettings,
  saveGameSettings,
  versionForBookSelection,
  type GameKey,
  type GameSettingsMap,
} from '@/lib/game-settings'
import {
  STRANDS_MIXED_SOURCE_DESCRIPTIONS,
  STRANDS_MIXED_SOURCE_LABELS,
} from '@/lib/strands'
import { Segmented } from './game-ui'
import { useBookScope } from './use-book-scope'

interface GameDef {
  key: GameKey
  title: string
  href: string
  description: string
  tag: string
  icon: LucideIcon
}

const GAMES: GameDef[] = [
  {
    key: 'match',
    title: '消消乐',
    href: '/match',
    description: '把词语卡和释义卡配成一对，支持单人计时与双人同屏。',
    tag: '词义配对',
    icon: Shuffle,
  },
  {
    key: 'flash',
    title: '百词斩',
    href: '/flash',
    description: '看词语和原句，四选一选出它在句中的意思，支持键盘作答。',
    tag: '四选一',
    icon: Zap,
  },
  {
    key: 'poly',
    title: '一词多义',
    href: '/poly',
    description: '给课内原句，从几个成语中选出加点字意思相同的一项。',
    tag: '成语选义',
    icon: Layers,
  },
  {
    key: 'puzzle',
    title: '诗文填字',
    href: '/puzzle',
    description: '根据篇名和字数线索，把散落的字填回横向、纵向交叉的诗句里。',
    tag: '纵横填字',
    icon: LayoutGrid,
  },
  {
    key: 'strands',
    title: '古诗连词',
    href: '/strands',
    description: '在散落的方块中按住相邻的字，沿着一条线连成诗句；单篇练习或连闯挑战都可以。',
    tag: '连字成句',
    icon: Waypoints,
  },
  {
    key: 'gridgame',
    title: '诗词九宫格',
    href: '/gridgame',
    description: '从九宫格里依次挑字，拼出完整的诗句。',
    tag: '拼句',
    icon: Grid3x3,
  },
]

export function GameCenter() {
  const { session } = useSession()
  const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
  const { version } = useVersion()
  const bookScope = useBookScope()
  const sharedBooks = bookScope.books ?? []
  const scopeLoading = bookScope.isLoading
  const [settings, setSettings] = useState<GameSettingsMap>(() =>
    cloneGameSettings(DEFAULT_GAME_SETTINGS),
  )
  const [settingsGame, setSettingsGame] = useState<GameKey | null>(null)
  const [draft, setDraft] = useState<GameSettingsMap | null>(null)
  const [draftBooks, setDraftBooks] = useState<string[]>([])
  const [saving, setSaving] = useState(false)
  const [breakScopeOpen, setBreakScopeOpen] = useState(false)
  const [breakScopeDraft, setBreakScopeDraft] = useState<string[]>([])
  const [breakScopeSaving, setBreakScopeSaving] = useState(false)

  useEffect(() => {
    setSettings(loadGameSettings())
  }, [])

  const scope = useMemo(
    () => buildSharedGameBookScope(accountVersion, session.grade, sharedBooks),
    [accountVersion, session.grade, sharedBooks],
  )
  const scopeLabel =
    scope.customBooks.length > 0 || scope.gradeLabel ? scopeRangeLabel(scope) : '全部册次'

  const activeGame = settingsGame ? GAMES.find((game) => game.key === settingsGame) ?? null : null

  function openBreakScope() {
    setBreakScopeDraft([...sharedBooks])
    setBreakScopeOpen(true)
  }

  async function saveBreakScope() {
    if (breakScopeSaving) return
    const nextScope = buildSharedGameBookScope(accountVersion, session.grade, breakScopeDraft)
    const nextBooks = nextScope.customBooks
    const changed =
      nextBooks.length !== sharedBooks.length ||
      nextBooks.some((book, index) => book !== sharedBooks[index])
    const nextVersion = versionForBookSelection(nextBooks, version)

    setBreakScopeSaving(true)
    try {
      if (changed) await bookScope.update(nextBooks)
      if (nextVersion !== version) syncVersionPreference(nextVersion)
      setBreakScopeOpen(false)
      toast.success('句读知不知范围已保存')
    } catch {
      toast.error('保存范围失败，请重试')
    } finally {
      setBreakScopeSaving(false)
    }
  }

  function openSettings(key: GameKey) {
    setDraft(normalizeGameSettings(settings))
    setDraftBooks([...sharedBooks])
    setSettingsGame(key)
  }

  function updateDraft<K extends GameKey>(key: K, patch: Partial<GameSettingsMap[K]>) {
    setDraft((prev) => {
      if (!prev) return prev
      return { ...prev, [key]: { ...prev[key], ...patch } } as GameSettingsMap
    })
  }

  async function saveDraft() {
    if (!settingsGame || !draft || saving) return
    const nextScope = buildSharedGameBookScope(accountVersion, session.grade, draftBooks)
    const nextBooks = nextScope.customBooks
    const booksChanged =
      nextBooks.length !== sharedBooks.length ||
      nextBooks.some((book, index) => book !== sharedBooks[index])
    const nextVersion = versionForBookSelection(nextBooks, version)
    const nextSettings = normalizeGameSettings({
      ...settings,
      [settingsGame]: draft[settingsGame],
    })

    setSaving(true)
    try {
      if (booksChanged) await bookScope.update(nextBooks)
      if (!saveGameSettings(nextSettings)) throw new Error('local save failed')
      if (nextVersion !== version) syncVersionPreference(nextVersion)
      setSettings(nextSettings)
      setSettingsGame(null)
      toast.success('设置已保存')
    } catch {
      toast.error('保存失败，请重试')
    } finally {
      setSaving(false)
    }
  }

  function renderSettingsFields() {
    if (!draft || !settingsGame) return null

    switch (settingsGame) {
      case 'match':
        return (
          <>
            <BookScopePicker
              scope={scope}
              value={draftBooks}
              onChange={setDraftBooks}
              showCounts={false}
              disabled={saving}
            />
            <div className="space-y-2">
              <Label>题量</Label>
              <Segmented
                value={String(draft.match.pairs)}
                onChange={(value) => updateDraft('match', { pairs: Number(value) })}
                options={MATCH_PAIR_OPTIONS}
                ariaLabel="消消乐题量"
              />
            </div>
            <div className="space-y-2">
              <Label>玩法</Label>
              <Segmented
                value={draft.match.mode}
                onChange={(value) => updateDraft('match', { mode: value })}
                options={PRACTICE_MODE_OPTIONS}
                ariaLabel="消消乐玩法"
              />
            </div>
          </>
        )
      case 'flash':
        return (
          <>
            <BookScopePicker
              scope={scope}
              value={draftBooks}
              onChange={setDraftBooks}
              showCounts={false}
              disabled={saving}
            />
            <div className="space-y-2">
              <Label>题量</Label>
              <Segmented
                value={String(draft.flash.count)}
                onChange={(value) => updateDraft('flash', { count: Number(value) })}
                options={QUIZ_COUNT_OPTIONS}
                ariaLabel="百词斩题量"
              />
            </div>
            <div className="space-y-2">
              <Label>玩法</Label>
              <Segmented
                value={draft.flash.mode}
                onChange={(value) => updateDraft('flash', { mode: value })}
                options={PRACTICE_MODE_OPTIONS}
                ariaLabel="百词斩玩法"
              />
            </div>
          </>
        )
      case 'poly':
        return (
          <>
            <BookScopePicker
              scope={scope}
              value={draftBooks}
              onChange={setDraftBooks}
              showCounts={false}
              disabled={saving}
            />
            <div className="space-y-2">
              <Label>题量</Label>
              <Segmented
                value={String(draft.poly.count)}
                onChange={(value) => updateDraft('poly', { count: Number(value) })}
                options={QUIZ_COUNT_OPTIONS}
                ariaLabel="一词多义题量"
              />
            </div>
            <div className="space-y-2">
              <Label>玩法</Label>
              <Segmented
                value={draft.poly.mode}
                onChange={(value) => updateDraft('poly', { mode: value })}
                options={PRACTICE_MODE_OPTIONS}
                ariaLabel="一词多义玩法"
              />
            </div>
          </>
        )
      case 'puzzle':
        return (
          <>
            <BookScopePicker
              scope={scope}
              value={draftBooks}
              onChange={setDraftBooks}
              showCounts={false}
              disabled={saving}
            />
            <div className="space-y-2">
              <Label>句数</Label>
              <Segmented
                value={String(draft.puzzle.words)}
                onChange={(value) => updateDraft('puzzle', { words: Number(value) })}
                options={PUZZLE_WORD_OPTIONS}
                ariaLabel="诗文填字句数"
              />
            </div>
            <div className="space-y-2">
              <Label>玩法</Label>
              <Segmented
                value={draft.puzzle.mode}
                onChange={(value) => updateDraft('puzzle', { mode: value })}
                options={PUZZLE_MODE_OPTIONS}
                ariaLabel="诗文填字玩法"
              />
            </div>
          </>
        )
      case 'gridgame':
        return (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="game-center-grid-rows">行数</Label>
                <Select
                  value={String(draft.gridgame.rows)}
                  onValueChange={(value) => updateDraft('gridgame', { rows: Number(value) })}
                >
                  <SelectTrigger id="game-center-grid-rows">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GRID_SIZE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="game-center-grid-cols">列数</Label>
                <Select
                  value={String(draft.gridgame.cols)}
                  onValueChange={(value) => updateDraft('gridgame', { cols: Number(value) })}
                >
                  <SelectTrigger id="game-center-grid-cols">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {GRID_SIZE_OPTIONS.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <BookScopePicker
              scope={scope}
              value={draftBooks}
              onChange={setDraftBooks}
              showCounts={false}
              disabled={saving}
            />
            <p className="text-xs leading-relaxed text-muted-foreground">
              干扰字开放初中+高中全部册次，答案只从所选册次出。
            </p>
          </>
        )
      case 'strands':
        return (
          <>
            <BookScopePicker
              scope={scope}
              value={draftBooks}
              onChange={setDraftBooks}
              showCounts={false}
              disabled={saving}
            />
            <div className="space-y-2">
              <Label>玩法</Label>
              <Segmented
                value={draft.strands.mode}
                onChange={(value) => updateDraft('strands', { mode: value })}
                options={STRANDS_MODE_OPTIONS}
                ariaLabel="古诗连词玩法"
              />
              <p className="text-xs leading-relaxed text-muted-foreground">
                {draft.strands.mode === 'challenge'
                  ? '从所选册次连续随机抽取篇目，记录总用时、失误与跳过篇数。'
                  : draft.strands.mode === 'mixed'
                    ? '同一张棋盘混入不同诗文的句子，每局 8 句；可看原句。'
                    : '每次一篇，可看原句；完成后进入下一首。'}
              </p>
            </div>
            {draft.strands.mode === 'challenge' ? (
              <div className="space-y-2">
                <Label>闯关篇数</Label>
                <Segmented
                  value={String(draft.strands.count)}
                  onChange={(value) => updateDraft('strands', { count: Number(value) })}
                  options={STRANDS_COUNT_OPTIONS}
                  ariaLabel="古诗连词闯关篇数"
                />
              </div>
            ) : null}
            {draft.strands.mode === 'mixed' ? (
              <div className="space-y-2">
                <Label>混合范围</Label>
                <Segmented
                  value={draft.strands.mixedSource}
                  onChange={(value) => updateDraft('strands', { mixedSource: value })}
                  options={STRANDS_MIXED_SOURCE_OPTIONS}
                  ariaLabel="古诗连词混合范围"
                />
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {STRANDS_MIXED_SOURCE_LABELS[draft.strands.mixedSource]}：
                  {STRANDS_MIXED_SOURCE_DESCRIPTIONS[draft.strands.mixedSource]}
                </p>
              </div>
            ) : null}
            <p className="text-xs leading-relaxed text-muted-foreground">
              三种玩法都只从所选册次出题；按住一个字，滑过上下左右或斜邻的字，松手后成句。
            </p>
          </>
        )
    }
  }

  return (
    <>
      <div className="mx-auto w-full max-w-6xl" aria-label="游戏中心">
        <div className="grid auto-rows-fr gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {GAMES.map((game) => (
            <Card key={game.key} className="flex h-full min-h-[256px] flex-col gap-0 py-0">
              <CardContent className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-[var(--theme-color)]">
                      <game.icon className="size-5" />
                    </div>
                    <h2 className="truncate text-base font-semibold sm:text-lg">{game.title}</h2>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => openSettings(game.key)}
                    className="shrink-0 text-muted-foreground"
                    aria-label={`${game.title}设置`}
                    disabled={scopeLoading || saving}
                  >
                    <Settings2 className="size-4" />
                    <span className="hidden xl:inline">设置</span>
                  </Button>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{game.description}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  范围：{scopeLoading ? '读取册次…' : scopeLabel} ·{' '}
                  {gameSettingsSummary(game.key, settings)}
                </p>
                <div className="mt-auto flex items-center justify-between gap-2">
                  <Badge variant="secondary" className="rounded-full">
                    {game.tag}
                  </Badge>
                  <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                    游戏
                  </span>
                </div>
              </CardContent>
              <CardFooter className="p-4 pt-0 sm:p-5 sm:pt-0">
                <Button asChild className="w-full">
                  <Link href={game.href}>
                    <Play />
                    开始游戏
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          ))}
          <Card key="breaksentence" className="flex h-full min-h-[256px] flex-col gap-0 py-0">
            <CardContent className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-[var(--theme-color)]">
                    <Scissors className="size-5" />
                  </div>
                  <h2 className="truncate text-base font-semibold sm:text-lg">句读知不知</h2>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={openBreakScope}
                  className="shrink-0 text-muted-foreground"
                  aria-label="句读知不知设置"
                  disabled={scopeLoading || breakScopeSaving}
                >
                  <Settings2 className="size-4" />
                  <span className="hidden xl:inline">设置</span>
                </Button>
              </div>
              <p className="text-sm leading-relaxed text-muted-foreground">
                断句练习划分文句。按当前考察范围随机抽一篇诗文，在字后插入斜杠标出停顿。
              </p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                范围：{scopeLoading ? '读取册次…' : scopeLabel} · 随机抽一篇
              </p>
              <div className="mt-auto flex items-center justify-between gap-2">
                <Badge variant="secondary" className="rounded-full">
                  断句
                </Badge>
                <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
                  游戏
                </span>
              </div>
            </CardContent>
            <CardFooter className="p-4 pt-0 sm:p-5 sm:pt-0">
              <Button asChild className="w-full">
                <Link href="/breaksentence">
                  <Play />
                  开始游戏
                </Link>
              </Button>
            </CardFooter>
          </Card>
        </div>
      </div>

      <Dialog
        open={settingsGame !== null}
        onOpenChange={(open) => {
          if (!open) setSettingsGame(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{activeGame ? `${activeGame.title}设置` : '游戏设置'}</DialogTitle>
            <DialogDescription>册次与完胜默写、首页推荐共用；保存后进入游戏即按此配置开局。只选另一个学段的册次时，会自动切到对应版本。</DialogDescription>
          </DialogHeader>
          <div className="max-h-[65vh] space-y-4 overflow-y-auto pr-1">
            {renderSettingsFields()}
          </div>
          <DialogFooter>
            <Button className="w-full" onClick={() => void saveDraft()} disabled={saving}>
              {saving ? '保存中…' : '保存设置'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={breakScopeOpen}
        onOpenChange={(open) => {
          if (!breakScopeSaving) setBreakScopeOpen(open)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>句读知不知范围</DialogTitle>
            <DialogDescription>
              按当前学段与共享册次随机抽一篇；保存后下一局立即生效。只选另一个学段的册次时，会自动切到对应版本。
            </DialogDescription>
          </DialogHeader>
          <BookScopePicker
            scope={scope}
            value={breakScopeDraft}
            onChange={setBreakScopeDraft}
            showCounts={false}
            disabled={breakScopeSaving}
          />
          <DialogFooter>
            <Button
              className="w-full"
              onClick={() => void saveBreakScope()}
              disabled={breakScopeSaving}
            >
              {breakScopeSaving ? '保存中…' : '保存设置'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
