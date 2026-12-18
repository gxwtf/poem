import { type GameVersion } from './games'
import {
  STRANDS_MIXED_SOURCES,
  STRANDS_MIXED_SOURCE_SHORT_LABELS,
  type StrandsMixedSource,
} from './strands'
import {
  SEMESTER_LABELS,
  booksForVersion,
  currentSemester,
  defaultBooksFor,
  gradeLabel,
  type DictationScope,
} from './perfect-dictation'

export type PracticeMode = 'solo' | 'duel'
export type PuzzleMode = 'easy' | 'hard'

export interface MatchSettings {
  mode: PracticeMode
  pairs: number
}

export interface FlashSettings {
  mode: PracticeMode
  count: number
}

export interface PolySettings {
  mode: PracticeMode
  count: number
}

export interface PuzzleSettings {
  mode: PuzzleMode
  words: number
}

export interface GridGameSettings {
  rows: number
  cols: number
}

export type StrandsMode = 'practice' | 'challenge' | 'mixed'

export interface StrandsSettings {
  mode: StrandsMode
  /** 连闯挑战的篇数；单篇练习固定一篇 */
  count: number
  /** 混合模式下取句的来源范围 */
  mixedSource: StrandsMixedSource
}

export interface GameSettingsMap {
  match: MatchSettings
  flash: FlashSettings
  poly: PolySettings
  puzzle: PuzzleSettings
  gridgame: GridGameSettings
  strands: StrandsSettings
}

export type GameKey = keyof GameSettingsMap

export const DEFAULT_GAME_SETTINGS: GameSettingsMap = {
  match: { mode: 'solo', pairs: 8 },
  flash: { mode: 'solo', count: 10 },
  poly: { mode: 'solo', count: 10 },
  puzzle: { mode: 'easy', words: 5 },
  gridgame: { rows: 3, cols: 3 },
  strands: { mode: 'practice', count: 10, mixedSource: 'all' },
}

const STORAGE_KEY = 'poem-game-settings-v1'
/** 游客的共享册次（初中+高中全部册次）；登录用户存在账号上，与完胜默写/首页推荐共用 */
const BOOK_SCOPE_STORAGE_KEY = 'poem-book-scope-v1'
const PRACTICE_MODES = new Set<PracticeMode>(['solo', 'duel'])
const PUZZLE_MODES = new Set<PuzzleMode>(['easy', 'hard'])
const MATCH_PAIRS = new Set([6, 8, 10, 12])
const QUIZ_COUNTS = new Set([5, 10, 15, 20])
const PUZZLE_WORDS = new Set([4, 5])
const GRID_SIZES = new Set([3, 4, 5, 6, 7, 8, 9, 10])
const STRANDS_MODES = new Set<StrandsMode>(['practice', 'challenge', 'mixed'])
const STRANDS_COUNTS = new Set([3, 5, 10])

export const PRACTICE_MODE_OPTIONS: { value: PracticeMode; label: string }[] = [
  { value: 'solo', label: '单人练习' },
  { value: 'duel', label: '双人同屏' },
]

export const MATCH_PAIR_OPTIONS = [6, 8, 10, 12].map((n) => ({
  value: String(n),
  label: `${n} 对`,
}))

export const QUIZ_COUNT_OPTIONS = [5, 10, 15, 20].map((n) => ({
  value: String(n),
  label: `${n} 题`,
}))

export const PUZZLE_MODE_OPTIONS: { value: PuzzleMode; label: string }[] = [
  { value: 'easy', label: '入门 · 字块' },
  { value: 'hard', label: '挑战 · 输入' },
]

export const PUZZLE_WORD_OPTIONS = [4, 5].map((n) => ({
  value: String(n),
  label: `${n} 句`,
}))

export const GRID_SIZE_OPTIONS = [3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({
  value: String(n),
  label: String(n),
}))

export const STRANDS_MODE_OPTIONS: { value: StrandsMode; label: string }[] = [
  { value: 'practice', label: '单篇练习' },
  { value: 'challenge', label: '连闯挑战' },
  { value: 'mixed', label: '混合模式' },
]

export const STRANDS_COUNT_OPTIONS = [3, 5, 10].map((n) => ({
  value: String(n),
  label: `${n} 首`,
}))

export const STRANDS_MIXED_SOURCE_OPTIONS: {
  value: StrandsMixedSource
  label: string
}[] = STRANDS_MIXED_SOURCES.map((value) => ({
  value,
  label: STRANDS_MIXED_SOURCE_SHORT_LABELS[value],
}))

/** 所有册次（初中+高中） */
export function allGameBooks(): string[] {
  return [...booksForVersion('junior'), ...booksForVersion('senior')]
}

/** 共享选择器里初中册次统一排在高中前面（version 参数保留兼容） */
export function allGameBooksFor(_version: GameVersion): string[] {
  return allGameBooks()
}

function asObject(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function normalizeMatch(value: unknown): MatchSettings {
  const raw = asObject(value)
  const pairs = Number(raw.pairs)
  return {
    mode: PRACTICE_MODES.has(raw.mode as PracticeMode)
      ? (raw.mode as PracticeMode)
      : DEFAULT_GAME_SETTINGS.match.mode,
    pairs: MATCH_PAIRS.has(pairs) ? pairs : DEFAULT_GAME_SETTINGS.match.pairs,
  }
}

function normalizeFlash(value: unknown): FlashSettings {
  const raw = asObject(value)
  const count = Number(raw.count)
  return {
    mode: PRACTICE_MODES.has(raw.mode as PracticeMode)
      ? (raw.mode as PracticeMode)
      : DEFAULT_GAME_SETTINGS.flash.mode,
    count: QUIZ_COUNTS.has(count) ? count : DEFAULT_GAME_SETTINGS.flash.count,
  }
}

function normalizePoly(value: unknown): PolySettings {
  const raw = asObject(value)
  const count = Number(raw.count)
  return {
    mode: PRACTICE_MODES.has(raw.mode as PracticeMode)
      ? (raw.mode as PracticeMode)
      : DEFAULT_GAME_SETTINGS.poly.mode,
    count: QUIZ_COUNTS.has(count) ? count : DEFAULT_GAME_SETTINGS.poly.count,
  }
}

function normalizePuzzle(value: unknown): PuzzleSettings {
  const raw = asObject(value)
  const words = Number(raw.words)
  return {
    mode: PUZZLE_MODES.has(raw.mode as PuzzleMode)
      ? (raw.mode as PuzzleMode)
      : DEFAULT_GAME_SETTINGS.puzzle.mode,
    words: PUZZLE_WORDS.has(words) ? words : DEFAULT_GAME_SETTINGS.puzzle.words,
  }
}

function normalizeGridGame(value: unknown): GridGameSettings {
  const raw = asObject(value)
  const rows = Number(raw.rows)
  const cols = Number(raw.cols)
  return {
    rows: GRID_SIZES.has(rows) ? rows : DEFAULT_GAME_SETTINGS.gridgame.rows,
    cols: GRID_SIZES.has(cols) ? cols : DEFAULT_GAME_SETTINGS.gridgame.cols,
  }
}

function normalizeStrands(value: unknown): StrandsSettings {
  const raw = asObject(value)
  const count = Number(raw.count)
  const mixedSource = STRANDS_MIXED_SOURCES.includes(raw.mixedSource as StrandsMixedSource)
    ? (raw.mixedSource as StrandsMixedSource)
    : DEFAULT_GAME_SETTINGS.strands.mixedSource
  return {
    mode: STRANDS_MODES.has(raw.mode as StrandsMode)
      ? (raw.mode as StrandsMode)
      : DEFAULT_GAME_SETTINGS.strands.mode,
    count: STRANDS_COUNTS.has(count) ? count : DEFAULT_GAME_SETTINGS.strands.count,
    mixedSource,
  }
}

/** 把任意来源的数据整理成完整的配置对象（缺失字段使用默认值） */
export function normalizeGameSettings(value: unknown): GameSettingsMap {
  const raw = asObject(value)
  return {
    match: normalizeMatch(raw.match),
    flash: normalizeFlash(raw.flash),
    poly: normalizePoly(raw.poly),
    puzzle: normalizePuzzle(raw.puzzle),
    gridgame: normalizeGridGame(raw.gridgame),
    strands: normalizeStrands(raw.strands),
  }
}

export function cloneGameSettings(settings: GameSettingsMap): GameSettingsMap {
  return {
    match: { ...settings.match },
    flash: { ...settings.flash },
    poly: { ...settings.poly },
    puzzle: { ...settings.puzzle },
    gridgame: { ...settings.gridgame },
    strands: { ...settings.strands },
  }
}

export function loadGameSettings(): GameSettingsMap {
  if (typeof window === 'undefined') return cloneGameSettings(DEFAULT_GAME_SETTINGS)
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return cloneGameSettings(DEFAULT_GAME_SETTINGS)
    return normalizeGameSettings(JSON.parse(raw))
  } catch {
    return cloneGameSettings(DEFAULT_GAME_SETTINGS)
  }
}

export function saveGameSettings(settings: GameSettingsMap): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalizeGameSettings(settings)))
    return true
  } catch {
    return false
  }
}

function normalizeBookList(books: unknown): string[] {
  if (!Array.isArray(books)) return []
  const picked = new Set(books.filter((book): book is string => typeof book === 'string'))
  return allGameBooks().filter((book) => picked.has(book))
}

function legacyGameBooks(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const legacy = asObject(JSON.parse(raw))
    const picked = new Set<string>()
    for (const key of ['match', 'flash', 'poly', 'puzzle']) {
      const item = asObject(legacy[key])
      for (const book of Array.isArray(item.books) ? item.books : []) {
        if (typeof book === 'string') picked.add(book)
      }
      if (typeof item.grade === 'string' && item.grade !== 'all') picked.add(item.grade)
    }
    return [...picked]
  } catch {
    return []
  }
}

/**
 * 游客的共享册次（初中+高中全部册次；登录用户改走 /api/book-scope）。
 * 兼容旧版本按学段分开存、以及更早存在每个游戏 grade 字段里的数据。
 */
export function loadLocalBookScope(): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(BOOK_SCOPE_STORAGE_KEY)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) return normalizeBookList(parsed)
      const data = asObject(parsed)
      if (Array.isArray(data.books)) return normalizeBookList(data.books)
      const merged = [
        ...(Array.isArray(data.junior) ? data.junior : []),
        ...(Array.isArray(data.senior) ? data.senior : []),
      ]
      const migrated = normalizeBookList(merged)
      if (migrated.length > 0) return migrated
    }
    const migrated = normalizeBookList(legacyGameBooks())
    if (migrated.length > 0) saveLocalBookScope(migrated)
    return migrated
  } catch {
    return []
  }
}

export function saveLocalBookScope(books: string[]): boolean {
  if (typeof window === 'undefined') return false
  try {
    window.localStorage.setItem(BOOK_SCOPE_STORAGE_KEY, JSON.stringify(normalizeBookList(books)))
    return true
  } catch {
    return false
  }
}

function scopeFrom(params: {
  version: string
  grade: number
  allowed: string[]
  customBooks: string[]
}): DictationScope {
  const { version, grade, allowed, customBooks } = params
  const semester = currentSemester()
  const defaultBooks = defaultBooksFor(grade, semester, version)
  const custom = allowed.filter((book) => customBooks.includes(book))
  return {
    version,
    grade,
    gradeLabel: gradeLabel(grade),
    semester,
    semesterLabel: SEMESTER_LABELS[semester],
    defaultBooks,
    customBooks: custom,
    effectiveBooks: custom.length > 0 ? custom : defaultBooks,
    books: allowed.map((key) => ({ key, count: 0 })),
    reciteTagged: true,
  }
}

/**
 * 共享册次选择器（登录账号或游客本机）。选项含初中+高中全部册次，
 * 默认仍按账号学段+年级推出（完胜默写忽略另一学段的册次）。
 */
export function buildSharedGameBookScope(
  accountVersion: GameVersion,
  grade: number,
  customBooks: string[],
): DictationScope {
  return scopeFrom({
    version: accountVersion,
    grade,
    allowed: allGameBooksFor(accountVersion),
    customBooks,
  })
}

/**
 * 某款游戏当前学段真正可用的册次：
 * - 共享册次在当前学段有交集时取交集；
 * - 否则回退到当前学段的年级默认；再没有就放开当前学段全部册次。
 * 保存册次时会先用 versionForBookSelection 把版本切到对应学段；这里的
 * 回退只兜底用户随后手动切回另一个学段的情况，避免题池被抽空。
 */
export function effectiveBooksForVersion(
  scope: DictationScope,
  version: GameVersion,
): string[] | null {
  const wanted = scope.effectiveBooks
  if (wanted === null) return null
  const allowed = booksForVersion(version)
  const usable = allowed.filter((book) => wanted.includes(book))
  if (usable.length > 0) return usable
  const fallback = defaultBooksFor(scope.grade, scope.semester, version)
  return fallback && fallback.length > 0 ? fallback : null
}

/** 共享册次只属于一个学段时，返回该学段；跨学段或跟随年级默认时保持当前版本。 */
export function versionForBookSelection(
  books: string[],
  currentVersion: GameVersion,
): GameVersion {
  if (books.length === 0) return currentVersion
  const junior = booksForVersion('junior')
  const senior = booksForVersion('senior')
  const hasJunior = books.some((book) => junior.includes(book))
  const hasSenior = books.some((book) => senior.includes(book))
  if (hasJunior !== hasSenior) return hasJunior ? 'junior' : 'senior'
  return currentVersion
}

export interface GamePoolScope {
  versions: GameVersion[]
  books: string[] | null
}

/**
 * 某款游戏这一局真正要用的题库范围。
 * 选了一个学段的册次时只取该学段；同时选了初中和高中册次时两个学段都取。
 */
export function gamePoolForScope(
  scope: DictationScope,
  currentVersion: GameVersion,
): GamePoolScope {
  if (scope.customBooks.length > 0) {
    const versions = (['junior', 'senior'] as const).filter((version) =>
      scope.customBooks.some((book) => booksForVersion(version).includes(book)),
    )
    if (versions.length > 0) {
      return { versions: [...versions], books: scope.customBooks }
    }
  }
  return {
    versions: [currentVersion],
    books: effectiveBooksForVersion(scope, currentVersion),
  }
}

/** 当前数据是否在生效册次里；null 表示不限 */
export function isBookInScope(scope: DictationScope, grade: string): boolean {
  return scope.effectiveBooks === null || scope.effectiveBooks.includes(grade)
}

function modeLabel(mode: PracticeMode): string {
  return mode === 'solo' ? '单人练习' : '双人同屏'
}

function puzzleModeLabel(mode: PuzzleMode): string {
  return mode === 'easy' ? '入门 · 字块' : '挑战 · 输入'
}

function strandsModeLabel(mode: StrandsMode): string {
  if (mode === 'practice') return '单篇练习'
  if (mode === 'challenge') return '连闯挑战'
  return '混合模式'
}

/** 卡片摘要除册次范围以外的玩法、题量/行列部分 */
export function gameSettingsSummary(key: GameKey, settings: GameSettingsMap): string {
  switch (key) {
    case 'match':
      return `${modeLabel(settings.match.mode)} · ${settings.match.pairs} 对`
    case 'flash':
      return `${modeLabel(settings.flash.mode)} · ${settings.flash.count} 题`
    case 'poly':
      return `${modeLabel(settings.poly.mode)} · ${settings.poly.count} 题`
    case 'puzzle':
      return `${puzzleModeLabel(settings.puzzle.mode)} · ${settings.puzzle.words} 句`
    case 'gridgame':
      return `${settings.gridgame.rows} × ${settings.gridgame.cols}`
    case 'strands':
      if (settings.strands.mode === 'mixed') {
        return `${strandsModeLabel(settings.strands.mode)} · ${STRANDS_MIXED_SOURCE_SHORT_LABELS[settings.strands.mixedSource]}`
      }
      return settings.strands.mode === 'challenge'
        ? `${strandsModeLabel(settings.strands.mode)} · ${settings.strands.count} 首`
        : '单篇练习 · 逐句连成'
  }
}
