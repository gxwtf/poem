'use client'

import { useMemo, useState } from 'react'
import { Settings2 } from 'lucide-react'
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
import { buildSharedGameBookScope } from '@/lib/game-settings'
import useSession from '@/lib/use-session'
import { useBookScope } from './use-book-scope'

/**
 * 游戏页内的共享册次入口。
 * 和完胜默写共用同一份册次数据，也用同一个选择器；不套 Card 卡片。
 */
export function GameScopeControl({ className }: { className?: string }) {
  const { session } = useSession()
  const accountVersion = session.version === 'junior' ? 'junior' : 'senior'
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
    if (!changed) {
      setOpen(false)
      return
    }

    setSaving(true)
    try {
      await bookScope.update(nextBooks)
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
          'flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground',
          className,
        )}
      >
        <span>范围：{bookScope.isLoading ? '读取册次…' : scopeLabel}</span>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-muted-foreground"
          onClick={openDialog}
          disabled={bookScope.isLoading || saving}
        >
          <Settings2 className="size-3.5" />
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
              册次与完胜默写、首页推荐共用；保存后当前这一局会按新范围重新开始。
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
