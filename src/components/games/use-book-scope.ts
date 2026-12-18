'use client'

import { useEffect, useState } from 'react'
import useSWR from 'swr'

import useSession from '@/lib/use-session'
import {
  loadLocalBookScope,
  saveLocalBookScope,
  versionForBookSelection,
} from '@/lib/game-settings'
import { syncVersionPreference, useVersion } from '@/components/version-provider'

interface BookScopeResponse {
  books: string[]
}

async function fetchBookScope(url: string): Promise<BookScopeResponse> {
  const response = await fetch(url, { headers: { accept: 'application/json' } })
  if (!response.ok) throw new Error(`读取共享册次失败（${response.status}）`)
  return (await response.json()) as BookScopeResponse
}

/**
 * 用户自选册次（初中+高中全部册次；与完胜默写、首页推荐共用）：
 * - 登录用户：读写 /api/book-scope，存账号；
 * - 游客：读写本机共享册次。
 */
export function useBookScope() {
  const { session, isLoading: sessionLoading } = useSession()
  const { version } = useVersion()
  const loggedIn = !sessionLoading && session.isLoggedIn && session.userid > 0
  const [guestBooks, setGuestBooks] = useState<string[] | null>(null)

  const {
    data,
    error,
    isLoading: swrLoading,
    isValidating: swrValidating,
    mutate,
  } = useSWR<BookScopeResponse>(
    loggedIn ? `/api/book-scope?u=${session.userid}` : null,
    fetchBookScope,
    { revalidateOnFocus: false },
  )

  useEffect(() => {
    if (sessionLoading || loggedIn) return
    setGuestBooks(loadLocalBookScope())
  }, [sessionLoading, loggedIn])

  const books = sessionLoading ? null : loggedIn ? (data?.books ?? null) : guestBooks
  const isLoading =
    sessionLoading ||
    (loggedIn ? swrLoading || swrValidating || (!data && !error) : guestBooks === null)

  // 以前只按当前版本回退时，游客选了另一学段的册次会出现「看起来选初中、实际出高中」。
  // 每次加载共享册次后也校正一次；重新载入当前页，确保已经开始的旧局也换成对应学段。
  useEffect(() => {
    if (isLoading || !books) return
    const nextVersion = versionForBookSelection(books, version)
    if (nextVersion !== version) {
      syncVersionPreference(nextVersion)
      window.location.reload()
    }
  }, [books, isLoading, version])

  async function update(nextBooks: string[]) {
    if (loggedIn) {
      const response = await fetch('/api/book-scope', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ books: nextBooks }),
      })
      if (!response.ok) throw new Error('保存共享册次失败')
      const result = (await response.json()) as BookScopeResponse
      await mutate({ books: result.books ?? nextBooks }, { revalidate: false })
      return
    }
    saveLocalBookScope(nextBooks)
    setGuestBooks(loadLocalBookScope())
  }

  return {
    books,
    isLoading,
    isLoggedIn: loggedIn,
    error,
    update,
    mutate,
  }
}
