<script setup lang="ts">
import { FullScreen } from '@element-plus/icons-vue'
import { ElIcon, ElMessage } from 'element-plus'
import BarItem from './BarItem.vue'

interface WebKitFullscreenDocument extends Document {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => void
}

interface WebKitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => void
}

const page: WebKitFullscreenDocument = document
// 以页面根元素进入全屏，保留挂载到 body 的弹窗和浮层。
const root: WebKitFullscreenElement = page.documentElement
const readFullscreen = () => Boolean(page.fullscreenElement ?? page.webkitFullscreenElement)
const isFullscreen = ref(readFullscreen())
const syncFullscreen = () => {
  isFullscreen.value = readFullscreen()
}
useEventListener(page, ['fullscreenchange', 'webkitfullscreenchange'], syncFullscreen)

const warnSwitchFailed = () => ElMessage.warning('无法切换网页全屏')
if (!page.fullscreenEnabled && page.webkitFullscreenEnabled) {
  useEventListener(page, 'webkitfullscreenerror', warnSwitchFailed)
}

let switching = false
const toggleFullscreen = async () => {
  if (switching) return
  switching = true

  try {
    const shouldExit = readFullscreen()
    if (page.fullscreenEnabled) {
      if (shouldExit) await page.exitFullscreen()
      else await root.requestFullscreen({ navigationUI: 'hide' })
    } else if (
      page.webkitFullscreenEnabled
      && root.webkitRequestFullscreen
      && page.webkitExitFullscreen
    ) {
      if (shouldExit) page.webkitExitFullscreen()
      else root.webkitRequestFullscreen()
    } else {
      ElMessage.warning('当前浏览器不支持网页全屏')
    }
  } catch {
    warnSwitchFailed()
  } finally {
    switching = false
    syncFullscreen()
  }
}
</script>

<template>
  <BarItem
    label="全屏"
    divider
    interactive
    :aria-pressed="isFullscreen"
    class="inline-flex items-center justify-center gap-1 px-1.5 whitespace-nowrap"
    :class="{ 'text-[#7ff5fe]': isFullscreen }"
    @click="toggleFullscreen"
  >
    <ElIcon :size="16" aria-hidden="true">
      <FullScreen />
    </ElIcon>
    全屏
  </BarItem>
</template>
