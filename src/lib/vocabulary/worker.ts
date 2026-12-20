import { Prisma, type VocabularyJob, type VocabularyQuote } from "@prisma/client"
import prisma from "@/lib/prisma"
import { chooseEquivalentSense, chooseExample, recallExamples } from "./ai"
import { exampleVersionFor, getVocabularyAiConfig, semanticVersionFor } from "./config"
import {
    EXAMPLE_MAX_CANDIDATES,
    findQuotesByTerm,
    listPublicCandidateDefinitions,
    verifyRecalledQuotes,
    type QuoteCandidate,
} from "./corpus"
import type { ExampleCitation } from "./model"
import { normalizeForQuote } from "./normalize"
import {
    cleanupUnusedSense,
    findSenseId,
    inGroupingTransaction,
    lockSenses,
    rebuildPublicCard,
} from "./service"

const LEASE_MS = 3 * 60 * 1000

type JobPayload = Record<string, unknown>

function record(value: unknown): JobPayload | null {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as JobPayload
        : null
}

function errorSummary(error: unknown): string {
    const message = error instanceof Error ? error.message : String(error)
    return message.replace(/\s+/g, " ").slice(0, 400)
}

function citationFor(quote: VocabularyQuote, selectedBy: "lookup" | "recall"): ExampleCitation {
    return {
        quoteId: quote.id,
        tier: quote.tier,
        work: quote.work,
        author: quote.author,
        dynasty: quote.dynasty,
        locator: quote.locator,
        sourceKey: quote.sourceKey,
        sourceUrl: quote.sourceUrl,
        sourceRevision: quote.sourceRevision,
        license: quote.license,
        poemVersion: quote.poemVersion,
        text: quote.text,
        verifiedAt: new Date().toISOString(),
        selectedBy,
    }
}

async function saveSelectedExample(input: {
    jobId: string
    entryId: string
    expectedRevision: number
    quote: VocabularyQuote
    selectedBy: "lookup" | "recall"
}): Promise<{ selected: boolean; reason?: string }> {
    return inGroupingTransaction(async (tx) => {
        const fresh = await tx.vocabularyEntry.findUnique({ where: { id: input.entryId } })
        if (
            !fresh ||
            fresh.revision !== input.expectedRevision ||
            fresh.exampleJobId !== input.jobId
        ) {
            return { selected: false, reason: "superseded" }
        }
        const senseId = await findSenseId(tx, fresh.termNorm, fresh.definitionNorm)
        if (senseId) await lockSenses(tx, [senseId])
        await tx.vocabularyEntry.update({
            where: { id: fresh.id },
            data: {
                exampleText: input.quote.text,
                exampleOrigin: "CORPUS",
                exampleCitation: citationFor(input.quote, input.selectedBy) as unknown as Prisma.InputJsonValue,
                exampleSelectedAt: new Date(),
                revision: { increment: 1 },
            },
        })
        if (senseId) await rebuildPublicCard(tx, senseId)
        return { selected: true }
    })
}

async function selectWithJudge(
    term: string,
    definition: string,
    candidates: QuoteCandidate[]
): Promise<QuoteCandidate | null> {
    if (candidates.length === 0) return null
    const decision = await chooseExample(term, definition, candidates)
    if (!decision || decision.confidence !== "high") return null
    return candidates.find((candidate) => candidate.id === decision.quoteId) ?? null
}

type ExamplePayload = { entryId: string; expectedRevision: number; version: string }

function readExamplePayload(payload: JobPayload): ExamplePayload | null {
    if (
        typeof payload.entryId !== "string" ||
        typeof payload.expectedRevision !== "number" ||
        typeof payload.version !== "string"
    ) return null
    return {
        entryId: payload.entryId,
        expectedRevision: payload.expectedRevision,
        version: payload.version,
    }
}

/**
 * 实测和人工评估共用的选句入口：课内 → 古籍 → 模型回忆后再核验。
 * 返回的永远是 VocabularyQuote 中的原句，不会返回模型输出文本。
 */
export async function findExampleQuote(
    term: string,
    definition: string,
    deadline = Number.POSITIVE_INFINITY
): Promise<{ quote: VocabularyQuote; selectedBy: "lookup" | "recall" } | null> {
    let selected: QuoteCandidate | null = null
    let selectedBy: "lookup" | "recall" = "lookup"
    const seen = new Set<string>()
    const budget = (): void => {
        if (Date.now() > deadline) throw new Error("JOB_BUDGET_EXCEEDED")
    }

    for (const tier of ["CLASSROOM", "CLASSIC"] as const) {
        budget()
        const candidates = await findQuotesByTerm(term, tier, EXAMPLE_MAX_CANDIDATES, definition)
        candidates.forEach((item) => seen.add(item.id))
        selected = await selectWithJudge(term, definition, candidates)
        if (selected) break
    }

    if (!selected) {
        budget()
        const recalled = await recallExamples(term, definition)
        const verified = (await verifyRecalledQuotes(recalled, term))
            .filter((quote) => !seen.has(quote.id))
        for (const tier of ["CLASSROOM", "CLASSIC"] as const) {
            budget()
            const tierCandidates = verified.filter((quote) => quote.tier === tier)
            selected = await selectWithJudge(term, definition, tierCandidates)
            if (selected) {
                selectedBy = "recall"
                break
            }
        }
    }

    if (!selected) return null
    const quote = await prisma.vocabularyQuote.findFirst({
        where: { id: selected.id, enabled: true },
    })
    return quote ? { quote, selectedBy } : null
}

async function processExample(job: VocabularyJob, deadline: number) {
    const payload = readExamplePayload(record(job.payload) ?? {})
    if (!payload) return { selected: false, reason: "invalid_payload" }
    const config = getVocabularyAiConfig()
    if (!config) throw new Error("AI_NOT_CONFIGURED")
    const entry = await prisma.vocabularyEntry.findUnique({ where: { id: payload.entryId } })
    if (
        !entry ||
        entry.revision !== payload.expectedRevision ||
        entry.exampleJobId !== job.id
    ) {
        return { selected: false, reason: "superseded" }
    }
    if (Array.from(entry.definition).length > 300) {
        return { selected: false, reason: "definition_too_long" }
    }

    const found = await findExampleQuote(entry.term, entry.definition, deadline)
    if (!found) return { selected: false, reason: "no_verified_match" }
    const { quote, selectedBy } = found
    const saved = await saveSelectedExample({
        jobId: job.id,
        entryId: entry.id,
        expectedRevision: payload.expectedRevision,
        quote,
        selectedBy,
    })
    return saved.selected
        ? { selected: true, quoteId: quote.id, tier: quote.tier, version: exampleVersionFor(config) }
        : saved
}

type DedupPayload = { aliasId: string; version: string }

function readDedupPayload(payload: JobPayload): DedupPayload | null {
    if (typeof payload.aliasId !== "string" || typeof payload.version !== "string") return null
    return { aliasId: payload.aliasId, version: payload.version }
}

async function processDedup(job: VocabularyJob, deadline: number) {
    const payload = readDedupPayload(record(job.payload) ?? {})
    if (!payload) return { merged: false, reason: "invalid_payload" }
    const config = getVocabularyAiConfig()
    if (!config) throw new Error("AI_NOT_CONFIGURED")
    // 版本记录用于审计；已排队任务由当前部署的代码重新判断，
    // 这样发布切换期间留下的旧版本任务不会因为版本号不同被直接丢弃。
    const currentVersion = semanticVersionFor(config)
    const alias = await prisma.vocabularySenseAlias.findUnique({
        where: { id: payload.aliasId },
        include: { sense: true },
    })
    if (!alias) return { merged: false, reason: "alias_missing" }
    if (alias.semanticVersion === currentVersion) {
        return { merged: false, reason: "already_checked" }
    }
    const entry = await prisma.vocabularyEntry.findFirst({
        where: {
            termNorm: alias.termNorm,
            definitionNorm: alias.definitionNorm,
            isPublic: true,
        },
        select: { term: true, definition: true },
    })
    if (!entry) return { merged: false, reason: "not_public" }

    const all = (await listPublicCandidateDefinitions(entry.term))
        .filter((candidate) => candidate.id !== alias.senseId)
    let matched: string | null = null
    for (let offset = 0; offset < all.length; offset += 20) {
        if (Date.now() > deadline) throw new Error("JOB_BUDGET_EXCEEDED")
        const chunk = all.slice(offset, offset + 20)
        const decision = await chooseEquivalentSense(entry.term, entry.definition, chunk)
        if (decision && decision.confidence === "high" && chunk.some((item) => item.id === decision.senseId)) {
            matched = decision.senseId
            break
        }
    }

    if (!matched) {
        await prisma.vocabularySenseAlias.updateMany({
            where: { id: alias.id, senseId: alias.senseId },
            data: { semanticVersion: currentVersion, semanticCheckedAt: new Date() },
        })
        return { merged: false }
    }

    const targetId = matched
    const outcome = await inGroupingTransaction(async (tx) => {
        await lockSenses(tx, [alias.senseId, targetId])
        const fresh = await tx.vocabularySenseAlias.findUnique({ where: { id: alias.id } })
        if (!fresh || fresh.senseId !== alias.senseId) {
            return { merged: false, reason: "alias_moved" }
        }
        const target = await tx.vocabularySense.findUnique({
            where: { id: targetId },
            include: { publicCard: { select: { senseId: true } } },
        })
        if (!target?.publicCard) return { merged: false, reason: "target_no_longer_public" }
        await tx.vocabularySenseAlias.update({
            where: { id: alias.id },
            data: {
                senseId: targetId,
                semanticVersion: currentVersion,
                semanticCheckedAt: new Date(),
            },
        })
        await rebuildPublicCard(tx, targetId)
        await rebuildPublicCard(tx, alias.senseId)
        await cleanupUnusedSense(tx, alias.senseId)
        return { merged: true, targetSenseId: targetId }
    })
    return outcome
}

export async function claimJob(): Promise<VocabularyJob | null> {
    return prisma.$transaction(async (tx) => {
        // 只锁定一行并跳过已被其它 worker 锁住的候选；随后用 Prisma 的类型化更新领取。
        const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
            SELECT "id"
            FROM "vocabulary_jobs"
            WHERE "attempts" < "maxAttempts"
              AND (
                ("status" = 'PENDING'::"VocabularyJobStatus" AND "runAt" <= NOW())
                OR ("status" = 'RUNNING'::"VocabularyJobStatus" AND "leaseUntil" < NOW())
              )
            ORDER BY "runAt" ASC, "createdAt" ASC
            FOR UPDATE SKIP LOCKED
            LIMIT 1
        `)
        const next = rows[0]
        if (!next) return null
        return tx.vocabularyJob.update({
            where: { id: next.id },
            data: {
                status: "RUNNING",
                leaseUntil: new Date(Date.now() + LEASE_MS),
                attempts: { increment: 1 },
            },
        })
    })
}

async function finishJob(job: VocabularyJob, result: unknown): Promise<void> {
    await prisma.vocabularyJob.updateMany({
        where: { id: job.id, status: "RUNNING" },
        data: {
            status: "SUCCEEDED",
            leaseUntil: null,
            lastError: null,
            result: result as Prisma.InputJsonValue,
        },
    })
}

async function failJob(job: VocabularyJob, error: unknown): Promise<void> {
    const message = errorSummary(error)
    const terminal = job.attempts >= job.maxAttempts
    const waitSeconds = Math.min(300, 5 * (2 ** Math.max(0, job.attempts - 1)))
    await prisma.vocabularyJob.updateMany({
        where: { id: job.id, status: "RUNNING" },
        data: terminal
            ? { status: "FAILED", leaseUntil: null, lastError: message }
            : {
                status: "PENDING",
                leaseUntil: null,
                lastError: message,
                runAt: new Date(Date.now() + waitSeconds * 1000),
            },
    })
}

/** 领取并处理一个任务。返回 false 表示当前队列为空。 */
export async function runOneJob(): Promise<boolean> {
    const job = await claimJob()
    if (!job) return false
    const configured = Number(process.env.VOCAB_JOB_TIMEOUT_MS ?? 70000)
    const timeout = Number.isFinite(configured) && configured >= 5000 ? configured : 70000
    const deadline = Date.now() + timeout
    try {
        const payload = record(job.payload) ?? {}
        const result =
            job.kind === "SELECT_EXAMPLE"
                ? await processExample(job, deadline)
                : await processDedup(job, deadline)
        await finishJob(job, result)
        console.log(`[vocabulary-worker] ${job.kind} ${job.id}: ${JSON.stringify(result)}`)
    } catch (error) {
        await failJob(job, error)
        console.error(`[vocabulary-worker] ${job.kind} ${job.id} failed: ${errorSummary(error)}`)
    }
    return true
}

/** 回收租约已失效且没有重试次数的旧任务，防止进程反复崩溃时永久占着 RUNNING。 */
export async function failExhaustedLeases(): Promise<number> {
    const expired = await prisma.vocabularyJob.findMany({
        where: { status: "RUNNING", leaseUntil: { lt: new Date() } },
        select: { id: true, attempts: true, maxAttempts: true },
    })
    const exhausted = expired
        .filter((job) => job.attempts >= job.maxAttempts)
        .map((job) => job.id)
    if (exhausted.length === 0) return 0
    const result = await prisma.vocabularyJob.updateMany({
        where: { id: { in: exhausted }, status: "RUNNING" },
        data: {
            status: "FAILED",
            leaseUntil: null,
            lastError: "lease expired after max attempts",
        },
    })
    return result.count
}
