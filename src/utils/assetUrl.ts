import type { IconVo } from '@/api/alova/globals'

// 只在请求图片时转换地址，表单、数据库和接口始终保留原始 URL。
export function assetUrl(src: string, iconId?: number): string
export function assetUrl(src?: string, iconId?: number): string | undefined
export function assetUrl(src?: string, iconId?: number) {
  const proxy = import.meta.env.ASSET_PROXY_BASE
  const base = import.meta.env.VITE_ASSETS_BASE
  if (!src || !proxy || !base) return src

  const relative = /^(?:icons|images)\//.test(src)
  if (!relative && !/^https?:\/\//i.test(src)) return src
  const upstream = new URL(base)
  const root = upstream.pathname.replace(/\/+$/, '') + '/'
  const url = URL.parse(src, upstream.origin + root)
  if (!url || url.username || url.password || url.origin !== upstream.origin) return src
  if (!url.pathname.startsWith(root)) return src
  const path = url.pathname.slice(root.length)
  if (!/^(?:icons|images)\//.test(path)) return src

  // 旧版默认图标有时只返回对象存储键。代理可在原图 404 时按 ID 查找公开副本。
  const fallback =
    relative && path.startsWith('images/') && Number.isSafeInteger(iconId)
      ? `/legacy/${iconId}`
      : ''
  return `${proxy}${fallback}/${path}${url.search}${url.hash}`
}

export const iconUrl = (
  icon?: Pick<IconVo, 'id' | 'url' | 'urlVariants'> | null,
  variant?: string,
) =>
  variant && variant !== 'default'
    ? assetUrl(icon?.urlVariants?.[variant])
    : assetUrl(icon?.url, icon?.id)
