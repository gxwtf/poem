import type { GameVersion } from './games'

export interface PuzzleMark {
  /** 错字 / 通假字 */
  w: string
  /** 本字 */
  r: string
  /** 说明 */
  n: string
}

export interface PuzzleLine {
  id: string
  line: string
  title: string
  grade: string
  version: GameVersion
  marks: PuzzleMark[]
}

export interface PuzzleCell {
  key: string
  x: number
  y: number
  ch: string
  given: boolean
  label: number
  words: number[]
}

export interface PlacedWord {
  id: string
  line: string
  title: string
  grade: string
  marks: PuzzleMark[]
  dir: 'h' | 'v'
  sx: number
  sy: number
  num: number
  cellKeys: string[]
}

export interface GeneratedPuzzle {
  W: number
  H: number
  cells: PuzzleCell[]
  cellByKey: Record<string, PuzzleCell>
  words: PlacedWord[]
}

type Rng = () => number

const COMMON_HAN_RE = /^[\u4e00-\u9fff]+$/u

export function puzzleKey(x: number, y: number): string {
  return `${x},${y}`
}

export function isUsablePuzzleLine(line: PuzzleLine): boolean {
  if (!line || !line.line || !line.title) return false
  if (!COMMON_HAN_RE.test(line.line)) return false
  const length = Array.from(line.line).length
  return length >= 4 && length <= 9
}

function shuffleWithRng<T>(list: readonly T[], rng: Rng): T[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

interface DraftWord extends PuzzleLine {
  dir: 'h' | 'v'
  sx: number
  sy: number
  cells: Array<[number, number]>
}

interface Bounds {
  minX: number
  maxX: number
  minY: number
  maxY: number
}

function boundsFrom(cells: Array<[number, number]>, bounds: Bounds): Bounds {
  const xs = cells.map((cell) => cell[0])
  const ys = cells.map((cell) => cell[1])
  return {
    minX: Math.min(bounds.minX, ...xs),
    maxX: Math.max(bounds.maxX, ...xs),
    minY: Math.min(bounds.minY, ...ys),
    maxY: Math.max(bounds.maxY, ...ys),
  }
}

function expandBounds(bounds: Bounds, cells: Array<[number, number]>): Bounds {
  return boundsFrom(cells, bounds)
}

interface Placement {
  sx: number
  sy: number
  dir: 'h' | 'v'
  cells: Array<[number, number]>
  cross: number
  score: number
}

function tryPlace(
  grid: Map<string, string>,
  chars: string[],
  dir: 'h' | 'v',
  cx: number,
  cy: number,
  index: number,
  bounds: Bounds,
  maxDim: number,
): Placement | null {
  const sx = dir === 'h' ? cx - index : cx
  const sy = dir === 'v' ? cy - index : cy
  const cells = chars.map((_, offset) =>
    dir === 'h' ? ([sx + offset, sy] as [number, number]) : ([sx, sy + offset] as [number, number]),
  )
  let cross = 0
  for (let i = 0; i < chars.length; i++) {
    const cell = cells[i]
    const existing = grid.get(puzzleKey(cell[0], cell[1]))
    if (existing !== undefined && existing !== chars[i]) return null
    if (existing === chars[i]) cross++
  }
  if (cross < 1) return null
  const nextBounds = expandBounds(bounds, cells)
  if (nextBounds.maxX - nextBounds.minX + 1 > maxDim) return null
  if (nextBounds.maxY - nextBounds.minY + 1 > maxDim) return null

  let newCells = 0
  let adjacency = 0
  for (const cell of cells) {
    if (grid.has(puzzleKey(cell[0], cell[1]))) continue
    newCells++
    const neighbours: Array<[number, number]> = [
      [cell[0] - 1, cell[1]],
      [cell[0] + 1, cell[1]],
      [cell[0], cell[1] - 1],
      [cell[0], cell[1] + 1],
    ]
    for (const neighbour of neighbours) {
      if (grid.has(puzzleKey(neighbour[0], neighbour[1]))) adjacency++
    }
  }
  const xs = cells.map((cell) => cell[0])
  const ys = cells.map((cell) => cell[1])
  const w = Math.max(...xs) - Math.min(...xs) + 1
  const h = Math.max(...ys) - Math.min(...ys) + 1
  const score = cross * 40 + adjacency * 8 - newCells * 6 - Math.abs(w - h) * 2
  return { sx, sy, dir, cells, cross, score }
}

function placeWord(
  grid: Map<string, string>,
  words: DraftWord[],
  item: PuzzleLine,
  placement: Placement,
): Bounds {
  const chars = Array.from(item.line)
  for (let i = 0; i < chars.length; i++) {
    const cell = placement.cells[i]
    const key = puzzleKey(cell[0], cell[1])
    if (!grid.has(key)) grid.set(key, chars[i])
  }
  words.push({
    ...item,
    dir: placement.dir,
    sx: placement.sx,
    sy: placement.sy,
    cells: placement.cells,
  })
  return placeWordBounds(placement.cells)
}

function placeWordBounds(cells: Array<[number, number]>): Bounds {
  const xs = cells.map((cell) => cell[0])
  const ys = cells.map((cell) => cell[1])
  return {
    minX: Math.min(...xs),
    maxX: Math.max(...xs),
    minY: Math.min(...ys),
    maxY: Math.max(...ys),
  }
}

function mergeBounds(a: Bounds, b: Bounds): Bounds {
  return {
    minX: Math.min(a.minX, b.minX),
    maxX: Math.max(a.maxX, b.maxX),
    minY: Math.min(a.minY, b.minY),
    maxY: Math.max(a.maxY, b.maxY),
  }
}

function attemptPuzzle(
  pool: PuzzleLine[],
  target: number,
  maxDim: number,
  rng: Rng,
): { grid: Map<string, string>; words: DraftWord[] } | null {
  const seeds = pool.filter((item) => {
    const len = Array.from(item.line).length
    return len >= 6 && len <= 9
  })
  const seedList = seeds.length > 0 ? seeds : pool.filter((item) => Array.from(item.line).length >= 4)
  if (seedList.length === 0) return null
  const seed = shuffleWithRng(seedList, rng)[0]
  const grid = new Map<string, string>()
  const words: DraftWord[] = []
  const chars = Array.from(seed.line)
  const seedCells = chars.map((_, index) => [index, 0] as [number, number])
  const seedPlacement: Placement = {
    sx: 0,
    sy: 0,
    dir: 'h',
    cells: seedCells,
    cross: 0,
    score: 0,
  }
  let bounds = placeWord(grid, words, seed, seedPlacement)

  const candidates = shuffleWithRng(
    pool.filter((item) => item.id !== seed.id),
    rng,
  )
  for (const candidate of candidates) {
    if (words.length >= target) break
    const candidateChars = Array.from(candidate.line)
    if (candidateChars.length < 4 || candidateChars.length > 9) continue
    let best: Placement | null = null
    for (const [key, gridChar] of grid) {
      const [gx, gy] = key.split(',').map(Number)
      for (let i = 0; i < candidateChars.length; i++) {
        if (candidateChars[i] !== gridChar) continue
        for (const dir of ['v', 'h'] as const) {
          const placement = tryPlace(grid, candidateChars, dir, gx, gy, i, bounds, maxDim)
          if (!placement) continue
          if (!best || placement.score > best.score) best = placement
        }
      }
    }
    if (best) {
      bounds = mergeBounds(bounds, placeWord(grid, words, candidate, best))
    }
  }
  if (words.length === 0) return null
  return { grid, words }
}

function finalizePuzzle(
  grid: Map<string, string>,
  draftWords: DraftWord[],
  rng: Rng,
): GeneratedPuzzle {
  const xs = [...grid.keys()].map((key) => Number(key.split(',')[0]))
  const ys = [...grid.keys()].map((key) => Number(key.split(',')[1]))
  const minX = Math.min(...xs)
  const maxX = Math.max(...xs)
  const minY = Math.min(...ys)
  const maxY = Math.max(...ys)
  const W = maxX - minX + 1
  const H = maxY - minY + 1
  const normalizedGrid = new Map<string, string>()
  for (const [key, char] of grid) {
    const [x, y] = key.split(',').map(Number)
    normalizedGrid.set(puzzleKey(x - minX, y - minY), char)
  }

  const normalized = draftWords
    .map((word) => ({
      ...word,
      sx: word.sx - minX,
      sy: word.sy - minY,
      cells: word.cells.map(([x, y]) => [x - minX, y - minY] as [number, number]),
      num: 0,
    }))
    .sort((a, b) => a.sy - b.sy || a.sx - b.sx || a.dir.localeCompare(b.dir))

  let nextNumber = 0
  let lastStartKey = ''
  for (const word of normalized) {
    const startKey = puzzleKey(word.sx, word.sy)
    if (startKey !== lastStartKey) {
      nextNumber++
      lastStartKey = startKey
    }
    word.num = nextNumber
  }

  const cellByKey: Record<string, PuzzleCell> = {}
  const words: PlacedWord[] = normalized.map((word, index) => {
    const cellKeys = word.cells.map(([x, y]) => {
      const key = puzzleKey(x, y)
      let cell = cellByKey[key]
      if (!cell) {
        cell = { key, x, y, ch: normalizedGrid.get(key) ?? '', given: false, label: 0, words: [] }
        cellByKey[key] = cell
      }
      cell.words.push(index)
      return key
    })
    const startCell = cellByKey[puzzleKey(word.sx, word.sy)]
    if (startCell) startCell.label = word.num
    return {
      id: word.id,
      line: word.line,
      title: word.title,
      grade: word.grade,
      marks: word.marks,
      dir: word.dir,
      sx: word.sx,
      sy: word.sy,
      num: word.num,
      cellKeys,
    }
  })

  // 最长的句子整句给出，其余每句再随机给一个字
  const anchor = words.reduce((best, word) =>
    Array.from(word.line).length > Array.from(best.line).length ? word : best,
  )
  for (const key of anchor.cellKeys) cellByKey[key].given = true
  for (const word of words) {
    if (word === anchor) continue
    if (word.cellKeys.some((key) => cellByKey[key].given)) continue
    const candidates = word.cellKeys.filter((key) => !cellByKey[key].given)
    if (candidates.length === 0) continue
    const pick = candidates[Math.floor(rng() * candidates.length)]
    cellByKey[pick].given = true
  }

  const cells = Object.values(cellByKey).sort((a, b) => a.y - b.y || a.x - b.x)
  return { W, H, cells, cellByKey, words }
}

/**
 * 从题库里生成一个互不相交错的诗句棋盘。
 * 找不到时返回 null（调用方可以提示用户重试）。
 */
export function createPuzzle(
  pool: readonly PuzzleLine[],
  target: number,
  options: { maxDim?: number; maxAttempts?: number; rng?: Rng } = {},
): GeneratedPuzzle | null {
  const usable = pool.filter(isUsablePuzzleLine)
  if (usable.length < 3) return null
  const maxDim = options.maxDim ?? 13
  const maxAttempts = options.maxAttempts ?? 24
  const rng = options.rng ?? Math.random
  let fallback: { grid: Map<string, string>; words: DraftWord[] } | null = null
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const sample = shuffleWithRng(usable, rng).slice(0, Math.min(usable.length, 260))
    const result = attemptPuzzle(sample, target, maxDim, rng)
    if (!result || result.words.length < 3) continue
    if (result.words.length >= target) {
      return finalizePuzzle(result.grid, result.words, rng)
    }
    if (!fallback) fallback = result
  }
  return fallback ? finalizePuzzle(fallback.grid, fallback.words, rng) : null
}
