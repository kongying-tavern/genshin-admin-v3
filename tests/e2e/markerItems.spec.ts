import type { Locator, Page } from '@playwright/test'
import type { MarkerItemLinkVo } from '@/api/alova/globals'
import { expect, test } from '@playwright/test'

const hasPulse = (target: Locator) =>
  target.evaluate(node =>
    node
      .getAnimations({ subtree: true })
      .some(animation => animation.effect?.getTiming().iterations === 3),
  )

async function openForm(page: Page) {
  await page.goto('/tests/e2e/markerItems.html')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const output = page.locator('output')
  const counts = () =>
    output.evaluate(node => {
      const items: MarkerItemLinkVo[] = JSON.parse(node.textContent!)
      return Object.fromEntries(items.map(({ itemId, count }) => [itemId, count]))
    })
  const group = (name: string) => page.getByRole('group', { name, exact: true })
  return { button, output, counts, group }
}

test('预填宝箱后补充方式，品质单选、方式多选，整组移除不影响采集物', async ({ page }) => {
  const { button, output, counts, group } = await openForm(page)
  const ways = group('获取方式')
  await button('补充获取方式').click()
  await expect(button('宝箱')).toHaveAttribute('aria-pressed', 'true')
  await expect(group('宝箱品质')).toBeVisible()
  await expect(ways).toBeInViewport()
  await expect(ways).toBeFocused()
  await expect.poll(() => hasPulse(ways)).toBe(true)
  await expect(output).toHaveAttribute('data-changes', '0')

  await button('解谜').click()
  await expect(output).toHaveAttribute('data-changes', '1')
  await button('限时挑战').click()
  await button('普通的宝箱').click()
  await expect.poll(counts).toEqual({ 2: 2, 3: 1, 4: 1 })
  await button('校验物品').click()
  await expect(output).toHaveAttribute('data-result', '通过')

  await button('解谜').click()
  await button('限时挑战').click()
  const search = page.getByPlaceholder('搜索物品名称')
  await search.fill('甜甜花')
  await expect(page.locator('.el-form-item.is-error')).toHaveCount(0)
  await button('甜甜花').click()
  await button('补充获取方式').click()
  await expect(search).toHaveValue('')
  await expect(button('宝箱')).toHaveAttribute('aria-pressed', 'true')
  await expect(ways).toBeFocused()
  await expect(page.locator('.el-form-item.is-error')).toHaveCount(0)
  await button('解谜').click()
  await button('返回搜索').click()
  await expect(search).toHaveValue('甜甜花')
  await button('移除整组').click()
  await expect.poll(counts).toEqual({ 5: 1 })
  await expect(button('补充获取方式')).toHaveCount(0)
  await button('撤销').click()
  await expect.poll(counts).toEqual({ 2: 2, 3: 1, 5: 1 })
})

test('多地区回填后提交会定位缺少品质的地区，补选不会覆盖其他地区', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', error => pageErrors.push(error.message))
  const { button, output, counts, group } = await openForm(page)
  await button('回填多地区').click()
  await expect.poll(counts).toEqual({ 5: 1, 6: 1 })
  await expect(output).toHaveAttribute('data-changes', '1')
  await button('校验物品').click()
  await expect(output).toHaveAttribute('data-result', '未通过')
  await expect(page.getByRole('tab', { name: /苍风高地/ })).toHaveAttribute('aria-selected', 'true')
  await button('补充宝箱品质').click()
  await expect(group('宝箱品质')).toBeInViewport()
  await button('普通的宝箱').click()
  await expect.poll(counts).toEqual({ 5: 1, 6: 1, 7: 1 })
  await button('校验物品').click()
  await expect(output).toHaveAttribute('data-result', '通过')
  expect(pageErrors).toEqual([])
})

test('窄屏减少动态效果时，补充入口仍定位到获取方式且不闪烁', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 780 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const { button, group } = await openForm(page)
  await button('补充获取方式').click()
  const ways = group('获取方式')
  await expect(ways).toBeInViewport()
  await expect(ways).toBeFocused()
  await expect(button('解谜')).toBeInViewport()
  expect(await hasPulse(ways)).toBe(false)
})
