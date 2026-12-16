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
import { cardSourceLabel, type GameCard } from '@/lib/games'

export function WrongBookDialog({
  open,
  onOpenChange,
  items,
  onRemove,
  onClear,
  onPractice,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  items: GameCard[]
  onRemove: (id: string) => void
  onClear: () => void
  onPractice?: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-4 sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>错题本</DialogTitle>
          <DialogDescription>
            答错的词条会记在这里，只保存在当前浏览器中。
          </DialogDescription>
        </DialogHeader>
        {items.length === 0 ? (
          <div className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">
            还没有错题。玩一局后，答错的词条会自动收进来。
          </div>
        ) : (
          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto pr-1">
            {items.map((item) => (
              <div key={item.id} className="rounded-lg border bg-muted/40 p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                      <span className="font-semibold">{item.word}</span>
                      {item.pinyin ? (
                        <span className="text-xs text-muted-foreground">{item.pinyin}</span>
                      ) : null}
                      <span className="text-xs text-muted-foreground">
                        {cardSourceLabel(item)}
                      </span>
                    </div>
                    <p className="text-sm leading-snug">{item.meaning}</p>
                    <p className="text-xs leading-snug text-muted-foreground">
                      原句：{item.clue}
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onRemove(item.id)}
                    aria-label={`移除 ${item.word}`}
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
