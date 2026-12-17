import Link from 'next/link'
import { ArrowRight, Grid3x3, Layers, LayoutGrid, Shuffle, Zap } from 'lucide-react'

import { SiteHeader } from '@/components/site-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

const games = [
  {
    href: '/games/match',
    title: '消消乐',
    description: '把词语卡和释义卡配成一对，支持单人计时与双人同屏。',
    tag: '词义配对',
    icon: Shuffle,
  },
  {
    href: '/games/flash',
    title: '百词斩',
    description: '看词语和原句，四选一选出它在句中的意思，支持键盘作答。',
    tag: '四选一',
    icon: Zap,
  },
  {
    href: '/games/poly',
    title: '一词多义',
    description: '给课内原句，从几个成语中选出加点字意思相同的一项。',
    tag: '成语选义',
    icon: Layers,
  },
  {
    href: '/games/puzzle',
    title: '诗文填字',
    description: '根据篇名和字数线索，把散落的字填回横向、纵向交叉的诗句里。',
    tag: '纵横填字',
    icon: LayoutGrid,
  },
  {
    href: '/gridgame',
    title: '诗词九宫格',
    description: '从九宫格里依次挑字，拼出完整的诗句。',
    tag: '拼句',
    icon: Grid3x3,
  },
]

export default function GamesPage() {
  return (
    <>
      <SiteHeader now="游戏" />
      <div className="flex flex-1 flex-col gap-4 p-3 sm:p-4 md:p-6">
        <div className="mx-auto w-full max-w-6xl space-y-4">
          <div className="space-y-1">
            <h1 className="text-2xl font-semibold tracking-tight text-brand">小游戏</h1>
            <p className="text-sm text-muted-foreground">
              用配对、四选一的方式熟记古诗文里的重点字词。所有游戏都支持手机与深浅色模式。
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {games.map((game) => (
              <Card
                key={game.href}
                className="group flex flex-col transition-colors hover:border-brand/50"
              >
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex size-10 items-center justify-center rounded-lg bg-brand-muted text-brand">
                      <game.icon className="size-5" />
                    </span>
                    <Badge variant="secondary" className="rounded-full">
                      {game.tag}
                    </Badge>
                  </div>
                  <CardTitle className="mt-2 text-lg">{game.title}</CardTitle>
                  <CardDescription className="leading-relaxed">
                    {game.description}
                  </CardDescription>
                </CardHeader>
                <CardContent className="mt-auto">
                  <Button asChild variant="outline" className="w-full group-hover:border-brand/60">
                    <Link href={game.href}>
                      开始游戏
                      <ArrowRight />
                    </Link>
                  </Button>
                </CardContent>
              </Card>
            ))}
          </div>
          <p className="text-xs leading-relaxed text-muted-foreground">
            词卡、一词多义题库与填字用句来自本站古诗文篇目的课下注释、逐句注释与原文；部分词条、易错字及少量内容经授权补充自曹馨宁老师设计的《文言知识小游戏》，并做了人工审校。
          </p>
        </div>
      </div>
    </>
  )
}
