'use client'

import { cardSourceLabel, type GameCard } from '@/lib/games'

export function ResultWrongList({
  cards,
  emptyText = '本局没有错题，全部答对了。',
}: {
  cards: GameCard[]
  emptyText?: string
}) {
  if (cards.length === 0) {
    return (
      <div className="rounded-lg border border-dashed px-4 py-3 text-center text-sm text-muted-foreground">
        {emptyText}
      </div>
    )
  }
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">本局错题</h3>
        <span className="text-xs text-muted-foreground">{cards.length} 条已收入错题本</span>
      </div>
      <ul className="max-h-48 space-y-2 overflow-y-auto pr-1">
        {cards.map((card) => (
          <li key={card.id} className="rounded-md border bg-muted/40 px-3 py-2 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium">{card.word}</span>
              <span className="min-w-0 break-words">{card.meaning}</span>
              <span className="ml-auto text-xs text-muted-foreground">
                {cardSourceLabel(card)}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
