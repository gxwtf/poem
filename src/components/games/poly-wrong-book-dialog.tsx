'use client'

import { RotateCcw, Trash2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import type { PolyQuestion } from '@/lib/poly'

export function PolyWrongBookDialog({
  open,
  onOpenChange,
  items,
  onRemove,
  onClear,
  onPractice,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: PolyQuestion[]
  onRemove: (id: string) => void
  onClear: () => void
  onPractice?: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>一词多义错题本</DialogTitle>
          <DialogDescription>答错的题目会记在这里，只保存在当前浏览器中。</DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
            还没有错题。玩一局后，答错的题目会自动收进来。
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.id} className="rounded-lg border bg-muted/40 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-semibold text-brand">{item.ch}</span>
                      <span className="text-xs text-muted-foreground">{item.source}</span>
                    </div>
                    <p className="text-sm leading-snug">{item.clue}</p>
                    <p className="text-xs leading-snug text-muted-foreground">
                      句中「{item.ch}」：{item.note}
                    </p>
                    <p className="text-xs leading-snug text-muted-foreground">
                      正确成语：{item.answer.w}（{item.answer.d}）
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onRemove(item.id)}
                    aria-label={`移除 ${item.ch}`}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
        <DialogFooter className="gap-2 sm:justify-between">
          {onPractice ? (
            <Button onClick={onPractice} disabled={items.length === 0}>
              <RotateCcw />
              只练错题（{items.length}）
            </Button>
          ) : (
            <span className="hidden sm:block" />
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={onClear} disabled={items.length === 0}>
              清空
            </Button>
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              关闭
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
