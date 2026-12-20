import { readFile } from "node:fs/promises"
import path from "node:path"
import { loadEnvConfig } from "@next/env"
import prisma from "@/lib/prisma"
import { exampleVersionFor, getVocabularyAiConfig } from "@/lib/vocabulary/config"
import { findExampleQuote } from "@/lib/vocabulary/worker"

loadEnvConfig(process.cwd())

type EvalCase = {
    id: string
    term: string
    definition: string
    expect: { tier?: "CLASSROOM" | "CLASSIC"; containsAny?: string[]; abstain?: boolean }
}

async function main() {
    const config = getVocabularyAiConfig()
    if (!config) throw new Error("未配置 AI_BASE_URL / AI_API_KEY，不能运行评估")
    const corpusCount = await prisma.vocabularyQuote.count({ where: { enabled: true } })
    if (corpusCount === 0) throw new Error("语料为空，请先运行 pnpm run vocab:corpus")
    const cases = JSON.parse(
        await readFile(path.join(process.cwd(), "scripts", "vocabulary-eval", "cases.json"), "utf8")
    ) as EvalCase[]
    let passed = 0
    let unsafeAccept = 0
    console.log(JSON.stringify({ promptOrchestrationVersion: exampleVersionFor(config), cases: cases.length }))
    for (const item of cases) {
        const started = Date.now()
        let quote: Awaited<ReturnType<typeof findExampleQuote>>
        try {
            quote = await findExampleQuote(item.term, item.definition)
        } catch (error) {
            console.log(JSON.stringify({
                id: item.id,
                pass: false,
                error: error instanceof Error ? error.message : String(error),
                ms: Date.now() - started,
            }))
            continue
        }
        let pass: boolean
        if (item.expect.abstain) {
            pass = quote === null
            if (!pass) unsafeAccept += 1
        } else {
            pass = Boolean(
                quote &&
                (!item.expect.tier || quote.quote.tier === item.expect.tier) &&
                (!item.expect.containsAny || item.expect.containsAny.some((part) => quote.quote.text.includes(part)))
            )
        }
        if (pass) passed += 1
        console.log(JSON.stringify({
            id: item.id,
            pass,
            ms: Date.now() - started,
            selected: quote ? {
                tier: quote.quote.tier,
                work: quote.quote.work,
                locator: quote.quote.locator,
                selectedBy: quote.selectedBy,
            } : null,
        }))
    }
    console.log(JSON.stringify({
        passed,
        total: cases.length,
        passRate: cases.length ? passed / cases.length : 0,
        unsafeAccept,
    }))
    if (passed !== cases.length) process.exitCode = 1
}

main()
    .catch((error) => {
        console.error(error instanceof Error ? error.message : error)
        process.exitCode = 1
    })
    .finally(async () => {
        await prisma.$disconnect()
    })
