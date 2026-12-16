import { shuffle, type GameVersion } from '@/lib/games'

export interface PolyIdiom {
  /** 成语 */
  w: string
  /** 成语释义 */
  d: string
  /** 加点字在成语中的意思 */
  m: string
}

export interface PolyQuestion {
  id: string
  /** 加点字 */
  ch: string
  /** 课内原句 */
  clue: string
  /** 出处，如 八上《三峡》 */
  source: string
  grade: string
  version: GameVersion
  /** 加点字在句中的意思 */
  note: string
  senseMeaning: string
  /** 正确成语 */
  answer: PolyIdiom
  /** 选项（含正确项） */
  options: PolyIdiom[]
}

/** 每局开始时打乱选项顺序 */
export function preparePolyQuestion(question: PolyQuestion): PolyQuestion {
  return { ...question, options: shuffle(question.options) }
}
