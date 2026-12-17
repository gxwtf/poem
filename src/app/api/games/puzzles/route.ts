import puzzles from '@/data/games/puzzles.json'
import type { PuzzleLine } from '@/lib/puzzles'

const allPuzzles = puzzles as unknown as PuzzleLine[]

export async function GET(request: Request) {
  const url = new URL(request.url)
  const version = url.searchParams.get('version')
  const list =
    version === 'junior' || version === 'senior'
      ? allPuzzles.filter((puzzle) => puzzle.version === version)
      : allPuzzles
  return Response.json(list, {
    headers: {
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  })
}
