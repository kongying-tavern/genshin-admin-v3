import type { Page } from '@playwright/test'
import { expect, test } from '@playwright/test'

async function openMap(page: Page) {
  let groupId = ''
  let count = 0
  await page.route('**/marker-link.html', route =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body style="margin:0"><canvas></canvas>',
    }),
  )
  await page.route('**/__e2e_api/api/**', async route => {
    const path = new URL(route.request().url()).pathname
    const reply = (data: unknown) => route.fulfill({ json: { data } })
    if (path.endsWith('/marker_link/link')) {
      groupId = `group-${++count}`
      return reply(groupId)
    }
    if (path.endsWith('/marker_link/delete')) {
      const groups = [groupId]
      groupId = ''
      return reply({ groups, markers: [1, 2] })
    }
    if (path.endsWith('/marker_link/get/list')) {
      const { isTraverse, groupIds } = route.request().postDataJSON()
      if (!groupId || (!isTraverse && !groupIds.includes(groupId))) return reply({})
      // Java 按两端复用已软删的边 ID，每次关联分配新组，点位版本保持不变。
      return reply({ [groupId]: [{ id: 42, groupId, fromId: 1, toId: 2, linkAction: 'TRIGGER' }] })
    }
    if (path.endsWith('/marker/get/list_byid')) {
      return reply(
        route
          .request()
          .postDataJSON()
          .markerIdList.map((id: number) => ({
            id,
            version: 1,
            linkageId: groupId,
            position: id === 1 ? '32,64' : '288,64',
            itemList: [{ itemId: id }],
          })),
      )
    }
    return route.abort()
  })
  await page.goto('/marker-link.html')
  return page.evaluateHandle(async () => {
    const path = '/tests/e2e/support/markerLink.ts'
    const { openLinkMap }: typeof import('./support/markerLink') = await import(path)
    return openLinkMap(document.querySelector('canvas')!)
  })
}

test('创建后立即聚焦任一端可见连线，旧点位快照不会清掉已确认的关联', async ({ page }) => {
  const map = await openMap(page)
  expect(
    await map.evaluate(async m => {
      await m.create()
      return m.focus(1)
    }),
  ).toEqual(['42'])
  await expect.poll(() => map.evaluate(m => m.pick())).toBe('42')
  expect(await map.evaluate(m => m.visible())).toEqual([1, 2])
  await map.evaluate(m => m.staleSnapshot())
  expect(await map.evaluate(m => m.focus(2))).toEqual(['42'])
  await map.evaluate(m => m.close())
})

test('删除后重建同一对点位，原地保持聚焦也能重新绘制复用 ID 的边', async ({ page }) => {
  const map = await openMap(page)
  await map.evaluate(m => m.focus(1))
  await map.evaluate(m => m.create())
  await expect.poll(() => map.evaluate(m => m.pick())).toBe('42')
  await map.evaluate(m => m.remove())
  await expect.poll(() => map.evaluate(m => m.visible())).toEqual([1])
  await map.evaluate(m => m.create())
  await map.evaluate(m => m.refresh())
  await expect.poll(() => map.evaluate(m => m.pick())).toBe('42')
  await map.evaluate(m => m.close())
})

test('首次回读为空时只补查不重发，保持聚焦的点位自动补线', async ({ page }) => {
  const map = await openMap(page)
  let writes = 0
  page.on('request', request => {
    if (request.url().endsWith('/marker_link/link')) writes++
  })
  await page.route('**/marker_link/get/list', route => route.fulfill({ json: { data: {} } }), {
    times: 1,
  })
  await map.evaluate(m => m.focus(1))
  expect(await map.evaluate(m => m.create())).toEqual({ group: 'group-1', syncing: true })
  await expect.poll(() => map.evaluate(m => m.pick())).toBe('42')
  expect(writes).toBe(1)
  await map.evaluate(m => m.close())
})

test('删除回执晚于同 ID 的新组到达时，后续全量核对仍可用', async ({ page }) => {
  const map = await openMap(page)
  await map.evaluate(m => m.create())
  const started = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  await page.route('**/marker_link/delete', async route => {
    started.resolve()
    await release.promise
    await route.fulfill({ json: { data: { groups: ['group-1'], markers: [1, 2] } } })
  })
  const deleting = map.evaluate(m => m.remove())
  await started.promise
  try {
    expect(await map.evaluate(m => m.create())).toEqual({ group: 'group-2', syncing: false })
  } finally {
    release.resolve()
  }
  expect(await deleting).toMatchObject({ syncing: false })
  await map.evaluate(m => m.refresh())
  expect(await map.evaluate(m => m.focus(2))).toEqual(['42'])
  await map.evaluate(m => m.close())
})

test('已登记删除但还未回读时，其他客户端重建的同 ID 新组可以恢复', async ({ page }) => {
  const map = await openMap(page)
  await map.evaluate(m => m.create())
  await map.evaluate(m => m.trackDeletion())
  expect(await map.evaluate(m => m.canMerge())).toBe(false)
  // 在删除回读之前切换线上结果，模拟另一个客户端立即重建。
  await page.evaluate(async () => {
    await fetch('/__e2e_api/api/marker_link/link', { method: 'POST' })
  })
  await map.evaluate(m => m.refresh())
  expect(await map.evaluate(m => m.canMerge())).toBe(true)
  expect(await map.evaluate(m => m.focus(1))).toEqual(['42'])
  await map.evaluate(m => m.close())
})
