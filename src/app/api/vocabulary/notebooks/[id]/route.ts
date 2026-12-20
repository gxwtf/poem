import { NextRequest, NextResponse } from "next/server"
import {
    currentVocabularyUserId,
    readJsonRecord,
    rejectCrossSite,
    unauthenticated,
    vocabularyErrorResponse,
} from "@/lib/vocabulary/http"
import { deleteNotebook, updateNotebook } from "@/lib/vocabulary/service"

type Context = { params: Promise<{ id: string }> }

export async function PATCH(request: NextRequest, context: Context) {
    const blocked = rejectCrossSite(request)
    if (blocked) return blocked
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const { id } = await context.params
        const body = await readJsonRecord(request)
        return NextResponse.json({ notebook: await updateNotebook(userId, id, body) })
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}

export async function DELETE(request: NextRequest, context: Context) {
    const blocked = rejectCrossSite(request)
    if (blocked) return blocked
    const userId = await currentVocabularyUserId()
    if (!userId) return unauthenticated()
    try {
        const { id } = await context.params
        await deleteNotebook(userId, id)
        return new NextResponse(null, { status: 204 })
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}
