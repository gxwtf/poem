import { NextRequest, NextResponse } from "next/server"
import {
    currentVocabularyUserId,
    readJsonRecord,
    rejectCrossSite,
    unauthenticated,
    vocabularyErrorResponse,
} from "@/lib/vocabulary/http"
import { createEntry, listEntries } from "@/lib/vocabulary/service"

type Context = { params: Promise<{ id: string }> }

export async function GET(request: NextRequest, context: Context) {
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const { id } = await context.params
        const search = request.nextUrl.searchParams
        return NextResponse.json({
            items: await listEntries(userId, id, {
                term: search.get("term"),
                definition: search.get("definition"),
                sort: search.get("sort"),
            }),
        })
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}

export async function POST(request: NextRequest, context: Context) {
    const blocked = rejectCrossSite(request)
    if (blocked) return blocked
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const { id } = await context.params
        const body = await readJsonRecord(request)
        return NextResponse.json(
            { entry: await createEntry(userId, id, body) },
            { status: 201 }
        )
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}
