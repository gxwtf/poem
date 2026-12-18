'use client'

import { useEffect, useState } from 'react'
import type { GameDataVersion } from '@/lib/games'
import type { PuzzleLine } from '@/lib/puzzles'

const cache = new Map<GameDataVersion, PuzzleLine[]>()
const pending = new Map<GameDataVersion, Promise<PuzzleLine[]>>()

function loadPuzzles(version: GameDataVersion): Promise<PuzzleLine[]> {
  const cached = cache.get(version)
  if (cached) return Promise.resolve(cached)
  const inflight = pending.get(version)
  if (inflight) return inflight
  const promise = fetch(version === 'all' ? '/api/games/puzzles' : `/api/games/puzzles?version=${version}`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as PuzzleLine[]
      if (!Array.isArray(data)) throw new Error('Invalid puzzle data')
      cache.set(version, data)
      return data
    })
    .finally(() => {
      pending.delete(version)
    })
  pending.set(version, promise)
  return promise
}

export function usePuzzles(version: GameDataVersion | null) {
  const [puzzles, setPuzzles] = useState<PuzzleLine[] | null>(() =>
    version ? cache.get(version) ?? null : null,
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    if (!version) {
      setPuzzles(null)
      setError(null)
      return
    }
    const cached = cache.get(version)
    if (cached) {
      setPuzzles(cached)
      setError(null)
      return
    }
    setPuzzles(null)
    setError(null)
    loadPuzzles(version)
      .then((data) => {
        if (!cancelled) setPuzzles(data)
      })
      .catch(() => {
        if (!cancelled) setError('题库加载失败，请稍后重试。')
      })
    return () => {
      cancelled = true
    }
  }, [version])

  return { puzzles, error }
}
