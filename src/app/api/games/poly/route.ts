import questions from '@/data/games/poly.json'
import type { PolyQuestion } from '@/lib/poly'

const allQuestions = questions as unknown as PolyQuestion[]

export async function GET(request: Request) {
  const url = new URL(request.url)
  const version = url.searchParams.get('version')
  const list =
    version === 'junior' || version === 'senior'
      ? allQuestions.filter((question) => question.version === version)
      : allQuestions
  return Response.json(list, {
    headers: {
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  })
}
