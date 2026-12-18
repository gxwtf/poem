import type { GameVersion } from './games'

export type StrandKind = 'full' | 'excerpt' | 'mixed'

export const STRANDS_MIXED_SOURCES = ['all', 'dictation', 'grid'] as const
export type StrandsMixedSource = (typeof STRANDS_MIXED_SOURCES)[number]

export const STRANDS_MIXED_SOURCE_LABELS: Record<StrandsMixedSource, string> = {
  all: '全部范围混合',
  dictation: '默写真题范围混合',
  grid: '九宫格范围混合',
}

export const STRANDS_MIXED_SOURCE_SHORT_LABELS: Record<StrandsMixedSource, string> = {
  all: '全部范围',
  dictation: '默写真题',
  grid: '九宫格',
}

export const STRANDS_MIXED_SOURCE_DESCRIPTIONS: Record<StrandsMixedSource, string> = {
  all: '当前所选册次的全部诗文句子。',
  dictation: '当前学段、当前册次内，默写真题涉及的原文句子。',
  grid: '当前学段、当前册次内，九宫格题库的句子。',
}

export const STRANDS_MIXED_LINE_COUNT = 8

export interface StrandLineSource {
  title: string
  author: string
  version: GameVersion
  grade: string
}

export interface StrandsMixedLine extends StrandLineSource {
  text: string
}

export type StrandsMixedData = Record<StrandsMixedSource, StrandsMixedLine[]>

export interface StrandPuzzle {
  id: string
  title: string
  author: string
  dynasty: string
  version: GameVersion
  grade: string
  kind: StrandKind
  lines: string[]
  /** 混合模式：句子的来源范围与逐句原篇信息 */
  mixedSource?: StrandsMixedSource
  lineSources?: StrandLineSource[]
}

export interface StrandBoard {
  columns: number
  rows: number
  /** 按行优先排列的棋盘字块，长度恰好等于各句字数之和 */
  chars: string[]
}

export interface StrandBoardWithSolutions extends StrandBoard {
  /** 仅供生成校验使用，不会发给页面 */
  solutions: number[][]
}

export type StrandAttempt =
  | { type: 'matched'; lineIndex: number }
  | { type: 'already-found' }
  | { type: 'cell-used' }
  | { type: 'invalid' }
  | { type: 'too-short' }

type Random = () => number

const HAN_RE = /^\p{Script=Han}$/u
const MAX_SEARCH_NODES = 50_000
const MAX_HAMILTONIAN_ATTEMPTS = 24

function shuffleInPlace<T>(items: T[], rng: Random): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}

export function shuffleStrands<T>(items: readonly T[], rng: Random = Math.random): T[] {
  return shuffleInPlace([...items], rng)
}

export function strandColumnsFor(totalChars: number): number {
  return Math.max(4, Math.min(8, Math.ceil(Math.sqrt(Math.max(1, totalChars)))))
}

export function strandRowsFor(totalChars: number, columns: number): number {
  return Math.ceil(Math.max(1, totalChars) / Math.max(1, columns))
}

export function getStrandNeighbors(index: number, columns: number, total: number): number[] {
  if (index < 0 || index >= total) return []
  const row = Math.floor(index / columns)
  const column = index % columns
  const rows = Math.ceil(total / columns)
  const neighbors: number[] = []
  for (let dRow = -1; dRow <= 1; dRow++) {
    for (let dCol = -1; dCol <= 1; dCol++) {
      if (dRow === 0 && dCol === 0) continue
      const nextRow = row + dRow
      const nextColumn = column + dCol
      if (nextRow < 0 || nextColumn < 0 || nextRow >= rows || nextColumn >= columns) continue
      const next = nextRow * columns + nextColumn
      if (next >= 0 && next < total) neighbors.push(next)
    }
  }
  return neighbors
}

export function isStrandAdjacent(
  a: number,
  b: number,
  columns: number,
  total: number,
): boolean {
  if (a === b || a < 0 || b < 0 || a >= total || b >= total) return false
  const rowA = Math.floor(a / columns)
  const rowB = Math.floor(b / columns)
  const colA = a % columns
  const colB = b % columns
  return Math.abs(rowA - rowB) <= 1 && Math.abs(colA - colB) <= 1
}

/**
 * 用 Warnsdorff 启发式找一条随机哈密顿路径，再把各句按随机顺序铺进路径的连续段。
 * 这样既保证每句都真的有一条不重复、八邻域相邻的解，又没有行优先/蛇形的固定视觉规律。
 */
function findHamiltonianPath(total: number, columns: number, rng: Random): number[] | null {
  const rows = strandRowsFor(total, columns)
  if (columns < 2 || rows < 2 || total < 4) return null

  const neighbors = Array.from({ length: total }, (_, index) =>
    getStrandNeighbors(index, columns, total),
  )
  const minDegree = Math.min(...neighbors.map((list) => list.length))
  const border = neighbors
    .map((list, index) => ({ length: list.length, index }))
    .filter((item) => item.length <= minDegree + 1)
    .map((item) => item.index)
  const starts = border.length > 0 ? border : neighbors.map((_, index) => index)

  for (let attempt = 0; attempt < MAX_HAMILTONIAN_ATTEMPTS; attempt++) {
    const start = starts[Math.floor(rng() * starts.length)]
    const visited = new Uint8Array(total)
    const path: number[] = []
    let nodes = 0
    let aborted = false

    const walk = (cell: number): boolean => {
      if (aborted) return false
      nodes++
      if (nodes > MAX_SEARCH_NODES) {
        aborted = true
        return false
      }

      visited[cell] = 1
      path.push(cell)
      if (path.length === total) return true

      // 先洗牌再按“走后剩余可选邻居数”升序排；排序稳定，同度数仍然随机。
      const candidates = shuffleInPlace(
        neighbors[cell].filter((next) => !visited[next]),
        rng,
      )
      const ranked = candidates
        .map((next) => ({
          next,
          onward: neighbors[next].filter((after) => !visited[after]).length,
        }))
        .sort((a, b) => a.onward - b.onward)

      for (const candidate of ranked) {
        if (visited[candidate.next]) continue
        if (walk(candidate.next)) return true
        if (aborted) break
      }

      path.pop()
      visited[cell] = 0
      return false
    }

    if (walk(start)) return path
  }

  return null
}

/** 随机路径搜索极端失败时的确定性兜底：满行蛇形 + 从左侧接入最后一条残行。 */
function snakeHamiltonianPath(total: number, columns: number): number[] {
  const fullRows = Math.floor(total / columns)
  const remainder = total % columns
  const remainingColumns = remainder > 0 ? columns : 0
  const fullPathRows = remainder > 0 ? fullRows : Math.ceil(total / columns)
  const path: number[] = []

  if (remainder === 0) {
    for (let row = 0; row < fullPathRows; row++) {
      for (let step = 0; step < columns; step++) {
        const column = row % 2 === 0 ? step : columns - 1 - step
        path.push(row * columns + column)
      }
    }
    return path
  }

  // 让最后一条完整行停在 col=0，下一格才能直接下探到残行的第一个字。
  const startLeftToRight = (fullRows - 1) % 2 === 1
  for (let row = 0; row < fullRows; row++) {
    const leftToRight = row % 2 === 0 ? startLeftToRight : !startLeftToRight
    for (let step = 0; step < columns; step++) {
      const column = leftToRight ? step : columns - 1 - step
      path.push(row * columns + column)
    }
  }
  for (let column = 0; column < remainingColumns; column++) {
    path.push(fullRows * columns + column)
  }
  return path
}

export function buildStrandBoardWithSolutions(
  lines: readonly string[],
  rng: Random = Math.random,
): StrandBoardWithSolutions {
  const lineChars = lines.map((line) => Array.from(line))
  const total = lineChars.reduce((sum, chars) => sum + chars.length, 0)
  if (total < 2 || lineChars.some((chars) => chars.length === 0)) {
    throw new Error('连字棋盘至少需要一句以上的字')
  }

  const columns = strandColumnsFor(total)
  const rows = strandRowsFor(total, columns)
  const path = findHamiltonianPath(total, columns, rng) ?? snakeHamiltonianPath(total, columns)
  if (path.length !== total) throw new Error('连字棋盘铺设失败')

  const chars = new Array<string>(total)
  const solutions: number[][] = new Array(lines.length)
  const lineOrder = shuffleInPlace(
    lines.map((_, index) => index),
    rng,
  )

  let cursor = 0
  for (const lineIndex of lineOrder) {
    const source = lineChars[lineIndex]
    const start = cursor
    for (const char of source) {
      if (!HAN_RE.test(char)) throw new Error(`连字棋盘只接受汉字：${char}`)
      chars[path[cursor]] = char
      cursor++
    }
    solutions[lineIndex] = path.slice(start, cursor)
  }

  if (chars.some((char) => !char)) throw new Error('连字棋盘仍有空格')
  return { columns, rows, chars, solutions }
}

/** 页面使用这个版本：只带走棋盘本身，不带任何答案路径。 */
export function buildStrandBoard(
  lines: readonly string[],
  rng: Random = Math.random,
): StrandBoard {
  const { columns, rows, chars } = buildStrandBoardWithSolutions(lines, rng)
  return { columns, rows, chars }
}

export function resolveStrandAttempt(
  board: StrandBoard,
  lines: readonly string[],
  foundLineIndexes: readonly number[],
  path: readonly number[],
  usedCells: readonly number[] = [],
): StrandAttempt {
  if (path.length < 2) return { type: 'too-short' }

  const total = board.chars.length
  if (path.some((index) => !Number.isInteger(index) || index < 0 || index >= total)) {
    return { type: 'invalid' }
  }
  if (new Set(path).size !== path.length) return { type: 'invalid' }
  for (let index = 1; index < path.length; index++) {
    if (!isStrandAdjacent(path[index - 1], path[index], board.columns, total)) {
      return { type: 'invalid' }
    }
  }

  const used = new Set(usedCells)
  if (path.some((index) => used.has(index))) return { type: 'cell-used' }

  const text = path.map((index) => board.chars[index]).join('')
  const completed = new Set(foundLineIndexes)
  const lineIndex = lines.findIndex((line, index) => !completed.has(index) && line === text)
  if (lineIndex >= 0) return { type: 'matched', lineIndex }
  if (lines.some((line, index) => completed.has(index) && line === text)) {
    return { type: 'already-found' }
  }
  return { type: 'invalid' }
}

/**
 * 一条文字正确的路径若占用了剩余句子的预铺解字块，后续可能无解。
 * 此时退回该句自己的预铺解路径（各句预铺解互不重叠）；否则保留玩家路径。
 */
export function chooseSafeStrandPath(params: {
  path: readonly number[]
  lineIndex: number
  lines: readonly string[]
  foundLineIndexes: readonly number[]
  usedCells: readonly number[]
  solutions: readonly (readonly number[])[]
}): { path: number[]; rerouted: boolean } {
  const { path, lineIndex, lines, foundLineIndexes, usedCells, solutions } = params
  const canonical = solutions[lineIndex]
  if (!canonical || canonical.length === 0) {
    return { path: [...path], rerouted: false }
  }

  const found = new Set(foundLineIndexes)
  const remainingCanonical = new Set<number>()
  for (let index = 0; index < lines.length; index++) {
    if (index === lineIndex || found.has(index)) continue
    for (const cell of solutions[index] ?? []) remainingCanonical.add(cell)
  }

  const blocksRemaining = path.some((cell) => remainingCanonical.has(cell))
  const used = new Set(usedCells)
  const canonicalUsable =
    canonical.length === Array.from(lines[lineIndex]).length &&
    canonical.every((cell) => !used.has(cell))

  return blocksRemaining && canonicalUsable
    ? { path: [...canonical], rerouted: true }
    : { path: [...path], rerouted: false }
}

/** 随机游戏只从当前学段、当前共享册次内的已分级篇目里接题；补充篇目留给单篇页使用。 */
export function filterStrandsForScope(
  pool: readonly StrandPuzzle[],
  version: GameVersion | readonly GameVersion[],
  books: readonly string[] | null,
): StrandPuzzle[] {
  const versions: readonly GameVersion[] = typeof version === 'string' ? [version] : version
  return pool.filter(
    (puzzle) =>
      versions.includes(puzzle.version) &&
      Boolean(puzzle.grade) &&
      (books === null || books.includes(puzzle.grade)),
  )
}

export function getStrandsForPoem(
  pool: readonly StrandPuzzle[],
  version: GameVersion,
  title: string,
): StrandPuzzle[] {
  return pool.filter((puzzle) => puzzle.version === version && puzzle.title === title)
}

export function isStrandsMixedSource(value: unknown): value is StrandsMixedSource {
  return value === 'all' || value === 'dictation' || value === 'grid'
}

/** 三个混合来源都先按当前学段、当前共享册次筛选，再在各自来源内取句。 */
export function filterStrandsMixedLines(
  pool: readonly StrandsMixedLine[],
  _source: StrandsMixedSource,
  version: GameVersion | readonly GameVersion[],
  books: readonly string[] | null,
): StrandsMixedLine[] {
  const versions: readonly GameVersion[] = typeof version === 'string' ? [version] : version
  return pool.filter((line) => {
    if (!versions.includes(line.version)) return false
    return Boolean(line.grade) && (books === null || books.includes(line.grade))
  })
}

function mixedSeedHash(value: string): string {
  let hash = 2166136261
  for (const char of Array.from(value)) {
    hash ^= char.codePointAt(0) ?? 0
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}

/** 从混合句库抽 2–8 句不同篇目的句子；单局最多 80 字，避免棋盘过大。 */
export function pickStrandsMixedLines(
  pool: readonly StrandsMixedLine[],
  count = STRANDS_MIXED_LINE_COUNT,
  rng: Random = Math.random,
): StrandsMixedLine[] {
  const candidates = shuffleStrands(pool, rng)
  const picked: StrandsMixedLine[] = []
  const titles = new Set<string>()
  const texts = new Set<string>()
  let totalChars = 0

  const add = (line: StrandsMixedLine) => {
    picked.push(line)
    texts.add(line.text)
    titles.add(`${line.version}|${line.title}`)
    totalChars += Array.from(line.text).length
  }

  // 第一轮先用不同篇目的句子，尽量让混句来自更多诗文。
  for (const line of candidates) {
    if (picked.length >= count) break
    const length = Array.from(line.text).length
    if (length < 2 || length > 10) continue
    if (!Array.from(line.text).every((char) => HAN_RE.test(char))) continue
    if (texts.has(line.text) || titles.has(`${line.version}|${line.title}`)) continue
    if (totalChars + length > 80) continue
    add(line)
  }

  // 册次很窄、篇目不足 8 篇时，再允许同一篇的其它句子补足到 8 句。
  for (const line of candidates) {
    if (picked.length >= count) break
    const length = Array.from(line.text).length
    if (length < 2 || length > 10) continue
    if (!Array.from(line.text).every((char) => HAN_RE.test(char))) continue
    if (texts.has(line.text)) continue
    if (totalChars + length > 80) continue
    add(line)
  }

  return picked.length >= 2 && titles.size >= 2 ? picked : []
}

export function createStrandsMixedPuzzle(
  source: StrandsMixedSource,
  lines: readonly StrandsMixedLine[],
): StrandPuzzle {
  const seed = lines.map((line) => `${line.title}|${line.text}`).join('|')
  return {
    id: `mixed-${source}-${mixedSeedHash(seed)}`,
    title: STRANDS_MIXED_SOURCE_LABELS[source],
    author: '',
    dynasty: '',
    version: lines[0]?.version ?? 'senior',
    grade: '',
    kind: 'mixed',
    mixedSource: source,
    lineSources: lines.map(({ title, author, version, grade }) => ({
      title,
      author,
      version,
      grade,
    })),
    lines: lines.map((line) => line.text),
  }
}

/** 优先做到「一次挑战不重复篇名」；范围确实不够时再用同篇的另一段补足。 */
export function pickStrandsPuzzles(
  pool: readonly StrandPuzzle[],
  count: number,
  excludeIds: readonly string[] = [],
  rng: Random = Math.random,
): StrandPuzzle[] {
  if (count <= 0) return []
  const excluded = new Set(excludeIds)
  const candidates = shuffleStrands(
    pool.filter((puzzle) => !excluded.has(puzzle.id)),
    rng,
  )
  const picked: StrandPuzzle[] = []
  const pickedIds = new Set<string>()
  const pickedTitles = new Set<string>()

  for (const puzzle of candidates) {
    const titleKey = `${puzzle.version}|${puzzle.title}`
    if (pickedTitles.has(titleKey)) continue
    picked.push(puzzle)
    pickedIds.add(puzzle.id)
    pickedTitles.add(titleKey)
    if (picked.length >= count) return picked
  }

  for (const puzzle of candidates) {
    if (pickedIds.has(puzzle.id)) continue
    picked.push(puzzle)
    pickedIds.add(puzzle.id)
    if (picked.length >= count) return picked
  }

  return picked
}
