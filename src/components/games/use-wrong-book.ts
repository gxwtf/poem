'use client'

import { useCallback, useEffect, useState } from 'react'
import type { GameCard } from '@/lib/games'

const STORAGE_KEY = 'poem-games-wrong-v1'
const MAX_ITEMS = 200

function isCardLike(value: unknown): value is GameCard {
  if (!value || typeof value !== 'object') return false
  const card = value as Record<string, unknown>
  return (
    typeof card.id === 'string' &&
    typeof card.word === 'string' &&
    typeof card.clue === 'string' &&
    typeof card.meaning === 'string' &&
    typeof card.grade === 'string' &&
    typeof card.title === 'string' &&
    (card.version === 'junior' || card.version === 'senior')
  )
}

function readWrongBook(): GameCard[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isCardLike).slice(0, MAX_ITEMS)
  } catch {
    return []
  }
}

export function useWrongBook() {
  const [items, setItems] = useState<GameCard[]>([])
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setItems(readWrongBook())
    setReady(true)
  }, [])

  useEffect(() => {
    if (!ready) return
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(items))
    } catch {
      // 忽略隐私模式 / 配额不足等写入失败
    }
  }, [items, ready])

  const add = useCallback((card: GameCard) => {
    setItems((prev) => {
      if (prev.some((item) => item.id === card.id)) return prev
      return [card, ...prev].slice(0, MAX_ITEMS)
    })
  }, [])

  const addMany = useCallback((cards: GameCard[]) => {
    setItems((prev) => {
      const seen = new Set(prev.map((item) => item.id))
      const next = [...prev]
      for (const card of cards) {
        if (seen.has(card.id)) continue
        seen.add(card.id)
        next.unshift(card)
      }
      return next.slice(0, MAX_ITEMS)
    })
  }, [])

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clear = useCallback(() => setItems([]), [])

  return { items, ready, add, addMany, remove, clear }
}
