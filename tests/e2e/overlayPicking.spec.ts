import type { Locator } from '@playwright/test'
import type { GSMarkerInfo, OverlayChunk } from '@/packages/map'
import { expect, test } from '@playwright/test'

// 从浏览器实际合成的画面取色，避免依赖 WebGL 绘制缓冲区在帧结束后仍然可读。
async function samplePixels(canvas: Locator) {
  const png = await canvas.screenshot({ scale: 'css' })
  return canvas.page().evaluate(async data => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + data
    await image.decode()
    const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')!
    ctx.drawImage(image, 0, 0)
    const pixel = (x: number, y = 64) => [...ctx.getImageData(x, y, 1, 1).data]
    return {
      hole: pixel(32),
      left: pixel(96),
      covered: pixel(160),
      right: pixel(224),
      link: pixel(224, 32),
      marker: pixel(288),
      translucent: pixel(352),
    }
  }, png.toString('base64'))
}

test('普通叠层按透明度悬停，保留遮挡关系、点位、关联和地图操作', async ({ page }) => {
  await page.route('**/overlay-picking.html', route =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><body style="margin:0"><canvas></canvas>',
    }),
  )
  await page.goto('/overlay-picking.html')
  const deck = await page.evaluateHandle(async () => {
    const path = '/src/packages/map/src/core/index.ts'
    const {
      GenshinMap,
      GSOverlayer,
      GSMarkerLayer,
      GSLinkLayer,
    }: typeof import('@/packages/map/src/core') = await import(path)
    const canvas = document.querySelector('canvas')!
    const chunkMap = new Map<string, OverlayChunk>()
    const images = new Map<string, HTMLImageElement>()
    const stripes = async (...colors: string[]) => {
      const bitmap = document.createElement('canvas')
      bitmap.width = colors.length * 64
      bitmap.height = 128
      const ctx = bitmap.getContext('2d')!
      colors.forEach((color, i) => {
        ctx.fillStyle = color
        ctx.fillRect(i * 64, 0, 64, 128)
      })
      const image = new Image()
      image.src = bitmap.toDataURL()
      await image.decode()
      return image
    }
    const addChunk = (id: string, item: string, x: number, image: HTMLImageElement) => {
      const areaCodes = new Set(['test'])
      chunkMap.set(id, {
        id,
        label: id,
        url: id,
        areaCodes,
        bounds: [
          [x, 0],
          [x + image.width, 128],
        ],
        item: { id: item, name: item },
        group: {
          id: 'tower',
          name: '塔',
          areaCodes,
          areaIndexes: new Map(),
          multiple: true,
          mask: true,
          role: item === 'tile' ? 'tile' : 'default',
        },
      })
      images.set(id, image)
    }

    // 每格 64px。上层在第三格覆盖下层，最后一格半透明，第一格仅有底图和遮罩。
    const clear = 'transparent'
    const blue = '#2050a0'
    addChunk('tile', 'tile', 0, await stripes(...Array(6).fill('#ccc')))
    addChunk('left', 'lower', 0, await stripes(clear, blue, blue))
    addChunk('right', 'lower', 192, await stripes(blue, blue, clear))
    addChunk('top', 'upper', 0, await stripes(clear, clear, '#a02030', clear, clear, '#a0203080'))
    const marker = new GSMarkerLayer({
      data: [{ id: 1, render: { mainIconId: 1, position: [288, 64] } } as GSMarkerInfo],
      iconAtlas: (await stripes('#20d060')).src,
      iconMapping: { '1': { x: 0, y: 0, width: 64, height: 64 } },
      transparentMarked: false,
    })
    const link = new GSLinkLayer({
      id: 'link',
      data: [{ id: '1', from: [192, 32], to: [256, 32], color: [255, 0, 255] }],
    })
    const layers = (hoveredItemId?: string) => [
      new GSOverlayer({
        bounds: [0, 0, 384, 128],
        pickable: true,
        showOverlayMask: true,
        chunkMap,
        images,
        hoveredItemId,
        tileLikeChunks: ['tile'],
        normalChunks: ['left', 'right', 'top'],
      }),
      link,
      marker,
    ]
    const map = new GenshinMap(canvas, {
      width: 384,
      height: 128,
      initialViewState: { target: [192, 64], zoom: 0 },
      layers: layers(),
      onAfterRender() {
        if (marker.isLoaded) canvas.dataset.ready = 'true'
      },
      onHover(info) {
        const chunk: OverlayChunk | undefined =
          info.layer instanceof GSOverlayer ? info.object : undefined
        canvas.dataset.hover = chunk?.id ?? (info.picked ? info.layer!.id : 'empty')
        map.setProps({ layers: layers(chunk?.item.id) })
      },
      onClick(info) {
        canvas.dataset.click = info.layer?.id ?? 'background'
      },
      onDragStart(info) {
        canvas.dataset.drag = info.layer?.id ?? 'background'
      },
      onViewStateChange({ viewState }) {
        if (viewState.target && viewState.target[0] !== 192) canvas.dataset.panned = 'true'
      },
    })
    return map
  })
  const canvas = page.locator('canvas')
  await expect(canvas).toHaveAttribute('data-ready', 'true')
  const hover = async (x: number, expected: string, y = 64) => {
    await page.mouse.move(x, y)
    await expect(canvas).toHaveAttribute('data-hover', expected)
  }

  await hover(32, 'empty')
  const initial = await samplePixels(canvas)
  await hover(96, 'left')
  const lower = await samplePixels(canvas)
  expect(lower.left).not.toEqual(initial.left)
  expect(lower.right).not.toEqual(initial.right)
  expect(lower).toEqual({ ...initial, left: lower.left, right: lower.right })

  await hover(160, 'top')
  const upper = await samplePixels(canvas)
  expect(upper.covered).not.toEqual(initial.covered)
  expect(upper.translucent).not.toEqual(initial.translucent)
  expect(upper).toEqual({ ...initial, covered: upper.covered, translucent: upper.translucent })
  await hover(32, 'empty')
  expect(await samplePixels(canvas)).toEqual(initial)
  await hover(352, 'top')
  await hover(224, 'right')
  await hover(224, 'link', 32)
  await page.mouse.click(224, 32)
  await expect(canvas).toHaveAttribute('data-click', 'link')
  await hover(288, 'marker')
  await page.mouse.click(288, 64)
  await expect(canvas).toHaveAttribute('data-click', 'marker')

  await hover(96, 'left')
  expect(await deck.evaluate(map => map.pickObject({ x: 96, y: 64 }))).toBeNull()
  await page.mouse.click(96, 64)
  await expect(canvas).toHaveAttribute('data-click', 'background')
  await page.mouse.down()
  await page.mouse.move(144, 64, { steps: 5 })
  await page.mouse.up()
  await expect(canvas).toHaveAttribute('data-drag', 'background')
  await expect(canvas).toHaveAttribute('data-panned', 'true')
  await deck.evaluate(map => map.finalize())
})
