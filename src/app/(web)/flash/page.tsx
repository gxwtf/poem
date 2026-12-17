import { SiteHeader } from '@/components/site-header'
import { FlashGame } from '@/components/games/flash-game'

export default function Page() {
  return (
    <>
      <SiteHeader data={[{ name: '游戏中心', href: '/games' }]} now="百词斩" />
      <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
        <FlashGame />
      </div>
    </>
  )
}
