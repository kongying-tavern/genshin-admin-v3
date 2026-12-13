<script setup lang="ts">
import type { ElPopover } from 'element-plus'
import type { OverlayResource } from '@/stores/overlayResources'
import { Delete, MoreFilled, VideoPause } from '@element-plus/icons-vue'
import { formatByteSize } from '@/utils/formatByteSize'

defineProps<{
  item: OverlayResource
  area: string
  disabled: boolean
}>()
const emit = defineEmits<{
  pause: []
  clear: []
}>()

const savedTime = (time: number) =>
  new Date(time).toLocaleString('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
const popover = ref<InstanceType<typeof ElPopover>>()
const details = ref<HTMLElement>()
const pause = () => {
  popover.value?.hide()
  emit('pause')
}
const clear = () => {
  popover.value?.hide()
  emit('clear')
}
</script>

<template>
  <el-popover
    ref="popover"
    trigger="click"
    role="dialog"
    :title="item.name || item.filename"
    :popper-style="{ overflowWrap: 'anywhere' }"
    placement="bottom-end"
    width="min(300px, 86vw)"
    :persistent="false"
    :hide-after="0"
    @after-enter="details?.focus({ preventScroll: true })"
  >
    <template #reference>
      <el-button text :icon="MoreFilled" :aria-label="`查看${item.name || item.filename}详情`" />
    </template>
    <div ref="details" class="details" tabindex="-1">
      <dl>
        <dt>文件名</dt>
        <dd>{{ item.filename }}</dd>
        <dt>地区</dt>
        <dd>{{ area || '未指定' }}</dd>
        <template v-if="item.size">
          <dt>大小</dt>
          <dd>{{ formatByteSize(item.size) }}</dd>
        </template>
        <template v-if="item.cached && item.storedAt">
          <dt>缓存时间</dt>
          <dd>{{ savedTime(item.storedAt) }}</dd>
        </template>
        <template v-if="item.error">
          <dt>上次异常</dt>
          <dd>
            {{ item.error }}
            <span v-if="item.attempts"> · 已尝试 {{ item.attempts }} 次</span>
          </dd>
        </template>
      </dl>
      <div v-if="item.status === 'retrying' || item.cached" class="actions">
        <el-button
          v-if="item.status === 'retrying'"
          :icon="VideoPause"
          text
          :disabled="disabled"
          @click="pause"
        >
          暂停
        </el-button>
        <el-button
          v-if="item.cached"
          :icon="Delete"
          type="danger"
          text
          :disabled="disabled"
          @click="clear"
        >
          清除缓存
        </el-button>
      </div>
    </div>
  </el-popover>
</template>

<style scoped>
.details {
  max-height: min(60vh, 360px);
  overflow: auto;
  font-size: 13px;
  overflow-wrap: anywhere;
  user-select: text;

  &:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 4px;
    border-radius: 2px;
  }
}

dl {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 6px 12px;
}

dt {
  color: var(--el-text-color-secondary);
}

.actions {
  display: flex;
  justify-content: flex-end;
  border-top: 1px solid var(--el-border-color-lighter);
  padding-top: 6px;
  margin-top: 10px;
}
</style>
