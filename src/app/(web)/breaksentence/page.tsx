"use client"

import Link from 'next/link'
import { useEffect, useState } from 'react'

import { BreakSentenceGame } from '@/components/games/break-sentence-game'
import { useStrands } from '@/components/games/use-strands'
import { GameTopBar } from '@/components/games/game-shell'
import { useBookScope } from '@/components/games/use-book-scope'
import { SiteHeader } from '@/components/site-header'
import { useVersion } from '@/components/version-provider'
import {
  buildSharedGameBookScope,
  effectiveBooksForVersion,
} from '@/lib/game-settings'
import useSession from '@/lib/use-session'

interface PickedPoem {
  version: 'junior' | 'senior'
  title: string
}

export default function BreakSentenceIndexPage() {
  const { version } = useVersion()
  const { session, isLoading: sessionLoading } = useSession()
  const bookScope = useBookScope()
  const { items, error: itemsError } = useStrands(version)
  const [picked, setPicked] = useState<PickedPoem | null>(null)
  const [excludeTitle, setExcludeTitle] = useState<string | null>(null)
  const [pickError, setPickError] = useState<string | null>(null)

  useEffect(() => {
    if (sessionLoading || bookScope.isLoading || !items) return

    const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
    const scope = buildSharedGameBookScope(accountVersion, session.grade, bookScope.books ?? [])
    const books = effectiveBooksForVersion(scope, version)
    const titles = Array.from(
      new Set(
        items
          .filter(
            (item) =>
              item.version === version &&
              Boolean(item.grade) &&
              (books === null || books.includes(item.grade)),
          )
          .map((item) => item.title),
      ),
    )

    if (titles.length === 0) {
      setPicked(null)
      setPickError('当前册次没有可用的断句篇目，请回游戏中心调整范围。')
      return
    }

    setPickError(null)
    if (picked && picked.version === version) return
    const choices = excludeTitle ? titles.filter((title) => title !== excludeTitle) : titles
    const pool = choices.length > 0 ? choices : titles
    const title = pool[Math.floor(Math.random() * pool.length)]
    setPicked({ version, title })
  }, [
    bookScope.books,
    bookScope.isLoading,
    excludeTitle,
    items,
    picked,
    session.grade,
    session.version,
    sessionLoading,
    version,
  ])

  const active = picked && picked.version === version ? picked : null
  const message = itemsError || pickError

  return (
    <>
      <SiteHeader now="句读知不知" />
      <div className="flex flex-1 flex-col">
        {active ? (
          <BreakSentenceGame
            key={`${active.version}|${active.title}`}
            version={active.version}
            poemTitle={active.title}
            showGameBar
            onAbandon={() => {
              setExcludeTitle(active.title)
              setPicked(null)
            }}
          />
        ) : (
          <>
            <div className="max-w-4xl mx-auto w-full px-8 pt-6">
              <GameTopBar backHref="/games" />
            </div>
            <div className="max-w-4xl mx-auto p-8 text-center text-sm leading-relaxed text-muted-foreground">
              {message ? (
                <div className="space-y-3">
                  <p>{message}</p>
                  <Link className="underline underline-offset-4" href="/games">
                    返回游戏中心
                  </Link>
                </div>
              ) : (
                '正在按范围抽一篇诗文…'
              )}
            </div>
          </>
        )}
      </div>
    </>
  )
}
