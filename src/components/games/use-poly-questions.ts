'use client'

import { useEffect, useState } from 'react'
import type { GameVersion } from '@/lib/games'
import type { PolyQuestion } from '@/lib/poly'

const cache = new Map<GameVersion, PolyQuestion[]>()
const pending = new Map<GameVersion, Promise<PolyQuestion[]>>()

function loadQuestions(version: GameVersion): Promise<PolyQuestion[]> {
  const cached = cache.get(version)
  if (cached) return Promise.resolve(cached)
  const inflight = pending.get(version)
  if (inflight) return inflight
  const promise = fetch(`/api/games/poly?version=${version}`)
    .then(async (response) => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = (await response.json()) as PolyQuestion[]
      if (!Array.isArray(data)) throw new Error('Invalid poly data')
      cache.set(version, data)
      return data
    })
    .finally(() => {
      pending.delete(version)
    })
  pending.set(version, promise)
  return promise
}

export function usePolyQuestions(version: GameVersion) {
  const [questions, setQuestions] = useState<PolyQuestion[] | null>(
    () => cache.get(version) ?? null,
  )
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const cached = cache.get(version)
    if (cached) {
      setQuestions(cached)
      setError(null)
      return
    }
    setQuestions(null)
    setError(null)
    loadQuestions(version)
      .then((data) => {
        if (!cancelled) setQuestions(data)
      })
      .catch(() => {
        if (!cancelled) setError('题库加载失败，请稍后重试。')
      })
    return () => {
      cancelled = true
    }
  }, [version])

  return { questions, error }
}
