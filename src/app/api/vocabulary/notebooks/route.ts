import { NextRequest, NextResponse } from "next/server"
import {
    currentVocabularyUserId,
    readJsonRecord,
    rejectCrossSite,
    unauthenticated,
    vocabularyErrorResponse,
} from "@/lib/vocabulary/http"
import { createNotebook, listNotebooks } from "@/lib/vocabulary/service"

export async function GET() {
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        return NextResponse.json({ items: await listNotebooks(userId) })
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}

export async function POST(request: NextRequest) {
    const blocked = rejectCrossSite(request)
    if (blocked) return blocked
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const body = await readJsonRecord(request)
        return NextResponse.json(
            { notebook: await createNotebook(userId, body) },
            { status: 201 }
        )
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}
