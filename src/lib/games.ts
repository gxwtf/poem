export type GameVersion = 'junior' | 'senior'
/** 游戏题库请求用：某个学段，或两个学段合并（册次选择里同时选了初高中）。 */
export type GameDataVersion = GameVersion | 'all'

export type CardType = '实' | '虚' | '通' | '古' | '活' | '多'

export interface GameCard {
  id: string
  word: string
  pinyin: string
  /** 原句（去标点），用于提示词义 */
  clue: string
  meaning: string
  type?: CardType | ''
  group?: string
  /** 所属册次，如 七上、必修上、选必下 */
  grade: string
  /** 篇名 */
  title: string
  version: GameVersion
}

export const GRADES: Record<GameVersion, readonly string[]> = {
  junior: ['七上', '七下', '八上', '八下', '九上', '九下'],
  senior: ['必修上', '必修下', '选必上', '选必中', '选必下'],
}

export const GRADE_NAMES: Record<string, string> = {
  七上: '七年级上册',
  七下: '七年级下册',
  八上: '八年级上册',
  八下: '八年级下册',
  九上: '九年级上册',
  九下: '九年级下册',
  必修上: '必修上册',
  必修下: '必修下册',
  选必上: '选择性必修上册',
  选必中: '选择性必修中册',
  选必下: '选择性必修下册',
}

export const TYPE_ORDER: readonly CardType[] = ['实', '虚', '通', '古', '活', '多']

export const TYPE_LABELS: Record<CardType, string> = {
  实: '重点实词',
  虚: '文言虚词',
  通: '通假字',
  古: '古今异义',
  活: '词类活用',
  多: '一词多义',
}

export function formatBookTitle(title: string): string {
  const t = String(title || '').trim()
  if (!t) return ''
  return /^[《〈]/.test(t) ? t : `《${t}》`
}

export function cardSourceLabel(card: GameCard): string {
  return `${card.grade} · ${formatBookTitle(card.title)}`
}

/** 去掉标点与空白，用于比较两个释义是否相同 */
export function normalizeMeaning(meaning: string): string {
  return String(meaning || '').replace(/[^\p{Script=Han}\p{Script=Latin}\p{Number}]/gu, '')
}

export function shuffle<T>(list: readonly T[]): T[] {
  const arr = [...list]
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[arr[i], arr[j]] = [arr[j], arr[i]]
  }
  return arr
}

/** 随机抽取若干张释义互不相同的词卡 */
export function pickCards(pool: readonly GameCard[], count: number): GameCard[] {
  const picked: GameCard[] = []
  const seenMeanings = new Set<string>()
  const seenPrompts = new Set<string>()
  for (const card of shuffle(pool)) {
    const meaningKey = normalizeMeaning(card.meaning)
    const promptKey = `${card.word}|${card.clue}`
    if (!meaningKey || seenMeanings.has(meaningKey) || seenPrompts.has(promptKey)) continue
    seenMeanings.add(meaningKey)
    seenPrompts.add(promptKey)
    picked.push(card)
    if (picked.length >= count) break
  }
  return picked
}

/** 为一道题生成选项：正确答案 + 3 个不同释义的干扰项，优先同类型 */
export function buildOptions(card: GameCard, pool: readonly GameCard[], count = 4): GameCard[] {
  const correctKey = normalizeMeaning(card.meaning)
  const seen = new Set<string>([correctKey])
  const candidates: GameCard[] = []
  for (const item of shuffle(pool)) {
    if (item.id === card.id) continue
    if (item.word === card.word && item.clue === card.clue) continue
    const key = normalizeMeaning(item.meaning)
    if (!key || seen.has(key)) continue
    seen.add(key)
    candidates.push(item)
  }
  const sameType = card.type ? candidates.filter((c) => c.type === card.type) : []
  const rest = candidates.filter((c) => !sameType.includes(c))
  const distractors = [...sameType, ...rest].slice(0, Math.max(0, count - 1))
  return shuffle([card, ...distractors])
}

export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.round(ms / 1000))
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

export function accuracy(correct: number, total: number): number {
  if (total <= 0) return 100
  return Math.round((correct / total) * 100)
}

/** 把释义压缩成一行展示（去掉部分括号说明之外的换行） */
export function tidyMeaning(meaning: string): string {
  return String(meaning || '').replace(/\s+/g, ' ').trim()
}
