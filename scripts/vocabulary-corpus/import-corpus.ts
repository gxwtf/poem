import { createHash } from "node:crypto"
import { promises as fs } from "node:fs"
import path from "node:path"
import { loadEnvConfig } from "@next/env"
import type { Prisma, VocabularyQuoteTier } from "@prisma/client"
import prisma from "@/lib/prisma"
import { normalizeForQuote } from "@/lib/vocabulary/normalize"

loadEnvConfig(process.cwd())

type QuoteInput = Prisma.VocabularyQuoteCreateInput

function sha256(value: string): string {
    return createHash("sha256").update(value, "utf8").digest("hex")
}

function stableDedupeKey(tier: VocabularyQuoteTier, sourceKey: string, sequence: number, text: string): string {
    return sha256(`${tier}\n${sourceKey}\n${sequence}\n${text}`)
}

type FullChar = { char?: string }
type FullSentence = {
    content?: FullChar[]
    translation?: string
    notes?: Array<{ content?: string }>
}
type FullPoem = {
    name?: string
    author?: string
    dynasty?: string
    paragraphs?: Array<{ sentences?: FullSentence[] }>
}

function sentenceText(sentence: FullSentence): string {
    return (sentence.content ?? []).map((item) => item.char ?? "").join("").trim()
}

type SentenceGroup = {
    text: string
    start: number
    end: number
    noteText: string | null
    translationText: string | null
}

function groupWithNotes(sentences: FullSentence[], text: string, start: number, end: number): SentenceGroup {
    const notes = sentences
        .slice(start, end + 1)
        .flatMap((sentence) => sentence.notes ?? [])
        .map((note) => note.content?.trim() ?? "")
        .filter(Boolean)
    const translations = sentences
        .slice(start, end + 1)
        .map((sentence) => sentence.translation?.trim() ?? "")
        .filter(Boolean)
    return {
        text,
        start,
        end,
        noteText: notes.length ? notes.join("\n") : null,
        translationText: translations.length ? translations.join("\n") : null,
    }
}

/** full.json 会在引号内的问号处断句；把同一组未闭合的引语并回完整的一句。 */
function groupClassroomSentences(sentences: FullSentence[]): SentenceGroup[] {
    const groups: SentenceGroup[] = []
    let start = 0
    let buffer: string[] = []
    for (let index = 0; index < sentences.length; index += 1) {
        const text = sentenceText(sentences[index])
        if (!text) continue
        if (buffer.length === 0) start = index
        buffer.push(text)
        const joined = buffer.join("")
        const opened = (joined.match(/[“‘]/gu) ?? []).length
        const closed = (joined.match(/[”’]/gu) ?? []).length
        if (opened <= closed) {
            groups.push(groupWithNotes(sentences, joined, start, index))
            buffer = []
        }
    }
    if (buffer.length > 0) {
        groups.push(groupWithNotes(sentences, buffer.join(""), start, sentences.length - 1))
    }
    return groups
}

async function buildClassroomQuotes(): Promise<QuoteInput[]> {
    const quotes: QuoteInput[] = []
    for (const version of ["junior", "senior"] as const) {
        const base = path.join(process.cwd(), "src", "data", "poem", version)
        const entries = await fs.readdir(base, { withFileTypes: true })
        for (const entry of entries) {
            if (!entry.isDirectory()) continue
            let poem: FullPoem
            try {
                poem = JSON.parse(await fs.readFile(path.join(base, entry.name, "full.json"), "utf8"))
            } catch {
                continue
            }
            const title = poem.name?.trim() || entry.name
            const sourceKey = `classroom:${version}:${entry.name}`
            const paragraphs = poem.paragraphs ?? []
            let sequence = 0
            for (let paragraphIndex = 0; paragraphIndex < paragraphs.length; paragraphIndex += 1) {
                const sentences = paragraphs[paragraphIndex].sentences ?? []
                const groups = groupClassroomSentences(sentences)
                for (let groupIndex = 0; groupIndex < groups.length; groupIndex += 1) {
                    const group = groups[groupIndex]
                    const text = group.text
                    const contextBefore = groupIndex > 0 ? groups[groupIndex - 1].text : null
                    const contextAfter = groupIndex + 1 < groups.length ? groups[groupIndex + 1].text : null
                    const sentenceLabel = group.start === group.end
                        ? `第${group.start + 1}句`
                        : `第${group.start + 1}–${group.end + 1}句`
                    quotes.push({
                        dedupeKey: stableDedupeKey("CLASSROOM", sourceKey, sequence, text),
                        tier: "CLASSROOM",
                        text,
                        textNorm: normalizeForQuote(text),
                        work: title,
                        author: poem.author?.trim() || null,
                        dynasty: poem.dynasty?.trim() || null,
                        locator: `第${paragraphIndex + 1}段 · ${sentenceLabel}`,
                        contextBefore,
                        contextAfter,
                        noteText: group.noteText,
                        noteNorm: group.noteText ? normalizeForQuote(group.noteText) : null,
                        translationText: group.translationText,
                        translationNorm: group.translationText
                            ? normalizeForQuote(group.translationText)
                            : null,
                        sourceKey,
                        sourceUrl: `/poem/${version}/${encodeURIComponent(title)}`,
                        sourceRevision: null,
                        license: "站内课内诗文数据",
                        retrievedAt: new Date(),
                        contentHash: sha256(text),
                        poemVersion: version,
                        sequence,
                        enabled: true,
                    })
                    sequence += 1
                }
            }
        }
    }
    return quotes
}

async function buildClassicQuotes(): Promise<QuoteInput[]> {
    const dir = path.join(process.cwd(), "scripts", "vocabulary-corpus")
    const manifest = JSON.parse(await fs.readFile(path.join(dir, "lunyu.manifest.json"), "utf8")) as {
        id: string
        title: string
        author: string
        dynasty: string
        revision: string
        sourceUrl: string
        license: string
        retrievedAt: string
        sha256: string
    }
    const raw = await fs.readFile(path.join(dir, "sources", "lunyu.json"))
    if (sha256(raw.toString("utf8")) !== manifest.sha256) {
        throw new Error("《论语》语料快照哈希与 manifest 不一致，停止导入")
    }
    const chapters = JSON.parse(raw.toString("utf8")) as Array<{ chapter: string; paragraphs: string[] }>
    const sourceKey = `classic:${manifest.id}:${manifest.revision}`
    const quotes: QuoteInput[] = []
    let sequence = 0
    for (const chapter of chapters) {
        for (let paragraphIndex = 0; paragraphIndex < chapter.paragraphs.length; paragraphIndex += 1) {
            const text = chapter.paragraphs[paragraphIndex].trim()
            if (!text) continue
            quotes.push({
                dedupeKey: stableDedupeKey("CLASSIC", sourceKey, sequence, text),
                tier: "CLASSIC",
                text,
                textNorm: normalizeForQuote(text),
                work: manifest.title,
                author: manifest.author,
                dynasty: manifest.dynasty,
                locator: `${chapter.chapter} · 第${paragraphIndex + 1}则`,
                contextBefore: null,
                contextAfter: null,
                sourceKey,
                sourceUrl: manifest.sourceUrl,
                sourceRevision: manifest.revision,
                license: manifest.license,
                retrievedAt: new Date(`${manifest.retrievedAt}T00:00:00Z`),
                contentHash: sha256(text),
                poemVersion: null,
                sequence,
                enabled: true,
            })
            sequence += 1
        }
    }
    return quotes
}

async function upsertQuotes(quotes: QuoteInput[]): Promise<void> {
    for (let offset = 0; offset < quotes.length; offset += 80) {
        const batch = quotes.slice(offset, offset + 80)
        await prisma.$transaction(
            batch.map((quote) => prisma.vocabularyQuote.upsert({
                where: { dedupeKey: quote.dedupeKey },
                create: quote,
                update: {
                    text: quote.text,
                    textNorm: quote.textNorm,
                    work: quote.work,
                    author: quote.author ?? null,
                    dynasty: quote.dynasty ?? null,
                    locator: quote.locator,
                    contextBefore: quote.contextBefore ?? null,
                    contextAfter: quote.contextAfter ?? null,
                    noteText: quote.noteText ?? null,
                    noteNorm: quote.noteNorm ?? null,
                    translationText: quote.translationText ?? null,
                    translationNorm: quote.translationNorm ?? null,
                    sourceUrl: quote.sourceUrl ?? null,
                    sourceRevision: quote.sourceRevision ?? null,
                    license: quote.license ?? null,
                    retrievedAt: quote.retrievedAt ?? null,
                    contentHash: quote.contentHash,
                    poemVersion: quote.poemVersion ?? null,
                    sequence: quote.sequence,
                    enabled: true,
                },
            }))
        )
    }
}

async function disableMissing(sourceKey: string, currentKeys: Set<string>): Promise<void> {
    const existing = await prisma.vocabularyQuote.findMany({
        where: { sourceKey, enabled: true },
        select: { id: true, dedupeKey: true },
    })
    const missing = existing.filter((row) => !currentKeys.has(row.dedupeKey)).map((row) => row.id)
    for (let offset = 0; offset < missing.length; offset += 200) {
        await prisma.vocabularyQuote.updateMany({
            where: { id: { in: missing.slice(offset, offset + 200) } },
            data: { enabled: false },
        })
    }
}

async function main() {
    const [classroom, allClassic] = await Promise.all([buildClassroomQuotes(), buildClassicQuotes()])
    const classroomNorms = new Set(classroom.map((quote) => quote.textNorm))
    // 同一句同时出现于课内和古籍时只保留课内身份，避免优先规则和公开出处混淆。
    const classic = allClassic.filter((quote) => !classroomNorms.has(quote.textNorm))
    await upsertQuotes(classroom)
    await upsertQuotes(classic)

    const keysBySource = new Map<string, Set<string>>()
    for (const quote of [...classroom, ...classic]) {
        const key = quote.sourceKey
        if (!keysBySource.has(key)) keysBySource.set(key, new Set())
        keysBySource.get(key)?.add(quote.dedupeKey)
    }
    for (const [sourceKey, keys] of keysBySource) await disableMissing(sourceKey, keys)
    console.log(`课内引文 ${classroom.length} 句，古籍引文 ${classic.length} 则，已按快照同步。`)
}

main()
    .catch((error) => {
        console.error("语料导入失败：", error instanceof Error ? error.message : error)
        process.exitCode = 1
    })
    .finally(async () => {
        await prisma.$disconnect()
    })
