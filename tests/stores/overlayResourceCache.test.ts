import { describe, expect, it } from 'vitest'
import { overlayResourceKey } from '@/stores/overlayResources/cache'

const root = 'https://images.example.test/d/underground/'

describe('叠层资源的本地缓存标识', () => {
  it('配置地址的中文、空格和转义字符按路径段解码，忽略仅供页面使用的片段', () => {
    const key = overlayResourceKey(`${root}枫丹/地图 A.png`)
    expect(overlayResourceKey(`${root}%e6%9e%ab%e4%b8%b9/%E5%9C%B0%E5%9B%BE%20%41.png#view`)).toBe(
      key,
    )
  })

  it('相对路径按当前页面解析，图源主机参与标识', () => {
    const path = '/d/underground/map.png'
    const key = overlayResourceKey(path)
    expect(key).toBe(overlayResourceKey(new URL(path, document.baseURI).href))
    expect(key).not.toBe(overlayResourceKey(`${root}map.png`))
  })

  it.each([
    ['x%2Fy.png', 'x/y.png'],
    ['x%252Fy.png', 'x%2Fy.png'],
    ['x%3Fy.png', 'x?y.png'],
    ['x.png?v=1', 'x.png?v=2'],
    ['x.png?a=1%26b=2', 'x.png?a=1&b=2'],
    ['x.png?a=1&a=2', 'x.png?a=2&a=1'],
  ])('区分 %s 与 %s', (a, b) => {
    expect(overlayResourceKey(root + a)).not.toBe(overlayResourceKey(root + b))
  })

  it('不持久化明文凭据，错误转义也不会阻塞索引', () => {
    for (const path of ['x.png', 'x%zz.png']) {
      const url = `${root}${path}?token=private-value`
      const key = overlayResourceKey(url)
      expect(key).toMatch(/^[a-f0-9]{32}$/)
      expect(overlayResourceKey(url)).toBe(key)
      expect(overlayResourceKey(url + '2')).not.toBe(key)
    }
  })
})
