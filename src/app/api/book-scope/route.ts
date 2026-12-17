import { NextRequest, NextResponse } from 'next/server'
import { cookies } from 'next/headers'
import { getIronSession, type IronSession } from 'iron-session'
import { SessionData, sessionOptions } from '@/lib/iron'
import { booksForVersion } from '@/lib/perfect-dictation'
import {
  deleteDraft,
  getBookSelection,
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

function parseVersion(value: unknown, fallback: 'junior' | 'senior'): 'junior' | 'senior' {
  return value === 'junior' || value === 'senior' ? value : fallback
}

// 当前用户自选的册次（与完胜默写、首页推荐共用）；空数组 = 跟随年级默认
export async function GET(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth) return NextResponse.json({ error: '未登录' }, { status: 401 })

  const version = parseVersion(new URL(request.url).searchParams.get('version'), auth.version)
  try {
    const stored = await getBookSelection(auth.userId)
    const allowed = booksForVersion(version)
    return NextResponse.json({
      books: stored.filter((book) => allowed.includes(book)),
    })
  } catch (error) {
    console.error('Error fetching shared book scope:', error)
    return NextResponse.json({ error: '获取册次设置失败' }, { status: 500 })
  }
}

// 修改共享册次；只改当前学段，另一学段的已选册次保留
export async function PATCH(request: NextRequest) {
  const auth = await requireAuth()
  if (!auth) return NextResponse.json({ error: '未登录' }, { status: 401 })

  try {
    const body = await request.json()
    if (!Array.isArray(body?.books)) {
      return NextResponse.json({ error: '册次格式错误' }, { status: 400 })
    }
    const version = parseVersion(body?.version, auth.version)
    const settings = await updateSettings(auth.userId, { books: body.books }, version)
    // 改的是完胜默写正在用的学段时，清掉旧范围的未完成草稿
    if (version === auth.version) await deleteDraft(auth.userId)

    const allowed = booksForVersion(version)
    return NextResponse.json({
      books: settings.books.filter((book) => allowed.includes(book)),
    })
  } catch (error) {
    console.error('Error updating shared book scope:', error)
    return NextResponse.json({ error: '保存册次设置失败' }, { status: 500 })
  }
}
