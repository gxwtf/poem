"use client"

import { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import {
    BookMarked,
    ExternalLink,
    Loader2,
    Pencil,
    Plus,
    RefreshCcw,
    Search,
    Trash2,
} from "lucide-react"
import { toast } from "sonner"
import { SiteHeader } from "@/components/site-header"
import { Button } from "@/components/ui/button"
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import useSession from "@/lib/use-session"
import type {
    EntryDTO,
    ExampleJobDTO,
    NotebookDTO,
    PublicCitation,
} from "@/lib/vocabulary/model"
import { formatWorkTitle } from "@/lib/vocabulary/model"

type AiConfig = { aiEnabled: boolean; limits: { autoExampleDefinition: number; definition: number } }
type ExampleMode = "none" | "manual" | "auto" | "keep"
type EntrySort = "term" | "updated"
type EntryQuery = { term: string; definition: string; sort: EntrySort }

function emptyEntryQuery(): EntryQuery {
    return { term: "", definition: "", sort: "term" }
}

type NotebookDraft = {
    mode: "create" | "edit"
    id?: string
    title: string
    description: string
}

type EntryDraft = {
    notebookId: string
    id?: string
    term: string
    definition: string
    isPublic: boolean
    mode: ExampleMode
    text: string
    revision?: number
    hadExample: boolean
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
    const response = await fetch(url, {
        ...init,
        headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
    })
    if (response.status === 204) return undefined as T
    const body = await response.json().catch(() => ({}))
    if (!response.ok) throw new Error(body?.error || "请求没有完成")
    return body as T
}

function isPending(job: ExampleJobDTO | null | undefined): boolean {
    return job?.status === "PENDING" || job?.status === "RUNNING"
}

function citationHref(citation: PublicCitation): string | null {
    if (citation.tier === "CLASSROOM" && citation.poemVersion) {
        return `/poem/${citation.poemVersion}/${encodeURIComponent(citation.work)}`
    }
    return citation.sourceUrl
}

function ExampleCitation({ citation }: { citation: PublicCitation }) {
    const href = citationHref(citation)
    return (
        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
            <span className="rounded-sm bg-muted px-1.5 py-0.5">
                {citation.tier === "CLASSROOM" ? "课内原句" : "古籍原句"}
            </span>
            {href ? (
                <a
                    href={href}
                    target={citation.tier === "CLASSIC" ? "_blank" : undefined}
                    rel={citation.tier === "CLASSIC" ? "noreferrer" : undefined}
                    className="inline-flex items-center gap-1 hover:text-foreground hover:underline"
                >
                    {formatWorkTitle(citation.work)}{citation.tier === "CLASSIC" && <ExternalLink className="size-3" />}
                </a>
            ) : (
                <span>{formatWorkTitle(citation.work)}</span>
            )}
            {citation.author && <span>{citation.author}</span>}
            {citation.dynasty && <span>{citation.dynasty}</span>}
            <span>{citation.locator}</span>
        </div>
    )
}

function JobState({ job }: { job: ExampleJobDTO | null }) {
    if (!job) return null
    if (isPending(job)) {
        return (
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Loader2 className="size-3 animate-spin" /> 正在检索并核验例句…
            </span>
        )
    }
    if (job.status === "FAILED") {
        return <span className="text-xs text-destructive">自动选句暂时失败，可稍后重试</span>
    }
    if (job.status === "SUCCEEDED" && job.selected === false) {
        return <span className="text-xs text-muted-foreground">暂未找到可靠例句，可以手填或稍后再试</span>
    }
    return null
}

function NotebookDialog({
    draft,
    onClose,
    onSaved,
}: {
    draft: NotebookDraft
    onClose: () => void
    onSaved: (notebook: NotebookDTO, isNew: boolean) => void
}) {
    const [title, setTitle] = useState(draft.title)
    const [description, setDescription] = useState(draft.description)
    const [saving, setSaving] = useState(false)

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        setSaving(true)
        try {
            const body = draft.mode === "create"
                ? await requestJson<{ notebook: NotebookDTO }>("/api/vocabulary/notebooks", {
                    method: "POST",
                    body: JSON.stringify({ title, description }),
                })
                : await requestJson<{ notebook: NotebookDTO }>(`/api/vocabulary/notebooks/${draft.id}`, {
                    method: "PATCH",
                    body: JSON.stringify({ title, description }),
                })
            onSaved(body.notebook, draft.mode === "create")
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "保存积累本失败")
        } finally {
            setSaving(false)
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>{draft.mode === "create" ? "新建积累本" : "编辑积累本"}</DialogTitle>
                    <DialogDescription>标题和描述只对你自己可见，不会显示在公开词库里。</DialogDescription>
                </DialogHeader>
                <form onSubmit={submit} className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="notebook-title">标题</Label>
                        <Input
                            id="notebook-title"
                            value={title}
                            onChange={(event) => setTitle(event.target.value)}
                            maxLength={60}
                            required
                        />
                    </div>
                    <div className="space-y-1.5">
                        <Label htmlFor="notebook-description">描述</Label>
                        <textarea
                            id="notebook-description"
                            value={description}
                            onChange={(event) => setDescription(event.target.value)}
                            maxLength={300}
                            rows={3}
                            className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                            placeholder="这本主要收什么？例如：必修上册文言实词"
                        />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>取消</Button>
                        <Button type="submit" disabled={saving || !title.trim()}>
                            {saving && <Loader2 className="size-4 animate-spin" />} 保存
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

function EntryDialog({
    draft,
    aiEnabled,
    definitionLimit,
    onClose,
    onSaved,
}: {
    draft: EntryDraft
    aiEnabled: boolean
    definitionLimit: number
    onClose: () => void
    onSaved: (entry: EntryDTO) => void
}) {
    const [term, setTerm] = useState(draft.term)
    const [definition, setDefinition] = useState(draft.definition)
    const [isPublic, setIsPublic] = useState(draft.isPublic)
    const [mode, setMode] = useState<ExampleMode>(draft.mode)
    const [text, setText] = useState(draft.text)
    const [saving, setSaving] = useState(false)

    async function submit(event: React.FormEvent) {
        event.preventDefault()
        setSaving(true)
        try {
            const payload: Record<string, unknown> = { term, definition, isPublic }
            if (draft.id) payload.expectedRevision = draft.revision
            if (mode !== "keep") {
                payload.example = mode === "manual" ? { mode, text } : { mode }
            }
            const body = draft.id
                ? await requestJson<{ entry: EntryDTO }>(`/api/vocabulary/entries/${draft.id}`, {
                    method: "PATCH",
                    body: JSON.stringify(payload),
                })
                : await requestJson<{ entry: EntryDTO }>(`/api/vocabulary/notebooks/${draft.notebookId}/entries`, {
                    method: "POST",
                    body: JSON.stringify(payload),
                })
            onSaved(body.entry)
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "保存词条失败")
        } finally {
            setSaving(false)
        }
    }

    return (
        <Dialog open onOpenChange={(open) => !open && onClose()}>
            <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{draft.id ? "编辑这一行" : "新增字词"}</DialogTitle>
                    <DialogDescription>
                        字词和释义会按你填写的样子保存。改动释义会重新判断去重关系，旧自动例句不会静默沿用。
                    </DialogDescription>
                </DialogHeader>
                <form onSubmit={submit} className="space-y-4">
                    <div className="space-y-1.5">
                        <Label htmlFor="entry-term">字词</Label>
                        <Input
                            id="entry-term"
                            value={term}
                            onChange={(event) => setTerm(event.target.value)}
                            maxLength={80}
                            required
                        />
                    </div>
                    <div className="space-y-1.5">
                        <Label htmlFor="entry-definition">释义</Label>
                        <textarea
                            id="entry-definition"
                            value={definition}
                            onChange={(event) => setDefinition(event.target.value)}
                            maxLength={definitionLimit}
                            rows={3}
                            required
                            className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                        />
                    </div>
                    <div className="space-y-2">
                        <Label>例句</Label>
                        <div className="flex flex-wrap gap-2">
                            {draft.hadExample && (
                                <Button
                                    type="button"
                                    size="sm"
                                    variant={mode === "keep" ? "default" : "outline"}
                                    onClick={() => setMode("keep")}
                                >
                                    保留原例句
                                </Button>
                            )}
                            <Button
                                type="button"
                                size="sm"
                                variant={mode === "none" ? "default" : "outline"}
                                onClick={() => setMode("none")}
                            >
                                不提供
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={mode === "manual" ? "default" : "outline"}
                                onClick={() => setMode("manual")}
                            >
                                手动填写
                            </Button>
                            <Button
                                type="button"
                                size="sm"
                                variant={mode === "auto" ? "default" : "outline"}
                                onClick={() => setMode("auto")}
                                disabled={!aiEnabled}
                            >
                                自动选句
                            </Button>
                        </div>
                        {mode === "manual" && (
                            <textarea
                                aria-label="手动例句"
                                value={text}
                                onChange={(event) => setText(event.target.value)}
                                maxLength={500}
                                rows={3}
                                required
                                className="w-full resize-y rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                placeholder="填一句能体现这个含义的句子"
                            />
                        )}
                        {mode === "auto" && (
                            <p className="rounded-md bg-muted/60 p-3 text-xs leading-5 text-muted-foreground">
                                先从课内诗文检索，没有合适句子才检索古籍；必要时会让模型回忆线索，但只有回到可信原文中核实的句子才会填入。结果会标明出处。
                            </p>
                        )}
                        {mode === "keep" && (
                            <p className="text-xs leading-5 text-muted-foreground">
                                若字词或释义改变，原例句（尤其是自动引文）会被清除，需要重新填写或选句。
                            </p>
                        )}
                        {!aiEnabled && (
                            <p className="text-xs leading-5 text-muted-foreground">
                                自动选句尚未配置，不影响手动填写和不提供例句。
                            </p>
                        )}
                    </div>
                    <div className="flex items-center justify-between rounded-md border p-3">
                        <div>
                            <Label htmlFor="entry-public">公开这一行</Label>
                            <p className="mt-1 text-xs text-muted-foreground">
                                公开后字词和释义会进入公开词库，可能用于同义去重。
                            </p>
                        </div>
                        <Switch id="entry-public" checked={isPublic} onCheckedChange={setIsPublic} />
                    </div>
                    <DialogFooter>
                        <Button type="button" variant="outline" onClick={onClose}>取消</Button>
                        <Button
                            type="submit"
                            disabled={saving || !term.trim() || !definition.trim() || (mode === "manual" && !text.trim())}
                        >
                            {saving && <Loader2 className="size-4 animate-spin" />} 保存
                        </Button>
                    </DialogFooter>
                </form>
            </DialogContent>
        </Dialog>
    )
}

export function VocabularyWorkspace() {
    const { session, isLoading: sessionLoading } = useSession()
    const [config, setConfig] = useState<AiConfig | null>(null)
    const [notebooks, setNotebooks] = useState<NotebookDTO[]>([])
    const [activeId, setActiveId] = useState<string | null>(null)
    const [entries, setEntries] = useState<EntryDTO[]>([])
    const [loading, setLoading] = useState(true)
    const [loadingEntries, setLoadingEntries] = useState(false)
    const [loadError, setLoadError] = useState("")
    const [busyEntry, setBusyEntry] = useState<string | null>(null)
    const [entryTermInput, setEntryTermInput] = useState("")
    const [entryDefinitionInput, setEntryDefinitionInput] = useState("")
    const [entrySort, setEntrySort] = useState<EntrySort>("term")
    const [entryQuery, setEntryQuery] = useState<EntryQuery>(emptyEntryQuery)
    const [notebookDraft, setNotebookDraft] = useState<NotebookDraft | null>(null)
    const [entryDraft, setEntryDraft] = useState<EntryDraft | null>(null)

    const loadEntries = useCallback(async (notebookId: string, query: EntryQuery) => {
        const params = new URLSearchParams()
        if (query.term) params.set("term", query.term)
        if (query.definition) params.set("definition", query.definition)
        params.set("sort", query.sort)
        const body = await requestJson<{ items: EntryDTO[] }>(
            `/api/vocabulary/notebooks/${notebookId}/entries?${params.toString()}`
        )
        setEntries(body.items)
    }, [])

    const loadNotebooks = useCallback(async (preferredId?: string) => {
        const body = await requestJson<{ items: NotebookDTO[] }>("/api/vocabulary/notebooks")
        setNotebooks(body.items)
        setActiveId((current) => {
            const wanted = preferredId ?? current
            if (wanted && body.items.some((item) => item.id === wanted)) return wanted
            return body.items[0]?.id ?? null
        })
    }, [])

    useEffect(() => {
        void requestJson<AiConfig>("/api/vocabulary/config").then(setConfig).catch(() => undefined)
    }, [])

    useEffect(() => {
        if (sessionLoading) return
        if (!session.isLoggedIn) {
            setLoading(false)
            return
        }
        setLoadError("")
        setLoading(true)
        loadNotebooks()
            .catch((error) => setLoadError(error instanceof Error ? error.message : "加载失败"))
            .finally(() => setLoading(false))
    }, [sessionLoading, session.isLoggedIn, loadNotebooks])

    useEffect(() => {
        if (!activeId) return
        setLoadingEntries(true)
        loadEntries(activeId, entryQuery)
            .catch((error) => toast.error(error instanceof Error ? error.message : "加载词条失败"))
            .finally(() => setLoadingEntries(false))
    }, [activeId, entryQuery, loadEntries])

    useEffect(() => {
        if (!activeId || !entries.some((entry) => isPending(entry.exampleJob))) return
        const timer = window.setInterval(() => {
            loadEntries(activeId, entryQuery).catch(() => undefined)
        }, 5000)
        return () => window.clearInterval(timer)
    }, [activeId, entries, entryQuery, loadEntries])

    function applyEntryFilters(event: React.FormEvent) {
        event.preventDefault()
        setEntryQuery({
            term: entryTermInput.trim(),
            definition: entryDefinitionInput.trim(),
            sort: entrySort,
        })
    }

    function clearEntryFilters() {
        setEntryTermInput("")
        setEntryDefinitionInput("")
        setEntrySort("term")
        setEntryQuery(emptyEntryQuery())
    }

    async function togglePublic(entry: EntryDTO) {
        setBusyEntry(entry.id)
        try {
            const body = await requestJson<{ entry: EntryDTO }>(`/api/vocabulary/entries/${entry.id}`, {
                method: "PATCH",
                body: JSON.stringify({ isPublic: !entry.isPublic, expectedRevision: entry.revision }),
            })
            setEntries((old) => old.map((item) => item.id === entry.id ? body.entry : item))
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "切换公开状态失败")
        } finally {
            setBusyEntry(null)
        }
    }

    async function selectExample(entry: EntryDTO) {
        setBusyEntry(entry.id)
        try {
            const body = await requestJson<{ entry: EntryDTO }>(`/api/vocabulary/entries/${entry.id}/example`, {
                method: "POST",
            })
            setEntries((old) => old.map((item) => item.id === entry.id ? body.entry : item))
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "未能开始自动选句")
        } finally {
            setBusyEntry(null)
        }
    }

    async function deleteEntry(entry: EntryDTO) {
        if (!window.confirm(`删除「${entry.term}」这一行？删除后公开页中的对应展示也会更新。`)) return
        setBusyEntry(entry.id)
        try {
            await requestJson<void>(`/api/vocabulary/entries/${entry.id}`, { method: "DELETE" })
            setEntries((old) => old.filter((item) => item.id !== entry.id))
            setNotebooks((old) => old.map((item) => item.id === activeId
                ? { ...item, entryCount: Math.max(0, (item.entryCount ?? 1) - 1) }
                : item))
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "删除失败")
        } finally {
            setBusyEntry(null)
        }
    }

    async function deleteNotebook(notebook: NotebookDTO) {
        if (notebook.isDefault) return
        if (!window.confirm(`删除积累本「${notebook.title}」及其中的词条？公开页也会相应更新。`)) return
        try {
            await requestJson<void>(`/api/vocabulary/notebooks/${notebook.id}`, { method: "DELETE" })
            await loadNotebooks()
        } catch (error) {
            toast.error(error instanceof Error ? error.message : "删除积累本失败")
        }
    }

    function openCreateEntry() {
        if (!activeId) return
        setEntryDraft({
            notebookId: activeId,
            term: "",
            definition: "",
            isPublic: true,
            mode: "none",
            text: "",
            hadExample: false,
        })
    }

    function openEditEntry(entry: EntryDTO) {
        if (!activeId) return
        const hasExample = Boolean(entry.exampleText)
        setEntryDraft({
            notebookId: activeId,
            id: entry.id,
            term: entry.term,
            definition: entry.definition,
            isPublic: entry.isPublic,
            mode: entry.exampleOrigin === "MANUAL" ? "manual" : hasExample ? "keep" : "none",
            text: entry.exampleOrigin === "MANUAL" ? entry.exampleText ?? "" : "",
            revision: entry.revision,
            hadExample: hasExample,
        })
    }

    if (sessionLoading || (session.isLoggedIn && loading)) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" /> 正在打开积累本…
            </div>
        )
    }

    if (!session.isLoggedIn) {
        return (
            <>
                <SiteHeader data={[{ name: "文言字词积累", href: "/vocabulary" }]} now="我的积累本" />
                <main className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
                    <div className="flex size-12 items-center justify-center rounded-full bg-[var(--theme-color)]/10">
                        <BookMarked className="size-6 text-[var(--theme-color)]" />
                    </div>
                    <h1 className="mt-4 text-2xl font-semibold">登录后整理自己的字词本</h1>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        使用广学账号登录即可使用。公开词库不需要登录，也可以直接查看。
                    </p>
                    <div className="mt-5 flex gap-2">
                        <Button asChild><Link href="/login">去登录</Link></Button>
                        <Button asChild variant="outline"><Link href="/vocabulary">浏览公开词库</Link></Button>
                    </div>
                </main>
            </>
        )
    }

    const activeNotebook = notebooks.find((notebook) => notebook.id === activeId) ?? null

    return (
        <>
            <SiteHeader
                data={[
                    { name: "文言字词积累", href: "/vocabulary" },
                ]}
                now="我的积累本"
            />
            <main className="mx-auto w-full max-w-6xl px-4 pb-20 pt-7 sm:px-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h1 className="text-3xl font-bold tracking-tight">我的积累本</h1>
                        <p className="mt-2 text-sm text-muted-foreground">
                            原样保存自己的字词和释义；是否公开由每一行单独决定。
                        </p>
                    </div>
                    <Button asChild variant="outline"><Link href="/vocabulary">浏览公开词库</Link></Button>
                </div>

                {loadError ? (
                    <div className="mt-8 rounded-xl border border-destructive/30 p-6 text-center text-sm text-destructive">
                        {loadError}
                    </div>
                ) : (
                    <div className="mt-7 grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
                        <aside className="min-w-0">
                            <div className="rounded-xl border bg-card p-3">
                                <div className="flex items-center justify-between px-1 pb-2">
                                    <h2 className="text-sm font-semibold">积累本</h2>
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        onClick={() => setNotebookDraft({ mode: "create", title: "", description: "" })}
                                    >
                                        <Plus /> 新建
                                    </Button>
                                </div>
                                <div className="space-y-1">
                                    {notebooks.map((notebook) => (
                                        <div
                                            key={notebook.id}
                                            className={`group flex items-start gap-1 rounded-lg p-2 transition-colors ${
                                                notebook.id === activeId ? "bg-muted" : "hover:bg-muted/60"
                                            }`}
                                        >
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    if (notebook.id !== activeId) clearEntryFilters()
                                                    setActiveId(notebook.id)
                                                }}
                                                className="min-w-0 flex-1 text-left"
                                            >
                                                <span className="block truncate text-sm font-medium">{notebook.title}</span>
                                                <span className="mt-0.5 block truncate text-xs text-muted-foreground">
                                                    {notebook.isDefault ? "默认 · " : ""}
                                                    {notebook.entryCount ?? 0} 条
                                                </span>
                                            </button>
                                            <div className="flex shrink-0 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100">
                                                <Button
                                                    size="icon"
                                                    variant="ghost"
                                                    className="size-7"
                                                    aria-label={`编辑${notebook.title}`}
                                                    onClick={() => setNotebookDraft({
                                                        mode: "edit",
                                                        id: notebook.id,
                                                        title: notebook.title,
                                                        description: notebook.description,
                                                    })}
                                                >
                                                    <Pencil className="size-3.5" />
                                                </Button>
                                                {!notebook.isDefault && (
                                                    <Button
                                                        size="icon"
                                                        variant="ghost"
                                                        className="size-7"
                                                        aria-label={`删除${notebook.title}`}
                                                        onClick={() => void deleteNotebook(notebook)}
                                                    >
                                                        <Trash2 className="size-3.5" />
                                                    </Button>
                                                )}
                                            </div>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        </aside>

                        <section className="min-w-0">
                            {activeNotebook ? (
                                <>
                                    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 sm:flex-row sm:items-start sm:justify-between">
                                        <div className="min-w-0">
                                            <h2 className="truncate text-xl font-semibold">{activeNotebook.title}</h2>
                                            {activeNotebook.description && (
                                                <p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">
                                                    {activeNotebook.description}
                                                </p>
                                            )}
                                        </div>
                                        <Button className="shrink-0" onClick={openCreateEntry}>
                                            <Plus /> 新增字词
                                        </Button>
                                    </div>

                                    <form onSubmit={applyEntryFilters} className="mt-3 rounded-xl border bg-card p-3">
                                        <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto_auto] sm:items-end">
                                            <div className="space-y-1">
                                                <Label htmlFor="entry-term-filter" className="text-xs">筛选字词</Label>
                                                <Input
                                                    id="entry-term-filter"
                                                    value={entryTermInput}
                                                    onChange={(event) => setEntryTermInput(event.target.value)}
                                                    placeholder="如：爱、而"
                                                    maxLength={80}
                                                    className="h-8"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label htmlFor="entry-definition-filter" className="text-xs">筛选释义</Label>
                                                <Input
                                                    id="entry-definition-filter"
                                                    value={entryDefinitionInput}
                                                    onChange={(event) => setEntryDefinitionInput(event.target.value)}
                                                    placeholder="释义中的关键词"
                                                    maxLength={80}
                                                    className="h-8"
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label htmlFor="entry-sort" className="text-xs">排序</Label>
                                                <select
                                                    id="entry-sort"
                                                    aria-label="词条排序方式"
                                                    value={entrySort}
                                                    onChange={(event) => {
                                                        const sort = event.target.value as EntrySort
                                                        setEntrySort(sort)
                                                        setEntryQuery({
                                                            term: entryTermInput.trim(),
                                                            definition: entryDefinitionInput.trim(),
                                                            sort,
                                                        })
                                                    }}
                                                    className="h-8 rounded-md border border-input bg-background px-2 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
                                                >
                                                    <option value="term">按字词</option>
                                                    <option value="updated">最近更新</option>
                                                </select>
                                            </div>
                                            <Button type="submit" size="sm" className="h-8">
                                                <Search /> 筛选
                                            </Button>
                                        </div>
                                        <div className="mt-2 flex items-center justify-between gap-2 text-xs text-muted-foreground">
                                            <span>共 {entries.length} 条；字词按拼音顺序，筛选按规范化后的包含匹配。</span>
                                            {(entryQuery.term || entryQuery.definition || entryQuery.sort !== "term") && (
                                                <button
                                                    type="button"
                                                    onClick={clearEntryFilters}
                                                    className="shrink-0 text-[var(--theme-color)] hover:underline"
                                                >
                                                    清除筛选
                                                </button>
                                            )}
                                        </div>
                                    </form>

                                    {loadingEntries ? (
                                        <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground">
                                            <Loader2 className="size-4 animate-spin" /> 正在读取
                                        </div>
                                    ) : entries.length === 0 ? (
                                        <div className="mt-4 rounded-xl border border-dashed p-10 text-center">
                                            {entryQuery.term || entryQuery.definition ? (
                                                <>
                                                    <p className="font-medium">没有符合筛选条件的字词</p>
                                                    <p className="mt-2 text-sm text-muted-foreground">
                                                        可以换个关键词，或清除筛选查看这本书的全部词条。
                                                    </p>
                                                    <Button className="mt-4" variant="outline" onClick={clearEntryFilters}>
                                                        清除筛选
                                                    </Button>
                                                </>
                                            ) : (
                                                <>
                                                    <p className="font-medium">这本还没有字词</p>
                                                    <p className="mt-2 text-sm text-muted-foreground">
                                                        新增第一行时，公开开关默认打开；也可以先只记给自己看。
                                                    </p>
                                                    <Button className="mt-4" variant="outline" onClick={openCreateEntry}>
                                                        <Plus /> 新增第一行
                                                    </Button>
                                                </>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="mt-4 space-y-3">
                                            {entries.map((entry) => (
                                                <article key={entry.id} className="rounded-xl border bg-card p-4">
                                                    <div className="flex items-start justify-between gap-4">
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                                                                <h3 className="break-words text-xl font-semibold">{entry.term}</h3>
                                                                {!entry.isPublic && (
                                                                    <span className="text-xs text-muted-foreground">仅自己可见</span>
                                                                )}
                                                            </div>
                                                            <p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6">
                                                                {entry.definition}
                                                            </p>
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-1">
                                                            <Switch
                                                                checked={entry.isPublic}
                                                                disabled={busyEntry === entry.id}
                                                                aria-label={`${entry.term}是否公开`}
                                                                onCheckedChange={() => void togglePublic(entry)}
                                                            />
                                                        </div>
                                                    </div>

                                                    <div className="mt-3 rounded-lg bg-muted/45 px-3 py-2.5">
                                                        {entry.exampleText ? (
                                                            <>
                                                                <p className="whitespace-pre-wrap break-words text-sm leading-6">
                                                                    {entry.exampleText}
                                                                </p>
                                                                {entry.citation && <ExampleCitation citation={entry.citation} />}
                                                                {entry.exampleOrigin === "MANUAL" && (
                                                                    <p className="mt-1 text-xs text-muted-foreground">手动填写，未核对出处</p>
                                                                )}
                                                            </>
                                                        ) : (
                                                            <p className="text-xs text-muted-foreground">未提供例句</p>
                                                        )}
                                                        <div className="mt-1.5">
                                                            <JobState job={entry.exampleJob} />
                                                        </div>
                                                    </div>

                                                    <div className="mt-3 flex flex-wrap items-center justify-end gap-1">
                                                        {!isPending(entry.exampleJob) && (
                                                            <Button
                                                                size="sm"
                                                                variant="ghost"
                                                                disabled={!config?.aiEnabled || busyEntry === entry.id}
                                                                onClick={() => void selectExample(entry)}
                                                            >
                                                                {busyEntry === entry.id
                                                                    ? <Loader2 className="size-3.5 animate-spin" />
                                                                    : <RefreshCcw className="size-3.5" />}
                                                                自动选句
                                                            </Button>
                                                        )}
                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            onClick={() => openEditEntry(entry)}
                                                        >
                                                            <Pencil className="size-3.5" /> 编辑
                                                        </Button>
                                                        <Button
                                                            size="sm"
                                                            variant="ghost"
                                                            disabled={busyEntry === entry.id}
                                                            onClick={() => void deleteEntry(entry)}
                                                        >
                                                            <Trash2 className="size-3.5" /> 删除
                                                        </Button>
                                                    </div>
                                                </article>
                                            ))}
                                        </div>
                                    )}
                                </>
                            ) : (
                                <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
                                    还没有可用的积累本。
                                </div>
                            )}
                        </section>
                    </div>
                )}
            </main>

            {notebookDraft && (
                <NotebookDialog
                    draft={notebookDraft}
                    onClose={() => setNotebookDraft(null)}
                    onSaved={(notebook, isNew) => {
                        setNotebookDraft(null)
                        const preferred = isNew ? notebook.id : activeId ?? notebook.id
                        void loadNotebooks(preferred)
                        if (isNew) {
                            clearEntryFilters()
                            setActiveId(notebook.id)
                        }
                    }}
                />
            )}
            {entryDraft && (
                <EntryDialog
                    draft={entryDraft}
                    aiEnabled={Boolean(config?.aiEnabled)}
                    definitionLimit={config?.limits.definition ?? 400}
                    onClose={() => setEntryDraft(null)}
                    onSaved={() => {
                        setEntryDraft(null)
                        if (activeId) {
                            void loadEntries(activeId, entryQuery).catch(() => {
                                toast.error("词条已保存，但列表刷新失败，请稍后重试")
                            })
                            void loadNotebooks(activeId).catch(() => undefined)
                        }
                    }}
                />
            )}
        </>
    )
}
