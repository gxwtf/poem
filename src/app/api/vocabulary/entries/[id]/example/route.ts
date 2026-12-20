import { NextRequest, NextResponse } from "next/server"
import {
    currentVocabularyUserId,
    rejectCrossSite,
    unauthenticated,
    vocabularyErrorResponse,
} from "@/lib/vocabulary/http"
import { getEntryExampleJob, requestAutoExample } from "@/lib/vocabulary/service"

type Context = { params: Promise<{ id: string }> }

export async function POST(request: NextRequest, context: Context) {
    const blocked = rejectCrossSite(request)
    if (blocked) return blocked
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const { id } = await context.params
        return NextResponse.json(await requestAutoExample(userId, id))
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}

export async function GET(_request: NextRequest, context: Context) {
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const { id } = await context.params
        return NextResponse.json({ job: await getEntryExampleJob(userId, id) })
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}
