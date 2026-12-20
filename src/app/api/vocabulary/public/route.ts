import { NextRequest, NextResponse } from "next/server"
import { listPublicCards } from "@/lib/vocabulary/service"
import { vocabularyErrorResponse } from "@/lib/vocabulary/http"

export async function GET(request: NextRequest) {
    try {
        const search = request.nextUrl.searchParams
        const rawLimit = Number(search.get("limit") ?? 24)
        const result = await listPublicCards({
            term: search.get("term"),
            definition: search.get("definition"),
            cursor: search.get("cursor"),
            limit: Number.isFinite(rawLimit) ? rawLimit : 24,
        })
        return NextResponse.json(result, {
            headers: { "Cache-Control": "no-store" },
        })
    } catch (error) {
        return vocabularyErrorResponse(error)
    }
}
