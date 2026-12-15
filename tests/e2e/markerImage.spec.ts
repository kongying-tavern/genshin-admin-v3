import { Buffer } from 'node:buffer'
import { expect, test } from '@playwright/test'

test('点位旧图只预览，选择和缩放新图均自动回写 256 × 256 的裁切结果', async ({ page }) => {
  await page.clock.install()
  await page.goto('/tests/e2e/?markerImage')
  const cropper = page.locator('.cropper-container')
  const picture = page.locator('output')
  const thumbnail = page.locator('img')
  const stage = cropper.locator('canvas').first()
  await expect
    .poll(() =>
      stage.evaluate((canvas: HTMLCanvasElement) => {
        const ctx = canvas.getContext('2d')!
        return ctx.getImageData(0, 0, canvas.width, canvas.height).data.some(Boolean)
      }),
    )
    .toBe(true)
  await page.clock.fastForward(500)
  await expect(picture).toHaveText(new URL('/favicon.png', page.url()).href)
  await expect(page.getByText(/圆形裁切|原始尺寸|锁定比例|自适应/)).toHaveCount(0)
  await expect(page.getByRole('button', { name: '选择', exact: true })).toHaveCount(0)

  // 横图中央的色块初始只占输出宽度的一半，放大两倍后覆盖整张图。
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 512
    canvas.height = 256
    canvas.getContext('2d')!.fillRect(192, 0, 128, 256)
    return canvas.toDataURL().split(',')[1]
  })
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), thumbnail.click()])
  await chooser.setFiles({
    name: 'marker.png',
    mimeType: 'image/png',
    buffer: Buffer.from(png, 'base64'),
  })
  await expect(picture).toHaveText(/^blob:/)

  const pixels = () =>
    thumbnail.evaluate((image: HTMLImageElement) => {
      if (!image.complete || !image.naturalWidth) return null
      const ctx = new OffscreenCanvas(256, 256).getContext('2d')!
      ctx.drawImage(image, 0, 0)
      const alpha = (x: number) => ctx.getImageData(x, 16, 1, 1).data[3]
      return [image.naturalWidth, image.naturalHeight, alpha(32), alpha(128)]
    })
  await expect.poll(pixels).toEqual([256, 256, 0, 255])
  await cropper.hover()
  await page.mouse.wheel(0, -1000)
  await expect.poll(pixels).toEqual([256, 256, 255, 255])
})
