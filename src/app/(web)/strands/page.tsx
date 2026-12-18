import { SiteHeader } from '@/components/site-header'
import { StrandsGame } from '@/components/games/strands-game'

export default function Page() {
  return (
    <>
      <SiteHeader data={[{ name: '游戏中心', href: '/games' }]} now="古诗连词" />
      <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
        <StrandsGame />
      </div>
    </>
  )
}
