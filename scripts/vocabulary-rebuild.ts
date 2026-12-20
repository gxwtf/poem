import { loadEnvConfig } from "@next/env"
import prisma from "@/lib/prisma"
import { rebuildAllPublicCards } from "@/lib/vocabulary/service"

loadEnvConfig(process.cwd())

rebuildAllPublicCards()
    .then((count) => {
        console.log(`已核对并重建 ${count} 个义项组的公开卡片。`)
    })
    .catch((error) => {
        console.error("重建失败：", error instanceof Error ? error.message : error)
        process.exitCode = 1
    })
    .finally(async () => {
        await prisma.$disconnect()
    })
