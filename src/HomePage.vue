<script setup lang="ts">
import type { GenshinMap, GenshinMapProps, GenshinMapViewState } from '@/packages/map'
import { useSubscription } from '@vueuse/rxjs'
import { TRANSITION_EVENTS } from 'deck.gl'
import { filter } from 'rxjs'
import {
  AppDevInfo,
  AppDialogProvider,
  AppLogin,
  AppNoticeProvider,
  AppSiderMenu,
  AppStateBar,
  AppWindowProvider,
  MapContextMenu,
  MapLinkPopover,
  MapMarkerMoveController,
  MapMarkerPopover,
  MapMarkerToggleController,
  MapMarkerTweakController,
} from '@/components'
import { bindMapContext } from '@/ai/bindings'
import { context as dialogContext } from '@/components/AppDialog/context'
import { noticeContext } from '@/components/AppNotice/context'
import { useAppWindow } from '@/components/AppWindow/hooks'
import {
  createWindowWorkspace,
  windowWorkspaceKey,
} from '@/components/AppWindow/hooks/windowWorkspace'
import MapDataCheckStatus from '@/components/MapDataCheckStatus.vue'
import OverlayHoverGuide from '@/components/MapOverlayController/OverlayHoverGuide.vue'
import { provideOverlayHover } from '@/components/MapOverlayController/overlayHover'
import MapPointerCrosshair from '@/components/MapPointerCrosshair/MapPointerCrosshair.vue'
import MarkerCreateStatus from '@/components/MarkerCreateStatus.vue'
import { useMapLayers, useMapRenderGate, useTheme } from '@/hooks'
import { EaseoutInterpolator, GenshinMapDeck, GSZoomController } from '@/packages/map'
import {
  mapAffixKey,
  mapCanvasRef,
  mapContainerHeightKey,
  mapContainerKey,
  mapContainerWidthKey,
  MapSubject,
  mapViewStateKey,
} from '@/shared'
import {
  useAccessStore,
  useArchiveStore,
  useDadianStore,
  useItemStore,
  useMarkerStore,
  useMapStateStore,
  useOverlayStore,
  usePreferenceStore,
  useShortcutStore,
  useTileStore,
  useUserStore,
} from '@/stores'
import { useMapEntitySync } from '@/stores/mapEntitySync'
import { useOverlayResourcesStore } from '@/stores/overlayResources'

// ================ 全局状态 ================
const tileStore = useTileStore()
const userStore = useUserStore()
const accessStore = useAccessStore()
const archiveStore = useArchiveStore()
const dadianStore = useDadianStore()
const preferenceStore = usePreferenceStore()
const shortcutStore = useShortcutStore()
const mapStateStore = useMapStateStore()
const entitySync = useMapEntitySync()
const markerStore = useMarkerStore()
const itemStore = useItemStore()
const mapDataStatus = computed(() => {
  if (!userStore.isLogin) return ''
  if (!entitySync.online) return '地图数据离线'
  if (markerStore.managerError || itemStore.managerError || entitySync.error)
    return '地图数据同步失败'
  if (!markerStore.syncState?.baseline || !itemStore.syncState?.baseline) return '正在加载地图数据'
  return ''
})

// ================ 地图状态 ================
const genshinDeck = shallowRef<GenshinMap | null>(null)
// 底图鉴权失效或未登录时卸载 Deck，避免持续请求只返回 401 的瓦片
const { renderable: mapAuthReady } = useMapRenderGate()
const mapRenderable = computed(() => mapAuthReady.value && Boolean(tileStore.currentTileConfig))
watch(mapRenderable, renderable => {
  // Deck 卸载后不能再把已 finalize 的实例交给准星和右键菜单
  if (!renderable) genshinDeck.value = null
})
const isPlacingMarker = ref(false)
const areaTagEditorOrigin = shallowRef<DTO.Coordinate2D>()
const canEditAreaTags =
  import.meta.env.DEV
  && import.meta.env.AREA_TAG_EDITOR
  && ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)
const MapAreaTagEditor = canEditAreaTags
  ? defineAsyncComponent(() => import('@/components/MapAreaTagEditor/MapAreaTagEditor.vue'))
  : undefined

const areaTagAction = canEditAreaTags
  ? computed(() => ({
      label: areaTagEditorOrigin.value ? '在此新增标签' : '编辑地区标签',
      open: (coordinate: DTO.Coordinate2D) => {
        mapStateStore.interaction.clearFocus()
        mapStateStore.interaction.clearHover()
        areaTagEditorOrigin.value = coordinate
      },
    }))
  : undefined

watch(
  [() => tileStore.currentTileConfig, () => mapStateStore.mission, () => userStore.isLogin],
  () => (areaTagEditorOrigin.value = undefined),
)

const getMapCoordinate = (screenPoint: DTO.Coordinate2D): DTO.Coordinate2D | undefined => {
  const viewport = genshinDeck.value?.getViewports()[0]
  if (!viewport) return
  const [x, y] = viewport.unproject([screenPoint[0] - viewport.x, screenPoint[1] - viewport.y])
  return [x, y]
}

const mapAffixRef = shallowRef<HTMLDivElement>()
const containerRef = shallowRef<HTMLDivElement>()
const { width, height } = useElementSize(containerRef)

const windows = useAppWindow()
const loginModal = ref(!userStore.isLogin)
watch(
  () => userStore.isLogin,
  isLogin => {
    if (!isLogin) loginModal.value = true
  },
  { flush: 'sync' },
)
const isModal = computed(
  () => loginModal.value || Boolean(dialogContext.current.value) || noticeContext.visible.value,
)
const workspace = createWindowWorkspace(
  windows,
  () => isModal.value,
  () => mapCanvasRef.value?.focus({ preventScroll: true }),
  () => containerRef.value,
)
provide(windowWorkspaceKey, workspace)
userStore.onBeforeLogout(() => {
  noticeContext.close()
  dialogContext.clear()
})

const focusMap = (event: FocusEvent) => {
  if (!isModal.value) windows.deactivate()
  MapSubject.focus.next(event)
}

const pressMap = () => {
  overlayHover.clear()
  if (!isModal.value) windows.deactivate()
}

// 响应主题色切换
const { toggle: toggleDarkMode } = useTheme()
shortcutStore.useKeys(
  computed(() => archiveStore.preference['app.shortcutKey.toggleDarkMode']),
  () => {
    if (!isModal.value) toggleDarkMode()
  },
)

// ================ 视口状态 ================
const TRANSITION_DURATION = 150

/**
 * 基于 `Deck.setProps` 实现，因此
 * 必须通过整体赋值的方式来设置视口状态。
 * ```
 * // Good √
 * viewState.value = { ...viewState.value, zoom: -1 }
 * // Bad ×
 * viewState.value.zoom = -1
 * ```
 */
const viewState: Ref<GenshinMapViewState> = ref({
  zoom: -1,
  minZoom: -4,
  maxZoom: 4,
  target: [328, 6660],
  transitionDuration: TRANSITION_DURATION,
  transitionEasing: t => t,
  transitionInterruption: TRANSITION_EVENTS.BREAK,
})

// 暴露给 AI 页面句柄读取视口与容器尺寸
const unbindMapContext = bindMapContext({
  getViewState: () => ({
    zoom: viewState.value.zoom,
    minZoom: viewState.value.minZoom,
    maxZoom: viewState.value.maxZoom,
    target: [...viewState.value.target],
    transitionDuration: viewState.value.transitionDuration,
  }),
  getContainerSize: () => ({ width: width.value, height: height.value }),
})

onUnmounted(unbindMapContext)

// 将 viewState 变更事件响应到绑定对象上
useSubscription(
  MapSubject.viewState.subscribe(newViewState => {
    viewState.value = {
      ...viewState.value,
      ...newViewState,
    }
  }),
)

// 切换地区时，使用地区配置的初始视口状态
watch(
  () => tileStore.currentTileConfig,
  currentTileConfig => {
    if (!currentTileConfig) return
    const { target, zoom } = currentTileConfig.initViewState
    viewState.value = {
      ...viewState.value,
      target: tileStore.toMapCoordinate(target),
      zoom,
      transitionDuration: 1000,
      transitionInterpolator: new EaseoutInterpolator(['target', 'zoom']),
    }
  },
  { immediate: true },
)

// ================ 地图管理 ================
// 地图 focus 清理
useSubscription(
  MapSubject.click
    .pipe(filter(({ info }) => !info.layer))
    .subscribe(() => mapStateStore.interaction.clearFocus()),
)

// 地图 hover 清理
useSubscription(
  MapSubject.hover
    .pipe(filter(({ info }) => !info.layer))
    .subscribe(() => mapStateStore.interaction.clearHover()),
)

// ================ 图层管理 ================
const overlays = useOverlayStore()
const overlayResources = useOverlayResourcesStore()
const overlayEnabled = computed(
  () =>
    mapRenderable.value
    && !isModal.value
    && !isPlacingMarker.value
    && !areaTagEditorOrigin.value
    && !mapStateStore.mission
    && !mapStateStore.isViewPortLocked
    && !workspace.pointerActive.value,
)
const overlayHover = provideOverlayHover(overlayEnabled, () =>
  overlays.visibleChunks.default.flatMap(id => {
    const chunk = overlays.chunkMap.get(id)
    return chunk && overlayResources.images.has(chunk.url) ? [chunk] : []
  }),
)
const { layers } = useMapLayers(
  () => Boolean(areaTagEditorOrigin.value),
  () => ({
    pickable: overlayEnabled.value,
    hoveredItemId: overlayHover.itemId.value,
  }),
)

const onMapHover: NonNullable<GenshinMapProps['onHover']> = (info, event) => {
  if (isPlacingMarker.value || areaTagEditorOrigin.value) return
  MapSubject.hover.next({ info: overlayHover.fromMap(info), event })
}
watch(
  [genshinDeck, () => viewState.value.zoom, () => viewState.value.target, width, height],
  overlayHover.clearMap,
)

// ================ 依赖注入 ================
provide(mapContainerKey, containerRef)
provide(mapContainerHeightKey, height)
provide(mapContainerWidthKey, width)
provide(mapAffixKey, mapAffixRef)
provide(mapViewStateKey, viewState)

const route = useRoute()
const router = useRouter()

onMounted(() => {
  const { pathMatch } = route.params
  if (pathMatch) router.replace('/')
})
</script>

<template>
  <div ref="containerRef" class="w-full h-full overflow-hidden relative">
    <div class="map-workspace" :inert="isModal || undefined">
      <GenshinMapDeck
        v-if="mapRenderable"
        v-model:canvas-ref="mapCanvasRef"
        v-model:view-state="viewState"
        :layers="layers"
        :disable-view-state-change="mapStateStore.isViewPortLocked"
        :cursor="mapStateStore.cursor"
        class="bg-black"
        tabindex="0"
        aria-label="地图"
        @pointerdown="pressMap"
        @pointerleave="overlayHover.clearMap"
        @webglcontextlost="overlayHover.clear"
        @focus="focusMap"
        @blur="event => MapSubject.blur.next(event)"
        @load="instance => (genshinDeck = instance)"
        @click="
          (info, event) =>
            (event.rightButton || (!isPlacingMarker && !areaTagEditorOrigin))
            && MapSubject.click.next({ info, event })
        "
        @hover="onMapHover"
        @drag="(info, event) => MapSubject.drag.next({ info, event })"
        @drag-end="(info, event) => MapSubject.dragEnd.next({ info, event })"
        @drag-start="(info, event) => MapSubject.dragStart.next({ info, event })"
      />

      <div v-else class="map-placeholder" role="status">
        <p v-if="!userStore.isLogin">登录后加载底图</p>
        <template v-else-if="!mapAuthReady">
          <p>底图鉴权已失效，地图已暂停渲染</p>
          <el-button size="small" @click="userStore.logout()">重新登录</el-button>
        </template>
        <template v-else-if="dadianStore.status === 'error'">
          <p>地图配置加载失败</p>
          <el-button size="small" @click="dadianStore.update()">重试</el-button>
        </template>
        <p v-else-if="dadianStore.status === 'ready'">当前地区没有可用的底图</p>
        <p v-else>正在加载地图配置</p>
      </div>

      <MapPointerCrosshair
        v-if="preferenceStore.showFullCrosshair && !isModal && genshinDeck"
        :get-coordinate="getMapCoordinate"
      />

      <div ref="mapAffixRef" class="affix-layer">
        <MapMarkerPopover />
        <MapLinkPopover v-if="accessStore.get('MANAGER_COMPONENT')" />
        <MapContextMenu
          v-model:placing="isPlacingMarker"
          :modal-open="isModal"
          :map-ready="Boolean(genshinDeck)"
          :get-map-coordinate="getMapCoordinate"
          :editing-area-tags="Boolean(areaTagEditorOrigin)"
          :area-tag-action="areaTagAction"
        />
        <MapAreaTagEditor
          v-if="MapAreaTagEditor && areaTagEditorOrigin && genshinDeck"
          :origin="areaTagEditorOrigin"
          :deck="genshinDeck"
          :get-map-coordinate="getMapCoordinate"
          :modal-open="isModal"
          @close="areaTagEditorOrigin = undefined"
        />
      </div>

      <GSZoomController v-model="viewState" :transition-duration="TRANSITION_DURATION" />
      <MapMarkerMoveController />
      <MapMarkerToggleController />
      <MapMarkerTweakController />

      <AppStateBar />
      <AppDevInfo />
      <MarkerCreateStatus v-if="userStore.isLogin" />
      <AppSiderMenu />
      <div
        v-if="mapDataStatus"
        class="absolute top-3 left-1/2 -translate-x-1/2 rounded px-3 py-1 text-sm bg-[var(--el-bg-color-overlay)] text-[var(--el-text-color-regular)]"
        role="status"
      >
        {{ mapDataStatus }}
      </div>
      <MapDataCheckStatus
        v-else-if="userStore.isLogin"
        :active="entitySync.reconciliationProgress.active"
        :percentage="entitySync.reconciliationProgress.percentage"
      />
      <AppWindowProvider />
      <OverlayHoverGuide v-if="genshinDeck && overlayEnabled" :deck="genshinDeck" />
    </div>
    <AppNoticeProvider />
    <AppDialogProvider />

    <el-dialog
      :model-value="!userStore.isLogin"
      :show-close="false"
      :close-on-click-modal="false"
      :close-on-press-escape="false"
      header-class="hidden"
      body-class="bg-transparent"
      style="--el-dialog-bg-color: transparent"
      append-to-body
      width="fit-content"
      @closed="loginModal = !userStore.isLogin"
    >
      <AppLogin />
    </el-dialog>
  </div>
</template>

<style scoped>
.map-workspace {
  position: absolute;
  inset: 0;
  isolation: isolate;
  --map-window-layer: 11;
}

.affix-layer {
  @apply absolute left-0 top-0 w-full h-full pointer-events-none;
}

.map-placeholder {
  @apply absolute inset-0 flex flex-col items-center justify-center gap-3 text-sm bg-black;
  color: rgb(255 255 255 / 0.6);
}
</style>
