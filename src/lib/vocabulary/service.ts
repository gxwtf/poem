import { Prisma, type VocabularyJob, type VocabularyNotebook, type VocabularyPublicCard } from "@prisma/client"
import prisma from "@/lib/prisma"
import {
    asCitation,
    VOCAB_LIMITS,
    type EntryDTO,
    type ExampleJobDTO,
    type NotebookDTO,
    type PublicCardDTO,
    type PublicCitation,
    type PublicListResult,
} from "./model"
import {
    buildTermSortKey,
    cleanDisplayText,
    normalizeDefinition,
    normalizeTerm,
} from "./normalize"
import {
    exampleVersionFor,
    getVocabularyAiConfig,
    isVocabularyAiConfigured,
    semanticVersionFor,
} from "./config"

type Tx = Prisma.TransactionClient

export class VocabularyError extends Error {
    constructor(
        message: string,
        public readonly status: number,
        public readonly code: string
    ) {
        super(message)
        this.name = "VocabularyError"
    }
}

function inputError(message: string): never {
    throw new VocabularyError(message, 400, "INVALID_INPUT")
}

function notFound(): never {
    throw new VocabularyError("未找到该内容", 404, "NOT_FOUND")
}

function checkedText(value: unknown, label: string, max: number, required = true): string {
    if (typeof value !== "string") inputError(`${label}格式不正确`)
    const text = cleanDisplayText(value)
    if (required && !text) inputError(`请填写${label}`)
    if (Array.from(text).length > max) inputError(`${label}不能超过 ${max} 字`)
    return text
}

function checkedVisibility(value: unknown): boolean {
    if (value === undefined) return true
    if (typeof value !== "boolean") inputError("公开设置格式不正确")
    return value
}

type ExampleInput =
    | { mode: "none" }
    | { mode: "manual"; text: string }
    | { mode: "auto" }

function parseExampleInput(value: unknown): ExampleInput | undefined {
    if (value === undefined) return undefined
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        inputError("例句设置格式不正确")
    }
    const mode = (value as { mode?: unknown }).mode
    if (mode === "none") return { mode: "none" }
    if (mode === "auto") return { mode: "auto" }
    if (mode === "manual") {
        return {
            mode: "manual",
            text: checkedText((value as { text?: unknown }).text, "例句", VOCAB_LIMITS.manualExample),
        }
    }
    inputError("例句设置格式不正确")
}

function requireExampleAutoAvailable(): void {
    if (!isVocabularyAiConfigured()) {
        throw new VocabularyError("自动选句尚未配置，请先手动填写或不提供例句", 503, "AI_NOT_CONFIGURED")
    }
}

function isRetryable(error: unknown): boolean {
    if (error instanceof Prisma.PrismaClientKnownRequestError) {
        return error.code === "P2034" || error.code === "P2002"
    }
    return false
}

/** 分组相关的写事务统一使用可串行化隔离；产生序列化冲突时重新读取并重试。 */
export async function inGroupingTransaction<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
    let lastError: unknown
    for (let attempt = 0; attempt < 4; attempt += 1) {
        try {
            return await prisma.$transaction(fn, {
                isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
            })
        } catch (error) {
            lastError = error
            if (!isRetryable(error) || attempt === 3) throw error
        }
    }
    throw lastError
}

export async function lockSenses(tx: Tx, senseIds: string[]): Promise<void> {
    const ids = [...new Set(senseIds)].sort()
    for (const id of ids) {
        await tx.$queryRaw`SELECT "id" FROM "vocabulary_senses" WHERE "id" = ${id} FOR UPDATE`
    }
}

async function resolveAlias(
    tx: Tx,
    termNorm: string,
    definitionNorm: string,
    anchorDefinition: string
) {
    const existing = await tx.vocabularySenseAlias.findUnique({
        where: { termNorm_definitionNorm: { termNorm, definitionNorm } },
    })
    if (existing) return existing

    const sense = await tx.vocabularySense.create({
        data: {
            termNorm,
            anchorDefinition,
            anchorDefinitionNorm: definitionNorm,
        },
    })
    return tx.vocabularySenseAlias.create({
        data: { senseId: sense.id, termNorm, definitionNorm },
    })
}

export async function findSenseId(tx: Tx, termNorm: string, definitionNorm: string): Promise<string | null> {
    const alias = await tx.vocabularySenseAlias.findUnique({
        where: { termNorm_definitionNorm: { termNorm, definitionNorm } },
        select: { senseId: true },
    })
    return alias?.senseId ?? null
}

function jsonInput(value: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
    if (value === null || value === undefined) return Prisma.DbNull
    return value as Prisma.InputJsonValue
}

/**
 * 只读公开成员重建一个组的卡片。调用方必须已在事务里锁住该组。
 * 现任代表仍公开且属于本组时保持不变；否则按首次公开时间、ID 找下一位。
 */
export async function rebuildPublicCard(tx: Tx, senseId: string): Promise<void> {
    await tx.$queryRaw`SELECT "id" FROM "vocabulary_senses" WHERE "id" = ${senseId} FOR UPDATE`

    const rows = await tx.$queryRaw<Array<{ id: string }>>(Prisma.sql`
        SELECT DISTINCT e."id", e."publishedAt"
        FROM "vocabulary_entries" e
        JOIN "vocabulary_sense_aliases" a
          ON a."termNorm" = e."termNorm" AND a."definitionNorm" = e."definitionNorm"
        WHERE a."senseId" = ${senseId} AND e."isPublic" = true
        ORDER BY e."publishedAt" ASC NULLS LAST, e."id" ASC
    `)
    const current = await tx.vocabularyPublicCard.findUnique({
        where: { senseId },
        select: { entryId: true },
    })
    const stillEligible = current && rows.some((row) => row.id === current.entryId)
    const entryId = stillEligible ? current.entryId : rows[0]?.id

    if (!entryId) {
        await tx.vocabularyPublicCard.deleteMany({ where: { senseId } })
        return
    }

    const entry = await tx.vocabularyEntry.findUnique({ where: { id: entryId } })
    if (!entry || !entry.isPublic) {
        await tx.vocabularyPublicCard.deleteMany({ where: { senseId } })
        return
    }
    const card = {
        entryId: entry.id,
        term: entry.term,
        termNorm: entry.termNorm,
        termSortKey: entry.termSortKey,
        definition: entry.definition,
        definitionNorm: entry.definitionNorm,
        exampleText: entry.exampleText,
        exampleOrigin: entry.exampleOrigin,
        exampleCitation: jsonInput(entry.exampleCitation),
    }
    await tx.vocabularyPublicCard.upsert({
        where: { senseId },
        create: { senseId, ...card },
        update: card,
    })
}

/** 没有行再引用该组时回收；只删组，不删任何用户行。 */
export async function cleanupUnusedSense(tx: Tx, senseId: string | null): Promise<void> {
    if (!senseId) return
    const aliases = await tx.vocabularySenseAlias.findMany({
        where: { senseId },
        select: { termNorm: true, definitionNorm: true },
    })
    if (aliases.length === 0) {
        await tx.vocabularySense.deleteMany({ where: { id: senseId } })
        return
    }
    const used = await tx.vocabularyEntry.findFirst({
        where: {
            OR: aliases.map((alias) => ({
                termNorm: alias.termNorm,
                definitionNorm: alias.definitionNorm,
            })),
        },
        select: { id: true },
    })
    if (!used) await tx.vocabularySense.delete({ where: { id: senseId } }).catch(() => undefined)
}

function semanticJobKey(aliasId: string, version: string): string {
    return `dedup:${aliasId}:${version}`
}

function exampleJobKey(entryId: string, revision: number): string {
    return `example:${entryId}:${revision}`
}

const EXAMPLE_ACTIVE_LIMIT = 3
const EXAMPLE_RECENT_LIMIT = 20
const EXAMPLE_RETRY_COOLDOWN_MS = 15_000
const DEDUP_RECENT_LIMIT = 60

async function ensureSemanticJob(
    tx: Tx,
    aliasId: string,
    version: string,
    ownerId: number
): Promise<void> {
    if (!getVocabularyAiConfig()) return
    const dedupeKey = semanticJobKey(aliasId, version)
    const existing = await tx.vocabularyJob.findUnique({ where: { dedupeKey }, select: { id: true } })
    if (existing) return
    const recent = await tx.vocabularyJob.count({
        where: {
            ownerId,
            kind: "DEDUP_ALIAS",
            createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
        },
    })
    // 自动语义判断可以延迟或放弃，不能因为批量新增词条而无限调用模型。
    if (recent >= DEDUP_RECENT_LIMIT) return
    await tx.vocabularyJob.create({
        data: {
            ownerId,
            kind: "DEDUP_ALIAS",
            dedupeKey,
            payload: { aliasId, version },
            maxAttempts: 4,
        },
    })
}

async function ensureExampleJob(
    tx: Tx,
    entry: { id: string; revision: number },
    retryFailed: boolean,
    ownerId: number
): Promise<VocabularyJob> {
    const config = getVocabularyAiConfig()
    if (!config) throw new VocabularyError("自动选句尚未配置", 503, "AI_NOT_CONFIGURED")
    const version = exampleVersionFor(config)
    const dedupeKey = exampleJobKey(entry.id, entry.revision)
    let job = await tx.vocabularyJob.findUnique({ where: { dedupeKey } })
    if (!job) {
        const [active, recent] = await Promise.all([
            tx.vocabularyJob.count({
                where: {
                    ownerId,
                    kind: "SELECT_EXAMPLE",
                    status: { in: ["PENDING", "RUNNING"] },
                },
            }),
            tx.vocabularyJob.count({
                where: {
                    ownerId,
                    kind: "SELECT_EXAMPLE",
                    createdAt: { gte: new Date(Date.now() - 10 * 60 * 1000) },
                },
            }),
        ])
        if (active >= EXAMPLE_ACTIVE_LIMIT) {
            throw new VocabularyError("正在选句的任务较多，请稍后再试", 429, "EXAMPLE_QUEUE_LIMIT")
        }
        if (recent >= EXAMPLE_RECENT_LIMIT) {
            throw new VocabularyError("自动选句使用得太频繁，请稍后再试", 429, "EXAMPLE_RATE_LIMIT")
        }
        job = await tx.vocabularyJob.create({
            data: {
                ownerId,
                kind: "SELECT_EXAMPLE",
                dedupeKey,
                payload: { entryId: entry.id, expectedRevision: entry.revision, version },
                maxAttempts: 3,
            },
        })
    } else if (
        retryFailed &&
        (job.status === "FAILED" || (
            job.status === "SUCCEEDED" &&
            job.result !== null &&
            typeof job.result === "object" &&
            !Array.isArray(job.result) &&
            (job.result as { selected?: unknown }).selected === false
        ))
    ) {
        if (Date.now() - job.updatedAt.getTime() < EXAMPLE_RETRY_COOLDOWN_MS) {
            throw new VocabularyError("请稍后再试自动选句", 429, "EXAMPLE_RETRY_COOLDOWN")
        }
        const active = await tx.vocabularyJob.count({
            where: {
                ownerId,
                kind: "SELECT_EXAMPLE",
                status: { in: ["PENDING", "RUNNING"] },
            },
        })
        if (active >= EXAMPLE_ACTIVE_LIMIT) {
            throw new VocabularyError("正在选句的任务较多，请稍后再试", 429, "EXAMPLE_QUEUE_LIMIT")
        }
        job = await tx.vocabularyJob.update({
            where: { id: job.id },
            data: {
                status: "PENDING",
                attempts: 0,
                runAt: new Date(),
                leaseUntil: null,
                lastError: null,
                result: Prisma.DbNull,
            },
        })
    }
    return job
}

async function cancelPendingExampleJob(tx: Tx, jobId: string | null): Promise<void> {
    if (!jobId) return
    await tx.vocabularyJob.updateMany({
        where: { id: jobId, kind: "SELECT_EXAMPLE", status: "PENDING" },
        data: { status: "CANCELLED", leaseUntil: null },
    })
}

function jobDto(job: VocabularyJob | null | undefined): ExampleJobDTO | null {
    if (!job) return null
    const result = job.result && typeof job.result === "object" && !Array.isArray(job.result)
        ? job.result as { selected?: unknown }
        : null
    return {
        id: job.id,
        status: job.status,
        selected: typeof result?.selected === "boolean" ? result.selected : null,
    }
}

function toNotebookDto(row: VocabularyNotebook & { _count?: { entries: number } }): NotebookDTO {
    return {
        id: row.id,
        title: row.title,
        description: row.description,
        isDefault: row.isDefault,
        ...(row._count ? { entryCount: row._count.entries } : {}),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    }
}

function toEntryDto(
    row: {
        id: string
        term: string
        definition: string
        exampleText: string | null
        exampleOrigin: EntryDTO["exampleOrigin"]
        exampleCitation: Prisma.JsonValue | null
        isPublic: boolean
        revision: number
        createdAt: Date
        updatedAt: Date
    },
    job?: VocabularyJob | null
): EntryDTO {
    return {
        id: row.id,
        term: row.term,
        definition: row.definition,
        exampleText: row.exampleText,
        exampleOrigin: row.exampleOrigin,
        citation: asCitation(row.exampleCitation),
        isPublic: row.isPublic,
        revision: row.revision,
        exampleJob: jobDto(job),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
    }
}

function toPublicCardDto(row: VocabularyPublicCard): PublicCardDTO {
    return {
        senseId: row.senseId,
        entryId: row.entryId,
        term: row.term,
        definition: row.definition,
        exampleText: row.exampleText,
        exampleOrigin: row.exampleOrigin,
        citation: asCitation(row.exampleCitation),
    }
}

export async function getOrCreateDefaultNotebook(userId: number): Promise<NotebookDTO> {
    const current = await prisma.vocabularyNotebook.findFirst({
        where: { ownerId: userId, isDefault: true },
    })
    if (current) return toNotebookDto(current)
    try {
        const created = await prisma.$transaction(async (tx) => {
            const again = await tx.vocabularyNotebook.findFirst({
                where: { ownerId: userId, isDefault: true },
            })
            if (again) return again
            return tx.vocabularyNotebook.create({
                data: { ownerId: userId, title: "我的积累本", description: "", isDefault: true },
            })
        }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable })
        return toNotebookDto(created)
    } catch (error) {
        // 另一请求创建了默认本：部分唯一索引报冲突，读取已提交的那本即可。
        const raced = await prisma.vocabularyNotebook.findFirst({
            where: { ownerId: userId, isDefault: true },
        })
        if (raced) return toNotebookDto(raced)
        throw error
    }
}

export async function listNotebooks(userId: number): Promise<NotebookDTO[]> {
    await getOrCreateDefaultNotebook(userId)
    const rows = await prisma.vocabularyNotebook.findMany({
        where: { ownerId: userId },
        include: { _count: { select: { entries: true } } },
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
    })
    return rows.map(toNotebookDto)
}

export async function createNotebook(userId: number, input: { title?: unknown; description?: unknown }) {
    await getOrCreateDefaultNotebook(userId)
    const count = await prisma.vocabularyNotebook.count({ where: { ownerId: userId } })
    if (count >= 50) throw new VocabularyError("积累本数量已达上限", 400, "NOTEBOOK_LIMIT")
    const title = checkedText(input.title, "标题", VOCAB_LIMITS.notebookTitle)
    const description = checkedText(input.description ?? "", "描述", VOCAB_LIMITS.notebookDescription, false)
    const row = await prisma.vocabularyNotebook.create({
        data: { ownerId: userId, title, description },
    })
    return toNotebookDto(row)
}

export async function updateNotebook(
    userId: number,
    notebookId: string,
    input: { title?: unknown; description?: unknown }
) {
    const current = await prisma.vocabularyNotebook.findFirst({
        where: { id: notebookId, ownerId: userId },
    })
    if (!current) notFound()
    const data: Prisma.VocabularyNotebookUpdateInput = {}
    if (input.title !== undefined) data.title = checkedText(input.title, "标题", VOCAB_LIMITS.notebookTitle)
    if (input.description !== undefined) {
        data.description = checkedText(input.description, "描述", VOCAB_LIMITS.notebookDescription, false)
    }
    const row = await prisma.vocabularyNotebook.update({ where: { id: notebookId }, data })
    return toNotebookDto(row)
}

export async function deleteNotebook(userId: number, notebookId: string): Promise<void> {
    await inGroupingTransaction(async (tx) => {
        const notebook = await tx.vocabularyNotebook.findFirst({
            where: { id: notebookId, ownerId: userId },
            include: { entries: { select: { termNorm: true, definitionNorm: true } } },
        })
        if (!notebook) notFound()
        if (notebook.isDefault) {
            throw new VocabularyError("默认积累本不能删除", 400, "DEFAULT_NOTEBOOK")
        }
        const senses = new Set<string>()
        for (const entry of notebook.entries) {
            const senseId = await findSenseId(tx, entry.termNorm, entry.definitionNorm)
            if (senseId) senses.add(senseId)
        }
        await lockSenses(tx, [...senses])
        await tx.vocabularyNotebook.delete({ where: { id: notebookId } })
        for (const senseId of [...senses].sort()) await rebuildPublicCard(tx, senseId)
        for (const senseId of [...senses].sort()) await cleanupUnusedSense(tx, senseId)
    })
}

export async function listEntries(
    userId: number,
    notebookId: string,
    filters: { term?: string | null; definition?: string | null; sort?: string | null } = {}
): Promise<EntryDTO[]> {
    const notebook = await prisma.vocabularyNotebook.findFirst({
        where: { id: notebookId, ownerId: userId },
        select: { id: true },
    })
    if (!notebook) notFound()
    const where: Prisma.VocabularyEntryWhereInput = { notebookId }
    const termFilter = filters.term ? normalizeTerm(filters.term) : ""
    const definitionFilter = filters.definition ? normalizeDefinition(filters.definition) : ""
    const and: Prisma.VocabularyEntryWhereInput[] = []
    if (termFilter) and.push({ termNorm: { contains: escapeLike(termFilter) } })
    if (definitionFilter) and.push({ definitionNorm: { contains: escapeLike(definitionFilter) } })
    if (and.length) where.AND = and
    const sort = filters.sort === "updated" ? "updated" : "term"
    const rows = await prisma.vocabularyEntry.findMany({
        where,
        orderBy: sort === "term"
            ? [{ termSortKey: "asc" }, { id: "asc" }]
            : [{ updatedAt: "desc" }, { id: "desc" }],
    })
    const jobs = await prisma.vocabularyJob.findMany({
        where: { id: { in: rows.map((row) => row.exampleJobId).filter((id): id is string => !!id) } },
    })
    const byId = new Map(jobs.map((job) => [job.id, job]))
    return rows.map((row) => toEntryDto(row, row.exampleJobId ? byId.get(row.exampleJobId) : null))
}

type CreateEntryInput = {
    term?: unknown
    definition?: unknown
    isPublic?: unknown
    example?: unknown
}

export async function createEntry(userId: number, notebookId: string, input: CreateEntryInput) {
    const term = checkedText(input.term, "字词", VOCAB_LIMITS.term)
    const definition = checkedText(input.definition, "释义", VOCAB_LIMITS.definition)
    const isPublic = checkedVisibility(input.isPublic)
    const example = parseExampleInput(input.example) ?? { mode: "none" as const }
    if (example.mode === "auto") requireExampleAutoAvailable()
    const termNorm = normalizeTerm(term)
    const definitionNorm = normalizeDefinition(definition)
    if (!termNorm || !definitionNorm) inputError("字词和释义不能为空")
    const config = getVocabularyAiConfig()
    const semanticVersion = config ? semanticVersionFor(config) : null

    return inGroupingTransaction(async (tx) => {
        const notebook = await tx.vocabularyNotebook.findFirst({
            where: { id: notebookId, ownerId: userId },
            select: { id: true },
        })
        if (!notebook) notFound()
        const alias = await resolveAlias(tx, termNorm, definitionNorm, definition)
        const now = new Date()
        let entry = await tx.vocabularyEntry.create({
            data: {
                notebookId,
                term,
                termNorm,
                termSortKey: buildTermSortKey(term),
                definition,
                definitionNorm,
                isPublic,
                publishedAt: isPublic ? now : null,
                ...(example.mode === "manual"
                    ? { exampleText: example.text, exampleOrigin: "MANUAL" as const, exampleSelectedAt: now }
                    : {}),
            },
        })
        await lockSenses(tx, [alias.senseId])
        if (isPublic) {
            await rebuildPublicCard(tx, alias.senseId)
            if (semanticVersion && alias.semanticVersion !== semanticVersion) {
                await ensureSemanticJob(tx, alias.id, semanticVersion, userId)
            }
        }
        let job: VocabularyJob | null = null
        if (example.mode === "auto") {
            job = await ensureExampleJob(tx, entry, false, userId)
            entry = await tx.vocabularyEntry.update({
                where: { id: entry.id },
                data: { exampleJobId: job.id },
            })
        }
        return toEntryDto(entry, job)
    })
}

type UpdateEntryInput = {
    term?: unknown
    definition?: unknown
    isPublic?: unknown
    example?: unknown
    expectedRevision?: unknown
}

export async function updateEntry(userId: number, entryId: string, input: UpdateEntryInput) {
    const exampleInput = parseExampleInput(input.example)
    if (exampleInput?.mode === "auto") requireExampleAutoAvailable()
    if (input.term !== undefined) checkedText(input.term, "字词", VOCAB_LIMITS.term)
    if (input.definition !== undefined) checkedText(input.definition, "释义", VOCAB_LIMITS.definition)
    if (input.isPublic !== undefined && typeof input.isPublic !== "boolean") {
        inputError("公开设置格式不正确")
    }
    const expectedRevision =
        typeof input.expectedRevision === "number" && Number.isInteger(input.expectedRevision)
            ? input.expectedRevision
            : null
    const config = getVocabularyAiConfig()
    const semanticVersion = config ? semanticVersionFor(config) : null

    return inGroupingTransaction(async (tx) => {
        const old = await tx.vocabularyEntry.findFirst({
            where: { id: entryId, notebook: { ownerId: userId } },
        })
        if (!old) notFound()
        if (expectedRevision !== null && expectedRevision !== old.revision) {
            throw new VocabularyError("内容已被更新，请刷新后重试", 409, "REVISION_CONFLICT")
        }

        const nextTerm = input.term !== undefined
            ? checkedText(input.term, "字词", VOCAB_LIMITS.term)
            : old.term
        const nextDefinition = input.definition !== undefined
            ? checkedText(input.definition, "释义", VOCAB_LIMITS.definition)
            : old.definition
        const termNorm = normalizeTerm(nextTerm)
        const definitionNorm = normalizeDefinition(nextDefinition)
        if (!termNorm || !definitionNorm) inputError("字词和释义不能为空")
        // 连只改标点或措辞也算编辑：原文要更新，例句也不能在未确认时继续沿用。
        const contentChanged = nextTerm !== old.term || nextDefinition !== old.definition
        const visibilityChanged = input.isPublic !== undefined && input.isPublic !== old.isPublic
        const nextPublic = typeof input.isPublic === "boolean" ? input.isPublic : old.isPublic
        const oldSenseId = await findSenseId(tx, old.termNorm, old.definitionNorm)
        const oldAlias = oldSenseId
            ? await tx.vocabularySenseAlias.findUnique({
                where: {
                    termNorm_definitionNorm: {
                        termNorm: old.termNorm,
                        definitionNorm: old.definitionNorm,
                    },
                },
                select: { id: true },
            })
            : null

        let aliasId: string | null = oldAlias?.id ?? null
        let senseId = oldSenseId
        if (contentChanged) {
            const alias = await resolveAlias(tx, termNorm, definitionNorm, nextDefinition)
            aliasId = alias.id
            senseId = alias.senseId
        }
        if (oldSenseId || senseId) await lockSenses(tx, [oldSenseId ?? "", senseId ?? ""].filter(Boolean))

        const data: Prisma.VocabularyEntryUpdateInput = {}
        let revisionChanged = false
        if (contentChanged) {
            data.term = nextTerm
            data.termNorm = termNorm
            data.termSortKey = buildTermSortKey(nextTerm)
            data.definition = nextDefinition
            data.definitionNorm = definitionNorm
            revisionChanged = true
        }
        if (visibilityChanged) {
            data.isPublic = nextPublic
            if (nextPublic && !old.publishedAt) data.publishedAt = new Date()
        }

        let nextJobId = old.exampleJobId
        const needsCancel = contentChanged || (exampleInput !== undefined && exampleInput.mode !== "auto")
        if (needsCancel) {
            await cancelPendingExampleJob(tx, nextJobId)
            nextJobId = null
            if (old.exampleJobId || old.exampleJobId !== null) data.exampleJobId = null
        }

        let exampleChanged = false
        if (contentChanged) {
            // 释义变了，旧例句可能不再证明这个含义；不允许原样继承。
            data.exampleText = null
            data.exampleOrigin = "NONE"
            data.exampleCitation = Prisma.DbNull
            data.exampleSelectedAt = null
            data.exampleJobId = null
            nextJobId = null
            exampleChanged = true
        }
        if (exampleInput?.mode === "none") {
            data.exampleText = null
            data.exampleOrigin = "NONE"
            data.exampleCitation = Prisma.DbNull
            data.exampleSelectedAt = null
            data.exampleJobId = null
            exampleChanged = true
        } else if (exampleInput?.mode === "manual") {
            data.exampleText = exampleInput.text
            data.exampleOrigin = "MANUAL"
            data.exampleCitation = Prisma.DbNull
            data.exampleSelectedAt = new Date()
            data.exampleJobId = null
            exampleChanged = true
        }
        if (revisionChanged || exampleChanged) {
            data.revision = old.revision + 1
        }

        let entry = await tx.vocabularyEntry.update({ where: { id: entryId }, data })

        if (exampleInput?.mode === "auto") {
            const job = await ensureExampleJob(tx, entry, true, userId)
            entry = await tx.vocabularyEntry.update({
                where: { id: entry.id },
                data: { exampleJobId: job.id },
            })
            nextJobId = job.id
        }

        if (visibilityChanged || contentChanged || exampleChanged) {
            if (oldSenseId) await rebuildPublicCard(tx, oldSenseId)
            if (senseId && senseId !== oldSenseId) await rebuildPublicCard(tx, senseId)
        }
        if (nextPublic && semanticVersion && aliasId) {
            const alias = await tx.vocabularySenseAlias.findUnique({
                where: { id: aliasId },
                select: { semanticVersion: true },
            })
            if (alias && alias.semanticVersion !== semanticVersion) {
                await ensureSemanticJob(tx, aliasId, semanticVersion, userId)
            }
        }
        if (contentChanged && oldSenseId) await cleanupUnusedSense(tx, oldSenseId)

        const job = nextJobId
            ? await tx.vocabularyJob.findUnique({ where: { id: nextJobId } })
            : null
        return toEntryDto(entry, job)
    })
}

export async function deleteEntry(userId: number, entryId: string): Promise<void> {
    await inGroupingTransaction(async (tx) => {
        const old = await tx.vocabularyEntry.findFirst({
            where: { id: entryId, notebook: { ownerId: userId } },
        })
        if (!old) notFound()
        const senseId = await findSenseId(tx, old.termNorm, old.definitionNorm)
        if (senseId) await lockSenses(tx, [senseId])
        await cancelPendingExampleJob(tx, old.exampleJobId)
        await tx.vocabularyEntry.delete({ where: { id: entryId } })
        if (senseId) {
            await rebuildPublicCard(tx, senseId)
            await cleanupUnusedSense(tx, senseId)
        }
    })
}

export async function requestAutoExample(userId: number, entryId: string) {
    requireExampleAutoAvailable()
    return inGroupingTransaction(async (tx) => {
        const old = await tx.vocabularyEntry.findFirst({
            where: { id: entryId, notebook: { ownerId: userId } },
        })
        if (!old) notFound()
        if (Array.from(old.definition).length > VOCAB_LIMITS.autoExampleDefinition) {
            throw new VocabularyError(
                `自动选句要求释义不超过 ${VOCAB_LIMITS.autoExampleDefinition} 字，请精简释义或手动填写例句`,
                400,
                "DEFINITION_TOO_LONG"
            )
        }
        const job = await ensureExampleJob(tx, old, true, userId)
        const entry = await tx.vocabularyEntry.update({
            where: { id: old.id },
            data: { exampleJobId: job.id },
        })
        return { entry: toEntryDto(entry, job), job: jobDto(job) }
    })
}

export async function getEntryExampleJob(userId: number, entryId: string): Promise<ExampleJobDTO | null> {
    const entry = await prisma.vocabularyEntry.findFirst({
        where: { id: entryId, notebook: { ownerId: userId } },
        select: { exampleJobId: true },
    })
    if (!entry) notFound()
    if (!entry.exampleJobId) return null
    const job = await prisma.vocabularyJob.findUnique({ where: { id: entry.exampleJobId } })
    return jobDto(job)
}

function encodeCursor(sortKey: string, senseId: string): string {
    return Buffer.from(JSON.stringify({ sortKey, senseId }), "utf8").toString("base64url")
}

function decodeCursor(value: string | null): { sortKey: string; senseId: string } | null {
    if (!value) return null
    try {
        const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"))
        if (typeof parsed?.sortKey === "string" && typeof parsed?.senseId === "string") {
            return { sortKey: parsed.sortKey, senseId: parsed.senseId }
        }
    } catch {
        // 无效游标按第一页处理，不把内部结构返回到错误里。
    }
    return null
}

function escapeLike(value: string): string {
    return value.replace(/[\\%_]/g, (char) => `\\${char}`)
}

export async function listPublicCards(input: {
    term?: string | null
    definition?: string | null
    cursor?: string | null
    limit?: number | null
}): Promise<PublicListResult> {
    const termFilter = input.term ? normalizeTerm(input.term) : ""
    const definitionFilter = input.definition ? normalizeDefinition(input.definition) : ""
    const limit = Math.max(1, Math.min(VOCAB_LIMITS.pageSizeMax, input.limit ?? 24))
    const cursor = decodeCursor(input.cursor ?? null)
    const and: Prisma.VocabularyPublicCardWhereInput[] = []
    if (termFilter) and.push({ termNorm: { contains: escapeLike(termFilter) } })
    if (definitionFilter) and.push({ definitionNorm: { contains: escapeLike(definitionFilter) } })
    if (cursor) {
        and.push({
            OR: [
                { termSortKey: { gt: cursor.sortKey } },
                { termSortKey: cursor.sortKey, senseId: { gt: cursor.senseId } },
            ],
        })
    }
    const rows = await prisma.vocabularyPublicCard.findMany({
        where: and.length ? { AND: and } : undefined,
        orderBy: [{ termSortKey: "asc" }, { senseId: "asc" }],
        take: limit + 1,
    })
    const hasMore = rows.length > limit
    const page = hasMore ? rows.slice(0, limit) : rows
    const last = page.at(-1)
    return {
        items: page.map(toPublicCardDto),
        nextCursor: hasMore && last ? encodeCursor(last.termSortKey, last.senseId) : null,
    }
}

/** 运维命令：从行和别名重算所有公开卡片，不修改用户原文。 */
export async function rebuildAllPublicCards(): Promise<number> {
    const senses = await prisma.vocabularySense.findMany({ select: { id: true }, orderBy: { id: "asc" } })
    let count = 0
    for (let offset = 0; offset < senses.length; offset += 100) {
        const batch = senses.slice(offset, offset + 100)
        await inGroupingTransaction(async (tx) => {
            await lockSenses(tx, batch.map((sense) => sense.id))
            for (const sense of batch) {
                await rebuildPublicCard(tx, sense.id)
                count += 1
            }
        })
    }
    return count
}

export type { PublicCitation }
