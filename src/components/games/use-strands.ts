'use client'

import { useEffect, useState } from 'react'

import type { GameDataVersion } from '@/lib/games'
import type { StrandPuzzle } from '@/lib/strands'

const cache = new Map<GameDataVersion, StrandPuzzle[]>()
const pending = new Map<GameDataVersion, Promise<StrandPuzzle[]>>()

function loadStrands(version: GameDataVersion): Promise<StrandPuzzle[]> {
  const cached = cache.get(version)
  if (cached) return Promise.resolve(cached)
  const inflight = pending.get(version)
  if (inflight) return inflight

  const promise = fetch(version === 'all' ? '/api/games/strands' : `/api/games/strands?version=${version}`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as StrandPuzzle[]
      if (!Array.isArray(data)) throw new Error('Invalid strand data')
      cache.set(version, data)
      return data
    })
    .finally(() => {
      pending.delete(version)
    })
  pending.set(version, promise)
  return promise
}

export function useStrands(version: GameDataVersion | null) {
  const [items, setItems] = useState<StrandPuzzle[] | null>(() =>
    version ? cache.get(version) ?? null : null,
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!version) {
      setItems(null)
      setError(null)
      return
    }
    const cached = cache.get(version)
    if (cached) {
      setItems(cached)
      setError(null)
      return
    }

    setItems(null)
    setError(null)
    loadStrands(version)
      .then((data) => {
        if (!cancelled) setItems(data)
      })
      .catch(() => {
        if (!cancelled) setError('连字题库加载失败，请稍后重试。')
      })

    return () => {
      cancelled = true
    }
  }, [version])

  return { items, error }
}
