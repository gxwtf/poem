/*
 * 拼音搜索工具（服务端）
 *
 * 古诗文正文优先使用 src/data/poem/**\/full.json 里逐字标注的拼音（教材读音，
 * 例如《卖炭翁》的「骑」读 jì），这样正文搜索不会把教材异读搜丢。
 * 标题、作者、标签、读书课等没有 full 数据的文本用 pinyin 库转换。
 */

import { promises as fsPromises } from "node:fs"
import type { Dirent } from "node:fs"
import path from "node:path"
import { pinyin } from "pinyin"

export interface PinyinToken {
    /** 同一个字可能有多读音（标题、作者等由 pinyin 库转换时） */
    syllables: string[]
    /** 该字在原文中的起始下标（UTF-16），用于高亮 */
    start: number
    /** 该字在原文中的结束下标（不含），用于高亮 */
    end: number
}

export interface PinyinSentence {
    text: string
    tokens: PinyinToken[]
}

export interface TextRange {
    start: number
    end: number
}

export interface PinyinSentenceMatch {
    sentence: PinyinSentence
    start: number
    end: number
}

interface FullChar {
    char?: string
    pinyin?: string
}

interface FullSentence {
    content?: FullChar[]
}

interface FullParagraph {
    sentences?: FullSentence[]
}

interface FullPoem {
    name?: string
    paragraphs?: FullParagraph[]
}

/** 组合附加符号（声调、分音符等），按码位段判断，避免依赖 Unicode 属性转义（项目 target 是 ES2017）。 */
function isCombiningMark(char: string): boolean {
    const code = char.codePointAt(0) ?? 0
    return (
        (code >= 0x0300 && code <= 0x036f) ||
        (code >= 0x1ab0 && code <= 0x1aff) ||
        (code >= 0x1dc0 && code <= 0x1dff) ||
        (code >= 0x20d0 && code <= 0x20f0)
    )
}

/**
 * 把带调拼音或用户输入归一成小写基础字母串。
 * 声调符号、空格、标点、数字全部去掉；ü 系列按输入法习惯记作 v（女 nǚ → nv）。
 */
export function normalizePinyinText(input: string): string {
    const decomposed = input.normalize("NFD")
    let out = ""
    for (const char of decomposed) {
        if (isCombiningMark(char)) {
            // ü 分解为 u + 分音符，按输入法习惯还原成 v
            if (char === "\u0308" && out.endsWith("u")) {
                out = out.slice(0, -1) + "v"
            }
            continue
        }
        const lower = char.toLowerCase()
        if (lower >= "a" && lower <= "z") out += lower
    }
    return out
}

/** 是否应该走拼音搜索：不含汉字、但归一化后仍有拉丁字母的查询。 */
export function isPinyinQuery(query: string): boolean {
    if (!query.trim()) return false
    for (const char of query) {
        const code = char.codePointAt(0) ?? 0
        if (
            (code >= 0x3400 && code <= 0x4dbf) ||
            (code >= 0x4e00 && code <= 0x9fff) ||
            (code >= 0xf900 && code <= 0xfaff)
        ) {
            return false
        }
    }
    return normalizePinyinText(query).length > 0
}

function uniqueStrings(values: string[]): string[] {
    return Array.from(new Set(values))
}

function readingsToSyllables(entry: unknown): string[] {
    const rawReadings = Array.isArray(entry) ? entry : [entry]
    return uniqueStrings(
        rawReadings
            .map((reading) => normalizePinyinText(String(reading)))
            .filter((reading) => reading.length > 0)
    )
}

/**
 * 用 pinyin 库把任意文本转成逐字 token。
 * heteronym 打开后多音字会把所有读音都带上，搜索任意一个读音都能命中。
 */
export function tokenizePinyinText(text: string): PinyinToken[] {
    if (!text) return []
    const codePoints = Array.from(text)
    const converted = pinyin(text, {
        style: "normal",
        heteronym: true,
    })
    const tokens: PinyinToken[] = []

    // 正常情况下 pinyin 的输出逐字对应，直接带上字符偏移
    if (converted.length === codePoints.length) {
        let offset = 0
        for (let i = 0; i < codePoints.length; i++) {
            const char = codePoints[i]
            const start = offset
            offset += char.length
            const syllables = readingsToSyllables(converted[i])
            if (syllables.length > 0) {
                tokens.push({ syllables, start, end: offset })
            }
        }
        return tokens
    }

    // 连续拉丁字母会被合并成一项，长度对不上时逐字转换，保证偏移不串位
    let offset = 0
    for (const char of codePoints) {
        const start = offset
        offset += char.length
        const single = pinyin(char, {
            style: "normal",
            heteronym: true,
        })
        const syllables = uniqueStrings(single.flatMap((entry) => readingsToSyllables(entry)))
        if (syllables.length > 0) {
            tokens.push({ syllables, start, end: offset })
        }
    }
    return tokens
}

const textTokenCache = new Map<string, PinyinToken[]>()
const TEXT_TOKEN_CACHE_LIMIT = 2000

/** 带缓存的文本 → token，用于标题、作者、标签、摘要等反复出现的短文本。 */
export function getPinyinTokens(text: string): PinyinToken[] {
    const cached = textTokenCache.get(text)
    if (cached !== undefined) return cached
    const tokens = tokenizePinyinText(text)
    if (textTokenCache.size >= TEXT_TOKEN_CACHE_LIMIT) textTokenCache.clear()
    textTokenCache.set(text, tokens)
    return tokens
}

/**
 * 判断归一化后的拼音查询是否能匹配 token 序列。
 *
 * 返回匹配到的首尾 token 下标（闭区间），供高亮使用。允许：
 *   - 全拼：chuangqianmingyueguang
 *   - 首字母：cqmyg
 *   - 全拼与首字母混用：chuangqian
 *   - 查询末尾停在一个音节中间（逐字输入时也能出结果）：chuangq
 * 匹配可以从文本任意一个字开始，但不允许从音节中间开始。
 */
function findPinyinTokenMatch(
    tokens: PinyinToken[],
    normalizedQuery: string
): { start: number; end: number } | null {
    const query = normalizedQuery
    if (!query || tokens.length === 0) return null

    const queryLength = query.length
    const memo = new Map<number, number | null>()

    const visit = (index: number, position: number): number | null => {
        if (position === queryLength) return index - 1
        if (index >= tokens.length) return null

        const key = index * (queryLength + 1) + position
        if (memo.has(key)) return memo.get(key) ?? null

        const token = tokens[index]
        const rest = query.slice(position)

        for (const syllable of token.syllables) {
            if (!syllable) continue

            // 完整音节
            if (rest.startsWith(syllable)) {
                const end = visit(index + 1, position + syllable.length)
                if (end !== null) {
                    memo.set(key, end)
                    return end
                }
            }

            // 查询在音节中间结束（例如只输入了 chu）
            if (syllable.startsWith(rest)) {
                memo.set(key, index)
                return index
            }

            // 首字母
            if (query[position] === syllable[0]) {
                const end = visit(index + 1, position + 1)
                if (end !== null) {
                    memo.set(key, end)
                    return end
                }
            }
        }

        memo.set(key, null)
        return null
    }

    for (let start = 0; start < tokens.length; start++) {
        const end = visit(start, 0)
        if (end !== null) return { start, end }
    }
    return null
}

export function matchesPinyinTokens(tokens: PinyinToken[], normalizedQuery: string): boolean {
    return findPinyinTokenMatch(tokens, normalizedQuery) !== null
}

/** 用 pinyin 库转换文本并判断是否匹配（归一化查询）。 */
export function matchesPinyinText(text: string | null | undefined, normalizedQuery: string): boolean {
    if (!text) return false
    return matchesPinyinTokens(getPinyinTokens(text), normalizedQuery)
}

/** 用 pinyin 库转换文本并返回第一个匹配片段的字符范围。 */
export function findPinyinHighlight(
    text: string | null | undefined,
    normalizedQuery: string
): TextRange | null {
    if (!text) return null
    const tokens = getPinyinTokens(text)
    const match = findPinyinTokenMatch(tokens, normalizedQuery)
    if (!match) return null
    return {
        start: tokens[match.start].start,
        end: tokens[match.end].end,
    }
}

/** 在已经切好句子的 token 列表里找第一句匹配的，并返回句子和字符范围。 */
export function findPinyinSentenceMatch(
    sentences: PinyinSentence[],
    normalizedQuery: string
): PinyinSentenceMatch | null {
    for (const sentence of sentences) {
        const match = findPinyinTokenMatch(sentence.tokens, normalizedQuery)
        if (match) {
            return {
                sentence,
                start: sentence.tokens[match.start].start,
                end: sentence.tokens[match.end].end,
            }
        }
    }
    return null
}

/** 在已经切好句子的 token 列表里找第一句匹配的，返回其中文原文。 */
export function findPinyinSentence(
    sentences: PinyinSentence[],
    normalizedQuery: string
): PinyinSentence | null {
    return findPinyinSentenceMatch(sentences, normalizedQuery)?.sentence ?? null
}

/** 把正文按数据库里的分隔符（#、/、换行）切成句子并用 pinyin 库兜底转 token。 */
export function splitPinyinSentences(content: string): PinyinSentence[] {
    return content
        .split(/[#/\n]/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0)
        .map((text) => ({
            text,
            tokens: tokenizePinyinText(text),
        }))
}

/** 没有 full.json 时用数据库正文生成可以拼音搜索的句子列表。 */
export function buildPinyinSentences(content: string | null | undefined): PinyinSentence[] {
    if (!content) return []
    return splitPinyinSentences(content)
}

/** 通用文本里找第一句匹配拼音的句子（用于读书课摘要/正文兜底）。 */
export function findPinyinSnippetMatchInText(
    text: string | null | undefined,
    normalizedQuery: string
): { snippet: string; start: number; end: number } | null {
    if (!text) return null
    const match = findPinyinSentenceMatch(splitPinyinSentences(text), normalizedQuery)
    if (!match) return null
    return {
        snippet: match.sentence.text,
        start: match.start,
        end: match.end,
    }
}

/** 通用文本里找第一句匹配拼音的句子（用于读书课摘要/正文兜底）。 */
export function findPinyinSnippetInText(
    text: string | null | undefined,
    normalizedQuery: string
): string {
    return findPinyinSnippetMatchInText(text, normalizedQuery)?.snippet ?? ""
}

type PoemPinyinIndex = Map<string, PinyinSentence[]>

let poemPinyinIndexPromise: Promise<PoemPinyinIndex> | null = null

function fullSentenceToPinyinSentence(sentence: FullSentence): PinyinSentence {
    const chars = sentence.content ?? []
    let rawText = ""
    let offset = 0
    const rawTokens: PinyinToken[] = []

    for (const char of chars) {
        const charText = char.char ?? ""
        const start = offset
        offset += charText.length
        rawText += charText
        const syllable = normalizePinyinText(char.pinyin ?? "")
        if (syllable) {
            rawTokens.push({ syllables: [syllable], start, end: offset })
        }
    }

    const text = rawText.trim()
    if (text === rawText) {
        return { text, tokens: rawTokens }
    }

    const leading = rawText.length - rawText.trimStart().length
    const trimmedEnd = rawText.trimEnd().length
    const tokens = rawTokens
        .filter((token) => token.start >= leading && token.end <= trimmedEnd)
        .map((token) => ({
            ...token,
            start: token.start - leading,
            end: token.end - leading,
        }))
    return { text, tokens }
}

async function readPoemPinyinIndex(): Promise<PoemPinyinIndex> {
    const index: PoemPinyinIndex = new Map()
    const root = path.join(process.cwd(), "src", "data", "poem")

    for (const version of ["junior", "senior"]) {
        const versionDir = path.join(root, version)
        let entries: Dirent[]
        try {
            entries = await fsPromises.readdir(versionDir, { withFileTypes: true })
        } catch {
            continue
        }

        for (const entry of entries) {
            if (!entry.isDirectory()) continue
            const file = path.join(versionDir, entry.name, "full.json")
            try {
                const raw = await fsPromises.readFile(file, "utf8")
                const data = JSON.parse(raw) as FullPoem
                const sentences: PinyinSentence[] = []
                for (const paragraph of data.paragraphs ?? []) {
                    for (const sentence of paragraph.sentences ?? []) {
                        sentences.push(fullSentenceToPinyinSentence(sentence))
                    }
                }
                index.set(`${version}/${entry.name}`, sentences)
                if (data.name && data.name !== entry.name) {
                    index.set(`${version}/${data.name}`, sentences)
                }
            } catch (error) {
                const code = (error as NodeJS.ErrnoException).code
                if (code !== "ENOENT") {
                    console.error(`读取 full.json 拼音失败：${file}`, error)
                }
            }
        }
    }

    return index
}

/**
 * 懒加载全部 full.json 的逐字拼音，按 `版本/篇名` 索引。
 * 第一次拼音搜索时读取一次，之后由进程内缓存复用。
 */
export function loadPoemPinyinIndex(): Promise<PoemPinyinIndex> {
    if (!poemPinyinIndexPromise) {
        poemPinyinIndexPromise = readPoemPinyinIndex().catch((error) => {
            poemPinyinIndexPromise = null
            throw error
        })
    }
    return poemPinyinIndexPromise
}
