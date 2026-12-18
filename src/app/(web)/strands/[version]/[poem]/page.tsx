import { notFound } from 'next/navigation'

import { SiteHeader } from '@/components/site-header'
import { StrandsGame } from '@/components/games/strands-game'

interface Props {
  params: Promise<{ version: string; poem: string }>
}

function parsePoemParam(value: string): string {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}

export async function generateMetadata({ params }: Props) {
  const { poem } = await params
  const title = parsePoemParam(poem)
  return {
    title: `古诗连词 · ${title} - 广学古诗文`,
    description: `${title}的古诗连词小游戏：把散落的字连成原句。`,
  }
}

export default async function Page({ params }: Props) {
  const { version, poem } = await params
  if (version !== 'junior' && version !== 'senior') notFound()
  const title = parsePoemParam(poem)

  return (
    <>
      <SiteHeader
        data={[
          { name: '古诗文', href: '/overview' },
          { name: title, href: `/poem/${version}/${title}` },
        ]}
        now="古诗连词"
      />
      <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
        <StrandsGame fixedPoem={{ version, title }} />
      </div>
    </>
  )
}
