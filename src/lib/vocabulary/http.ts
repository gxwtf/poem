import { NextResponse, type NextRequest } from "next/server"
import { cookies } from "next/headers"
import { getIronSession } from "iron-session"
import { SessionData, sessionOptions } from "@/lib/iron"
import { isRecord } from "./model"
import { VocabularyError } from "./service"

export async function currentVocabularyUserId(): Promise<number | null> {
    const session = await getIronSession<SessionData>(await cookies(), sessionOptions)
    return session.isLoggedIn && session.userid ? session.userid : null
}

export function unauthenticated(): NextResponse {
    return NextResponse.json({ error: "请先登录" }, { status: 401 })
}

export function vocabularyErrorResponse(error: unknown): NextResponse {
    if (error instanceof VocabularyError) {
        return NextResponse.json({ error: error.message, code: error.code }, { status: error.status })
    }
    console.error("Vocabulary request failed:", error instanceof Error ? error.message : "unknown error")
    return NextResponse.json({ error: "操作没有完成，请稍后重试" }, { status: 500 })
}

export async function readJsonRecord(request: NextRequest): Promise<Record<string, unknown>> {
    let value: unknown
    try {
        value = await request.json()
    } catch {
        throw new VocabularyError("请求格式不正确", 400, "INVALID_JSON")
    }
    if (!isRecord(value)) throw new VocabularyError("请求格式不正确", 400, "INVALID_JSON")
    return value
}

/** 浏览器带 Sec-Fetch-Site 时只接受同源写请求；没有该头的脚本客户端仍由登录态约束。 */
export function rejectCrossSite(request: NextRequest): NextResponse | null {
    const site = request.headers.get("sec-fetch-site")
    if (site && site !== "same-origin" && site !== "none") {
        return NextResponse.json({ error: "不允许跨站写入" }, { status: 403 })
    }
    return null
}
