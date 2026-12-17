import { SiteHeader } from '@/components/site-header'
import { GameCenter } from '@/components/games/game-center'

export default function GamesPage() {
  return (
    <>
      <SiteHeader now="游戏中心" />
      <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
        <GameCenter />
      </div>
    </>
  )
}
