<script setup lang="ts">
import type { GenshinMap } from '@/packages/map'
import type { Point, Rect } from './overlayGeometry'
import { EaseoutInterpolator } from '@/packages/map'
import { mapCanvasRef, mapContainerKey, MapSubject, mapViewStateKey } from '@/shared'
import { fitOverlay, locateOverlay, visibleMapRect } from './overlayGeometry'
import { overlayFloorName, overlayHoverKey } from './overlayHover'

const props = defineProps<{ deck: GenshinMap }>()
const hover = inject(overlayHoverKey)!
const container = inject(mapContainerKey)!
const view = inject(mapViewStateKey)!
const floor = computed(() => hover.parts.value?.[0])
const guide = shallowRef<{ anchor: Point; row?: Rect; visible: Rect; width: number }>()
interface Direction {
  id: string
  title: string
  point: Point
  angle: number
  target: Point
  zoom: number
}
const current = shallowRef<Direction>()
const retained = shallowRef<Direction>()
const direction = computed(() => retained.value ?? current.value)
// 连线跨越窗口，方向按钮留在窗口下方。挖空按钮所在圆形，避免端点盖住箭头。
const connectorMask = computed(() => {
  if (!direction.value) return
  const [x, y] = direction.value.point
  return `radial-gradient(circle at ${x}px ${y}px, transparent 20px, black 21px)`
})

// 前往按钮时可能穿过其他楼层。只短暂保留原导航目标，高亮和文字仍然跟随当前命中。
const release = () => {
  retained.value = undefined
}
const { start: deferDismiss, stop: keep } = useTimeoutFn(release, 1600, { immediate: false })
function dismiss() {
  keep()
  release()
  current.value = undefined
}

watch(
  hover.itemId,
  id => {
    if (id && !hover.pointer.value) release()
    if (!id && !retained.value && current.value && hover.floors.value.has(current.value.id)) {
      retained.value = current.value
      deferDismiss()
    }
  },
  { flush: 'sync' },
)

function update() {
  const parts = hover.parts.value
  const canvas = mapCanvasRef.value
  current.value = undefined
  if (!parts?.length || !canvas) return
  const viewport = props.deck.getViewports()[0]
  if (!viewport) return
  const { width, height, left, top } = canvas.getBoundingClientRect()
  const local = (node?: Element | null): Rect | undefined => {
    const r = node?.getBoundingClientRect()
    if (!r?.width || !r.height) return
    return { left: r.left - left, top: r.top - top, right: r.right - left, bottom: r.bottom - top }
  }
  const panel = hover.panel.value
  const sidebar = local(container.value?.querySelector('.sider-menu:not(.is-collapse)'))
  const screen = {
    left: sidebar && width - sidebar.right > 100 ? sidebar.right : 0,
    top: 0,
    right: width,
    bottom: height,
  }
  const projected = parts.map(chunk => {
    const [x0, y0] = viewport.project(chunk.bounds[0])
    const [x1, y1] = viewport.project(chunk.bounds[1])
    return {
      left: Math.min(x0, x1),
      top: Math.min(y0, y1),
      right: Math.max(x0, x1),
      bottom: Math.max(y0, y1),
    }
  })
  const windowRect = local(panel?.closest('.window-instance') ?? panel)
  // 同一窗口下方仍然是可见地图，不因窗口在右侧就把整条右边栏都视为遮挡。
  const obstructed =
    windowRect
    && projected.some(
      r =>
        r.left < windowRect.right
        && r.right > windowRect.left
        && r.top < windowRect.bottom
        && r.bottom > windowRect.top,
    )
  const visible =
    obstructed || locateOverlay(projected, screen)?.edge
      ? visibleMapRect(screen, windowRect)
      : screen
  const located = locateOverlay(projected, visible)
  if (!located) return
  const { anchor, edge } = located
  const row = panel?.querySelector('.is-hovered')
  const rowRect = local(row) ?? local(container.value?.querySelector('.overlay-status-button'))
  const list = local(row?.closest('.overlay-scrollbar'))
  if (rowRect && list) {
    rowRect.top = Math.max(list.top, Math.min(list.bottom, rowRect.top))
    rowRect.bottom = Math.max(list.top, Math.min(list.bottom, rowRect.bottom))
  }
  guide.value = { anchor, row: rowRect, visible, width }
  if (!edge) return

  const safe = {
    left: visible.left + 28,
    top: visible.top + 28,
    right: visible.right - (visible.right === width ? 64 : 28),
    bottom: visible.bottom - (visible.bottom === height ? 68 : 28),
  }
  const fit = fitOverlay(
    projected,
    safe,
    [width / 2, height / 2],
    viewport.zoom,
    view.value.minZoom ?? -4,
  )
  if (!fit) return
  const [tx, ty] = viewport.unproject(fit.center)
  const { group, item } = parts[0]
  current.value = {
    id: item.id,
    title: '定位到' + group.name + ' · ' + overlayFloorName(parts[0]),
    point: [
      Math.max(safe.left, Math.min(safe.right, edge.point[0])),
      Math.max(safe.top, Math.min(safe.bottom, edge.point[1])),
    ],
    angle: edge.angle,
    target: [tx, ty],
    zoom: fit.zoom,
  }
  if (anchor === edge.point) guide.value.anchor = current.value.point
}

// 指针在同层内移动时只更新曲线和文字，不反复测量窗口或投影整层。
const connector = computed(() => {
  const row = guide.value?.row
  if (!guide.value || !row) return
  const [x, y] = hover.pointer.value ?? guide.value.anchor
  const u = x < (row.left + row.right) / 2 ? row.left : row.right
  const v = (row.top + row.bottom) / 2
  const mid = (x + u) / 2
  return {
    path: `M${x},${y} C${mid},${y} ${mid},${v} ${u},${v}`,
    points: [
      [x, y],
      [u, v],
    ],
  }
})

const tooltip = computed(() => {
  if (!guide.value || !hover.pointer.value) return
  const [x, y] = hover.pointer.value
  const { visible, width, row } = guide.value
  const spaceLeft = x - visible.left
  const spaceRight = visible.right - x
  const left = spaceLeft > 250 && (spaceRight < 250 || (row && row.left > x))
  const offset = left ? 'calc(-100% - 14px)' : '14px'
  return {
    left: Math.min(x, width - (left ? 0 : Math.min(260, width - 4))) + 'px',
    top: y + 'px',
    translate: offset + (y < 82 ? ' 14px' : ' calc(-100% - 14px)'),
  }
})

function navigate() {
  if (!direction.value || !hover.enabled.value) return
  const { target, zoom } = direction.value
  hover.clear()
  dismiss()
  MapSubject.viewState.next({
    target,
    zoom,
    transitionDuration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 360,
    transitionInterpolator: new EaseoutInterpolator(['target', 'zoom']),
  })
  mapCanvasRef.value?.focus({ preventScroll: true })
}

watch(
  [hover.parts, hover.panel],
  () => {
    guide.value = undefined
    update()
  },
  { immediate: true, flush: 'post' },
)

watch(hover.floors, () => {
  if (retained.value && !hover.floors.value.has(retained.value.id)) release()
})
watch([() => view.value.zoom, () => view.value.target, () => props.deck], dismiss)
useResizeObserver(mapCanvasRef, update)
useResizeObserver(hover.panel, update)
useEventListener(document, 'scroll', update, { capture: true, passive: true })
useEventListener(mapCanvasRef, 'pointerdown', dismiss)
useEventListener(window, 'blur', dismiss)
</script>

<template>
  <div v-if="floor && guide" class="overlay-guide" aria-hidden="true">
    <svg
      v-if="connector"
      width="100%"
      height="100%"
      fill="none"
      :style="{ maskImage: connectorMask }"
    >
      <path :d="connector.path" stroke="#292534aa" stroke-width="4" />
      <path :d="connector.path" stroke="#ffe2a3" stroke-width="2" />
      <g v-for="([x, y], i) in connector.points" :key="i">
        <circle :cx="x" :cy="y" r="5" fill="#ffe2a3" stroke="#473a2c" stroke-width="1.5" />
        <circle :cx="x" :cy="y" r="2" fill="#785326" />
      </g>
    </svg>
    <div v-if="tooltip" class="overlay-tooltip font-genshin" :style="tooltip">
      <div>{{ floor.group.name }}</div>
      <strong>{{ overlayFloorName(floor) }}</strong>
    </div>
  </div>
  <button
    v-if="direction"
    type="button"
    class="overlay-direction"
    :style="{ left: direction.point[0] + 'px', top: direction.point[1] + 'px' }"
    :aria-label="direction.title"
    :title="direction.title"
    @pointerenter="keep"
    @focus="keep"
    @pointerleave="deferDismiss()"
    @blur="deferDismiss()"
    @click.stop="navigate"
  >
    <svg
      width="24"
      height="24"
      viewBox="0 0 24 24"
      :style="{ rotate: direction.angle + 'deg' }"
      aria-hidden="true"
    >
      <path d="M3 4L22 12 3 20 7 12Z" fill="currentColor" />
    </svg>
  </button>
</template>

<style scoped>
.overlay-guide {
  position: absolute;
  inset: 0;
  z-index: calc(var(--map-window-layer, 11) + 1);
  pointer-events: none;
  overflow: hidden;
}

.overlay-tooltip {
  position: absolute;
  max-width: min(244px, calc(100% - 16px));
  padding: 6px 12px;
  background: #222b38f5;
  color: #e6c893;
  border: 1px solid #d8b678b3;
  box-shadow: 0 3px 12px #14213738;
  border-radius: 7px;
  font-size: 12px;
  line-height: 19px;
  overflow-wrap: anywhere;
  strong {
    color: #fff6df;
    font-size: 14px;
    font-weight: normal;
  }
}

.overlay-direction {
  position: absolute;
  translate: -50% -50%;
  z-index: 8;
  pointer-events: auto;
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #293342;
  border: 2px solid #ffe0a1;
  box-shadow: 0 3px 12px #14213770;
  color: #ffdf99;
  cursor: pointer;
  &:hover,
  &:focus-visible {
    color: #293342;
    background: #ffe0a1;
  }
}
</style>
