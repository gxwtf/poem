import mixedLines from '@/data/games/strands-mixed.json'
import type { GameVersion } from '@/lib/games'
import {
  createStrandsMixedPuzzle,
  filterStrandsMixedLines,
  isStrandsMixedSource,
  pickStrandsMixedLines,
  STRANDS_MIXED_SOURCE_SHORT_LABELS,
  type StrandsMixedData,
} from '@/lib/strands'

const mixedData = mixedLines as unknown as StrandsMixedData

export async function GET(request: Request) {
  const url = new URL(request.url)
  const source = url.searchParams.get('source') ?? 'all'
  const version = url.searchParams.get('version')
  if (!isStrandsMixedSource(source)) {
    return Response.json({ error: '未知的混合范围' }, { status: 400 })
  }
  if (version !== 'junior' && version !== 'senior' && version !== 'all') {
    return Response.json({ error: '未知的学段' }, { status: 400 })
  }
  const versions: readonly GameVersion[] =
    version === 'all' ? ['junior', 'senior'] : [version]

  const booksParam = url.searchParams.get('books')
  const books =
    booksParam === null
      ? null
      : booksParam
          .split(',')
          .map((book) => book.trim())
          .filter(Boolean)

  const pool = filterStrandsMixedLines(
    mixedData[source] ?? [],
    source,
    versions,
    books,
  )
  const lines = pickStrandsMixedLines(pool)
  if (lines.length === 0) {
    return Response.json(
      { error: `当前范围可混合的${STRANDS_MIXED_SOURCE_SHORT_LABELS[source]}句子太少，请调整册次或来源。` },
      { status: 404 },
    )
  }

  return Response.json(createStrandsMixedPuzzle(source, lines), {
    headers: { 'Cache-Control': 'no-store' },
  })
}
