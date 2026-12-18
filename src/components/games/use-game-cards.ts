'use client'

import { useEffect, useState } from 'react'
import type { GameCard, GameDataVersion } from '@/lib/games'

const cache = new Map<GameDataVersion, GameCard[]>()
const pending = new Map<GameDataVersion, Promise<GameCard[]>>()

function loadCards(version: GameDataVersion): Promise<GameCard[]> {
  const cached = cache.get(version)
  if (cached) return Promise.resolve(cached)
  const inflight = pending.get(version)
  if (inflight) return inflight
  const promise = fetch(version === 'all' ? '/api/games/cards' : `/api/games/cards?version=${version}`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as GameCard[]
      if (!Array.isArray(data)) throw new Error('Invalid card data')
      cache.set(version, data)
      return data
    })
    .finally(() => {
      pending.delete(version)
    })
  pending.set(version, promise)
  return promise
}

export function useGameCards(version: GameDataVersion | null) {
  const [cards, setCards] = useState<GameCard[] | null>(() =>
    version ? cache.get(version) ?? null : null,
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!version) {
      setCards(null)
      setError(null)
      return
    }
    const cached = cache.get(version)
    if (cached) {
      setCards(cached)
      setError(null)
      return
    }
    setCards(null)
    setError(null)
    loadCards(version)
      .then((data) => {
        if (!cancelled) setCards(data)
      })
      .catch(() => {
        if (!cancelled) setError('词卡加载失败，请稍后重试。')
      })
    return () => {
      cancelled = true
    }
  }, [version])

  return { cards, error }
}
