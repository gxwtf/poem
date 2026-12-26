// next.config.ts
import type { NextConfig } from "next";
import createMDX from '@next/mdx';
import path from 'path';

const withMDX = createMDX({
    extension: /\.(md|mdx)$/,
    options: {
        remarkPlugins: ['remark-gfm'],
    }
});

const nextConfig: NextConfig = {
    /**
     * 图片优化（`next/image` 的内置优化器，与主站 gxwtf_react 同一套参数）。
     *
     * 排行榜头像的上游经常很慢（主站 /avatar 302、cravatar、图床、OSS…），原生 `<img>` 每次都由
     * **浏览器**去第三方拉原图，慢且完全没有复用。改用优化器后：
     *   ① 由本机去抓一次原图，缩到 32px 并存成 webp → 体积从几十上百 KB 掉到几 KB；
     *   ② 结果落盘在 `.next/cache/images` 并带长 Cache-Control，**第二个人开始直接吃缓存**；
     *   ③ 浏览器只跟本站打交道，不用再等第三方握手。
     *
     * remotePatterns 保留通配（书籍/文章图片等仍可能来自任意域名）；头像走不走优化器由
     * `RankAvatar` 里的 `src/lib/avatar-hosts.ts` 白名单决定。
     */
    images: {
        remotePatterns: [
            {
                protocol: 'https',
                hostname: '**',
                port: '',
                pathname: '/**',
            },
            {
                protocol: 'http',
                hostname: '**',
                port: '',
                pathname: '/**',
            }
        ],
        // 头像只有 32px，webp 足够；Next 16 要求显式列出允许的 quality
        formats: ['image/webp'],
        qualities: [75],
        // 头像几乎不变，缓存一天（缓存键是原图 URL，换头像后由 /avatar 302 重新抓取）
        minimumCacheTTL: 86_400,
        // 上游 /avatar 会 302 到 cravatar/OSS，跟两层就够，避免被重定向链拖慢
        maximumRedirects: 2,
    },
    pageExtensions: ['ts', 'tsx', 'md', 'mdx', 'js', 'jsx'],
    // 开发环境的左下角悬浮指示器会挡住页面底部的按钮（背诵悬浮按钮/字母键盘），关掉
    devIndicators: false,
    // 阿里云 NLS SDK 依赖 ws 等 Node 模块，交给 Node 运行时加载，不参与打包
    serverExternalPackages: ["alibabacloud-nls", "@alicloud/pop-core"],
    // 小游戏子路由去掉 /games 前缀；旧链接先临时重定向，方便已收藏的地址过渡
    async redirects() {
        return [
            { source: '/games/match', destination: '/match', permanent: false },
            { source: '/games/flash', destination: '/flash', permanent: false },
            { source: '/games/poly', destination: '/poly', permanent: false },
            { source: '/games/puzzle', destination: '/puzzle', permanent: false },
            { source: '/games/strands', destination: '/strands', permanent: false },
        ];
    },
};

export default withMDX(nextConfig);
