import { NextResponse } from "next/server"
import { isVocabularyAiConfigured } from "@/lib/vocabulary/config"
import { VOCAB_LIMITS } from "@/lib/vocabulary/model"

export async function GET() {
    return NextResponse.json({
        aiEnabled: isVocabularyAiConfigured(),
        limits: VOCAB_LIMITS,
    })
}
