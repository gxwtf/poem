import type { VocabularyExampleOrigin, VocabularyQuoteTier } from "@prisma/client"

export const VOCAB_LIMITS = {
    notebookTitle: 60,
    notebookDescription: 300,
    term: 80,
    definition: 400,
    manualExample: 500,
    filter: 80,
    pageSizeMax: 50,
    autoExampleDefinition: 300,
} as const

export const VOCAB_PROMPT_VERSIONS = {
    dedup: "dedup-judge-2026-12-20.2",
    exampleSelect: "example-select-2026-12-20.3",
    exampleRecall: "example-recall-2026-12-20.2",
} as const

export type ExampleCitation = {
    quoteId: string
    tier: VocabularyQuoteTier
    work: string
    author: string | null
    dynasty: string | null
    locator: string
    sourceKey: string
    sourceUrl: string | null
    sourceRevision: string | null
    license: string | null
    poemVersion: string | null
    /** 选取当时的原文快照，不随语料修改而变化。 */
    text: string
    verifiedAt: string
    selectedBy: "lookup" | "recall"
}

export type PublicCitation = Omit<ExampleCitation, "verifiedAt" | "selectedBy">

export type PublicCardDTO = {
    senseId: string
    entryId: string
    term: string
    definition: string
    exampleText: string | null
    exampleOrigin: VocabularyExampleOrigin
    citation: PublicCitation | null
}

export type NotebookDTO = {
    id: string
    title: string
    description: string
    isDefault: boolean
    entryCount?: number
    createdAt: string
    updatedAt: string
}

export type ExampleJobDTO = {
    id: string
    status: "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED"
    selected?: boolean | null
}

export type EntryDTO = {
    id: string
    term: string
    definition: string
    exampleText: string | null
    exampleOrigin: VocabularyExampleOrigin
    citation: PublicCitation | null
    isPublic: boolean
    revision: number
    exampleJob: ExampleJobDTO | null
    createdAt: string
    updatedAt: string
}

export type PublicListResult = {
    items: PublicCardDTO[]
    nextCursor: string | null
}

export function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function formatWorkTitle(work: string): string {
    const trimmed = work.trim()
    return /^《.*》$/u.test(trimmed) ? trimmed : `《${trimmed}》`
}

export function asCitation(value: unknown): PublicCitation | null {
    if (!isRecord(value)) return null
    if (
        typeof value.quoteId !== "string" ||
        (value.tier !== "CLASSROOM" && value.tier !== "CLASSIC") ||
        typeof value.work !== "string" ||
        typeof value.locator !== "string" ||
        typeof value.text !== "string"
    ) {
        return null
    }
    return {
        quoteId: value.quoteId,
        tier: value.tier,
        work: value.work,
        author: typeof value.author === "string" ? value.author : null,
        dynasty: typeof value.dynasty === "string" ? value.dynasty : null,
        locator: value.locator,
        sourceKey: typeof value.sourceKey === "string" ? value.sourceKey : "",
        sourceUrl: typeof value.sourceUrl === "string" ? value.sourceUrl : null,
        sourceRevision: typeof value.sourceRevision === "string" ? value.sourceRevision : null,
        license: typeof value.license === "string" ? value.license : null,
        poemVersion: typeof value.poemVersion === "string" ? value.poemVersion : null,
        text: value.text,
    }
}
