'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import {
  chooseSafeStrandPath,
  isStrandAdjacent,
  resolveStrandAttempt,
  type StrandBoard,
} from '@/lib/strands'

interface FoundPath {
  lineIndex: number
  path: number[]
}

type StatusTone = 'hint' | 'ok' | 'error'

const IDLE_TEXT = '按住一个字，滑过相邻的字，松手成句。'
const DRAGGING_TEXT = '继续滑过相邻的字，松手判定。'

export interface StrandsBoardProps {
  board: StrandBoard
  lines: string[]
  found: number[]
  /** 与 lines 一一对应的预铺解路径，用来避免正确连法把后面的字块堵死 */
  solutions: number[][]
  onFound: (lineIndex: number) => void
  onUndo: (lineIndex: number) => void
  onMistake: () => void
}

export function StrandsBoard({
  board,
  lines,
  found,
  solutions,
  onFound,
  onUndo,
  onMistake,
}: StrandsBoardProps) {
  const total = board.chars.length
  const boardRef = useRef<HTMLDivElement>(null)
  const selectedRef = useRef<number[]>([])
  const draggingRef = useRef(false)
  const pointerIdRef = useRef<number | null>(null)
  const lastPointRef = useRef<{ x: number; y: number } | null>(null)
  const foundRef = useRef(new Set(found))
  const usedCellsRef = useRef(new Set<number>())

  const [selected, setSelected] = useState<number[]>([])
  const [dragging, setDragging] = useState(false)
  const [foundPaths, setFoundPaths] = useState<FoundPath[]>([])
  const [status, setStatus] = useState<{ tone: StatusTone; text: string }>({
    tone: 'hint',
    text: IDLE_TEXT,
  })

  const selectedSet = useMemo(() => new Set(selected), [selected])
  const usedCells = useMemo(
    () => new Set(foundPaths.flatMap((item) => item.path)),
    [foundPaths],
  )

  useEffect(() => {
    foundRef.current = new Set(found)
  }, [found])

  useEffect(() => {
    usedCellsRef.current = usedCells
  }, [usedCells])

  useEffect(() => {
    return () => {
      const pointerId = pointerIdRef.current
      if (pointerId !== null) {
        try {
          boardRef.current?.releasePointerCapture(pointerId)
        } catch {
          // 卸载时指针可能已经抬起
        }
      }
    }
  }, [])

  const setPath = useCallback((next: number[]) => {
    selectedRef.current = next
    setSelected(next)
  }, [])

  const shakeBoard = useCallback(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return
    }
    boardRef.current?.animate(
      [
        { transform: 'translateX(0)' },
        { transform: 'translateX(-4px)' },
        { transform: 'translateX(4px)' },
        { transform: 'translateX(-2px)' },
        { transform: 'translateX(0)' },
      ],
      { duration: 260, easing: 'ease-out' },
    )
  }, [])

  const validate = useCallback(
    (path: number[]) => {
      const result = resolveStrandAttempt(
        board,
        lines,
        [...foundRef.current],
        path,
        [...usedCellsRef.current],
      )

      if (result.type === 'matched') {
        const { path: acceptedPath, rerouted } = chooseSafeStrandPath({
          path,
          lineIndex: result.lineIndex,
          lines,
          foundLineIndexes: [...foundRef.current],
          usedCells: [...usedCellsRef.current],
          solutions,
        })

        foundRef.current.add(result.lineIndex)
        setFoundPaths((previous) =>
          previous.some((item) => item.lineIndex === result.lineIndex)
            ? previous
            : [...previous, { lineIndex: result.lineIndex, path: [...acceptedPath] }],
        )
        setPath([])
        setStatus({
          tone: 'ok',
          text: rerouted
            ? `成句：${lines[result.lineIndex]}（已自动避开后续要用的字）`
            : `成句：${lines[result.lineIndex]}`,
        })
        onFound(result.lineIndex)
        return
      }

      setPath([])
      if (result.type === 'invalid') {
        onMistake()
        setStatus({
          tone: 'error',
          text: '这条线还不能成句。按诗句顺序，沿着相邻的字再试一次。',
        })
        shakeBoard()
        return
      }
      if (result.type === 'already-found') {
        setStatus({ tone: 'hint', text: '这一句已经连成过了，再找下一句吧。' })
        return
      }
      if (result.type === 'cell-used') {
        setStatus({
          tone: 'hint',
          text: '已经连成的字不能再用；双击已用字或点「撤销上一条」可以退回上一句。',
        })
        return
      }
      setStatus({ tone: 'hint', text: '至少连成两个字再松手，才算一次成句。' })
    },
    [board, lines, onFound, onMistake, setPath, shakeBoard, solutions],
  )

  const undoLast = useCallback(() => {
    const last = foundPaths[foundPaths.length - 1]
    if (!last) return

    const remaining = foundPaths.slice(0, -1)
    setFoundPaths(remaining)
    usedCellsRef.current = new Set(remaining.flatMap((item) => item.path))
    foundRef.current.delete(last.lineIndex)
    setPath([])
    setStatus({ tone: 'hint', text: `已撤销上一条：${lines[last.lineIndex]}` })
    onUndo(last.lineIndex)
  }, [foundPaths, lines, onUndo, setPath])

  const finishDrag = useCallback(() => {
    const path = selectedRef.current
    draggingRef.current = false
    setDragging(false)
    lastPointRef.current = null
    const pointerId = pointerIdRef.current
    pointerIdRef.current = null
    if (pointerId !== null) {
      try {
        boardRef.current?.releasePointerCapture(pointerId)
      } catch {
        // 指针已经释放
      }
    }
    if (path.length >= 2) {
      validate(path)
    } else {
      setPath([])
      setStatus({ tone: 'hint', text: IDLE_TEXT })
    }
  }, [setPath, validate])

  const cancelDrag = useCallback(() => {
    draggingRef.current = false
    setDragging(false)
    pointerIdRef.current = null
    lastPointRef.current = null
    setPath([])
    setStatus({ tone: 'hint', text: IDLE_TEXT })
  }, [setPath])

  function appendCellAtPoint(x: number, y: number, current: number[]) {
    const target = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>('[data-strand-index]')
    if (!target || !boardRef.current?.contains(target)) return

    const index = Number(target.dataset.strandIndex)
    if (!Number.isInteger(index)) return
    if (current.includes(index) || usedCellsRef.current.has(index)) return

    const last = current[current.length - 1]
    if (last === undefined) return
    if (!isStrandAdjacent(last, index, board.columns, total)) return

    current.push(index)
  }

  /**
   * 快速划动时浏览器可能把多个 pointermove 合并/丢帧。沿两个采样点之间补点，
   * 否则手一快就会“明明划过了中间的字，却只识别到首尾”。
   */
  function extendPathToPoint(x: number, y: number) {
    const rect = boardRef.current?.getBoundingClientRect()
    if (!rect || rect.width <= 0 || rect.height <= 0) return

    const previous = lastPointRef.current
    lastPointRef.current = { x, y }
    const current = [...selectedRef.current]
    if (current.length === 0) return

    if (!previous) {
      appendCellAtPoint(x, y, current)
    } else {
      const dx = x - previous.x
      const dy = y - previous.y
      const distance = Math.hypot(dx, dy)
      const cell = Math.min(rect.width / board.columns, rect.height / board.rows)
      const step = Math.max(3, cell * 0.25)
      const count = Math.max(1, Math.ceil(distance / step))
      for (let i = 1; i <= count; i++) {
        appendCellAtPoint(previous.x + (dx * i) / count, previous.y + (dy * i) / count, current)
      }
    }

    if (current.length !== selectedRef.current.length) setPath(current)
  }

  function beginPointer(
    event: ReactPointerEvent<HTMLButtonElement>,
    index: number,
  ) {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (draggingRef.current) return
    if (event.pointerType !== 'mouse' && pointerIdRef.current !== null) return
    // 已连成句子的字不能再用；保留 click/dblclick，让双击可以撤销上一条。
    if (usedCellsRef.current.has(index)) return

    try {
      boardRef.current?.setPointerCapture(event.pointerId)
    } catch {
      // 个别嵌入环境不支持 pointer capture，仍可按 click 的键盘路径操作
    }
    pointerIdRef.current = event.pointerId
    draggingRef.current = true
    setDragging(true)
    lastPointRef.current = { x: event.clientX, y: event.clientY }
    setPath([index])
    setStatus({ tone: 'hint', text: DRAGGING_TEXT })
  }

  function movePointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current || pointerIdRef.current !== event.pointerId) return

    const native = event.nativeEvent as PointerEvent & {
      getCoalescedEvents?: () => PointerEvent[]
    }
    const coalesced =
      typeof native.getCoalescedEvents === 'function' ? native.getCoalescedEvents() : []
    for (const point of coalesced) extendPathToPoint(point.clientX, point.clientY)
    extendPathToPoint(event.clientX, event.clientY)
  }

  function endPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current || pointerIdRef.current !== event.pointerId) return
    // pointerup 的坐标也要补一次，不能只依赖最后一个 pointermove。
    extendPathToPoint(event.clientX, event.clientY)
    finishDrag()
  }

  function cancelPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current || pointerIdRef.current !== event.pointerId) return
    // 触屏上系统可能在句尾取消指针（例如手势竞争）；如果当前路径已经成句，
    // 应该照常收下，而不是把玩家刚连好的句子清掉。
    const result = resolveStrandAttempt(
      board,
      lines,
      [...foundRef.current],
      selectedRef.current,
      [...usedCellsRef.current],
    )
    if (result.type === 'matched') {
      finishDrag()
      return
    }
    cancelDrag()
  }

  function leavePointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return
    const pointerId = pointerIdRef.current
    // 有 pointer capture 时边界事件不会触发；这里只兜底不支持 capture 的环境。
    if (
      pointerId !== null &&
      typeof boardRef.current?.hasPointerCapture === 'function' &&
      boardRef.current.hasPointerCapture(pointerId)
    ) {
      return
    }
    extendPathToPoint(event.clientX, event.clientY)
    finishDrag()
  }

  /** 无障碍键盘路径：Tab 到字块按回车/空格选字；连成整句时自动判定。 */
  function activateWithKeyboard(index: number) {
    if (usedCellsRef.current.has(index)) {
      setStatus({
        tone: 'hint',
        text: '这个字已经连进上一句了，不能再选；双击已用字或点「撤销上一条」可以退回。',
      })
      return
    }

    const current = selectedRef.current
    if (current.includes(index)) return

    if (current.length === 0) {
      setPath([index])
      setStatus({
        tone: 'hint',
        text: `已选「${board.chars[index]}」。继续用回车或空格选相邻的字。`,
      })
      return
    }

    const last = current[current.length - 1]
    if (!isStrandAdjacent(last, index, board.columns, total)) {
      setStatus({
        tone: 'error',
        text: `「${board.chars[index]}」与上一个字不相邻，请先选上下左右或斜邻的字。`,
      })
      return
    }

    const next = [...current, index]
    setPath(next)
    const nextText = next.map((cell) => board.chars[cell]).join('')
    if (lines.some((line, lineIndex) => !foundRef.current.has(lineIndex) && line === nextText)) {
      validate(next)
    } else {
      setStatus({
        tone: 'hint',
        text: `已选 ${next.length} 字：${nextText}。继续选字，或按「确认连线」。`,
      })
    }
  }

  const currentText = selected.map((index) => board.chars[index]).join('')
  const boardMaxWidth = Math.min(560, board.columns * 68)
  const gridTemplateColumns = `repeat(${board.columns}, minmax(0, 1fr))`
  const gridTemplateRows = `repeat(${board.rows}, minmax(0, 1fr))`

  return (
    <div className="space-y-3">
      <div
        ref={boardRef}
        role="group"
        aria-label={`连字棋盘，共 ${total} 个字，${board.columns} 列。按住一个汉字，再滑过上下左右或斜邻的汉字，松手即可成句。`}
        aria-describedby="strands-board-help"
        className={cn(
          'strands-theme relative mx-auto w-full touch-none select-none overflow-hidden text-foreground',
          dragging ? 'cursor-grabbing' : 'cursor-default',
        )}
        style={{
          maxWidth: boardMaxWidth,
          aspectRatio: `${board.columns} / ${board.rows}`,
          containerType: 'inline-size',
        }}
        onPointerMove={movePointer}
        onPointerUp={endPointer}
        onPointerCancel={cancelPointer}
        onPointerLeave={leavePointer}
        onLostPointerCapture={(event) => {
          if (draggingRef.current && pointerIdRef.current === event.pointerId) cancelDrag()
        }}
      >
        {/* SVG 和网格必须共用同一个内容盒，线条才会落在正确的字块中心。 */}
        <div className="relative h-full w-full">
          <svg
            className="pointer-events-none absolute inset-0 z-0 h-full w-full"
            viewBox={`0 0 ${board.columns} ${board.rows}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {foundPaths.map(({ lineIndex, path }) => (
              <polyline
                key={lineIndex}
                points={path
                  .map((cell) => `${(cell % board.columns) + 0.5},${Math.floor(cell / board.columns) + 0.5}`)
                  .join(' ')}
                fill="none"
                stroke="currentColor"
                strokeWidth="0.34"
                strokeLinecap="round"
                strokeLinejoin="round"
                opacity="0.58"
              />
            ))}
            {selected.length > 1 ? (
              <polyline
                points={selected
                  .map((cell) => `${(cell % board.columns) + 0.5},${Math.floor(cell / board.columns) + 0.5}`)
                  .join(' ')}
                fill="none"
                stroke="var(--brand)"
                strokeWidth="0.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeDasharray="0.55 0.32"
                opacity="0.64"
              />
            ) : null}
          </svg>

          <div
            className="relative z-[1] grid h-full w-full"
            style={{ gridTemplateColumns, gridTemplateRows }}
          >
            {board.chars.map((char, index) => {
              const isSelected = selectedSet.has(index)
              const isUsed = usedCells.has(index)
              const row = Math.floor(index / board.columns) + 1
              const column = (index % board.columns) + 1
              return (
                <div key={`${index}-${char}`} className="p-[3px] sm:p-1">
                  <button
                    type="button"
                    data-strand-index={index}
                    data-strand-used={isUsed ? 'true' : undefined}
                    aria-label={`${char}，第 ${row} 行第 ${column} 列${isSelected ? '，已选' : ''}${isUsed ? '，已用，双击可撤销上一条' : ''}`}
                    aria-pressed={isSelected}
                    title={isUsed ? '双击撤销上一条' : undefined}
                    className={cn(
                      'flex h-full w-full items-center justify-center rounded-xl border border-transparent text-foreground leading-none transition-[background-color,color,transform] duration-150 focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1',
                      isSelected
                        ? 'scale-[0.96] cursor-pointer bg-brand text-brand-foreground'
                        : isUsed
                          ? 'cursor-default bg-foreground text-brand-foreground'
                          : 'cursor-pointer bg-transparent hover:bg-brand-muted active:scale-[0.96]',
                    )}
                    style={{
                      fontSize: `min(2.25rem, calc(52cqw / ${board.columns}))`,
                      fontWeight: 500,
                    }}
                    onPointerDown={(event) => beginPointer(event, index)}
                    onDoubleClick={(event) => {
                      if (!isUsed) return
                      event.preventDefault()
                      undoLast()
                    }}
                    onClick={(event) => {
                      // 鼠标/触屏的 click 会跟在 pointerup 后面；只把 detail=0 的激活当作键盘路径。
                      if (event.detail === 0) {
                        event.preventDefault()
                        activateWithKeyboard(index)
                      }
                    }}
                  >
                    {char}
                  </button>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      <p id="strands-board-help" className="sr-only">
        按住一个汉字，沿上下左右或斜邻的字滑动，松手即可成句。已经用过的字不能再选；双击已经用过的字，或按“撤销上一条”，可以退回上一句。也可以按 Tab 找到字块，用回车或空格选字；句成后会自动判定，未成句时按“确认连线”提交。
      </p>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        <span
          aria-live="polite"
          role="status"
          className={cn(
            'min-w-0 flex-1 leading-relaxed',
            status.tone !== 'hint' && 'font-medium text-foreground',
          )}
        >
          {status.text}
        </span>
      </div>

      {selected.length > 0 ? (
        <div className="flex min-h-9 flex-wrap items-center justify-center gap-x-2 gap-y-1.5 text-sm">
          <span className="text-muted-foreground">已选</span>
          <span className="min-w-0 break-all font-medium" aria-live="polite">
            {currentText}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 px-2 text-muted-foreground"
            onClick={() => {
              setPath([])
              setStatus({ tone: 'hint', text: IDLE_TEXT })
            }}
          >
            清除
          </Button>
          {selected.length >= 2 ? (
            <Button
              type="button"
              size="sm"
              className="h-8 px-3"
              onClick={() => validate(selectedRef.current)}
            >
              确认连线
            </Button>
          ) : null}
        </div>
      ) : null}

      {foundPaths.length > 0 ? (
        <div className="flex justify-center">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs text-muted-foreground"
            title="双击棋盘里已经用过的字也可以撤销上一条"
            onClick={undoLast}
          >
            撤销上一条
          </Button>
        </div>
      ) : null}
    </div>
  )
}
