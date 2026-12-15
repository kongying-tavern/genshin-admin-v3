<script setup lang="ts">
import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import { ArrowDown, Clock, Warning } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import { ElIcon, ElMessage } from 'element-plus'
import { openSettingsDialog } from '@/components/AppSettings/open'
import { restoreMarkerCreate } from '@/components/MarkerModifyer/actions'
import { now } from '@/shared/now'
import { isPendingMarkerCreate } from '@/stores/mapEntitySync/model'
import { useMarkerStore } from '@/stores/marker'
import { messageFrom } from '@/utils/messageFrom'

const marker = useMarkerStore()
const records = computed(() =>
  marker.pendingCreates
    .filter(command => command.status === 'failed' || isPendingMarkerCreate(command, now.value))
    .sort((a, b) => b.createdAt - a.createdAt),
)
const hasPending = computed(() => records.value.some(command => command.status !== 'failed'))
const hasFailed = computed(() => records.value.some(command => command.status === 'failed'))
const label = computed(() => {
  if (!hasPending.value) return '点位创建失败'
  return hasFailed.value ? '点位待处理' : '点位待确认'
})

const panel = useTemplateRef('panel')
const trigger = useTemplateRef('trigger')
const expanded = ref(false)
onClickOutside(panel, () => (expanded.value = false))
watch(records, entries => {
  if (!entries.length) expanded.value = false
})
const collapse = () => {
  expanded.value = false
  trigger.value?.focus()
}

const checking = ref(false)
const recheck = async () => {
  if (checking.value) return
  checking.value = true
  try {
    await marker.update()
    if (marker.managerError) ElMessage.error(marker.managerError)
  } catch (error) {
    ElMessage.error(messageFrom(error, '核对点位失败'))
  } finally {
    checking.value = false
  }
}

const restore = async (command: MarkerCommand) => {
  try {
    await restoreMarkerCreate(command)
    expanded.value = false
  } catch (error) {
    ElMessage.error(messageFrom(error, '恢复草稿失败'))
  }
}
</script>

<template>
  <aside
    v-if="records.length"
    ref="panel"
    class="create-status"
    aria-label="点位创建记录"
    @keydown.esc.stop.prevent="collapse"
  >
    <button
      ref="trigger"
      type="button"
      class="trigger font-genshin"
      :aria-expanded="expanded"
      aria-live="polite"
      @click="expanded = !expanded"
    >
      <ElIcon :size="17" aria-hidden="true"><Warning v-if="hasFailed" /><Clock v-else /></ElIcon>
      {{ label }}
      <span class="count">{{ records.length }}</span>
      <ElIcon :class="{ 'rotate-180': expanded }" aria-hidden="true"><ArrowDown /></ElIcon>
    </button>

    <div v-if="expanded" class="details">
      <p v-if="hasPending" class="hint">后台核对中【请勿刷新或关闭页面】</p>
      <ul class="overflow-y-auto overscroll-contain">
        <li v-for="command in records" :key="command.mutationId">
          <div class="flex justify-between items-baseline gap-2">
            <strong class="text-sm">{{ command.draft.markerTitle || '未命名点位' }}</strong>
            <time class="shrink-0 tabular-nums">{{
              dayjs(command.createdAt).format('MM-DD HH:mm:ss')
            }}</time>
          </div>
          <div class="position">坐标 {{ command.draft.position || '未知' }}</div>
          <div v-if="command.status === 'failed'" class="flex items-center justify-between gap-2">
            <span class="text-[#ffb6ad]">创建失败 {{ command.error }}</span>
            <button type="button" class="action shrink-0" @click="restore(command)">
              恢复草稿
            </button>
          </div>
          <div
            v-else-if="marker.createCandidates.get(command.mutationId)?.length"
            class="text-[#ffda96]"
          >
            候选点位 #{{ marker.createCandidates.get(command.mutationId)?.join('、#') }}
          </div>
          <div v-else class="text-[#ffda96]">
            {{ command.status === 'sending' ? '等待服务器响应' : '创建结果待确认' }}
          </div>
        </li>
      </ul>
      <footer class="flex justify-end gap-2">
        <button type="button" class="action" @click="openSettingsDialog({ section: 'database' })">
          管理记录
        </button>
        <button
          v-if="hasPending"
          type="button"
          class="action"
          :disabled="checking"
          @click="recheck"
        >
          {{ checking ? '核对中…' : '重新核对' }}
        </button>
      </footer>
    </div>
  </aside>
</template>

<style scoped>
.create-status {
  --inset-top: max(14px, env(safe-area-inset-top, 0px));
  --inset-right: calc(max(14px, env(safe-area-inset-right, 0px)) + 120px);
  position: absolute;
  top: var(--inset-top);
  right: var(--inset-right);
  z-index: 9;
  color: #f2e8d5;
}

.trigger,
.details {
  background: #212937fa;
  border: 1px solid #a99065;
  box-shadow: 0 4px 16px #14192365;
}

.trigger {
  @apply flex items-center gap-2 px-3 rounded-full text-sm;
  min-height: 44px;
}

.count {
  @apply rounded-full min-w-5 px-1 text-xs leading-5 tabular-nums;
  color: #212937;
  background: #ffda96;
}

.details {
  @apply absolute right-0 flex flex-col mt-2 rounded-xl overflow-hidden text-xs leading-5;
  width: min(320px, 100vw - var(--inset-right) - 10px);
  max-height: min(480px, 100dvh - var(--inset-top) - 108px - env(safe-area-inset-bottom, 0px));
  overflow-wrap: anywhere;
}

.hint,
li {
  padding: 10px 14px;
}

.hint {
  color: #ffda96;
  background: #ffda9612;
}

time,
.position {
  color: #b7c5d8;
}

li + li,
footer {
  border-top: 1px solid #d3bc8e45;
}

footer {
  padding: 6px 10px;
}

.action {
  @apply px-2 py-1.5 rounded-md text-sm;
  color: #a4d7ff;
}

button:enabled:hover,
.trigger[aria-expanded='true'] {
  background: #3d4759;
}

button:focus-visible {
  outline: 2px solid #ffda96;
  outline-offset: -2px;
}

button:disabled {
  opacity: 0.6;
}

/* 较窄的地图将入口移至「添加点位」下方，为中央的同步进度和右侧缩放条留出空间。 */
@media (width <= 840px) {
  .create-status {
    --inset-top: calc(max(14px, env(safe-area-inset-top, 0px)) + 52px);
    --inset-right: max(56px, env(safe-area-inset-right, 0px));
  }
}

@media (width <= 600px) {
  .create-status {
    --inset-top: calc(max(12px, env(safe-area-inset-top, 0px)) + 92px);
  }
}

@media (height <= 400px) {
  .details {
    display: block;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
}
</style>
