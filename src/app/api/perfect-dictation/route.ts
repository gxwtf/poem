import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { getIronSession, type IronSession } from "iron-session"
import { SessionData, sessionOptions } from "@/lib/iron"
import {
    deleteDraft,
    getHomeState,
    replaceBookSelection,
    resolveDictationScopes,
    updateSettings,
} from "@/lib/perfect-dictation-service"
import { booksForVersion } from "@/lib/perfect-dictation"

interface Auth {
    session: IronSession<SessionData>
    userId: number
    version: string
    grade: number
}

async function requireAuth(): Promise<Auth | null> {
    const session = await getIronSession<SessionData>(await cookies(), sessionOptions)
    const userId = session?.userid
    if (!session?.isLoggedIn || typeof userId !== "number" || userId <= 0) return null
    return {
        session,
        userId,
        version: session.version === "junior" ? "junior" : "senior",
        grade: session.grade ?? 0,
    }
}

// 首页完胜默写卡片的状态（含本次出题范围）
export async function GET() {
    const auth = await requireAuth()
    if (!auth) return NextResponse.json({ error: "未登录" }, { status: 401 })

    try {
        const home = await getHomeState(auth.userId, {
            version: auth.version,
            grade: auth.grade,
        })
        return NextResponse.json(home)
    } catch (error) {
        console.error("Error fetching perfect dictation home:", error)
        return NextResponse.json({ error: "获取完胜默写数据失败" }, { status: 500 })
    }
}

// 修改每组题目数量 / 考察方式 / 考察范围（册次）
export async function PATCH(request: NextRequest) {
    const auth = await requireAuth()
    if (!auth) return NextResponse.json({ error: "未登录" }, { status: 401 })

    try {
        const body = await request.json()
        const sharedBooks = Array.isArray(body?.sharedBooks) ? body.sharedBooks : null
        // 完胜默写设置里的册次选择器现在也展示初中+高中全部册次；
        // sharedBooks 表示完整共享列表，books 仍兼容旧的按学段提交
        if (sharedBooks) await replaceBookSelection(auth.userId, sharedBooks)

        const settings = await updateSettings(
            auth.userId,
            {
                dailyCount: body?.dailyCount,
                mode: body?.mode,
                books: sharedBooks ? undefined : body?.books,
            },
            auth.version
        )
        // 设置变更 = 重新出题，清除未完成的草稿，避免在新设置下继续旧题目
        await deleteDraft(auth.userId)
        const scopes = await resolveDictationScopes({
            userId: auth.userId,
            version: auth.version,
            grade: auth.grade,
        })
        // 共享数据里可能还存着另一个学段的册次，完胜默写设置只返回当前学段
        const allowed = booksForVersion(auth.version)
        return NextResponse.json({
            settings: {
                ...settings,
                books: settings.books.filter((book) => allowed.includes(book)),
            },
            scope: scopes.scope,
            bookScope: scopes.bookScope,
            bookSelection: scopes.bookSelection,
        })
    } catch (error) {
        console.error("Error updating perfect dictation settings:", error)
        return NextResponse.json({ error: "保存设置失败" }, { status: 500 })
    }
}
