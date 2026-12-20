"use client"

import * as React from "react"
import { useVersion } from "@/components/version-provider";
import {
    Gamepad2,
    LifeBuoy,
    Send,
    CircleStop,
    Tag,
    UserPen,
    BookOpenText,
    Info,
    Star,
    BookMarked
} from "lucide-react"

import { NavMain } from "@/components/nav-main"
import { NavSecondary } from "@/components/nav-secondary"
import { NavUser } from "@/components/nav-user"
import {
    Sidebar,
    SidebarContent,
    SidebarFooter,
    SidebarHeader,
    SidebarMenu,
    SidebarMenuButton,
    SidebarMenuItem,
} from "@/components/ui/sidebar"
import Link from "next/link";
import useSession from "@/lib/use-session";
import { Icon } from "@/components/icon";

const data = {
    navMain: [
        {
            title: "古诗文",
            url: "/overview",
            icon: Icon,
            items: [
                {
                    title: "概览",
                    url: "/overview",
                },
                {
                    title: "标签",
                    url: "/tag/poem",
                },
                {
                    title: "收藏",
                    url: "/star/poem",
                },
                {
                    title: "完胜默写",
                    url: "/perfect-dictation",
                },
                {
                    title: "默写整理",
                    url: "/dictation",
                },
                {
                    title: "默写错题本",
                    url: "/dictation/mistakes",
                },
            ],
        },
        {
            title: "字词积累",
            url: "/vocabulary",
            icon: BookMarked,
            items: [
                {
                    title: "公开词库",
                    url: "/vocabulary",
                },
                {
                    title: "我的积累本",
                    url: "/vocabulary/me",
                },
            ],
        },
        {
            title: "收藏",
            url: "/star/poem",
            icon: Star,
            isActive: false,
            items: [
                {
                    title: "古诗文",
                    url: "/star/poem",
                },
                {
                    title: "句子",
                    url: "/star/sentence",
                },
            ],
        },
        {
            title: "作者",
            url: "/authors",
            icon: UserPen,
            items: [
                {
                    title: "概览",
                    url: "/authors",
                },
                {
                    title: "标签",
                    url: "/tag/author",
                },
            ],
        },
        {
            title: "读书课",
            url: "/articles",
            icon: BookOpenText,
            items: [
                {
                    title: "概览",
                    url: "/articles",
                },
                {
                    title: "标签",
                    url: "/tag/article",
                },
            ],
        },
        {
            title: "标签",
            url: "/tag/poem",
            icon: Tag,
            items: [
                {
                    title: "古诗文标签",
                    url: "/tag/poem",
                },
                {
                    title: "作者标签",
                    url: "/tag/author",
                },
                {
                    title: "读书课标签",
                    url: "/tag/article",
                },
            ],
        },
        {
            title: "游戏",
            url: "/games",
            icon: Gamepad2,
            items: [
                {
                    title: "游戏中心",
                    url: "/games",
                },
                {
                    title: "消消乐",
                    url: "/match",
                },
                {
                    title: "百词斩",
                    url: "/flash",
                },
                {
                    title: "一词多义",
                    url: "/poly",
                },
                {
                    title: "诗文填字",
                    url: "/puzzle",
                },
                {
                    title: "古诗连词",
                    url: "/strands",
                },
                {
                    title: "诗词九宫格",
                    url: "/gridgame",
                },
            ],
        },
        {
            title: "关于",
            url: "/about",
            icon: Info,
        },
    ],
    navSecondary: [
        {
            title: "帮助",
            url: "https://docs.gxwtf.cn/#/poem/",
            icon: LifeBuoy,
        },
        {
            title: "反馈",
            url: "https://gxwtf.cn/feedback/new",
            icon: Send,
        },
        {
            title: "广学五题坊",
            url: "https://gxwtf.cn/",
            icon: CircleStop,
        }
    ],
	projects: []
}

export function AppSidebar({ ...props }: React.ComponentProps<typeof Sidebar>) {
    const { version } = useVersion();
    const { session } = useSession();
    return (
        <Sidebar collapsible="icon"
            {...props}
        >
            <SidebarHeader>
                <SidebarMenu>
                    <SidebarMenuItem>
                        <SidebarMenuButton size="lg" asChild>
                            <Link href="/dashboard">
                                <div className="bg-sidebar-primary text-sidebar-primary-foreground flex aspect-square size-8 items-center justify-center rounded-lg">
                                    <Icon className="size-4" />
                                </div>
                                <div className="grid flex-1 text-left text-sm leading-tight">
                                    <span className="truncate font-medium">广学古诗文</span>
                                    {version === 'senior' ? (
                                        <span className="truncate text-xs">高中版</span>
                                    ) : (
                                        <span className="truncate text-xs">初中版</span>
                                    )}
                                </div>
                            </Link>
                        </SidebarMenuButton>
                    </SidebarMenuItem>
                </SidebarMenu>
            </SidebarHeader>
            <SidebarContent>
                <NavMain items={data.navMain} />
                {/* {session?.isLoggedIn && (
                    <NavProjects projects={data.projects} />
                )} */}
                <NavSecondary items={data.navSecondary} className="mt-auto" />
            </SidebarContent>
            <SidebarFooter>
                {session?.isLoggedIn && (
                    <NavUser user={{ name: session?.username, email: session?.email, avatar: `https://gxwtf.cn/avatar?userId=${session?.userid}`, vip: session?.admin }} />
                )}
                {!session?.isLoggedIn && (
                    <NavUser user={{ name: "游客", email: "", avatar: "#", vip: false }} />
                )}
            </SidebarFooter>
        </Sidebar>
    )
}
