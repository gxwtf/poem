import { SiteHeader } from '@/components/site-header'
import { PolyGame } from '@/components/games/poly-game'

export default function Page() {
  return (
    <>
      <SiteHeader data={[{ name: '游戏中心', href: '/games' }]} now="一词多义" />
      <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
        <PolyGame />
      </div>
    </>
  )
}
