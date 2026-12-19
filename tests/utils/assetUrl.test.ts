import { assetUrl, iconUrl } from '@/utils/assetUrl'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const base = 'https://assets.example.test/world'
const prefix = '/__asset_proxy'

beforeEach(() => {
  vi.stubEnv('VITE_ASSETS_BASE', base + '/')
  vi.stubEnv('ASSET_PROXY_BASE', prefix)
})
afterEach(() => vi.unstubAllEnvs())

describe('公共图片请求地址', () => {
  it('仅重写指定资源服务器下的图片，保留原始查询串', () => {
    const path = '/icons/-1.png?key=a%2Bb%20c&with_origin=1#test'
    expect(assetUrl(base + path)).toBe(prefix + path)
    expect(assetUrl('images/2025-09-11/file.png')).toBe(prefix + '/images/2025-09-11/file.png')
    expect(assetUrl('icons/87.png')).toBe(prefix + '/icons/87.png')
  })

  it('旧图标只对默认图启用按 ID 回退，不改变提交数据', () => {
    const icon = {
      id: 35,
      url: 'images/2025-09-11/file.png',
      urlVariants: { active: 'images/2025-09-11/active.png' },
    }
    expect(iconUrl(icon)).toBe(prefix + '/legacy/35/images/2025-09-11/file.png')
    expect(iconUrl(icon, 'default')).toBe(iconUrl(icon))
    expect(iconUrl(icon, 'active')).toBe(prefix + '/images/2025-09-11/active.png')
    expect(iconUrl(icon, 'inactive')).toBeUndefined()
    expect(icon.url).toBe('images/2025-09-11/file.png')
    expect(iconUrl()).toBeUndefined()
  })

  it.each([
    'https://assets.example.test.other.test/world/icons/1.png',
    'https://assets.example.test/world-other/icons/1.png',
    'https://user@assets.example.test/world/icons/1.png',
    base + '/tiles_world/3/2_4.png',
    base + '/api/icons/1.png',
    '/icons/unknown.webp',
    '/__asset_proxy/icons/1.png',
    'blob:https://editor.example.test/id',
    'data:image/png;base64,AAAA',
  ])('其他地址原样返回 %s', src => {
    expect(assetUrl(src)).toBe(src)
  })

  it('没有开发代理时保留接口原值', () => {
    vi.stubEnv('ASSET_PROXY_BASE', '')
    expect(assetUrl(base + '/icons/1.png')).toBe(base + '/icons/1.png')
    expect(assetUrl('images/file.png', 35)).toBe('images/file.png')
  })
})
