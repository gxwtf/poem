// 生成小游戏词卡数据：src/data/games/cards.json
// 主要来源：本站每篇诗文的 full.json（逐句注释锚点，含拼音）
// 补充来源：scripts/game-data/example-cards.json（已获授权的示例数据）
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const pinyinPkg = require('pinyin')
const toPinyin = pinyinPkg.default || pinyinPkg.pinyin

// 把拼音变调符号/大小写归一化，只用于校验
const normalizePinyin = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/ü/g, 'v')
    .replace(/u:/g, 'v')
const readingCache = new Map()
function readingsOf(char) {
  if (!readingCache.has(char)) {
    const result = toPinyin(char, { heteronym: true, style: 'normal' })
    readingCache.set(char, new Set((result[0] || []).map(normalizePinyin)))
  }
  return readingCache.get(char)
}
function pinyinIsValid(char, py) {
  return Boolean(py) && readingsOf(char).has(normalizePinyin(py))
}
// 诗句里的拼音是否与逐字读音基本吻合（源数据存在少量整段错位）
function sentencePinyinQuality(sentence) {
  let total = 0
  let ok = 0
  for (const c of sentence.chars || []) {
    if (HAN_RE.test(c.char) && c.pinyin) {
      total++
      if (pinyinIsValid(c.char, c.pinyin)) ok++
    }
  }
  return total === 0 ? 0 : ok / total
}
function pinyinForRange(chars, start, end, sentence) {
  if (!sentence || sentencePinyinQuality(sentence) < 0.8) return ''
  const py = chars.slice(start, end + 1).map((c) => c.pinyin || '')
  if (!py.length) return ''
  for (let i = 0; i < py.length; i++) {
    const c = chars[start + i]
    if (!c || !HAN_RE.test(c.char)) continue
    if (py[i] && !pinyinIsValid(c.char, py[i])) return ''
  }
  return py.join(' ').trim()
}

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const POEM_ROOT = path.join(ROOT, 'src/data/poem')
const EXAMPLE_FILE = path.join(ROOT, 'scripts/game-data/example-cards.json')
const OUT_FILE = path.join(ROOT, 'src/data/games/cards.json')

const VERSIONS = ['junior', 'senior']
const GRADE_ORDER = ['七上', '七下', '八上', '八下', '九上', '九下', '必修上', '必修下', '选必上', '选必中', '选必下']
const JUNIOR_GRADES = new Set(['七上', '七下', '八上', '八下', '九上', '九下'])
const GRADE_ALIAS = { 必上: '必修上', 必下: '必修下' }
const TITLE_ALIAS = {
  论语: '论语十二章',
  望洞庭湖赠张丞相: '望洞庭湖上张丞相',
  归园田居其一: '归园田居',
}
const HAN_RE = /^[\p{Script=Han}]+$/u
const stripHan = (s) => s.replace(/[^\p{Script=Han}]/gu, '')
const charLen = (s) => [...s].length

// 标题归一：去掉括注和标点，只保留汉字
function normTitle(title) {
  return stripHan(
    String(title || '')
      .replace(/（[^）]*）/g, '')
      .replace(/\([^)]*\)/g, '')
      .replace(/其[一二三四五六七八九十]+$/u, ''),
  )
}
function normGrade(g) {
  const grade = String(g || '').trim()
  return GRADE_ALIAS[grade] || grade
}
function formatTitle(title) {
  const t = String(title || '').trim()
  if (!t) return ''
  return /^[《〈]/.test(t) ? t : `《${t}》`
}
function hashId(prefix, value) {
  const digest = crypto.createHash('sha1').update(value).digest('hex').slice(0, 12)
  return `${prefix}-${digest}`
}
const dedupeKey = (word, clue, meaning) => `${word}|${stripHan(clue)}|${stripHan(meaning)}`

// ---------- 读取本站诗文 ----------
const poems = []
for (const version of VERSIONS) {
  const dir = path.join(POEM_ROOT, version)
  for (const title of fs.readdirSync(dir)) {
    const poemDir = path.join(dir, title)
    if (!fs.statSync(poemDir).isDirectory()) continue
    const indexPath = path.join(poemDir, 'index.json')
    const fullPath = path.join(poemDir, 'full.json')
    if (!fs.existsSync(indexPath) || !fs.existsSync(fullPath)) continue
    const index = JSON.parse(fs.readFileSync(indexPath, 'utf8'))
    const full = JSON.parse(fs.readFileSync(fullPath, 'utf8'))
    const tags = index.tags || []
    const grade = normGrade(tags.find((t) => GRADE_ORDER.includes(normGrade(t))))
    const sentences = []
    for (const para of full.paragraphs || []) {
      for (const sen of para.sentences || []) {
        const chars = sen.content || []
        sentences.push({
          text: chars.map((c) => c.char).join(''),
          chars,
          notes: sen.notes || [],
        })
      }
    }
    poems.push({
      version,
      title,
      author: index.author || full.author || '',
      grade,
      sentences,
      index,
    })
  }
}
const poemByKey = new Map()
for (const poem of poems) {
  if (!poem.grade) continue
  const key = `${poem.version}|${poem.grade}|${normTitle(poem.title)}`
  if (!poemByKey.has(key)) poemByKey.set(key, poem)
}
function findPoem(version, grade, title) {
  const t = normTitle(title)
  const aliased = TITLE_ALIAS[t] || t
  return poemByKey.get(`${version}|${grade}|${t}`) || poemByKey.get(`${version}|${grade}|${aliased}`)
}

// 从某句的逐字拼音里取某个词的拼音（仅当该句拼音通过校验时）
function pinyinFor(poem, word, clue) {
  if (!poem) return ''
  const w = stripHan(word)
  const c = stripHan(clue)
  if (!w) return ''
  const candidates = []
  if (c) {
    for (const sen of poem.sentences) {
      if (stripHan(sen.text).includes(c)) candidates.push({ sen, offset: stripHan(sen.text).indexOf(c) })
    }
  }
  for (const sen of poem.sentences) candidates.push({ sen, offset: 0 })
  for (const item of candidates) {
    const chars = item.sen.chars
    const plain = []
    const charIndexes = []
    chars.forEach((ch, idx) => {
      if (HAN_RE.test(ch.char)) {
        plain.push(ch.char)
        charIndexes.push(idx)
      }
    })
    const joined = plain.join('')
    const pos = c ? joined.indexOf(c) : -1
    const startAt = pos >= 0 ? joined.indexOf(w, pos) : joined.indexOf(w)
    if (startAt < 0) continue
    const length = [...w].length
    const startIndex = charIndexes[startAt]
    const endIndex = charIndexes[startAt + length - 1]
    return pinyinForRange(chars, startIndex, endIndex, item.sen)
  }
  return ''
}

// 找包含第 start..end 个字符的短句（按标点切分）
function clauseFor(sentence, start, end) {
  const chars = sentence.chars
  const text = sentence.text
  // 计算字符在原文中的位置
  const punctSet = new Set("，。！？；：、,.!?;:…—“”‘’《》〈〉（）()【】 \t\n".split(''))
  let left = start
  while (left > 0 && !punctSet.has(chars[left - 1].char)) left--
  let right = end
  while (right < chars.length - 1 && !punctSet.has(chars[right + 1].char)) right++
  let clause = chars.slice(left, right + 1).map((c) => c.char).join('')
  clause = stripHan(clause)
  if (!clause) clause = stripHan(text)
  return clause
}

// ---------- 从本站 full.json 注释生成词卡 ----------
const ourCards = []
for (const poem of poems) {
  if (!poem.grade) continue
  const version = JUNIOR_GRADES.has(poem.grade) ? 'junior' : 'senior'
  for (const sen of poem.sentences) {
    for (const note of sen.notes) {
      const chars = sen.chars
      if (!note || typeof note.start !== 'number' || typeof note.end !== 'number') continue
      let word = chars.slice(note.start, note.end + 1).map((c) => c.char).join('')
      word = word.trim()
      const meaning = String(note.content || '').trim()
      if (!word || !meaning) continue
      if (!HAN_RE.test(word)) continue
      if (charLen(word) > 4) continue
      if (charLen(meaning) < 2 || charLen(meaning) > 45) continue
      // 筛掉人物生卒年、地名沿革等常识性注释
      if (/（前?\d{2,4}[—－-]/.test(meaning)) continue
      if (/^[（(]?前?\d{3,4}/.test(meaning)) continue
      if (/（\d{3,4}[—－-]/.test(meaning)) continue
      if (/(古地名|古城名|故址|在今[^，。]{0,8}(省|市|县)|春秋末期|战国时期).*/.test(meaning) && charLen(meaning) > 25) continue
      if (/^即[^，。]{1,8}[，,].*(字|国人|人，|时期)/.test(meaning)) continue
      if (/^姓[^，。]+[，,].*(国人|人，|时期)/.test(meaning) && charLen(meaning) > 20) continue
      if (/^[（(]约?\d{3,4}/.test(meaning)) continue
      if (/^本名/.test(meaning)) continue
      if (/^汉武帝|^晋国大夫|^苏轼的弟弟|^名[^，。]{1,4}[，,].*字/.test(meaning)) continue
      if (/在位|国君/.test(meaning) && charLen(meaning) < 40) continue
      if (/^公元前\d+/.test(meaning)) continue
      const clue = clauseFor(sen, note.start, note.end)
      if (charLen(clue) < 2) continue
      const py = pinyinForRange(chars, note.start, note.end, sen)
      ourCards.push({
        id: hashId('note', `${poem.version}|${poem.grade}|${poem.title}|${word}|${clue}|${meaning}`),
        word,
        pinyin: py,
        clue,
        meaning,
        grade: poem.grade,
        title: poem.title,
        version,
      })
    }
  }
}

// ---------- 读取示例数据 ----------
const exampleRaw = JSON.parse(fs.readFileSync(EXAMPLE_FILE, 'utf8'))
const exampleCards = []
const exampleWordKeys = new Set()
let unmatchedExample = 0
const unmatchedTitles = new Map()
for (const raw of exampleRaw) {
  const source = String(raw.source || '')
  const m = source.match(/^([^《]+)《(.+)》$/)
  if (!m) continue
  const grade = normGrade(m[1].trim())
  const title = m[2].trim()
  const version = JUNIOR_GRADES.has(grade) ? 'junior' : 'senior'
  const poem = findPoem(version, grade, title)
  let displayTitle = title
  if (poem) displayTitle = poem.title
  else {
    unmatchedExample++
    unmatchedTitles.set(title, (unmatchedTitles.get(title) || 0) + 1)
  }
  const word = String(raw.word || '').trim()
  const clue = stripHan(String(raw.clue || ''))
  const meaning = String(raw.meaning || '').trim()
  if (!word || charLen(clue) < 2 || !meaning) continue
  const type = String(raw.type || '').trim()
  const card = {
    id: hashId('example', `${version}|${grade}|${title}|${word}|${clue}|${meaning}`),
    word,
    pinyin: poem ? pinyinFor(poem, word, clue) : '',
    clue,
    meaning,
    type: ['实', '虚', '通', '古', '活', '多'].includes(type) ? type : undefined,
    grade,
    title: displayTitle,
    version,
  }
  if (raw.group) card.group = String(raw.group)
  if (!card.type) delete card.type
  exampleCards.push(card)
  exampleWordKeys.add(`${version}|${grade}|${normTitle(title)}|${word}`)
}

// 示例里同篇同词已有，就不重复添加本站注释卡
const filteredOurCards = ourCards.filter(
  (c) => !exampleWordKeys.has(`${c.version}|${c.grade}|${normTitle(c.title)}|${c.word}`),
)

// ---------- 合并、去重、排序 ----------
const seen = new Set()
const cards = []
for (const card of [...exampleCards, ...filteredOurCards]) {
  const key = `${card.version}|${card.grade}|${normTitle(card.title)}|${dedupeKey(card.word, card.clue, card.meaning)}`
  if (seen.has(key)) continue
  seen.add(key)
  // 保持字段顺序稳定，去掉空值
  const clean = {
    id: card.id,
    word: card.word,
    pinyin: card.pinyin || '',
    clue: card.clue,
    meaning: card.meaning,
    type: card.type || '',
    group: card.group || '',
    grade: card.grade,
    title: card.title,
    version: card.version,
  }
  cards.push(clean)
}
cards.sort((a, b) => {
  const va = a.version === 'junior' ? 0 : 1
  const vb = b.version === 'junior' ? 0 : 1
  if (va !== vb) return va - vb
  const ga = GRADE_ORDER.indexOf(a.grade)
  const gb = GRADE_ORDER.indexOf(b.grade)
  if (ga !== gb) return ga - gb
  if (a.title !== b.title) return a.title.localeCompare(b.title, 'zh-Hans-CN')
  if (a.word !== b.word) return a.word.localeCompare(b.word, 'zh-Hans-CN')
  return a.id.localeCompare(b.id)
})

fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true })
fs.writeFileSync(OUT_FILE, JSON.stringify(cards) + '\n')

const stat = (list) => ({
  total: list.length,
  junior: list.filter((c) => c.version === 'junior').length,
  senior: list.filter((c) => c.version === 'senior').length,
  withPinyin: list.filter((c) => c.pinyin).length,
  fromExample: list.filter((c) => c.id.startsWith('example-')).length,
  fromNotes: list.filter((c) => c.id.startsWith('note-')).length,
})
console.log('cards written:', OUT_FILE)
console.log(stat(cards))
console.log('example unmatched titles:', [...unmatchedTitles.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20))
console.log('example unmatched cards:', unmatchedExample)
const byGrade = {}
for (const c of cards) byGrade[c.grade] = (byGrade[c.grade] || 0) + 1
console.log('by grade:', byGrade)
console.log('sample note cards:')
for (const c of cards.filter((c) => c.id.startsWith('note-')).slice(0, 18)) {
  console.log(' ', c.grade, c.title, c.word, c.pinyin, '|', c.clue, '|', c.meaning)
}

// ---------- 一词多义：从授权示例的一词多义库生成选择题 ----------
const POLY_INPUT = path.join(ROOT, 'scripts/game-data/example-poly.json')
const POLY_OVERRIDES = path.join(ROOT, 'scripts/game-data/example-poly-overrides.json')
const POLY_OUTPUT = path.join(ROOT, 'src/data/games/poly.json')
const polyRaw = JSON.parse(fs.readFileSync(POLY_INPUT, 'utf8'))
const polyOverrides = fs.existsSync(POLY_OVERRIDES)
  ? JSON.parse(fs.readFileSync(POLY_OVERRIDES, 'utf8')).overrides || {}
  : {}
const normalizeSource = (source) =>
  String(source || '')
    .trim()
    .replace(/^必上/, '必修上')
    .replace(/^必下/, '必修下')
// 成语释义里的括注比 m 字段更可靠：如“知难而进（知：知道）”
function explicitIdiomMeaning(ch, definition) {
  const re = /（([^（）]*?)[：:]([^（）]*?)）/g
  let match
  while ((match = re.exec(String(definition || '')))) {
    if (match[1].includes(ch)) return match[2].trim()
  }
  return ''
}
const polyQuestions = []
const polySeen = new Set()
for (const entry of polyRaw) {
  const ch = String(entry.ch || '').trim()
  if (!ch) continue
  const senses = entry.senses || []
  const senseIndexByMeaning = new Map(
    senses.map((sense, index) => [String(sense.meaning || '').trim(), index]),
  )
  // 先把成语按“目标字的真实义项”归组，套用人工审核过的 overrides
  const idiomMap = new Map()
  senses.forEach((sense, originalIndex) => {
    for (const idiom of sense.idioms || []) {
      const w = String(idiom.w || '').trim()
      if (!w || !w.includes(ch)) continue
      const override = polyOverrides[`${ch}|${w}`]
      let senseIndex = originalIndex
      if (override?.orphan) {
        senseIndex = -1
      } else if (override?.moveTo) {
        const target = senseIndexByMeaning.get(String(override.moveTo).trim())
        if (target === undefined) {
          console.warn(`poly override moveTo 未匹配到义项：${ch}|${w} -> ${override.moveTo}`)
          senseIndex = -1
        } else {
          senseIndex = target
        }
      }
      const targetSense = senseIndex >= 0 ? senses[senseIndex] : null
      const meaning = targetSense
        ? String(targetSense.meaning || '').trim()
        : explicitIdiomMeaning(ch, idiom.d) || String(idiom.m || '').trim()
      const item = {
        w,
        d: String(idiom.d || '').trim(),
        m: meaning,
        si: senseIndex,
      }
      const existing = idiomMap.get(w)
      if (existing) {
        if (existing.si !== item.si && existing.si < 0 && item.si >= 0) idiomMap.set(w, item)
        continue
      }
      idiomMap.set(w, item)
    }
  })
  const pool = [...idiomMap.values()]
  senses.forEach((sense, si) => {
    for (const context of sense.contexts || []) {
      const clue = String(context.clue || '').trim()
      const grade = normGrade(context.grade)
      if (!clue || !GRADE_ORDER.includes(grade)) continue
      const version = JUNIOR_GRADES.has(grade) ? 'junior' : 'senior'
      const overlaps = (w) => w === clue || clue.includes(w) || w.includes(clue)
      const correctIdioms = pool.filter(
        (idiom) => idiom.si === si && idiom.w.includes(ch) && !overlaps(idiom.w),
      )
      for (const correct of correctIdioms) {
        const wrongs = pool.filter(
          (item) =>
            item.si !== si &&
            item.w !== correct.w &&
            !overlaps(item.w) &&
            stripHan(item.m) !== stripHan(correct.m),
        )
        const distractors = []
        const seenDistractor = new Set()
        for (const item of wrongs) {
          if (seenDistractor.has(item.w)) continue
          seenDistractor.add(item.w)
          distractors.push({ w: item.w, d: item.d, m: item.m })
        }
        const optionCount = distractors.length >= 3 ? 4 : distractors.length >= 2 ? 3 : 0
        if (!optionCount) continue
        const options = [
          { w: correct.w, d: correct.d, m: correct.m },
          ...distractors.slice(0, optionCount - 1),
        ]
        const key = `${ch}|${clue}|${correct.w}`
        if (polySeen.has(key)) continue
        polySeen.add(key)
        polyQuestions.push({
          id: hashId('poly', key),
          ch,
          clue,
          source: normalizeSource(context.source),
          grade,
          version,
          note: String(context.note || sense.meaning || '').trim(),
          senseMeaning: String(sense.meaning || '').trim(),
          answer: { w: correct.w, d: correct.d, m: correct.m },
          options,
        })
      }
    }
  })
}
polyQuestions.sort((a, b) => {
  const va = a.version === 'junior' ? 0 : 1
  const vb = b.version === 'junior' ? 0 : 1
  if (va !== vb) return va - vb
  const ga = GRADE_ORDER.indexOf(a.grade)
  const gb = GRADE_ORDER.indexOf(b.grade)
  if (ga !== gb) return ga - gb
  return a.id.localeCompare(b.id)
})
fs.writeFileSync(POLY_OUTPUT, JSON.stringify(polyQuestions) + '\n')
const polyByVersion = { junior: 0, senior: 0 }
const polyByGrade = {}
const polyByOptions = {}
for (const q of polyQuestions) {
  polyByVersion[q.version]++
  polyByGrade[q.grade] = (polyByGrade[q.grade] || 0) + 1
  polyByOptions[q.options.length] = (polyByOptions[q.options.length] || 0) + 1
}
console.log('poly written:', POLY_OUTPUT, {
  total: polyQuestions.length,
  overrides: Object.keys(polyOverrides).length,
  byVersion: polyByVersion,
  byGrade: polyByGrade,
  byOptions: polyByOptions,
})

// ---------- 诗文填字：从本站诗文原文抽取 4–9 字的句子/分句 ----------
const EXAMPLE_PUZZLES_FILE = path.join(ROOT, 'scripts/game-data/example-puzzles.json')
const PUZZLE_OUTPUT = path.join(ROOT, 'src/data/games/puzzles.json')
const COMMON_HAN_RE = /^[\u4e00-\u9fff]+$/u
const PUZZLE_SPLIT_RE = /[，。！？；：、,.!?;:…—“”‘’《》〈〉（）()【】「」『』\s·・]+/
const examplePuzzles = fs.existsSync(EXAMPLE_PUZZLES_FILE)
  ? JSON.parse(fs.readFileSync(EXAMPLE_PUZZLES_FILE, 'utf8'))
  : []
function parsePuzzleMarks(rawMarks) {
  return String(rawMarks || '')
    .split(';')
    .map((part) => part.split('|').map((x) => x.trim()))
    .filter((parts) => parts.length >= 3 && parts[0] && parts[1])
    .map(([w, r, ...rest]) => ({ w, r, n: rest.join('|') }))
}
const puzzleByLine = new Map()
for (const poem of poems) {
  if (!poem.grade) continue
  const version = JUNIOR_GRADES.has(poem.grade) ? 'junior' : 'senior'
  for (const sentence of poem.sentences) {
    for (const raw of sentence.text.split(PUZZLE_SPLIT_RE)) {
      const line = raw.trim()
      if (!COMMON_HAN_RE.test(line)) continue
      const len = charLen(line)
      if (len < 4 || len > 9 || puzzleByLine.has(line)) continue
      puzzleByLine.set(line, {
        id: hashId('puzzle', line),
        line,
        title: poem.title,
        grade: poem.grade,
        version,
        marks: [],
      })
    }
  }
}
for (const item of examplePuzzles) {
  const line = String(item.line || '').trim()
  if (!COMMON_HAN_RE.test(line)) continue
  const len = charLen(line)
  if (len < 4 || len > 9) continue
  const marks = parsePuzzleMarks(item.marks)
  const existing = puzzleByLine.get(line)
  if (existing) {
    if (marks.length) existing.marks = marks
    continue
  }
  const grade = normGrade(item.grade)
  if (!GRADE_ORDER.includes(grade)) continue
  const version = JUNIOR_GRADES.has(grade) ? 'junior' : 'senior'
  puzzleByLine.set(line, {
    id: hashId('puzzle', line),
    line,
    title: String(item.title || '').trim(),
    grade,
    version,
    marks,
  })
}
const puzzles = [...puzzleByLine.values()].sort((a, b) => {
  const va = a.version === 'junior' ? 0 : 1
  const vb = b.version === 'junior' ? 0 : 1
  if (va !== vb) return va - vb
  const ga = GRADE_ORDER.indexOf(a.grade)
  const gb = GRADE_ORDER.indexOf(b.grade)
  if (ga !== gb) return ga - gb
  if (a.title !== b.title) return a.title.localeCompare(b.title, 'zh-Hans-CN')
  return a.line.localeCompare(b.line, 'zh-Hans-CN')
})
fs.mkdirSync(path.dirname(PUZZLE_OUTPUT), { recursive: true })
fs.writeFileSync(PUZZLE_OUTPUT, JSON.stringify(puzzles) + '\n')
const puzzleByVersion = { junior: 0, senior: 0 }
const puzzleByGrade = {}
const puzzleByLength = {}
let puzzleWithMarks = 0
for (const p of puzzles) {
  puzzleByVersion[p.version]++
  puzzleByGrade[p.grade] = (puzzleByGrade[p.grade] || 0) + 1
  const len = charLen(p.line)
  puzzleByLength[len] = (puzzleByLength[len] || 0) + 1
  if (p.marks?.length) puzzleWithMarks++
}
console.log('puzzles written:', PUZZLE_OUTPUT, {
  total: puzzles.length,
  byVersion: puzzleByVersion,
  byGrade: puzzleByGrade,
  byLength: puzzleByLength,
  withMarks: puzzleWithMarks,
})

// ---------- 诗词九宫格：给单独数据补册次，并换成站内最新标题/作者 ----------
// 原始九宫格数据只有 line/name/author，且标题来自旧版教材；这里用本站诗文数据
// 匹配最新标题、作者和册次。匹配不到的（多为课标推荐但未进教材的篇目）保留原样、
// 册次为空，只作为干扰项，不作为答案。
const GRID_RAW_FILES = {
  junior: path.join(ROOT, 'src/data/gridgame/junior.js'),
  senior: path.join(ROOT, 'src/data/gridgame/senior.js'),
}
const GRID_OUTPUT = path.join(ROOT, 'src/data/games/gridgame.json')

function gridTitleMain(title) {
  return stripHan(
    String(title || '')
      .replace(/^[《〈]|[》〉]$/g, '')
      .replace(/[（(][^）)]*[）)]/g, '')
      .replace(/[·・—\-].*$/u, '')
      .replace(/并序$/u, '')
      .replace(/节选$/u, ''),
  )
}
function gridTitleFull(title) {
  return stripHan(String(title || '').replace(/^[《〈]|[》〉]$/g, ''))
}
function gridAuthor(author) {
  return stripHan(String(author || '').replace(/[《》〈〉]/g, ''))
}

const gridPoems = poems.map((poem) => ({
  ...poem,
  mainTitle: gridTitleMain(poem.title),
  fullTitle: gridTitleFull(poem.title),
  authorKey: gridAuthor(poem.author),
  hanText: stripHan(poem.sentences.map((sentence) => sentence.text).join('')),
}))

function pickGridPoem(raw) {
  const line = stripHan(raw.line)
  const titleMain = gridTitleMain(raw.name)
  const titleFull = gridTitleFull(raw.name)
  const author = gridAuthor(raw.author)
  const lineMatches = gridPoems.filter((poem) => poem.hanText.includes(line))
  const titleMatches = gridPoems.filter(
    (poem) => poem.mainTitle === titleMain || poem.fullTitle === titleFull,
  )
  // 标题相同但作者不同的（如两首《菩萨蛮》）不能硬配；无行匹配时要求作者可对应
  const titleMatchesByAuthor = titleMatches.filter((poem) => {
    if (!author) return true
    if (!poem.authorKey) return false
    return poem.authorKey.includes(author) || author.includes(poem.authorKey)
  })
  const candidates = lineMatches.length > 0 ? lineMatches : titleMatchesByAuthor
  if (candidates.length === 0) return null

  // 优先有册次的诗文，再按行、标题、作者、同学段打分
  const graded = candidates.filter((poem) => poem.grade)
  const pool = graded.length > 0 ? graded : candidates
  const scored = pool.map((poem) => {
    let score = 0
    if (poem.hanText.includes(line)) score += 8
    if (poem.fullTitle === titleFull || poem.mainTitle === titleMain) score += 4
    if (author && (poem.authorKey.includes(author) || author.includes(poem.authorKey))) score += 2
    if (poem.version === raw.rawVersion) score += 1
    return { poem, score }
  })
  scored.sort((a, b) => b.score - a.score)
  return scored[0].poem
}

const gridGameData = []
for (const [rawVersion, file] of Object.entries(GRID_RAW_FILES)) {
  const raw = require(file).data || []
  for (const item of raw) {
    const poem = pickGridPoem({ ...item, rawVersion })
    gridGameData.push({
      line: String(item.line || '').trim(),
      name: poem ? formatTitle(poem.title) : String(item.name || '').trim(),
      author: poem ? String(poem.author || item.author || '') : String(item.author || ''),
      grade: poem?.grade || '',
      version: poem?.version || rawVersion,
    })
  }
}
fs.mkdirSync(path.dirname(GRID_OUTPUT), { recursive: true })
fs.writeFileSync(GRID_OUTPUT, JSON.stringify(gridGameData) + '\n')
const gridByGrade = {}
let gridUngraded = 0
for (const item of gridGameData) {
  if (item.grade) gridByGrade[item.grade] = (gridByGrade[item.grade] || 0) + 1
  else gridUngraded++
}
console.log('gridgame written:', GRID_OUTPUT, {
  total: gridGameData.length,
  graded: gridGameData.length - gridUngraded,
  ungraded: gridUngraded,
  byGrade: gridByGrade,
})
