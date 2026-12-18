import strands from '@/data/games/strands.json'
import type { GameVersion } from '@/lib/games'
import type { StrandPuzzle } from '@/lib/strands'

const allStrands = strands as unknown as StrandPuzzle[]

export async function GET(request: Request) {
  const url = new URL(request.url)
  const version = url.searchParams.get('version')
  const list =
    version === 'junior' || version === 'senior'
      ? allStrands.filter((item) => item.version === (version as GameVersion))
      : allStrands

  return Response.json(list, {
    headers: {
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  })
}
