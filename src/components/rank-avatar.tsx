'use client';

/**
 * 榜单头像（与主站 `gxwtf_react/src/components/rank/RankAvatar.tsx` 同一套逻辑）。
 *
 * 上游头像站（cravatar / 洛谷 / 图床 / OSS）经常很慢，所以这里分两条路：
 *   1. **域名在 `AVATAR_REMOTE_HOSTS` 白名单里** → 用 `next/image`：由本机抓一次原图、缩成
 *      32px 的 webp 落盘缓存（`.next/cache/images`），以后所有人直接吃缓存，浏览器也不用
 *      再跟第三方建连。站内头像 `/avatar?userId=…` 会 302 到真实头像，同样由本机抓取并缓存。
 *   2. **其它域名** → 退回普通 `<img>`。用户自填外链不可能穷举进白名单，硬走 next/image
 *      会 400 破图。
 *
 * 两条路都在 `onError` 时退回首字母圆牌——第三方图挂了也不会出现破图图标。
 */

import Image from 'next/image';
import { useState } from 'react';

import { isOptimizableAvatarUrl } from '@/lib/avatar-hosts';
import { cn } from '@/lib/utils';

const AVATAR_SIZE = 32;

function initials(name: string) {
  const t = (name || '匿名').trim();
  return t.slice(0, 2).toUpperCase();
}

export function RankAvatar({
  src,
  name,
  className,
  fallbackClassName,
}: {
  src?: string | null;
  name?: string | null;
  className?: string;
  fallbackClassName?: string;
}) {
  const [failed, setFailed] = useState(false);

  const boxClass = cn(
    'size-8 shrink-0 rounded-full bg-muted object-cover ring-1 ring-border',
    className
  );

  if (failed || !src) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground',
          fallbackClassName
        )}
      >
        {initials(name || '匿名')}
      </span>
    );
  }

  if (isOptimizableAvatarUrl(src)) {
    return (
      <Image
        src={src}
        alt=""
        width={AVATAR_SIZE}
        height={AVATAR_SIZE}
        quality={75}
        onError={() => setFailed(true)}
        className={boxClass}
      />
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      width={AVATAR_SIZE}
      height={AVATAR_SIZE}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={boxClass}
    />
  );
}
