"use client"

import { Suspense, useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter, useSearchParams } from "next/navigation"
import { BookMarked, ExternalLink, Loader2, Search } from "lucide-react"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { formatWorkTitle, type PublicCardDTO, type PublicListResult } from "@/lib/vocabulary/model"

function sourceHref(card: PublicCardDTO): string | null {
    const citation = card.citation
    if (!citation) return null
    if (citation.tier === "CLASSROOM" && citation.poemVersion) {
        return `/poem/${citation.poemVersion}/${encodeURIComponent(citation.work)}`
    }
    return citation.sourceUrl
}

function ExampleSource({ card }: { card: PublicCardDTO }) {
    if (!card.exampleText || !card.citation) return null
    const href = sourceHref(card)
    return (
        <figure className="mt-4 border-l-2 border-[var(--theme-color)] pl-4">
            <blockquote className="text-[15px] leading-7 text-foreground/90">{card.exampleText}</blockquote>
            <figcaption className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
                <span className="rounded-sm bg-muted px-1.5 py-0.5">
                    {card.citation.tier === "CLASSROOM" ? "课内" : "古籍"}
                </span>
                {href ? (
                    <a
                        href={href}
                        target={card.citation.tier === "CLASSIC" ? "_blank" : undefined}
                        rel={card.citation.tier === "CLASSIC" ? "noreferrer" : undefined}
                        className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                    >
                        {formatWorkTitle(card.citation.work)}
                        {card.citation.tier === "CLASSIC" && <ExternalLink className="size-3" />}
                    </a>
                ) : (
                    <span>{formatWorkTitle(card.citation.work)}</span>
                )}
                {card.citation.author && <span>{card.citation.author}</span>}
                {card.citation.dynasty && <span>{card.citation.dynasty}</span>}
                <span>{card.citation.locator}</span>
            </figcaption>
        </figure>
    )
}

function PublicVocabularyInner() {
    const router = useRouter()
    const searchParams = useSearchParams()
    const termParam = searchParams.get("term") ?? ""
    const definitionParam = searchParams.get("definition") ?? ""
    const [termInput, setTermInput] = useState(termParam)
    const [definitionInput, setDefinitionInput] = useState(definitionParam)
    const [cards, setCards] = useState<PublicCardDTO[]>([])
    const [nextCursor, setNextCursor] = useState<string | null>(null)
    const [loading, setLoading] = useState(true)
    const [loadingMore, setLoadingMore] = useState(false)
    const [error, setError] = useState("")
    const requestId = useRef(0)

    useEffect(() => {
        setTermInput(termParam)
        setDefinitionInput(definitionParam)
    }, [termParam, definitionParam])

    const fetchPage = useCallback(async (cursor?: string) => {
        const current = ++requestId.current
        if (cursor) setLoadingMore(true)
        else {
            setLoading(true)
            setCards([])
        }
        setError("")
        const params = new URLSearchParams()
        if (termParam) params.set("term", termParam)
        if (definitionParam) params.set("definition", definitionParam)
        if (cursor) params.set("cursor", cursor)
        try {
            const response = await fetch(`/api/vocabulary/public?${params.toString()}`)
            const body = await response.json()
            if (!response.ok) throw new Error(body?.error || "加载失败")
            if (current !== requestId.current) return
            const result = body as PublicListResult
            setCards((old) => cursor ? [...old, ...result.items] : result.items)
            setNextCursor(result.nextCursor)
        } catch (cause) {
            if (current !== requestId.current) return
            setError(cause instanceof Error ? cause.message : "加载失败")
        } finally {
            if (current === requestId.current) {
                setLoading(false)
                setLoadingMore(false)
            }
        }
    }, [termParam, definitionParam])

    useEffect(() => {
        void fetchPage()
    }, [fetchPage])

    function submit(event: React.FormEvent) {
        event.preventDefault()
        const params = new URLSearchParams()
        if (termInput.trim()) params.set("term", termInput.trim())
        if (definitionInput.trim()) params.set("definition", definitionInput.trim())
        const query = params.toString()
        router.replace(query ? `/vocabulary?${query}` : "/vocabulary", { scroll: false })
    }

    return (
        <>
            <SiteHeader data={[{ name: "文言字词积累", href: "/vocabulary" }]} now="公开词库" />
            <main className="mx-auto w-full max-w-5xl px-4 pb-20 pt-8 sm:px-6">
                <section className="relative overflow-hidden rounded-2xl border bg-card p-6 sm:p-8">
                    <div className="pointer-events-none absolute -right-20 -top-24 size-64 rounded-full bg-[var(--theme-color)]/10 blur-3xl" />
                    <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                        <div>
                            <div className="mb-3 inline-flex items-center gap-2 rounded-full border bg-background/70 px-3 py-1 text-xs text-muted-foreground">
                                <BookMarked className="size-3.5" /> 同一个字，只留一处相同释义
                            </div>
                            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">文言字词积累</h1>
                            <p className="mt-3 max-w-xl text-sm leading-6 text-muted-foreground">
                                每个人可以整理自己的字词本；选择公开的行，经同义去重后汇入这里。
                                自动例句只取自核验过的课内诗文和古籍原文。
                            </p>
                        </div>
                        <Button asChild>
                            <Link href="/vocabulary/me">我的积累本</Link>
                        </Button>
                    </div>
                </section>

                <form onSubmit={submit} className="mt-7 rounded-xl border bg-card p-4 sm:p-5">
                    <div className="grid gap-4 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
                        <div className="space-y-1.5">
                            <Label htmlFor="vocabulary-term-filter">筛选字词</Label>
                            <Input
                                id="vocabulary-term-filter"
                                value={termInput}
                                onChange={(event) => setTermInput(event.target.value)}
                                placeholder="如：之、绝、以为"
                                maxLength={80}
                            />
                        </div>
                        <div className="space-y-1.5">
                            <Label htmlFor="vocabulary-definition-filter">筛选释义</Label>
                            <Input
                                id="vocabulary-definition-filter"
                                value={definitionInput}
                                onChange={(event) => setDefinitionInput(event.target.value)}
                                placeholder="释义中的关键词"
                                maxLength={80}
                            />
                        </div>
                        <Button type="submit" className="w-full sm:w-auto">
                            <Search /> 筛选
                        </Button>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                        <span>结果按字词拼音排序；释义只匹配当前展示的那一条。</span>
                        {(termParam || definitionParam) && (
                            <Link href="/vocabulary" className="text-[var(--theme-color)] hover:underline">
                                清除筛选
                            </Link>
                        )}
                    </div>
                </form>

                <div className="mt-6">
                    {loading ? (
                        <div className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground">
                            <Loader2 className="size-4 animate-spin" /> 正在查阅公开词条
                        </div>
                    ) : error ? (
                        <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-6 text-center">
                            <p className="text-sm text-destructive">{error}</p>
                            <Button variant="outline" size="sm" className="mt-3" onClick={() => void fetchPage()}>
                                重新加载
                            </Button>
                        </div>
                    ) : cards.length === 0 ? (
                        <div className="rounded-xl border border-dashed p-10 text-center">
                            <p className="font-medium">暂时没有符合条件的公开词条</p>
                            <p className="mt-2 text-sm text-muted-foreground">
                                可以清除筛选，或到自己的积累本里新增一条并设为公开。
                            </p>
                        </div>
                    ) : (
                        <>
                            <div className="grid gap-4 md:grid-cols-2">
                                {cards.map((card) => (
                                    <article key={card.senseId} className="min-w-0 rounded-xl border bg-card p-5">
                                        <h2 className="break-words text-2xl font-semibold tracking-wide">{card.term}</h2>
                                        <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-7">
                                            {card.definition}
                                        </p>
                                        <ExampleSource card={card} />
                                    </article>
                                ))}
                            </div>
                            {nextCursor && (
                                <div className="mt-7 flex justify-center">
                                    <Button
                                        variant="outline"
                                        disabled={loadingMore}
                                        onClick={() => void fetchPage(nextCursor)}
                                    >
                                        {loadingMore && <Loader2 className="size-4 animate-spin" />}
                                        加载更多
                                    </Button>
                                </div>
                            )}
                        </>
                    )}
                </div>
            </main>
        </>
    )
}

export function PublicVocabulary() {
    return (
        <Suspense fallback={<div className="p-10 text-center text-sm text-muted-foreground">正在加载…</div>}>
            <PublicVocabularyInner />
        </Suspense>
    )
}
