import { loadEnvConfig } from "@next/env"
import { Prisma } from "@prisma/client"
import prisma from "@/lib/prisma"

loadEnvConfig(process.cwd())

async function main() {
    const failed = await prisma.vocabularyJob.updateMany({
        where: { status: "FAILED" },
        data: {
            status: "PENDING",
            attempts: 0,
            leaseUntil: null,
            lastError: null,
            result: Prisma.DbNull,
            runAt: new Date(),
        },
    })
    // 正常结束但确认没有合适例句的任务，允许在重新检查语料或提示词后再试一次。
    const noMatch = await prisma.vocabularyJob.updateMany({
        where: {
            kind: "SELECT_EXAMPLE",
            status: "SUCCEEDED",
            result: { path: ["selected"], equals: false },
        },
        data: {
            status: "PENDING",
            attempts: 0,
            leaseUntil: null,
            lastError: null,
            result: Prisma.DbNull,
            runAt: new Date(),
        },
    })
    console.log(`已重新排队：失败任务 ${failed.count} 个，无匹配任务 ${noMatch.count} 个。`)
}

main()
    .catch((error) => {
        console.error("重新排队失败：", error instanceof Error ? error.message : error)
        process.exitCode = 1
    })
    .finally(async () => {
        await prisma.$disconnect()
    })
