// 完胜默写：纯函数与共享类型（客户端组件也会 import 这里的类型/常量）

import { MIN_SENTENCE_CHARS, normalizeChar, normalizeSentence } from "@/lib/mistake-sentence"

export const PRACTICE_MODES = ["mistakes", "new", "mixed"] as const
export type PracticeMode = (typeof PRACTICE_MODES)[number]

export const PRACTICE_RESULTS = ["correct", "wrong", "not_yet", "too_easy"] as const
export type PracticeResult = (typeof PRACTICE_RESULTS)[number]

export const PRACTICE_MODE_LABELS: Record<PracticeMode, string> = {
    mistakes: "只考错题",
    new: "只考新句",
    mixed: "错题为主，新句为辅",
}

export const PRACTICE_RESULT_LABELS: Record<PracticeResult, string> = {
    correct: "正确",
    wrong: "错误",
    not_yet: "还没背",
    too_easy: "太简单",
}

export const DEFAULT_DAILY_COUNT = 10
export const MIN_DAILY_COUNT = 1
export const MAX_DAILY_COUNT = 50
export const MIXED_MISTAKE_RATIO = 0.7
export const RECENT_NEW_DAYS = 3
export const APP_TIME_ZONE = "Asia/Shanghai"

const DAY_FORMATTER = new Intl.DateTimeFormat("en-CA", {
    timeZone: APP_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
})

const WEEKDAY_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
    timeZone: APP_TIME_ZONE,
    weekday: "short",
})

const CONTENT_CHAR = /[\p{L}\p{N}]/u
const TERMINALS = "。！？"
const CLOSERS = "”’」』》〉）】]"
/** 圆括号内不切句：元曲/话剧的科白括注里本身就可能带句号 */
const PAREN_OPEN = "（("
const PAREN_CLOSE = "）)"

/** 本地（Asia/Shanghai）日期键，例如 2026-11-05 */
export function dayKey(date: Date = new Date()): string {
    return DAY_FORMATTER.format(date)
}

/** 在日期键上前后移动若干天 */
export function shiftDayKey(key: string, delta: number): string {
    const d = new Date(`${key}T12:00:00+08:00`)
    d.setUTCDate(d.getUTCDate() + delta)
    return dayKey(d)
}

/** 连续打卡天数：今天还没打卡时从昨天开始算，避免当天尚未打卡就显示中断 */
export function computeStreak(days: string[], today: string = dayKey()): number {
    const set = new Set(days)
    let cursor = set.has(today) ? today : shiftDayKey(today, -1)
    let streak = 0
    while (set.has(cursor)) {
        streak++
        cursor = shiftDayKey(cursor, -1)
    }
    return streak
}

export function weekdayLabel(day: string): string {
    return WEEKDAY_FORMATTER.format(new Date(`${day}T12:00:00+08:00`))
}

export function isPracticeMode(value: unknown): value is PracticeMode {
    return typeof value === "string" && (PRACTICE_MODES as readonly string[]).includes(value)
}

export function isPracticeResult(value: unknown): value is PracticeResult {
    return typeof value === "string" && (PRACTICE_RESULTS as readonly string[]).includes(value)
}

export function clampDailyCount(value: number): number {
    if (!Number.isFinite(value)) return DEFAULT_DAILY_COUNT
    return Math.min(MAX_DAILY_COUNT, Math.max(MIN_DAILY_COUNT, Math.round(value)))
}

export function gradeLabel(grade: number | null | undefined): string | null {
    if (grade === 7) return "初一"
    if (grade === 8) return "初二"
    if (grade === 9) return "初三"
    if (grade === 10) return "高一"
    if (grade === 11) return "高二"
    if (grade === 12) return "高三"
    return null
}

/**
 * 新句考察权重：真题出现频率（对数平滑） × 年级相关度。
 * 同年级 3 倍、相邻年级 1.5 倍、其他年级 1 倍；初中年级暂不区分年级。
 */
export function dictationWeight(
    frequency: number,
    appearances: { grade: string }[],
    grade: number | null | undefined
): number {
    const target = gradeLabel(grade)
    let factor = 1
    if (target && appearances.length > 0) {
        let exact = 0
        let adjacent = 0
        for (const a of appearances) {
            if (a.grade === target) exact++
            else if (
                (target === "高一" && a.grade === "高二") ||
                (target === "高二" && (a.grade === "高一" || a.grade === "高三")) ||
                (target === "高三" && a.grade === "高二")
            ) {
                adjacent++
            }
        }
        const other = appearances.length - exact - adjacent
        factor = (exact * 3 + adjacent * 1.5 + other) / appearances.length
    }
    return (1 + Math.log2(1 + Math.max(0, frequency))) * factor
}

// ---------------- 填空题生成 ----------------

export interface ClozePart {
    text: string
    blank?: boolean
}

export interface ClozeLine {
    kind: "context" | "blank" | "mixed"
    parts: ClozePart[]
}

export interface ClozeQuestion {
    /** 答案（完整句或空缺分句） */
    answer: string
    /** 去标点后的答案，用于查重/状态 */
    normalized: string
    /** 答案所在的完整原句 */
    sourceSentence: string
    /** 是否整句都作为空缺（整句时展示相邻一句作为上下文） */
    whole: boolean
    lines: ClozeLine[]
}

interface SentenceInfo {
    text: string
    normalized: string
    map: number[]
    /** 所属自然段：content 里以 # 分隔的段落下标 */
    paragraph: number
    /** 是否正文：出处括注（《雍也》）、科白（正旦唱）一类不算正文，不能拿来当参考句 */
    body: boolean
}

/** 括注类符号：剥掉里面的内容后若剩不下正文，这句就只是「小注」 */
const NOTE_BRACKETS: [string, string][] = [
    ["（", "）"],
    ["(", ")"],
    ["《", "》"],
    ["〈", "〉"],
    ["【", "】"],
    ["[", "]"],
    ["［", "］"],
]

function stripNoteBrackets(text: string): string {
    let out = text
    for (const [open, close] of NOTE_BRACKETS) {
        let index = out.indexOf(open)
        while (index !== -1) {
            const end = out.indexOf(close, index + 1)
            out = end === -1 ? out.slice(0, index) + out.slice(index + 1) : out.slice(0, index) + out.slice(end + 1)
            index = out.indexOf(open)
        }
    }
    return out
}

/** 只有出处/科白括注、没有正文的片段，例如 （《雍也》）、（正旦唱）、（部分教材无此句） */
function isNoteOnly(text: string): boolean {
    return !CONTENT_CHAR.test(stripNoteBrackets(text))
}

/**
 * 归一化一句话：只留文字/数字、做字形归一。
 * 必须按码点遍历（`for...of`）——扩展区生僻字（如「𫐓」「𪩘」）占两个 UTF-16 码元，
 * 按码元切会把它们整个丢掉，和 normalizeSentence() 的结果对不上，题目永远出不来。
 * map 存的是每个有效字在原文里的 UTF-16 偏移，供后续按原文切片。
 */
function makeSentence(text: string, paragraph: number): SentenceInfo {
    let normalized = ""
    const map: number[] = []
    let offset = 0
    for (const ch of text) {
        if (CONTENT_CHAR.test(ch)) {
            normalized += normalizeChar(ch)
            map.push(offset)
        }
        offset += ch.length
    }
    return { text, normalized, map, paragraph, body: !isNoteOnly(text) }
}

/**
 * 篇目的编排模式：poem = 一行两句（# 分隔的是「联」）；
 * paragraph = 整段文字（# 分隔的是自然段）。
 */
export const POEM_MODE_PARAGRAPH = "paragraph"

/** 诗文里的一句话，以及它所属的自然段 */
export interface PoemSentence {
    text: string
    /** 自然段序号：content 里 # 分隔的段落下标 */
    paragraph: number
}

/**
 * 按句末标点和 # 分行，把诗文切成句子（保留标点），并记下每句所属的自然段。
 * 圆括号里不切句：元曲/话剧的科白括注本身带「。」（如「（净扮公人鼓三通、锣三下科。」），
 * 若在这里断开，括号会失去右半边，科白残片就会被当成正文。
 */
export function splitPoemSentenceEntries(content: string): PoemSentence[] {
    const entries: PoemSentence[] = []
    content.split("#").forEach((raw, paragraph) => {
        const segment = raw.trim()
        if (!segment) return
        let start = 0
        let depth = 0
        for (let i = 0; i < segment.length; i++) {
            const ch = segment[i]
            if (PAREN_OPEN.includes(ch)) {
                depth++
                continue
            }
            if (PAREN_CLOSE.includes(ch)) {
                if (depth > 0) depth--
                continue
            }
            if (depth > 0) continue
            if (!TERMINALS.includes(ch)) continue
            let end = i + 1
            while (end < segment.length && CLOSERS.includes(segment[end])) end++
            const sentence = segment.slice(start, end).trim()
            if (sentence) entries.push({ text: sentence, paragraph })
            start = end
            i = end - 1
        }
        const tail = segment.slice(start).trim()
        if (tail) entries.push({ text: tail, paragraph })
    })
    return entries
}

/** 按句末标点和 # 分行，把诗文切成句子（保留标点） */
export function splitPoemSentences(content: string): string[] {
    return splitPoemSentenceEntries(content).map((entry) => entry.text)
}

interface Located {
    index: number
    sentence: SentenceInfo
    start: number
    end: number
    canonical: string
    whole: boolean
}

/** 原文某偏移处的字占几个 UTF-16 码元（扩展区生僻字占 2 个） */
function charWidthAt(text: string, offset: number): number {
    const code = text.codePointAt(offset) ?? 0
    return code > 0xffff ? 2 : 1
}

function locateTarget(sentences: SentenceInfo[], targetNormalized: string): Located | null {
    // 按码点逐字比对（不能用 indexOf：它的下标是 UTF-16 码元，遇到扩展区生僻字会错位）
    const target = Array.from(targetNormalized)
    for (let i = 0; i < sentences.length; i++) {
        const sentence = sentences[i]
        const haystack = Array.from(sentence.normalized)
        for (let at = 0; at + target.length <= haystack.length; at++) {
            let hit = true
            for (let k = 0; k < target.length; k++) {
                if (haystack[at + k] !== target[k]) {
                    hit = false
                    break
                }
            }
            if (!hit) continue
            const start = sentence.map[at]
            // 末尾字可能是扩展区生僻字（占 2 个 UTF-16 码元），不能直接 +1，否则会截成半个代理项
            const lastOffset = sentence.map[at + target.length - 1]
            const end = lastOffset + charWidthAt(sentence.text, lastOffset)
            return {
                index: i,
                sentence,
                start,
                end,
                canonical: sentence.text.slice(start, end),
                whole: sentence.normalized === targetNormalized,
            }
        }
    }
    return null
}


/** 去掉成不了对的半边引号（整对引号仍在同段文字里时保留） */
const QUOTE_PAIRS: [string, string][] = [
    ["“", "”"],
    ["‘", "’"],
    ["「", "」"],
    ["『", "』"],
]

function stripUnpairedQuotes(text: string): string {
    if (!text) return text
    const chars = Array.from(text)
    const remove = new Set<number>()
    for (const [open, close] of QUOTE_PAIRS) {
        const stack: number[] = []
        chars.forEach((char, index) => {
            if (char === open) stack.push(index)
            else if (char === close) {
                if (stack.length > 0) stack.pop()
                else remove.add(index)
            }
        })
        for (const index of stack) remove.add(index)
    }
    if (remove.size === 0) return text
    return chars.filter((_, index) => !remove.has(index)).join("")
}

function blankPattern(text: string): string {
    // 每个连续的文字片段替换成一段下划线，保留标点
    return text.replace(/[\p{L}\p{N}]+/gu, "____")
}

function splitPattern(pattern: string): ClozePart[] {
    const parts: ClozePart[] = []
    let i = 0
    while (i < pattern.length) {
        if (pattern.startsWith("____", i)) {
            parts.push({ text: "____", blank: true })
            i += 4
        } else {
            let j = i
            while (j < pattern.length && !pattern.startsWith("____", j)) j++
            parts.push({ text: pattern.slice(i, j) })
            i = j
        }
    }
    return parts
}


/** 长句挖空时只保留答案附近的一个分句作为上下文，避免整段铺满屏幕 */
function trimBeforeContext(text: string): string {
    if (text.length <= 24) return text
    const trimmed = text.replace(/[；。]$/, "")
    const index = trimmed.lastIndexOf("；")
    return index >= 0 ? text.slice(index + 1) : text
}

function trimAfterContext(text: string): string {
    if (text.length <= 24) return text
    const lead = text.startsWith("；") ? "；" : ""
    const body = lead ? text.slice(1) : text
    const index = body.indexOf("；")
    return lead + (index >= 0 ? body.slice(0, index + 1) : body)
}

interface ContextPick {
    sentence: SentenceInfo
    /** 上下文句相对答案句的位置：before = 原诗里在答案之前，after = 在答案之后 */
    position: "before" | "after"
}

/** 参考句长度上限：太长会把提示铺满屏幕 */
const CONTEXT_MAX_CHARS = 50
/** 「段落」模式下同段实在挑不出短句时放宽到的长度上限（仍然不跨段） */
const CONTEXT_MAX_CHARS_RELAXED = 70

function pickContext(
    sentences: SentenceInfo[],
    index: number,
    targetNormalized: string,
    avoidContext?: Set<string>,
    /** 只在答案所在自然段里挑参考句（「段落」模式必须如此，否则会出现跨段拼接） */
    sameParagraphOnly = false
): ContextPick | null {
    const forbidden = avoidContext ? [...avoidContext] : []
    const answerParagraph = sentences[index].paragraph

    const isUsable = (
        sentence: SentenceInfo | undefined,
        maxChars: number,
        respectAvoid: boolean
    ): sentence is SentenceInfo =>
        !!sentence &&
        sentence.body &&
        sentence.text.length <= maxChars &&
        !sentence.normalized.includes(targetNormalized) &&
        (!respectAvoid ||
            !forbidden.some(
                (normalized) => normalized.length > 0 && sentence.normalized.includes(normalized)
            )) &&
        (!sameParagraphOnly || sentence.paragraph === answerParagraph)

    const collect = (
        indices: number[],
        maxChars: number,
        respectAvoid: boolean
    ): ContextPick[] => {
        const options: ContextPick[] = []
        for (const sentenceIndex of indices) {
            const sentence = sentences[sentenceIndex]
            if (!isUsable(sentence, maxChars, respectAvoid)) continue
            options.push({
                sentence,
                position: sentenceIndex < index ? "before" : "after",
            })
        }
        return options
    }

    const choose = (options: ContextPick[]): ContextPick | null =>
        options.length === 0 ? null : options[Math.floor(Math.random() * options.length)]

    const immediate = [index - 1, index + 1].filter(
        (sentenceIndex) => sentenceIndex >= 0 && sentenceIndex < sentences.length
    )
    const others = sentences
        .map((_, sentenceIndex) => sentenceIndex)
        .filter((sentenceIndex) => sentenceIndex !== index)
        .sort((a, b) => Math.abs(a - index) - Math.abs(b - index))

    // 1) 相邻句优先，并尽量避开同组其他题目的答案/原句
    let options = collect(immediate, CONTEXT_MAX_CHARS, true)
    // 同段相邻句偏长（古文长句常见）时宁可给一句略长的提示，也不跨自然段去借句子
    if (options.length === 0 && sameParagraphOnly) {
        options = collect(immediate, CONTEXT_MAX_CHARS_RELAXED, true)
    }
    if (options.length > 0) return choose(options)

    // 2) 相邻句被同组题目占用（或段落模式下不相邻）时，在可用范围内按距离找下一句
    options = collect(others, CONTEXT_MAX_CHARS, true)
    if (options.length === 0 && sameParagraphOnly) {
        options = collect(others, CONTEXT_MAX_CHARS_RELAXED, true)
    }
    if (options.length > 0) {
        const nearestDistance = Math.abs(sentences.indexOf(options[0].sentence) - index)
        return choose(
            options.filter(
                (option) => Math.abs(sentences.indexOf(option.sentence) - index) === nearestDistance
            )
        )
    }

    // 3) 实在避不开时才允许把同组题目的句子当提示，保证不出现空提示（仍遵守段落限制）
    options = collect(immediate, CONTEXT_MAX_CHARS, false)
    if (options.length === 0 && sameParagraphOnly) {
        options = collect(immediate, CONTEXT_MAX_CHARS_RELAXED, false)
    }
    if (options.length === 0) {
        options = collect(others, CONTEXT_MAX_CHARS, false)
    }
    if (options.length === 0 && sameParagraphOnly) {
        options = collect(others, CONTEXT_MAX_CHARS_RELAXED, false)
    }
    if (options.length === 0) return null

    const nearestDistance = Math.abs(sentences.indexOf(options[0].sentence) - index)
    return choose(
        options.filter(
            (option) => Math.abs(sentences.indexOf(option.sentence) - index) === nearestDistance
        )
    )
}

/**
 * 由诗文原文和答案生成填空题：
 * - 答案是整句：随机展示前/后一句作为上下文，整句挖空；
 *   参考句必须是正文——出处括注（如 （《雍也》））和科白（如 （正旦唱））不当参考句；
 *   「段落」模式（mode = paragraph）的篇目里 # 是自然段，参考句必须与答案同段，
 *   不允许跨自然段取句（否则挖空句与提示句会分属两段，读起来南辕北辙）；
 * - 答案是半句/短语：展示答案所在原句，只挖掉答案部分。
 */
export function buildCloze(
    content: string,
    targetText: string,
    avoidContext?: Set<string>,
    /** 篇目的编排模式（Poem.mode）：paragraph 时参考句限制在同一自然段内 */
    mode?: string | null
): ClozeQuestion | null {
    const targetNormalized = normalizeSentence(targetText)
    if (Array.from(targetNormalized).length < MIN_SENTENCE_CHARS) return null

    const sentences = splitPoemSentenceEntries(content)
        .map((entry) => makeSentence(entry.text, entry.paragraph))
        .filter((s) => s.normalized.length > 0)
    if (sentences.length === 0) return null

    const located = locateTarget(sentences, targetNormalized)
    if (!located) return null

    const rawAnswer = located.whole ? located.sentence.text : located.canonical
    const answer = stripUnpairedQuotes(rawAnswer)
    const pattern = blankPattern(stripUnpairedQuotes(rawAnswer))

    if (located.whole) {
        const context = pickContext(
            sentences,
            located.index,
            targetNormalized,
            avoidContext,
            mode === POEM_MODE_PARAGRAPH
        )
        const blankLine: ClozeLine = { kind: "blank", parts: splitPattern(pattern) }
        // 上下文必须按它在原诗里的真实位置摆放：
        // 前一句放上面、后一句放下面，否则会出现「后一句显示在空格之前」的倒错
        const contextLine = (pick: ContextPick): ClozeLine => ({
            kind: "context",
            parts: [{ text: stripUnpairedQuotes(pick.sentence.text) }],
        })
        const lines: ClozeLine[] = context
            ? context.position === "before"
                ? [contextLine(context), blankLine]
                : [blankLine, contextLine(context)]
            : [blankLine]
        return {
            answer,
            normalized: targetNormalized,
            sourceSentence: stripUnpairedQuotes(located.sentence.text),
            whole: true,
            lines,
        }
    }

    const before = stripUnpairedQuotes(
        trimBeforeContext(located.sentence.text.slice(0, located.start))
    )
    const after = stripUnpairedQuotes(
        trimAfterContext(located.sentence.text.slice(located.end))
    )
    const parts: ClozePart[] = []
    if (before) parts.push({ text: before })
    parts.push(...splitPattern(pattern))
    if (after) parts.push({ text: after })

    return {
        answer,
        normalized: targetNormalized,
        sourceSentence: stripUnpairedQuotes(located.sentence.text),
        whole: false,
        lines: [{ kind: "mixed", parts }],
    }
}

// ---------------- 遗忘曲线 ----------------

export interface ReviewSnapshot {
    repetitions: number
    intervalDays: number
    easeFactor: number
    lapses: number
}

export interface ReviewUpdate extends ReviewSnapshot {
    status: "active"
    dueAt: Date
    lastReviewedAt: Date
}

/** 正确：1 天 → 3 天 → 间隔 × 难度系数；错误：重置并当天到期 */
export function nextReviewUpdate(
    prev: ReviewSnapshot | null,
    result: "correct" | "wrong",
    now: Date = new Date()
): ReviewUpdate {
    if (result === "wrong") {
        return {
            repetitions: 0,
            intervalDays: 0,
            easeFactor: Math.max(1.3, (prev?.easeFactor ?? 2.5) - 0.2),
            lapses: (prev?.lapses ?? 0) + 1,
            status: "active",
            dueAt: now,
            lastReviewedAt: now,
        }
    }

    const repetitions = (prev?.repetitions ?? 0) + 1
    const previousEase = prev?.easeFactor ?? 2.5
    const easeFactor = Math.min(2.8, previousEase + 0.1)
    const intervalDays =
        repetitions === 1
            ? 1
            : repetitions === 2
              ? 3
              : Math.max(1, Math.round((prev?.intervalDays || 1) * previousEase))
    return {
        repetitions,
        intervalDays,
        easeFactor,
        lapses: prev?.lapses ?? 0,
        status: "active",
        dueAt: new Date(now.getTime() + intervalDays * 86_400_000),
        lastReviewedAt: now,
    }
}

// ---------------- 书目范围（只考量「已学过」的「背默」篇目） ----------------

/** 人教统编高中教材册次，也是诗文 tags 里的册次标记 */
export const SENIOR_BOOKS = ["必修上", "必修下", "选必上", "选必中", "选必下"] as const
/** 初中教材册次标记 */
export const JUNIOR_BOOKS = ["七上", "七下", "八上", "八下", "九上", "九下"] as const

export type Semester = "first" | "second"

export const SEMESTER_LABELS: Record<Semester, string> = {
    first: "上学期",
    second: "下学期",
}

/** 「背默」标签：只有带这个 tag 的篇目才作为完胜默写的题库 */
export const DICTATION_RECITE_TAG = "背默"

export function booksForVersion(version: string): string[] {
    return version === "junior" ? [...JUNIOR_BOOKS] : [...SENIOR_BOOKS]
}

/** 判断某个册次是否属于该学段（用于入参校验，避免把「七上」写进高中设置里） */
export function isBookKey(version: string, value: unknown): value is string {
    return typeof value === "string" && booksForVersion(version).includes(value)
}

/**
 * 当前学期判断，与「古诗文推荐」（src/app/api/recommends/route.ts）保持一致：
 * 9 月 1 日及以后 ~ 次年 2 月算上学期，3 ~ 8 月算下学期。
 */
export function currentSemester(now: Date = new Date()): Semester {
    const month = now.getMonth() + 1
    const day = now.getDate()
    if (month > 9 || (month === 9 && day >= 1)) return "first"
    if (month <= 2) return "first"
    return "second"
}

/**
 * 按年级 + 学期推出「已经学过」的册次：
 * - 高一上：必修上；高一下：必修下
 * - 高二上：选必上 + 选必中；高二下：选必中 + 选必下
 * - 高三：不限（返回 null）
 * - 初中同构：七上/七下、八上/八下、九上/九下
 * - 年级未知（0/null）或超出范围：不限（返回 null）
 */
export function defaultBooksFor(
    grade: number | null | undefined,
    semester: Semester,
    version: string = "senior"
): string[] | null {
    const g = typeof grade === "number" ? grade : 0
    const first = semester === "first"

    if (version === "junior") {
        switch (g) {
            case 7:
                return [first ? "七上" : "七下"]
            case 8:
                return [first ? "八上" : "八下"]
            case 9:
                return [first ? "九上" : "九下"]
            default:
                return null
        }
    }

    switch (g) {
        case 10:
            return [first ? "必修上" : "必修下"]
        case 11:
            return first ? ["选必上", "选必中"] : ["选必中", "选必下"]
        case 12:
            return null // 高三：全部
        default:
            return null
    }
}

export interface BookOption {
    key: string
    /** 该册里可用于默写的篇目数（含「背默」标记的篇目） */
    count: number
}

export interface DictationScope {
    version: string
    grade: number
    gradeLabel: string | null
    semester: Semester
    semesterLabel: string
    /** 年级 + 学期推出的默认册次；null 表示不限（高三 / 年级未知） */
    defaultBooks: string[] | null
    /** 用户在「完胜默写」里自选并保存的册次；空数组表示仍用默认 */
    customBooks: string[]
    /** 实际生效的册次；null 表示不限 */
    effectiveBooks: string[] | null
    /** 当前学段可选的全部册次及各自可用篇目数 */
    books: BookOption[]
    /** 该学段是否启用「背默」标签过滤（标注覆盖率不足时按未启用处理，避免题库被缩空） */
    reciteTagged: boolean
}

// ---------------- 排行榜（UI 照抄广学题库 gxexercise 的广学榜） ----------------

export const LEADERBOARD_TYPES = ["streak", "total"] as const
export type LeaderboardType = (typeof LEADERBOARD_TYPES)[number]

/** 两个榜的名字：连续打卡 = 勤学榜，累计打卡 = 积跬榜（荀子「不积跬步，无以至千里」） */
export const LEADERBOARD_LABELS: Record<LeaderboardType, string> = {
    streak: "勤学榜",
    total: "积跬榜",
}

export const LEADERBOARD_SUBTITLES: Record<LeaderboardType, string> = {
    streak: "按当前连续打卡天数排名",
    total: "按累计打卡天数排名",
}

/** 首页广学榜展示前几名（完整榜单在 /leaderboard） */
export const LEADERBOARD_HOME_LIMIT = 5
/** 完整榜单一页最多展示多少人（我的名次另算） */
export const LEADERBOARD_MAX_ROWS = 50

/** 库里没有名字时（用户还没重新登录过）的占位名 */
export const LEADERBOARD_ANONYMOUS_NAME = "匿名同学"

/** 打卡单位 */
export const LEADERBOARD_UNIT = "天"

export function isLeaderboardType(value: unknown): value is LeaderboardType {
    return typeof value === "string" && (LEADERBOARD_TYPES as readonly string[]).includes(value)
}

export interface LeaderboardRow {
    userId: number
    name: string
    /** 广学账号头像地址（主站 /avatar?userId=…，由 RankAvatar 走 next/image 缓存） */
    avatarUrl: string | null
    /** 榜单数值：勤学榜=连续天数，积跬榜=累计天数 */
    days: number
}

export interface LeaderboardResponse {
    type: LeaderboardType
    title: string
    subtitle: string
    unit: string
    /** 前 N 名 */
    rows: LeaderboardRow[]
    /** 我的名次与数值；未登录或没打过卡时为 null */
    me: { rank: number; name: string | null; avatarUrl: string | null; days: number } | null
    /** 上榜人数（打过至少一次卡的人） */
    totalUsers: number
    generatedAt: string
}

// ---------------- API / UI 共享类型 ----------------

export interface PerfectDictationSettings {
    dailyCount: number
    mode: PracticeMode
    /** 用户自选册次；空数组 = 跟随年级默认 */
    books: string[]
}

export interface PerfectDictationWeekDay {
    day: string
    weekday: string
    checked: boolean
}

/** 未完成草稿的进度（首页「继续作答」提示用）；无草稿时为 null */
export interface DraftProgress {
    answered: number
    total: number
}

export interface PerfectDictationHome {
    settings: PerfectDictationSettings
    streak: number
    checkedInToday: boolean
    todayGroups: number
    todayQuestions: number
    dueMistakes: number
    mistakeCount: number
    week: PerfectDictationWeekDay[]
    /** 本次出题范围（年级默认 / 用户自选）；完胜默写实际只用当前学段 */
    scope: DictationScope
    /** 共享册次选择器（选项含初中+高中；为后续发展预留，完胜默写暂只考本学段） */
    bookScope: DictationScope
    /** 共享册次的完整自选列表（含另一学段） */
    bookSelection: string[]
    /** 存在未完成草稿时的进度；无草稿为 null */
    draft: DraftProgress | null
}

export interface PracticeQuestion {
    poemId: string
    title: string
    author: string | null
    dynasty: string | null
    version: string
    pool: "mistake" | "new"
    answer: string
    normalized: string
    sourceSentence: string
    lines: ClozeLine[]
}

export interface GroupResponse {
    mode: PracticeMode
    count: number
    questions: PracticeQuestion[]
    /** 本组实际使用的出题范围 */
    scope?: DictationScope
}

export interface CompleteQuestionResult {
    poemId: string
    text: string
    pool: "mistake" | "new"
    result: PracticeResult
}

export interface CompleteGroupResponse {
    total: number
    correct: number
    wrong: number
    notYet: number
    tooEasy: number
    streak: number
    checkedInToday: boolean
    todayGroups: number
}

/** 一条已作答记录（题目 + 结果），用于草稿的 JSON 持久化 */
export interface DraftAnswer {
    question: PracticeQuestion
    result: PracticeResult
}

/** 未完成的一组（草稿）：整组题目 + 已作答结果 */
export interface PerfectDictationDraft {
    mode: PracticeMode
    questions: PracticeQuestion[]
    results: DraftAnswer[]
}
