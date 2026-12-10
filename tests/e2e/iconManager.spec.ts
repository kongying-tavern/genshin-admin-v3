import type { Locator, Page } from '@playwright/test'
import { expect, test } from '@playwright/test'
import { mockIconBackend } from './support/iconBackend'

interface PngFixture {
  name: string
  color: [number, number, number]
  circular?: boolean
}

const original: PngFixture = { name: 'original.png', color: [224, 48, 48], circular: true }
const replacement: PngFixture = { name: 'replacement.png', color: [42, 104, 222] }
const active: PngFixture = { name: 'active.png', color: [20, 165, 83] }
const inactive: PngFixture = { name: 'inactive.png', color: [216, 133, 18] }

const expectedPixels = (fixture: PngFixture) => ({
  width: 64,
  height: 64,
  center: [...fixture.color, 255],
  cornerAlpha: fixture.circular ? 0 : 255,
})

async function choosePng(page: Page, panel: Locator, fixture: PngFixture) {
  await page.evaluate(async ({ name, color }) => {
    const canvas = document.createElement('canvas')
    canvas.width = 96
    canvas.height = 64
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = `rgb(${color.join(', ')})`
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
    if (!png) throw new Error('测试 PNG 编码失败')
    const file = new File([png], name, { type: 'image/png' })

    // 模拟系统文件选择器的返回值，交给裁切组件真实 PNG 文件。
    Object.defineProperty(window, 'showOpenFilePicker', {
      configurable: true,
      value: async () => [{ getFile: async () => file }],
    })
  }, fixture)

  const canvas = panel.locator('canvas.scale-to-container')
  await panel.getByRole('button', { name: '选择', exact: true }).click()
  await expect(canvas).toBeVisible()
  if (fixture.circular) await panel.getByText('圆形裁切', { exact: true }).click()

  await expect
    .poll(() =>
      canvas.evaluate((node: HTMLCanvasElement) => {
        const { width, height } = node
        const ctx = node.getContext('2d')!
        return {
          width,
          height,
          center: Array.from(ctx.getImageData(width / 2, height / 2, 1, 1).data),
          cornerAlpha: ctx.getImageData(0, 0, 1, 1).data[3],
        }
      }),
    )
    .toEqual(expectedPixels(fixture))
}

async function expectDecodedPng(image: Locator, fixture: PngFixture) {
  await expect(image).toBeVisible()
  await image.scrollIntoViewIfNeeded()
  await expect(image).toHaveCSS('opacity', '1')
  await expect
    .poll(() =>
      image.evaluate(async (node: HTMLImageElement) => {
        if (!node.complete || !node.naturalWidth) return null
        const decoded = await node.decode().then(
          () => true,
          () => false,
        )
        if (!decoded) return null

        const canvas = document.createElement('canvas')
        canvas.width = node.naturalWidth
        canvas.height = node.naturalHeight
        const { width, height } = canvas
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(node, 0, 0)
        return {
          width,
          height,
          center: Array.from(ctx.getImageData(width / 2, height / 2, 1, 1).data),
          cornerAlpha: ctx.getImageData(0, 0, 1, 1).data[3],
        }
      }),
    )
    .toEqual(expectedPixels(fixture))
}

async function reloadIcons(page: Page) {
  const listResponse = page.waitForResponse(
    response =>
      response.request().method() === 'POST'
      && new URL(response.url()).pathname.endsWith('/api/icon/get/list'),
  )
  await page.reload()
  expect((await listResponse).ok()).toBe(true)
}

test('新建裁切图标、编辑换图和切换变体，刷新后仍可解码图片', async ({ page }) => {
  const { uploads } = await mockIconBackend(page)
  await page.goto('/tests/e2e/')

  const tag = '端到端测试图标'
  const dialog = page.locator('.win-dialog')
  const panel = dialog.getByRole('tabpanel')
  const card = page.getByRole('button', { name: tag, exact: true })
  const thumbnail = card.locator('img')
  const preview = page.getByRole('complementary', { name: '图标预览' })
  const previewImage = preview.locator('img')
  const confirm = dialog.getByRole('button', { name: '确认', exact: true })

  await test.step('选择 PNG，裁成圆形并保存', async () => {
    await page.getByRole('button', { name: '新建图标', exact: true }).click()
    await dialog.getByLabel('名称', { exact: true }).fill(tag)
    await choosePng(page, panel, original)
    await confirm.click()
    await expect(dialog).toBeHidden()
    expect(uploads).toHaveLength(1)

    await expectDecodedPng(thumbnail, original)
    await card.click()
    await expectDecodedPng(previewImage, original)
    await expect(preview.getByText('64 x 64', { exact: true })).toBeVisible()
  })

  await test.step('刷新后回读新建图标并显示缩略图和详情图', async () => {
    await reloadIcons(page)
    await expectDecodedPng(thumbnail, original)
    await card.click()
    await expectDecodedPng(previewImage, original)
  })

  await test.step('替换默认图并上传激活与未激活变体', async () => {
    await preview.getByRole('button', { name: '编辑图标信息', exact: true }).click()
    await dialog.locator('.toggle-cropper').click()
    await expect(panel.locator('img')).toBeVisible()
    await choosePng(page, panel, replacement)
    await dialog.getByRole('tab', { name: /^已激活/ }).click()
    await choosePng(page, panel, active)
    await dialog.getByRole('tab', { name: /^未激活/ }).click()
    await choosePng(page, panel, inactive)
    await confirm.click()
    await expect(dialog).toBeHidden()
    expect(uploads).toHaveLength(4)

    await expectDecodedPng(thumbnail, replacement)
    await expectDecodedPng(previewImage, replacement)
  })

  await test.step('刷新后切换已保存的变体并返回默认图', async () => {
    await reloadIcons(page)
    await expectDecodedPng(thumbnail, replacement)
    await card.click()
    await expectDecodedPng(previewImage, replacement)

    await preview.getByText('已激活', { exact: true }).click()
    await expectDecodedPng(previewImage, active)
    const inactiveVariant = preview.getByText('未激活', { exact: true })
    await inactiveVariant.click()
    await expectDecodedPng(previewImage, inactive)
    await inactiveVariant.click()
    await expectDecodedPng(previewImage, replacement)
  })
})
