import cards from '@/data/games/cards.json'
import type { GameCard, GameVersion } from '@/lib/games'

const allCards = cards as unknown as GameCard[]

export async function GET(request: Request) {
  const url = new URL(request.url)
  const version = url.searchParams.get('version')
  const list =
    version === 'junior' || version === 'senior'
      ? allCards.filter((card) => card.version === (version as GameVersion))
      : allCards
  return Response.json(list, {
    headers: {
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  })
}
