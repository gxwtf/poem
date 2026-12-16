import { NextRequest } from "next/server"
import { PrismaClient } from "@prisma/client"
import {
    buildPinyinSentences,
    findPinyinHighlight,
    findPinyinSentenceMatch,
    isPinyinQuery,
    loadPoemPinyinIndex,
    matchesPinyinText,
    normalizePinyinText,
    type TextRange,
} from "@/lib/pinyin-search"

const prisma = new PrismaClient()

type MatchType = 'title' | 'author' | 'content' | 'tags'

interface PoemSearchResult {
    id: string
    title: string
    version: string
    author: string
    snippet: string
    matchType: MatchType
    highlights?: {
        title?: TextRange
        author?: TextRange
        snippet?: TextRange
    }
}

interface SearchResult {
    title: string
    version: string
    author: string
    snippet: string
    matchType: MatchType
    highlights?: {
        title?: TextRange
        author?: TextRange
        snippet?: TextRange
    }
}

const MATCH_PRIORITY: Record<MatchType, number> = {
    title: 1,
    author: 2,
    content: 3,
    tags: 4,
}

export async function GET(request: NextRequest) {
    const { searchParams } = new URL(request.url)
    const query = searchParams.get('q')

    if (!query || query.trim() === '') {
        return Response.json({ results: [] })
    }

    try {
        // 搜索古诗名
        const titleResults = await prisma.poem.findMany({
            where: {
                title: {
                    contains: query,
                    mode: 'insensitive'
                }
            },
            take: 10
        })

        // 搜索作者
        const authorResults = await prisma.poem.findMany({
            where: {
                author: {
                    contains: query,
                    mode: 'insensitive'
                }
            },
            take: 10
        })

        // 搜索内容
        const contentResults = await prisma.poem.findMany({
            where: {
                content: {
                    contains: query,
                    mode: 'insensitive'
                }
            },
            take: 10
        })

        // 搜索标签
        const tagResults = await prisma.poem.findMany({
            where: {
                tags: {
                    has: query
                }
            },
            take: 10
        })

        const normalResults: PoemSearchResult[] = [
            ...titleResults.map(poem => ({
                id: poem.id,
                title: poem.title,
                version: poem.version || '',
                author: poem.author || '',
                snippet: findFirstMatchingSentence(poem.content, query),
                matchType: 'title' as const,
            })),
            ...authorResults.map(poem => ({
                id: poem.id,
                title: poem.title,
                version: poem.version || '',
                author: poem.author || '',
                snippet: findFirstMatchingSentence(poem.content, query),
                matchType: 'author' as const,
            })),
            ...contentResults.map(poem => ({
                id: poem.id,
                title: poem.title,
                version: poem.version || '',
                author: poem.author || '',
                snippet: findFirstMatchingSentence(poem.content, query),
                matchType: 'content' as const,
            })),
            ...tagResults.map(poem => ({
                id: poem.id,
                title: poem.title,
                version: poem.version || '',
                author: poem.author || '',
                snippet: findFirstMatchingSentence(poem.content, query),
                matchType: 'tags' as const,
            })),
        ]

        // 纯拉丁字母输入同时按拼音搜索（正文优先使用 full.json 的逐字拼音）
        const pinyinResults = isPinyinQuery(query)
            ? await searchPoemsByPinyin(query)
            : []

        // 按 id 去重，同一首诗保留优先级更高的匹配方式
        const bestById = new Map<string, PoemSearchResult>()
        for (const result of [...normalResults, ...pinyinResults]) {
            const existing = bestById.get(result.id)
            if (
                !existing ||
                MATCH_PRIORITY[result.matchType] < MATCH_PRIORITY[existing.matchType] ||
                (MATCH_PRIORITY[result.matchType] === MATCH_PRIORITY[existing.matchType] &&
                    !existing.snippet && Boolean(result.snippet))
            ) {
                bestById.set(result.id, result)
            }
        }

        const uniqueResults = Array.from(bestById.values()).sort((a, b) => {
            return MATCH_PRIORITY[a.matchType] - MATCH_PRIORITY[b.matchType]
        })

        // 格式化结果
        const formattedResults: SearchResult[] = uniqueResults.slice(0, 40).map(poem => ({
            title: poem.title,
            version: poem.version,
            author: poem.author,
            snippet: poem.snippet,
            matchType: poem.matchType,
            highlights: poem.highlights,
        }))

        return Response.json({ results: formattedResults })
    } catch (error) {
        console.error('Search error:', error)
        return Response.json({ error: '搜索失败' }, { status: 500 })
    }
}

async function searchPoemsByPinyin(query: string): Promise<PoemSearchResult[]> {
    const normalizedQuery = normalizePinyinText(query)
    if (normalizedQuery.length < 2) return []

    const [poems, pinyinIndex] = await Promise.all([
        prisma.poem.findMany({
            select: {
                id: true,
                title: true,
                version: true,
                author: true,
                tags: true,
                content: true,
            }
        }),
        loadPoemPinyinIndex(),
    ])

    const results: PoemSearchResult[] = []

    for (const poem of poems) {
        const titleHighlight = findPinyinHighlight(poem.title, normalizedQuery) ?? undefined
        const authorHighlight = findPinyinHighlight(poem.author, normalizedQuery) ?? undefined
        const titleMatched = titleHighlight !== undefined
        const authorMatched = authorHighlight !== undefined
        const tagsMatched = poem.tags.some(tag => matchesPinyinText(tag, normalizedQuery))

        // 正文用 full.json 的逐字拼音；极少数缺 full.json 的篇目用 pinyin 库兜底
        const sentences = pinyinIndex.get(`${poem.version}/${poem.title}`)
            ?? buildPinyinSentences(poem.content)
        const sentenceMatch = findPinyinSentenceMatch(sentences, normalizedQuery)
        const contentMatched = sentenceMatch !== null
        const snippetHighlight = sentenceMatch
            ? { start: sentenceMatch.start, end: sentenceMatch.end }
            : undefined

        let matchType: MatchType | null = null
        if (titleMatched) matchType = 'title'
        else if (authorMatched) matchType = 'author'
        else if (contentMatched) matchType = 'content'
        else if (tagsMatched) matchType = 'tags'

        if (!matchType) continue

        results.push({
            id: poem.id,
            title: poem.title,
            version: poem.version || '',
            author: poem.author || '',
            snippet: sentenceMatch?.sentence.text ?? '',
            matchType,
            highlights: {
                title: titleHighlight,
                author: authorHighlight,
                snippet: snippetHighlight,
            },
        })
    }

    return results
}

// 查找第一个包含搜索词的句子
function findFirstMatchingSentence(content: string, query: string): string {
    // 按段落分割（#分隔符）
    const paragraphs = content.split('#')

    for (const paragraph of paragraphs) {
        // 按句子分割（/分隔符）
        const sentences = paragraph.split('/')

        for (const sentence of sentences) {
            if (sentence.includes(query)) {
                return sentence.trim()
            }
        }
    }

    return ''
}
