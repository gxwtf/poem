import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  buildStrandBoard,
  buildStrandBoardWithSolutions,
  chooseSafeStrandPath,
  createStrandsMixedPuzzle,
  filterStrandsMixedLines,
  filterStrandsForScope,
  getStrandNeighbors,
  getStrandsForPoem,
  isStrandAdjacent,
  isStrandsMixedSource,
  pickStrandsMixedLines,
  pickStrandsPuzzles,
  resolveStrandAttempt,
  STRANDS_MIXED_SOURCES,
  type StrandsMixedData,
  type StrandPuzzle,
} from '../src/lib/strands'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const data = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/games/strands.json'), 'utf8'),
) as StrandPuzzle[]
const mixedData = JSON.parse(
  fs.readFileSync(path.join(ROOT, 'src/data/games/strands-mixed.json'), 'utf8'),
) as StrandsMixedData

function rng(seed: number) {
  let value = seed >>> 0
  return () => {
    value += 0x6d2b79f5
    let t = value
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function assertHan(text: string) {
  for (const char of Array.from(text)) assert.match(char, /^\p{Script=Han}$/u)
}

function validateSolutions(
  lines: string[],
  board: ReturnType<typeof buildStrandBoardWithSolutions>,
) {
  assert.equal(board.chars.length, Array.from(lines.join('')).length)
  assert.equal(board.solutions.length, lines.length)
  const occupied = new Set<number>()
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const solution = board.solutions[lineIndex]
    assert.equal(solution.length, Array.from(lines[lineIndex]).length)
    assert.equal(solution.map((index) => board.chars[index]).join(''), lines[lineIndex])
    for (let step = 0; step < solution.length; step++) {
      const cell = solution[step]
      assert.ok(cell >= 0 && cell < board.chars.length)
      assert.ok(!occupied.has(cell), 'solution paths should be vertex-disjoint')
      occupied.add(cell)
      if (step > 0) {
        assert.ok(
          isStrandAdjacent(solution[step - 1], cell, board.columns, board.chars.length),
          `${lines[lineIndex]} 的第 ${step} 步不相邻`,
        )
      }
    }
  }
  assert.equal(occupied.size, board.chars.length)
  assert.deepEqual([...board.chars].sort(), [...lines.join('')].sort())
}

// 1. 题库的形状、覆盖和稳定 ID
const sourcePoems = new Set<string>()
for (const version of ['junior', 'senior']) {
  const dir = path.join(ROOT, 'src/data/poem', version)
  for (const title of fs.readdirSync(dir)) {
    if (fs.existsSync(path.join(dir, title, 'full.json'))) {
      sourcePoems.add(`${version}|${title}`)
    }
  }
}
assert.ok(data.length >= 300, '题库数量过少')
assert.equal(new Set(data.map((item) => item.id)).size, data.length, '题库 ID 必须唯一')
assert.equal(new Set(data.map((item) => `${item.version}|${item.title}`)).size, sourcePoems.size)
for (const item of data) {
  assert.ok(item.version === 'junior' || item.version === 'senior')
  assert.ok(item.kind === 'full' || item.kind === 'excerpt')
  assert.ok(item.lines.length >= 2 && item.lines.length <= 20)
  const chars = Array.from(item.lines.join(''))
  assert.ok(chars.length >= 20 && chars.length <= 80)
  for (const line of item.lines) {
    const length = Array.from(line).length
    assert.ok(length >= 2 && length <= 10)
    assertHan(line)
  }
  assert.ok(item.grade === '' || /^(七上|七下|八上|八下|九上|九下|必修上|必修下|选必上|选必中|选必下)$/.test(item.grade))
}
assert.ok(data.some((item) => item.kind === 'full'))
assert.ok(data.some((item) => item.kind === 'excerpt'))
assert.ok(data.some((item) => item.version === 'junior'))
assert.ok(data.some((item) => item.version === 'senior'))
assert.ok(data.some((item) => item.grade === ''), '补充篇目也应该有单篇题')
console.log(`PASS 题库形状：${data.length} 局 / ${sourcePoems.size} 篇 / ${data.filter((item) => item.kind === 'full').length} 全篇`)

// 2. 共享册次过滤与随机抽题：先保篇名不重复，再允许同篇补足
const juniorPool = filterStrandsForScope(data, 'junior', ['七上', '七下'])
assert.ok(juniorPool.length > 0)
assert.ok(juniorPool.every((item) => item.version === 'junior' && ['七上', '七下'].includes(item.grade)))
assert.ok(filterStrandsForScope(data, 'senior', ['七上']).length === 0)
const crossVersionPool = filterStrandsForScope(data, ['junior', 'senior'], ['七上', '必修上'])
assert.ok(crossVersionPool.length > 0)
assert.ok(crossVersionPool.every((item) => ['七上', '必修上'].includes(item.grade)))
assert.deepEqual([...new Set(crossVersionPool.map((item) => item.version))].sort(), ['junior', 'senior'])
const picked = pickStrandsPuzzles(juniorPool, 10, [], rng(7))
assert.equal(picked.length, 10)
assert.equal(new Set(picked.map((item) => item.title)).size, 10, '抽题应先避免同篇重复')
const perPoem = getStrandsForPoem(data, 'junior', '《论语》十二章')
assert.ok(perPoem.length >= 1)
assert.ok(perPoem.every((item) => item.version === 'junior'))

// 2b. 混合模式句库：三类范围、册次过滤、跨诗抽句与拼成的混合题
for (const source of STRANDS_MIXED_SOURCES) {
  assert.ok(mixedData[source].length > 0, `${source} 混合句库为空`)
  for (const line of mixedData[source]) {
    assertHan(line.text)
    const length = Array.from(line.text).length
    assert.ok(length >= 2 && length <= 10)
    assert.ok(Boolean(line.grade))
    assert.ok(line.version === 'junior' || line.version === 'senior')
  }
  const g7 = filterStrandsMixedLines(mixedData[source], source, 'junior', ['七上'])
  assert.ok(g7.length > 0)
  assert.ok(g7.every((line) => line.grade === '七上' && line.version === 'junior'))
  const crossVersionLines = filterStrandsMixedLines(
    mixedData[source],
    source,
    ['junior', 'senior'],
    ['七上', '必修上'],
  )
  assert.ok(crossVersionLines.length > 0)
  assert.ok(crossVersionLines.every((line) => ['七上', '必修上'].includes(line.grade)))
  assert.deepEqual(
    [...new Set(crossVersionLines.map((line) => line.version))].sort(),
    ['junior', 'senior'],
  )
  const pickedLines = pickStrandsMixedLines(g7, 8, rng(900 + STRANDS_MIXED_SOURCES.indexOf(source)))
  assert.equal(pickedLines.length, 8, `${source} 七上 应能混出 8 句`)
  assert.ok(new Set(pickedLines.map((line) => line.title)).size >= 2)
  assert.ok(pickedLines.reduce((total, line) => total + Array.from(line.text).length, 0) <= 80)

  const mixedPuzzle = createStrandsMixedPuzzle(source, pickedLines)
  assert.equal(mixedPuzzle.kind, 'mixed')
  assert.equal(mixedPuzzle.mixedSource, source)
  assert.equal(mixedPuzzle.lines.length, 8)
  assert.equal(mixedPuzzle.lineSources?.length, 8)
  assert.ok(mixedPuzzle.title.includes(source === 'all' ? '全部范围' : source === 'dictation' ? '默写真题' : '九宫格'))
}
assert.equal(isStrandsMixedSource('all'), true)
assert.equal(isStrandsMixedSource('nope'), false)
console.log('PASS 混合句库：全部范围 / 默写真题 / 九宫格三来源、册次过滤、跨诗取 8 句')

// 3. 每一局都真的铺得出来；全部句子的解路径相邻、按字入格、互不重叠
let checkedColumns = new Set<number>()
for (let index = 0; index < data.length; index++) {
  const item = data[index]
  const board = buildStrandBoardWithSolutions(item.lines, rng(1000 + index))
  checkedColumns.add(board.columns)
  validateSolutions(item.lines, board)
  assert.equal(board.rows, Math.ceil(board.chars.length / board.columns))
  const publicBoard = buildStrandBoard(item.lines, rng(2000 + index))
  assert.deepEqual(Object.keys(publicBoard).sort(), ['chars', 'columns', 'rows'])
}
assert.ok(checkedColumns.size >= 4)
console.log('PASS 全部棋盘：每条解法相邻、不重复且覆盖全部字块')

// 4. 不同随机种子应得到不同排布（不是固定蛇形或固定洗牌）
const sample = data.find((item) => item.kind === 'full' && item.grade === '八上') ?? data[0]
const layoutA = buildStrandBoard(sample.lines, rng(1)).chars.join('')
const layoutB = buildStrandBoard(sample.lines, rng(2)).chars.join('')
assert.notEqual(layoutA, layoutB)

// 5. 相邻判定与一次连线的判定（含错误、过短、同字重复、已得句）
assert.equal(isStrandAdjacent(0, 1, 6, 28), true)
assert.equal(isStrandAdjacent(0, 7, 6, 28), true)
assert.equal(isStrandAdjacent(5, 11, 6, 28), true)
assert.equal(isStrandAdjacent(5, 6, 6, 28), false)
assert.equal(isStrandAdjacent(0, 12, 6, 28), false)
assert.equal(isStrandAdjacent(3, 4, 6, 28), true)
assert.equal(isStrandAdjacent(3, 3, 6, 28), false)
assert.equal(isStrandAdjacent(-1, 0, 6, 28), false)
assert.equal(getStrandNeighbors(0, 6, 28).includes(7), true)
assert.equal(getStrandNeighbors(0, 6, 28).includes(12), false)

const simpleLines = ['甲乙丙', '丁戊己']
const simple = buildStrandBoardWithSolutions(simpleLines, rng(42))
const [firstPath, secondPath] = simple.solutions
assert.notEqual(firstPath[0], firstPath[1])
assert.deepEqual(
  resolveStrandAttempt(simple, simpleLines, [], firstPath),
  { type: 'matched', lineIndex: 0 },
)
assert.deepEqual(
  resolveStrandAttempt(simple, simpleLines, [0], firstPath),
  { type: 'already-found' },
)
assert.deepEqual(resolveStrandAttempt(simple, simpleLines, [], [firstPath[0]]), {
  type: 'too-short',
})
assert.deepEqual(
  resolveStrandAttempt(simple, simpleLines, [], [firstPath[0], firstPath[0]]),
  { type: 'invalid' },
)
const nonAdjacent = (() => {
  for (let a = 0; a < simple.chars.length; a++) {
    for (let b = 0; b < simple.chars.length; b++) {
      if (a !== b && !isStrandAdjacent(a, b, simple.columns, simple.chars.length)) return [a, b]
    }
  }
  throw new Error('找不到不相邻的两个格子')
})()
assert.deepEqual(
  resolveStrandAttempt(simple, simpleLines, [], nonAdjacent),
  { type: 'invalid' },
)
assert.deepEqual(resolveStrandAttempt(simple, simpleLines, [], secondPath), {
  type: 'matched',
  lineIndex: 1,
})
assert.deepEqual(
  resolveStrandAttempt(simple, simpleLines, [], firstPath, firstPath),
  { type: 'cell-used' },
)
assert.deepEqual(
  chooseSafeStrandPath({
    path: secondPath,
    lineIndex: 0,
    lines: simpleLines,
    foundLineIndexes: [],
    usedCells: [],
    solutions: simple.solutions,
  }),
  { path: firstPath, rerouted: true },
)
assert.deepEqual(
  chooseSafeStrandPath({
    path: firstPath,
    lineIndex: 0,
    lines: simpleLines,
    foundLineIndexes: [],
    usedCells: [],
    solutions: simple.solutions,
  }),
  { path: firstPath, rerouted: false },
)

// 6. 各种总字数都能生成合法棋盘（补上了第 3 项未覆盖的尺寸）
for (let total = 20; total <= 80; total++) {
  const lineCount = Math.min(20, Math.max(2, Math.ceil(total / 10)))
  const baseSize = Math.floor(total / lineCount)
  const remainder = total % lineCount
  let offset = 0
  const generated = Array.from({ length: lineCount }, (_, lineIndex) => {
    const size = baseSize + (lineIndex < remainder ? 1 : 0)
    const line = Array.from({ length: size }, (_, position) =>
      String.fromCodePoint(0x4e00 + ((offset + position) % 20000)),
    ).join('')
    offset += size
    return line
  })
  const board = buildStrandBoardWithSolutions(generated, rng(7000 + total))
  validateSolutions(generated, board)
}

console.log('PASS 相邻判定 / 连线判定 / 20–80 字尺寸')
console.log('ALL STRANDS CHECKS PASSED')
