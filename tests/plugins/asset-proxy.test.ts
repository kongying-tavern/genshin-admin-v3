import type { AddressInfo } from 'node:net'
import { createServer as createHttpServer } from 'node:http'
import type { ViteDevServer } from 'vite'
import { createServer } from 'vite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { assetProxy } from '../../plugins/asset-proxy'

const prefix = '/__asset_proxy'
const requests: { url?: string; method?: string; headers: Record<string, unknown> }[] = []
const assets = createHttpServer(({ url, method, headers }, res) => {
  requests.push({ url, method, headers })
  res.setHeader('set-cookie', 'remote=private')
  if (url?.includes('missing')) res.statusCode = 404
  if (url?.includes('denied')) res.statusCode = 403
  res.setHeader('content-type', 'image/png')
  res.end('测试图片')
})
let server: ViteDevServer
let origin: string

beforeAll(async () => {
  await new Promise<void>(resolve => assets.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${(assets.address() as AddressInfo).port}/world/`
  server = await createServer({
    configFile: false,
    envDir: false,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0, ws: false, proxy: assetProxy(prefix, base) },
    optimizeDeps: { noDiscovery: true, include: [] },
  })
  await server.listen()
  origin = `http://127.0.0.1:${(server.httpServer!.address() as AddressInfo).port}${prefix}`
})
beforeEach(() => {
  requests.length = 0
})
afterAll(async () => {
  await server?.close()
  assets.close()
})

describe('开发服务公共图片代理', () => {
  it('转发路径和查询串，隔离本地认证信息和远端 Cookie', async () => {
    const path = '/icons/-1.png?with_origin=1&v=a%2Fb'
    const response = await fetch(origin + path, {
      headers: {
        cookie: 'local=private',
        authorization: 'Bearer private',
        referer: 'https://editor.example.test/?key=private',
        origin: 'https://editor.example.test',
      },
    })
    expect(await response.text()).toBe('测试图片')
    expect(response.headers.has('set-cookie')).toBe(false)
    expect(requests).toHaveLength(1)
    expect(requests[0].url).toBe('/world' + path)
    for (const name of ['authorization', 'cookie', 'referer', 'origin']) {
      expect(requests[0].headers).not.toHaveProperty(name)
    }
  })

  it('只有旧版默认图标的 404 可回退一次，签名不会转发到另一个地址', async () => {
    const response = await fetch(
      origin + '/legacy/35/images/missing.png?signature=private&with_origin=1',
    )
    expect(response.status).toBe(200)
    expect(response.url).toBe(origin + '/icons/35.png?with_origin=1')
    expect(requests.map(request => request.url)).toEqual([
      '/world/images/missing.png?signature=private&with_origin=1',
      '/world/icons/35.png?with_origin=1',
    ])
    expect((await fetch(origin + '/legacy/35/images/denied.png')).status).toBe(403)
    expect((await fetch(origin + '/images/missing.png')).status).toBe(404)
    const head = await fetch(origin + '/legacy/35/images/current.png', { method: 'HEAD' })
    expect(head.redirected).toBe(false)
    expect(requests.at(-1)).toMatchObject({ method: 'HEAD', url: '/world/images/current.png' })
  })

  it.each([
    ['/icons/1.png', 'POST'],
    ['/tiles_world/3/2_4.png', 'GET'],
    ['/api/icons/1.png', 'GET'],
    ['/images/invalid.html', 'GET'],
    ['/images/%2e%2e%2Fapi/1.png', 'GET'],
    ['/legacy/id/images/a.png', 'GET'],
    ['//other.example.test/icons/1.png', 'GET'],
  ])('拒绝不属于公共图片的请求 %s %s', async (path, method) => {
    expect((await fetch(origin + path, { method })).status).toBe(404)
    expect(requests).toHaveLength(0)
  })

  it('构建和预览关闭代理时不注册路由', () => {
    expect(assetProxy('', 'https://assets.example.test')).toEqual({})
  })
})
