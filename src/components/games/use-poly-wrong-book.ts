'use client'

import { useCallback, useEffect, useState } from 'react'
import type { PolyQuestion } from '@/lib/poly'

const STORAGE_KEY = 'poem-games-poly-wrong-v1'
const MAX_ITEMS = 200

function isQuestionLike(value: unknown): value is PolyQuestion {
  if (!value || typeof value !== 'object') return false
  const q = value as Record<string, unknown>
  return (
    typeof q.id === 'string' &&
    typeof q.ch === 'string' &&
    typeof q.clue === 'string' &&
    typeof q.source === 'string' &&
    typeof q.grade === 'string' &&
    (q.version === 'junior' || q.version === 'senior') &&
    typeof q.note === 'string' &&
    typeof q.senseMeaning === 'string' &&
    Boolean(q.answer) &&
    typeof q.answer === 'object' &&
    Array.isArray(q.options)
  )
}

function readWrongBook(): PolyQuestion[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter(isQuestionLike).slice(0, MAX_ITEMS)
  } catch {
    return []
  }
}

export function usePolyWrongBook() {
  const [items, setItems] = useState<PolyQuestion[]>([])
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

  const add = useCallback((question: PolyQuestion) => {
    setItems((prev) => {
      if (prev.some((item) => item.id === question.id)) return prev
      return [question, ...prev].slice(0, MAX_ITEMS)
    })
  }, [])

  const remove = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const clear = useCallback(() => setItems([]), [])

  return { items, ready, add, remove, clear }
}
