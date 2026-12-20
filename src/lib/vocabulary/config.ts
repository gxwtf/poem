import { VOCAB_PROMPT_VERSIONS } from "./model"

export type VocabularyAiConfig = {
    baseURL: string
    apiKey: string
    model: string
    timeoutMs: number
}

/** 只在服务端调用。密钥不写入日志，也不进入任何 NEXT_PUBLIC_ 变量。 */
export function getVocabularyAiConfig(): VocabularyAiConfig | null {
    const baseURL = process.env.AI_BASE_URL?.trim()
    const apiKey = process.env.AI_API_KEY?.trim()
    if (!baseURL || !apiKey) return null

    const configuredTimeout = Number(process.env.AI_VOCAB_TIMEOUT_MS ?? 20000)
    return {
        baseURL,
        apiKey,
        model: process.env.AI_VOCAB_MODEL?.trim() || "deepseek-v4.1-flash",
        timeoutMs: Number.isFinite(configuredTimeout) && configuredTimeout >= 1000
            ? configuredTimeout
            : 20000,
    }
}

export function isVocabularyAiConfigured(): boolean {
    return getVocabularyAiConfig() !== null
}

export function semanticVersionFor(config = getVocabularyAiConfig()): string {
    return `${VOCAB_PROMPT_VERSIONS.dedup}:${config?.model ?? "unconfigured"}`
}

export function exampleVersionFor(config = getVocabularyAiConfig()): string {
    return `${VOCAB_PROMPT_VERSIONS.exampleSelect}+${VOCAB_PROMPT_VERSIONS.exampleRecall}:${config?.model ?? "unconfigured"}`
}
