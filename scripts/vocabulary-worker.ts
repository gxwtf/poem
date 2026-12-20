import { loadEnvConfig } from "@next/env"
import prisma from "@/lib/prisma"
import { getVocabularyAiConfig } from "@/lib/vocabulary/config"
import { failExhaustedLeases, runOneJob } from "@/lib/vocabulary/worker"

loadEnvConfig(process.cwd())

const once = process.argv.includes("--once")
const configuredPoll = Number(process.env.VOCAB_WORKER_POLL_MS ?? 2000)
const pollMs = Number.isFinite(configuredPoll) ? Math.max(250, configuredPoll) : 2000
let stopping = false

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms))
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
        stopping = true
    })
}

async function main() {
    if (!getVocabularyAiConfig()) {
        throw new Error("缺少 AI_BASE_URL 或 AI_API_KEY；worker 未启动")
    }
    do {
        await failExhaustedLeases()
        const worked = await runOneJob()
        if (once) break
        if (!worked) await sleep(pollMs)
    } while (!stopping)
    await prisma.$disconnect()
}

main().catch(async (error) => {
    console.error("vocabulary worker failed:", error instanceof Error ? error.message : "unknown error")
    process.exitCode = 1
    await prisma.$disconnect().catch(() => undefined)
})
