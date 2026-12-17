import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getIronSession, type IronSession } from 'iron-session'
import { SessionData, sessionOptions } from '@/lib/iron'
import { booksForVersion } from '@/lib/perfect-dictation'
import {
  deleteDraft,
  getBookSelection,
  replaceBookSelection,
  updateSettings,
} from '@/lib/perfect-dictation-service'

interface Auth {
  session: IronSession<SessionData>
  userId: number
  version: 'junior' | 'senior'
}

async function requireAuth(): Promise<Auth | null> {
  const session = await getIronSession<SessionData>(await cookies(), sessionOptions)
  const userId = session?.userid
  if (!session?.isLoggedIn || typeof userId !== 'number' || userId <= 0) return null
  return {
    session,
    userId,
    version: session.version === 'junior' ? 'junior' : 'senior',
  }
}

function parseVersion(value: unknown): 'junior' | 'senior' | null {
  return value === 'junior' || value === 'senior' ? value : null
}

function sameBooks(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((book, index) => book === b[index])
}

// 当前用户自选的共享册次（初中+高中全部册次）；空数组 = 跟随年级默认
export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth) return NextResponse.json({ error: '未登录' }, { status: 401 })

  // 旧调用方带 version 时返回该学段可用册次；小游戏的新选择器不带 version，返回完整共享列表
  const version = parseVersion(new URL(request.url).searchParams.get('version'))
  try {
    const stored = await getBookSelection(auth.userId)
    const books = version ? stored.filter((book) => booksForVersion(version).includes(book)) : stored
    return NextResponse.json({ books })
  } catch (error) {
    console.error('Error fetching shared book scope:', error)
    return NextResponse.json({ error: '获取册次设置失败' }, { status: 500 })
  }
}

// 修改共享册次：不带 version = 整体替换（小游戏选择器）；带 version = 只改该学段（兼容旧调用）
export async function PATCH(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth) return NextResponse.json({ error: '未登录' }, { status: 401 })

  try {
    const body = await request.json()
    if (!Array.isArray(body?.books)) {
      return NextResponse.json({ error: '册次格式错误' }, { status: 400 })
    }
    const requestedVersion = parseVersion(body?.version)
    const before = await getBookSelection(auth.userId)

    const settings = requestedVersion
      ? await updateSettings(auth.userId, { books: body.books }, requestedVersion)
      : await replaceBookSelection(auth.userId, body.books)

    const authVersion = auth.version
    const beforeForDraft = before.filter((book) => booksForVersion(authVersion).includes(book))
    const afterForDraft = settings.books.filter((book) => booksForVersion(authVersion).includes(book))
    // 改到完胜默写当前学段时，清掉旧范围的未完成草稿；只改另一学段则保留
    if (!sameBooks(beforeForDraft, afterForDraft)) await deleteDraft(auth.userId)

    const allowed = requestedVersion ? booksForVersion(requestedVersion) : null
    const books = allowed
      ? settings.books.filter((book) => allowed.includes(book))
      : settings.books
    return NextResponse.json({ books })
  } catch (error) {
    console.error('Error updating shared book scope:', error)
    return NextResponse.json({ error: '保存册次设置失败' }, { status: 500 })
  }
}
