<script setup lang="ts">
import type { AppImageCropperProps } from './types'
import { ArrowDown, Delete, FolderOpened, FullScreen } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { useCropper } from './hooks'

const props = withDefaults(defineProps<AppImageCropperProps>(), {
  controls: () => ({}),
  autoCropOnImageLoaded: true,
})

const emits = defineEmits<{
  crop: [Blob]
  /** 图片加载后交给表单暂存，后续编辑持续绘制到同一张画布。 */
  change: [HTMLCanvasElement]
  delete: []
  error: [Error]
}>()

const clipCircle = defineModel<boolean>('clipCircle', { default: false })
const rawSize = defineModel<boolean>('rawSize', { default: false })
const keepRatio = defineModel<boolean>('keepRatio', { default: true })

const root = ref<HTMLDivElement>()
const container = ref<HTMLDivElement>()
// 输出画布独立于预览控件，显隐切换时不替换表单暂存的实例。
const canvas = document.createElement('canvas')
canvas.className = 'scale-to-container w-full h-full object-contain'
const preview = ref<HTMLDivElement>()
watch(preview, element => element?.append(canvas))
const originalSize = ref('')
const viewportStyle = computed(() => {
  if (!props.viewportSize) return
  const size = props.viewportSize + 'px'
  return { width: size, height: size }
})

const { editable, output, crop, load, autoFit } = useCropper({
  props,
  container,
  canvas,
  keepRatio,
  clipCircle,
  rawSize,
  onCrop: blob => emits('crop', blob),
  onChange: target => emits('change', target),
  onError: err => emits('error', err),
})

const recordSize = (event: Event) => {
  const { naturalWidth, naturalHeight } = event.target as HTMLImageElement
  originalSize.value = naturalWidth.toFixed(2) + ' x ' + naturalHeight.toFixed(2)
}

const selectFile = async () => {
  try {
    const [handle] = await window.showOpenFilePicker({
      types: [{ accept: { 'image/*': ['.png', '.jpg', '.jpeg', '.bmp', '.webp'] } }],
    })
    const file = await handle.getFile()
    if (root.value && !props.disabled && props.controls.select === true) await load(file)
  } catch (err) {
    if (err instanceof Error && err.name !== 'AbortError') emits('error', err)
  }
}

const deleteImage = () => {
  void load(props.original, true)
  emits('delete')
}

const dropTarget = computed(() => (props.allowDrop ? root.value : undefined))
const { isOverDropZone } = useDropZone(dropTarget, files => {
  const file = files?.[0]
  if (!file || props.disabled) return
  if (!file.type.startsWith('image/')) {
    ElMessage.warning('仅支持加载图片文件')
    return
  }
  void load(file)
})

defineExpose({ crop })
</script>

<template>
  <div ref="root" class="relative overflow-hidden flex flex-col gap-2">
    <div class="flex flex-1 min-h-0 gap-1">
      <div
        ref="container"
        class="cropper-container overflow-hidden"
        :class="{ 'flex-1': !viewportSize, 'fixed-selection': !adjustable }"
        :style="viewportStyle"
      />
      <div
        v-if="controls.select || controls.delete || controls.original || controls.preview"
        class="flex-1 flex flex-col gap-1"
      >
        <div v-if="controls.select || controls.delete" class="flex gap-1">
          <el-button
            v-if="controls.select"
            style="width: 100%"
            :icon="FolderOpened"
            :disabled="disabled || controls.select === 'disabled'"
            size="small"
            @click="selectFile"
          >
            选择
          </el-button>
          <el-button
            v-if="controls.delete"
            style="margin-left: 0"
            type="danger"
            plain
            :icon="Delete"
            title="删除图片"
            :disabled="disabled || controls.delete === 'disabled'"
            size="small"
            @click="deleteImage"
          />
        </div>
        <div
          v-if="controls.original"
          class="flex-1 flex flex-col gap-0.5 items-center justify-center select-none text-xs"
        >
          <template v-if="original">
            <img
              class="preview object-contain"
              :src="original"
              draggable="false"
              crossorigin=""
              @load="recordSize"
            />
            <div>{{ originalSize }}</div>
          </template>
          <div v-else class="preview">无</div>
        </div>
        <div v-if="controls.original && controls.preview" class="flex items-center justify-center">
          <el-icon><ArrowDown /></el-icon>
        </div>
        <div
          v-if="controls.preview"
          class="flex-1 flex flex-col gap-0.5 items-center justify-center text-xs"
        >
          <div v-if="output.w" ref="preview" class="preview" />
          <div v-else class="preview">无</div>
          <div v-if="output.w">{{ output.w.toFixed(2) }} x {{ output.h.toFixed(2) }}</div>
        </div>
      </div>
    </div>

    <div
      v-if="controls.circle || controls.rawSize || controls.keepRatio || controls.autoFit"
      class="h-[32px] flex gap-2 items-center"
    >
      <el-check-tag
        v-if="controls.circle"
        v-model:checked="clipCircle"
        :disabled="disabled || controls.circle === 'disabled'"
        >圆形裁切</el-check-tag
      >
      <el-check-tag
        v-if="controls.rawSize"
        v-model:checked="rawSize"
        :disabled="disabled || controls.rawSize === 'disabled'"
        >原始尺寸</el-check-tag
      >
      <el-check-tag
        v-if="controls.keepRatio"
        v-model:checked="keepRatio"
        :disabled="disabled || controls.keepRatio === 'disabled'"
        >锁定比例</el-check-tag
      >
      <el-button
        v-if="controls.autoFit"
        class="ml-auto"
        size="small"
        :icon="FullScreen"
        :disabled="!editable || controls.autoFit === 'disabled'"
        @click="autoFit"
        >自适应</el-button
      >
    </div>
    <div v-if="allowDrop && !disabled && isOverDropZone" class="drag-overlay pointer-events-none">
      松开以加载图片
    </div>
  </div>
</template>

<style scoped>
.preview {
  width: 66px;
  height: 66px;
  border: 1px solid var(--el-border-color);
  display: grid;
  place-items: center;
  grid-template-columns: minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
}

.drag-overlay {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: grid;
  place-content: center;
  font-size: 12px;
  color: var(--el-color-primary);
  background: color-mix(in srgb, var(--el-bg-color) 80%, transparent);
  border: 1px dashed var(--el-color-primary);
  user-select: none;
}

.cropper-container {
  background: conic-gradient(
      transparent 25%,
      var(--el-fill-color-darker) 0 50%,
      transparent 0 75%,
      var(--el-fill-color-darker) 0
    )
    0 0 / 32px 32px;
  position: relative;
}

.fixed-selection::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 1;
  border: 1px dashed var(--el-color-primary);
  opacity: 0.8;
  pointer-events: none;
}
</style>
