import type { Page } from '@playwright/test'
import type { OverlayChunk } from '@/packages/map'
import { expect, test } from '@playwright/test'

// 用真实的 IndexedDB、对象 URL 和浏览器图片解码器，页面间只通过持久缓存共享数据。
const display = (page: Page, scope: string, encoded: boolean) =>
  page.evaluate(
    async ({ scope, encoded }) => {
      const root = '/src/stores/overlayResources/'
      const { openOverlayCache }: typeof import('@/stores/overlayResources/cache') = await import(
        root + 'cache.ts'
      )
      const { createOverlayManager }: typeof import('@/stores/overlayResources/manager') =
        await import(root + 'manager.ts')
      const url = '/d/underground/' + (encoded ? encodeURIComponent('枫丹 01.png') : '枫丹 01.png')
      const areaCodes = new Set(['test'])
      const chunk: OverlayChunk = {
        id: 'tower',
        url,
        areaCodes,
        label: '一层',
        item: { id: 'floor', name: '一层' },
        group: {
          id: 'group',
          name: '塔',
          mask: false,
          role: 'default',
          multiple: false,
          areaCodes,
          areaIndexes: new Map(),
        },
        bounds: [
          [0, 0],
          [10, 10],
        ],
      }
      const manager = createOverlayManager()
      manager.reset(openOverlayCache(scope), new Map([[chunk.id, chunk]]))
      manager.setVisible([chunk.id])
      const item = manager.resources.value[0]
      while (['queued', 'decoding', 'loading'].includes(item.status))
        await new Promise(requestAnimationFrame)
      const image = manager.images.value.get(url)
      const result = {
        status: item.status,
        attempts: item.attempts,
        count: manager.cachedCount.value,
        valid: !!image?.naturalWidth && image.src.startsWith('blob:'),
      }
      manager.reset()
      return result
    },
    { scope, encoded },
  )

test('叠层解码后缓存，重载复用，并按账号隔离清理', async ({ page }) => {
  let requests = 0
  await page.route('**/overlay-test.html', route =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>叠层缓存</title>' }),
  )
  await page.route('**/d/underground/**', route => {
    requests++
    return route.fulfill({ path: 'public/favicon.png', contentType: 'image/png' })
  })
  await page.goto('/overlay-test.html')
  const fresh = { status: 'ready', attempts: 1, count: 1, valid: true }
  const cached = { ...fresh, attempts: 0 }
  expect(await display(page, 'first', false)).toEqual(fresh)
  await page.reload()
  expect(await display(page, 'first', true)).toEqual(cached)
  expect(await display(page, 'second', true)).toEqual(fresh)
  await page.evaluate(async () => {
    const path = '/src/stores/overlayResources/cache.ts'
    const { openOverlayCache } = await import(path)
    await openOverlayCache('second').clear()
  })
  expect(await display(page, 'first', false)).toEqual(cached)
  expect(await display(page, 'second', false)).toEqual(fresh)
  expect(requests).toBe(3)
})
