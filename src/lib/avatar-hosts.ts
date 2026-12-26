/**
 * 头像域名白名单（**前后端共用**：`next.config.ts` 与 `RankAvatar` 都从这份清单取）。
 * 与主站 `gxwtf_react/src/lib/avatar-hosts.ts` 保持同一套规则。
 *
 * 为什么需要白名单：`next/image` 的优化器是在**服务端**去抓原图的，`remotePatterns` 之外的
 * 域名一律 400。而用户头像可能是自填的任意外链，不可能穷举，所以只加速**常见站点**
 * （产品口径：太杂的小图床不接管，交给浏览器直连）：
 *   - 名单内 → 走 `next/image`（服务端抓一次、缩到 32px 的 webp、`minimumCacheTTL` 内落盘复用）；
 *   - 名单外 → 普通 `<img>`（能用，只是不经过优化器）。
 *
 * 支持 `**.` 前缀的通配写法（`**.aliyuncs.com` 覆盖所有 OSS bucket 的域名）。
 * 加新域名只改这个数组，`next.config.ts` 会跟着生成 `remotePatterns`，不用两处同步。
 */

/** 允许 next/image 优化的头像域名（`**` 前缀表示任意子域） */
export const AVATAR_REMOTE_HOSTS = [
  'gxwtf.cn', // 默认头像 / 站内头像（/avatar?userId=…）
  'cn.cravatar.com', // 邮箱头像（Gravatar 的国内镜像，avatarSystem.js 用的就是它）
  'gravatar.com',
  'www.gravatar.com',
  'secure.gravatar.com',
  '**.aliyuncs.com', // 阿里云 OSS（学校/机构头像，同一 bucket 下见过两种打头的主机名）
] as const;

/** 主机名是否命中某条白名单规则（`**.example.com` 同时匹配自身与任意子域） */
function matchesHost(hostname: string, pattern: string): boolean {
  if (pattern.startsWith('**.')) {
    const suffix = pattern.slice(3);
    return hostname === suffix || hostname.endsWith(`.${suffix}`);
  }
  return hostname === pattern;
}

/**
 * 这个头像地址能否交给 next/image 优化器。
 *
 * 只放行 https + 白名单主机；解析失败的地址一律返回 false（调用方退回普通 `<img>`）。
 */
export function isOptimizableAvatarUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return AVATAR_REMOTE_HOSTS.some((pattern) => matchesHost(parsed.hostname, pattern));
}

/**
 * 广学账号头像地址：主站 `/avatar?userId=…` 接口（自填头像 → Gravatar 镜像 → 默认图）。
 * 与其他站内组件（`UserMenu`、审核名单）同源；头像显示走 `RankAvatar` 的 next/image 缓存。
 */
export function accountAvatarUrl(userId: number | null | undefined, size = 80): string | null {
  if (!userId || !Number.isInteger(userId) || userId <= 0) return null;
  return `https://gxwtf.cn/avatar?userId=${userId}&s=${size}`;
}
