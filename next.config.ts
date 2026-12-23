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
