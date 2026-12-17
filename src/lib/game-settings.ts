import { type GameVersion } from './games'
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

export interface GameSettingsMap {
  match: MatchSettings
  flash: FlashSettings
  poly: PolySettings
  puzzle: PuzzleSettings
  gridgame: GridGameSettings
}

export type GameKey = keyof GameSettingsMap

export const DEFAULT_GAME_SETTINGS: GameSettingsMap = {
  match: { mode: 'solo', pairs: 8 },
  flash: { mode: 'solo', count: 10 },
  poly: { mode: 'solo', count: 10 },
  puzzle: { mode: 'easy', words: 5 },
  gridgame: { rows: 3, cols: 3 },
}

const STORAGE_KEY = 'poem-game-settings-v1'
/** 游客的共享册次（按学段分别存）；登录用户的册次存在账号上，与完胜默写/首页推荐共用 */
const BOOK_SCOPE_STORAGE_KEY = 'poem-book-scope-v1'
const PRACTICE_MODES = new Set<PracticeMode>(['solo', 'duel'])
const PUZZLE_MODES = new Set<PuzzleMode>(['easy', 'hard'])
const MATCH_PAIRS = new Set([6, 8, 10, 12])
const QUIZ_COUNTS = new Set([5, 10, 15, 20])
const PUZZLE_WORDS = new Set([4, 5])
const GRID_SIZES = new Set([3, 4, 5, 6, 7, 8, 9, 10])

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

/** 把任意来源的数据整理成完整的配置对象（缺失字段使用默认值） */
export function normalizeGameSettings(value: unknown): GameSettingsMap {
  const raw = asObject(value)
  return {
    match: normalizeMatch(raw.match),
    flash: normalizeFlash(raw.flash),
    poly: normalizePoly(raw.poly),
    puzzle: normalizePuzzle(raw.puzzle),
    gridgame: normalizeGridGame(raw.gridgame),
  }
}

export function cloneGameSettings(settings: GameSettingsMap): GameSettingsMap {
  return {
    match: { ...settings.match },
    flash: { ...settings.flash },
    poly: { ...settings.poly },
    puzzle: { ...settings.puzzle },
    gridgame: { ...settings.gridgame },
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

function normalizeBookList(version: GameVersion, books: unknown): string[] {
  if (!Array.isArray(books)) return []
  const picked = new Set(books.filter((book): book is string => typeof book === 'string'))
  return booksForVersion(version).filter((book) => picked.has(book))
}

/**
 * 游客的共享册次选择（登录用户改走 /api/book-scope）。
 * 旧版本把册次放在每个游戏自己的 grade 字段里，这里顺手兼容迁移一次。
 */
export function loadLocalBookScope(version: GameVersion): string[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(BOOK_SCOPE_STORAGE_KEY)
    if (raw) {
      const data = asObject(JSON.parse(raw))
      return normalizeBookList(version, data[version])
    }
    const legacyRaw = window.localStorage.getItem(STORAGE_KEY)
    if (!legacyRaw) return []
    const legacy = asObject(JSON.parse(legacyRaw))
    const picked = new Set<string>()
    for (const key of ['match', 'flash', 'poly', 'puzzle']) {
      const item = asObject(legacy[key])
      for (const book of Array.isArray(item.books) ? item.books : []) {
        if (typeof book === 'string') picked.add(book)
      }
      if (typeof item.grade === 'string' && item.grade !== 'all') picked.add(item.grade)
    }
    const migrated = normalizeBookList(version, [...picked])
    if (migrated.length > 0) saveLocalBookScope(version, migrated)
    return migrated
  } catch {
    return []
  }
}

export function saveLocalBookScope(version: GameVersion, books: string[]): boolean {
  if (typeof window === 'undefined') return false
  try {
    const raw = window.localStorage.getItem(BOOK_SCOPE_STORAGE_KEY)
    const data = raw ? asObject(JSON.parse(raw)) : {}
    data[version] = normalizeBookList(version, books)
    window.localStorage.setItem(BOOK_SCOPE_STORAGE_KEY, JSON.stringify(data))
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

/** 当前学段小游戏的册次范围；customBooks 来自登录账号的共享册次或游客本地共享册次 */
export function buildGameBookScope(
  version: GameVersion,
  grade: number,
  customBooks: string[],
): DictationScope {
  return scopeFrom({
    version,
    grade,
    allowed: booksForVersion(version),
    customBooks,
  })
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
  }
}
