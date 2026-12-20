import type { VocabularyQuote } from "@prisma/client"
import prisma from "@/lib/prisma"
import { normalizeForQuote, normalizeTerm } from "./normalize"

export const EXAMPLE_MAX_CANDIDATES = 8
export const EXAMPLE_MAX_RECALL = 4
export const DEDUP_MAX_CANDIDATES = 24

export type QuoteCandidate = Pick<
    VocabularyQuote,
    | "id"
    | "tier"
    | "text"
    | "work"
    | "author"
    | "dynasty"
    | "locator"
    | "contextBefore"
    | "contextAfter"
    | "noteText"
    | "translationText"
    | "sourceUrl"
>

function compactQuote(quote: VocabularyQuote): QuoteCandidate {
    return {
        id: quote.id,
        tier: quote.tier,
        text: quote.text,
        work: quote.work,
        author: quote.author,
        dynasty: quote.dynasty,
        locator: quote.locator,
        contextBefore: quote.contextBefore,
        contextAfter: quote.contextAfter,
        noteText: quote.noteText,
        translationText: quote.translationText,
        sourceUrl: quote.sourceUrl,
    }
}

/** 直接检索只返回字面含该字词的真实语料句子；适合与不合适应再由判断模型筛选。 */
export async function findQuotesByTerm(
    term: string,
    tier: "CLASSROOM" | "CLASSIC",
    limit = EXAMPLE_MAX_CANDIDATES,
    definition?: string
): Promise<QuoteCandidate[]> {
    const termNorm = normalizeForQuote(term)
    if (!termNorm) return []
    const baseWhere = { enabled: true, tier, textNorm: { contains: termNorm } }
    const definitionNorm = definition ? normalizeForQuote(definition) : ""
    const hinted = definitionNorm.length >= 2
        ? await prisma.vocabularyQuote.findMany({
            where: {
                ...baseWhere,
                OR: [
                    { noteNorm: { contains: definitionNorm } },
                    { translationNorm: { contains: definitionNorm } },
                ],
            },
            orderBy: [{ sequence: "asc" }, { id: "asc" }],
            take: 24,
        })
        : []
    const rows = await prisma.vocabularyQuote.findMany({
        where: baseWhere,
        orderBy: [{ sequence: "asc" }, { id: "asc" }],
        take: 60,
    })
    const hintedIds = new Set(hinted.map((quote) => quote.id))
    const merged = new Map<string, VocabularyQuote>()
    for (const quote of [...hinted, ...rows]) merged.set(quote.id, quote)
    // 教材注释/译文已经点明这个义项时排在前面；其它候选仍走同一模型判断。
    return [...merged.values()]
        .sort((left, right) => {
            const leftHinted = hintedIds.has(left.id)
            const rightHinted = hintedIds.has(right.id)
            if (leftHinted !== rightHinted) return leftHinted ? -1 : 1
            return (
                Array.from(left.text).length - Array.from(right.text).length ||
                left.id.localeCompare(right.id)
            )
        })
        .slice(0, limit)
        .map(compactQuote)
}

function normalizedClauses(text: string): string[] {
    return text
        .split(/[，。；：！？,.!?;:\n\r]+/u)
        .map(normalizeForQuote)
        .filter((part) => part.length >= 2)
}

/**
 * 核验模型回忆：模型只提供查找线索，这里把它与受控语料的规范化原文比对。
 * 命中后始终返回语料中的完整句子和真实出处，绝不返回模型写的那一段文字。
 */
export async function verifyRecalledQuotes(
    recalled: Array<{ text: string }>,
    term: string
): Promise<QuoteCandidate[]> {
    const termNorm = normalizeForQuote(term)
    if (!termNorm) return []
    const found = new Map<string, VocabularyQuote>()

    for (const item of recalled.slice(0, EXAMPLE_MAX_RECALL)) {
        const recalledNorm = normalizeForQuote(item.text)
        if (recalledNorm.length < 2) continue
        const direct = await prisma.vocabularyQuote.findMany({
            where: { enabled: true, textNorm: recalledNorm },
            take: 8,
        })
        for (const quote of direct) {
            if (quote.textNorm.includes(termNorm)) found.set(quote.id, quote)
        }
        if (direct.length > 0) continue

        // 模型可能多写/少写标点或把相邻句子连在一起。只从较长、可辨识的分句查找，
        // 不靠单个字或宽泛的模糊相似度；找到后仍要求完整句子确实包含字词。
        for (const clause of normalizedClauses(item.text).slice(0, 4)) {
            const rows = await prisma.vocabularyQuote.findMany({
                where: { enabled: true, textNorm: { contains: clause } },
                take: 12,
            })
            for (const quote of rows) {
                if (!quote.textNorm.includes(termNorm)) continue
                const recallHasQuote = recalledNorm.includes(quote.textNorm) && quote.textNorm.length >= 4
                const quoteHasRecall = quote.textNorm.includes(recalledNorm) && recalledNorm.length >= 6
                if (recallHasQuote || quoteHasRecall) found.set(quote.id, quote)
            }
        }
    }

    return [...found.values()]
        .filter((quote) => quote.textNorm.includes(normalizeForQuote(term)))
        .slice(0, EXAMPLE_MAX_CANDIDATES * 2)
        .map(compactQuote)
}

export async function getQuoteById(id: string): Promise<VocabularyQuote | null> {
    return prisma.vocabularyQuote.findFirst({ where: { id, enabled: true } })
}

export async function listPublicCandidateDefinitions(term: string) {
    const termNorm = normalizeTerm(term)
    return prisma.vocabularySense.findMany({
        where: {
            termNorm,
            publicCard: { isNot: null },
        },
        select: { id: true, anchorDefinition: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    })
}
