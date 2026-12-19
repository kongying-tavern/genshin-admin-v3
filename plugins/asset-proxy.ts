import type { Connect, ProxyOptions } from 'vite'

const legacyIcon = /^\/legacy\/(-?\d+)(?=\/images\/)/
const imagePath =
  /^\/(?:icons|images)\/(?:[^/?#\\]+\/)*[^/?#\\]+\.(?:apng|avif|gif|jpe?g|png|svg|webp)$/i

export const assetProxy = (prefix: string, base: string): Record<string, ProxyOptions> => {
  if (!prefix) return {}
  const upstream = new URL(base)
  const rewrite = (url: string) => url.slice(prefix.length).replace(legacyIcon, '')
  return {
    [prefix + '/']: {
      target: upstream.origin + upstream.pathname,
      changeOrigin: true,
      rewrite,
      bypass(req) {
        if (!req.url || (req.method !== 'GET' && req.method !== 'HEAD')) return false
        const path = rewrite(req.url).split('?')[0]
        if (!imagePath.test(path) || /%(?:2e|2f|5c|25)|\/\.{1,2}\//i.test(path)) return false

        // 公共图片不使用本地登录信息，也不复用瓦片代理的 Cookie。
        delete req.headers.cookie
        delete req.headers.authorization
        delete req.headers['proxy-authorization']
        delete req.headers.referer
        delete req.headers.origin
      },
      configure(proxy) {
        proxy.on('proxyRes', (response, request: Connect.IncomingMessage) => {
          const { headers } = response
          delete headers['set-cookie']
          headers['content-security-policy'] = "default-src 'none'; sandbox"
          headers['x-content-type-options'] = 'nosniff'

          if (response.statusCode !== 404) return
          const id = request.originalUrl?.slice(prefix.length).match(legacyIcon)?.[1]
          if (!id) return
          response.statusCode = 302
          response.statusMessage = 'Found'
          // 只保留渲染器的源图选项，避免将原地址的签名传给其他资源。
          const query = new URL(request.url!, upstream).searchParams
          headers.location = `${prefix}/icons/${id}.png${query.get('with_origin') === '1' ? '?with_origin=1' : ''}`
          headers['cache-control'] = 'no-store'
        })
      },
    },
  }
}
