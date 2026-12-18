'use client'

import { useMemo, useState } from 'react'
import { BookMarked, SlidersHorizontal } from 'lucide-react'
import { toast } from 'sonner'

import { BookScopePicker, scopeRangeLabel } from '@/components/dictation-book-scope'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import {
  buildSharedGameBookScope,
  versionForBookSelection,
} from '@/lib/game-settings'
import { syncVersionPreference, useVersion } from '@/components/version-provider'
import useSession from '@/lib/use-session'
import { useBookScope } from './use-book-scope'

/**
 * 游戏页内的共享册次入口。
 * 和完胜默写共用同一份册次数据，也用同一个选择器；不套 Card 卡片。
 */
export function GameScopeControl({ className }: { className?: string }) {
  const { session } = useSession()
  const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
  const { version } = useVersion()
  const bookScope = useBookScope()
  const [open, setOpen] = useState(false)
  const [draftBooks, setDraftBooks] = useState<string[]>([])
  const [saving, setSaving] = useState(false)

  const sharedBooks = bookScope.books ?? []
  const scope = useMemo(
    () => buildSharedGameBookScope(accountVersion, session.grade, sharedBooks),
    [accountVersion, session.grade, sharedBooks],
  )
  const scopeLabel =
    scope.customBooks.length > 0 || scope.gradeLabel ? scopeRangeLabel(scope) : '全部册次'

  function openDialog() {
    setDraftBooks([...sharedBooks])
    setOpen(true)
  }

  async function saveScope() {
    if (saving) return
    const nextScope = buildSharedGameBookScope(accountVersion, session.grade, draftBooks)
    const nextBooks = nextScope.customBooks
    const changed =
      nextBooks.length !== sharedBooks.length ||
      nextBooks.some((book, index) => book !== sharedBooks[index])
    const nextVersion = versionForBookSelection(nextBooks, version)
    if (!changed) {
      if (nextVersion !== version) {
        syncVersionPreference(nextVersion)
        window.location.reload()
        return
      }
      setOpen(false)
      return
    }

    setSaving(true)
    try {
      await bookScope.update(nextBooks)
      if (nextVersion !== version) syncVersionPreference(nextVersion)
      // 范围变了，当前这一局按新册次重新开始，避免棋盘和范围不一致
      window.location.reload()
    } catch {
      toast.error('保存范围失败，请重试')
      setSaving(false)
    }
  }

  return (
    <>
      <div
        className={cn(
          'flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2',
          className,
        )}
      >
        <p className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground sm:text-sm">
          <BookMarked className="size-4 shrink-0 text-[var(--theme-color)]" />
          <span className="truncate">范围：{bookScope.isLoading ? '读取册次…' : scopeLabel}</span>
        </p>
        <Button
          variant="ghost"
          size="sm"
          className="shrink-0 text-muted-foreground"
          onClick={openDialog}
          disabled={bookScope.isLoading || saving}
        >
          <SlidersHorizontal className="size-4" />
          调整范围
        </Button>
      </div>

      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!saving) setOpen(next)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>考察范围</DialogTitle>
            <DialogDescription>
              册次与完胜默写、首页推荐共用；保存后当前这一局会按新范围重新开始。只选另一个学段的册次时，会自动切到对应版本。
            </DialogDescription>
          </DialogHeader>
          <BookScopePicker
            scope={scope}
            value={draftBooks}
            onChange={setDraftBooks}
            showCounts={false}
            disabled={saving}
          />
          <DialogFooter>
            <Button className="w-full" onClick={() => void saveScope()} disabled={saving}>
              {saving ? '保存中…' : '保存并重新开始'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
