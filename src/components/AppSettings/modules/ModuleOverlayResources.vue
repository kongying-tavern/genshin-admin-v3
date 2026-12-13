<script setup lang="ts">
import type { OverlayResource } from '@/stores/overlayResources'
import {
  Delete,
  Download,
  Refresh,
  Search,
  VideoPause,
  VideoPlay,
  View,
} from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { AppVirtualTable } from '@/components/AppVirtualTable'
import { now } from '@/shared/now'
import { useAreaStore } from '@/stores/area'
import { useOverlayResourcesStore } from '@/stores/overlayResources'
import { formatByteSize } from '@/utils/formatByteSize'

const store = useOverlayResourcesStore()
const areas = useAreaStore()
const areaText = (item: OverlayResource) =>
  item.areas.map(code => areas.areaCodeMap.get(code)?.name || code).join('、')

const active = (item: OverlayResource) => item.status === 'loading' || item.status === 'decoding'
const retryable = (item: OverlayResource) => item.status === 'retrying' || item.status === 'failed'
const problem = (item: OverlayResource) => retryable(item) || item.status === 'invalid'
const filters = {
  all: { label: '全部资源', matches: () => true },
  visible: { label: '当前可见', matches: (item: OverlayResource) => item.visible },
  active: { label: '加载中', matches: active },
  queued: { label: '排队中', matches: (item: OverlayResource) => item.status === 'queued' },
  problem: { label: '异常', matches: problem },
  paused: { label: '已暂停', matches: (item: OverlayResource) => item.status === 'paused' },
  cached: { label: '已缓存', matches: (item: OverlayResource) => item.cached },
  missing: { label: '未缓存', matches: (item: OverlayResource) => !item.cached },
}
const filter = ref<keyof typeof filters>('all')
const search = ref('')
const canRetry = computed(() => store.resources.some(retryable))
const canPreload = computed(() =>
  store.resources.some(
    item => !item.cached && item.status !== 'invalid' && item.status !== 'ready',
  ),
)
const stats = computed(() => {
  const counts = { visible: 0, active: 0, queued: 0, problem: 0 }
  for (const item of store.resources) {
    if (item.visible) counts.visible++
    if (active(item)) counts.active++
    if (item.status === 'queued') counts.queued++
    if (problem(item)) counts.problem++
  }
  return counts
})
const results = computed(() => {
  const query = search.value.trim().toLowerCase()
  const visible: OverlayResource[] = []
  const rest: OverlayResource[] = []
  for (const item of store.resources) {
    if (!filters[filter.value].matches(item)) continue
    if (
      query
      && ![item.name, item.filename, areaText(item), ...item.areas].some(text =>
        text.toLowerCase().includes(query),
      )
    )
      continue
    if (item.visible) visible.push(item)
    else rest.push(item)
  }
  return visible.concat(rest)
})

const statusLabel = (item: OverlayResource) => {
  switch (item.status) {
    case 'idle':
      return '未加载'
    case 'queued':
      return '排队中'
    case 'loading':
      return '加载中'
    case 'decoding':
      return '解码中'
    case 'ready':
      return item.cached ? '已缓存' : '仅内存'
    case 'paused':
      return '已暂停'
    case 'failed':
      return '加载失败'
    case 'invalid':
      return '地址无效'
    case 'retrying': {
      if (!store.online) return '等待联网'
      const seconds = Math.ceil((item.retryAt - now.value) / 1000)
      return seconds > 0 ? `${seconds} 秒后重试` : '等待重试'
    }
  }
}

const savedTime = new Intl.DateTimeFormat('zh-CN', { dateStyle: 'short', timeStyle: 'short' })
const details = (item: OverlayResource) => {
  if (item.error) return item.attempts ? `已尝试 ${item.attempts} 次 · ${item.error}` : item.error
  const size = item.size ? formatByteSize(item.size) : ''
  const saved = item.cached && item.storedAt ? savedTime.format(item.storedAt) : ''
  return [size, saved, areaText(item)].filter(Boolean).join(' · ')
}

const clear = async (item?: OverlayResource) => {
  const scope = store.resources
  const title = item ? '清除缓存' : '清空叠层缓存'
  const message = item
    ? `清除「${item.filename || item.name}」的本地缓存？当前显示的叠层会保留在地图上。`
    : '清空当前账号在此权限下的叠层缓存（含历史资源）并停止后台预加载？当前显示的叠层会保留在地图上。'
  const confirmed = await ElMessageBox.confirm(message, title, {
    type: 'warning',
    confirmButtonText: item ? '清除' : '清空',
    cancelButtonText: '取消',
  }).then(
    () => true,
    () => false,
  )
  if (!confirmed || store.clearing) return
  if (scope !== store.resources) {
    ElMessage.warning('叠层配置已变化，请重新选择')
    return
  }
  const success = await store.clearCache(item?.key).catch(() => false)
  if (success) ElMessage.success(item ? '已清除叠层缓存' : '已清空叠层缓存')
  else ElMessage.error('未能清除叠层缓存，请重试')
}
</script>

<template>
  <section class="resources h-full overflow-auto" aria-label="叠层资源">
    <div class="flex flex-col gap-2 px-3 h-full">
      <header class="flex items-center gap-x-3">
        <h2 class="font-bold">叠层资源</h2>
        <span class="flex-1 text-xs whitespace-nowrap">
          本地缓存 {{ store.cachedCount }} 项 ·
          {{ store.cachedBytes ? formatByteSize(store.cachedBytes) : '0 B' }}
        </span>
        <el-button
          text
          type="danger"
          :icon="Delete"
          :loading="store.clearing"
          :disabled="!store.cachedCount"
          @click="clear()"
        >
          清空缓存
        </el-button>
      </header>

      <div class="overview">
        <div class="totals flex flex-wrap items-center gap-x-4 gap-y-1">
          <span
            v-for="(count, key) in stats"
            :key="key"
            :class="{ problem: key === 'problem' && count }"
          >
            {{ filters[key].label }} <b>{{ count }}</b>
          </span>
        </div>
        <div class="actions">
          <el-button
            type="primary"
            :icon="Download"
            :disabled="store.clearing || !canPreload"
            @click="store.preloadAll()"
          >
            预加载全部
          </el-button>
          <el-button
            :icon="store.backgroundPaused ? VideoPlay : VideoPause"
            :disabled="store.clearing || !store.resources.length"
            @click="store.setBackgroundPaused(!store.backgroundPaused)"
          >
            {{ store.backgroundPaused ? '恢复后台' : '暂停后台' }}
          </el-button>
          <el-button
            :icon="Refresh"
            :disabled="store.clearing || !canRetry"
            @click="store.retryFailed()"
          >
            重试异常
          </el-button>
        </div>
        <p v-if="store.backgroundPaused">
          后台预加载已暂停。当前可见和手动加载的叠层仍会继续加载。
        </p>
        <p v-if="!store.online" role="status" class="problem">当前离线，联网后继续下载。</p>
        <p v-if="store.cacheError" role="alert" class="problem">
          本地缓存读写异常，已加载的叠层仍可显示。
        </p>
      </div>

      <div class="filters">
        <el-input
          v-model="search"
          type="search"
          clearable
          :prefix-icon="Search"
          placeholder="搜索图层、文件名或地区"
          aria-label="搜索叠层资源"
        />
        <select v-model="filter" aria-label="资源筛选">
          <option v-for="(option, id) in filters" :key="id" :value="id">{{ option.label }}</option>
        </select>
        <span>{{ results.length }} 项</span>
      </div>

      <AppVirtualTable
        v-if="results.length"
        :key="filter + ':' + search"
        class="list flex-1"
        :data="results"
        :item-height="80"
        :cached-rows="3"
      >
        <template #default="{ item }">
          <article :key="item.key" :aria-label="item.name">
            <h3 class="flex items-center min-w-0 gap-1 font-medium">
              <View
                v-if="item.visible"
                class="visible-icon shrink-0 w-4"
                role="img"
                aria-label="当前可见"
              />
              <span class="truncate" :title="item.name">{{ item.name || item.filename }}</span>
            </h3>
            <span
              class="status"
              :class="{ problem: problem(item), ready: item.status === 'ready' }"
            >
              {{ statusLabel(item) }}
            </span>
            <span class="file truncate" :title="item.filename">{{ item.filename }}</span>
            <span class="meta truncate" :class="{ problem: item.error }" :title="details(item)">
              {{ details(item) }}
            </span>
            <div v-if="item.status !== 'invalid'" class="actions">
              <el-button
                v-if="item.status === 'ready'"
                link
                type="primary"
                :disabled="store.clearing"
                @click="store.refresh(item.key)"
              >
                刷新
              </el-button>
              <el-button
                v-else-if="!active(item) && item.status !== 'queued'"
                link
                type="primary"
                :disabled="store.clearing"
                @click="store.load(item.key)"
              >
                {{ item.status === 'paused' ? '恢复' : problem(item) ? '重试' : '预加载' }}
              </el-button>
              <el-button
                v-if="active(item) || item.status === 'queued' || item.status === 'retrying'"
                link
                :disabled="store.clearing"
                @click="store.pause(item.key)"
              >
                暂停
              </el-button>
              <el-button
                v-if="item.cached"
                :icon="Delete"
                type="danger"
                link
                title="清除缓存"
                aria-label="清除缓存"
                :disabled="store.clearing"
                @click="clear(item)"
              />
            </div>
          </article>
        </template>
      </AppVirtualTable>
      <p v-else role="status" class="py-8 text-center">
        {{ store.resources.length ? '没有匹配的叠层资源' : '当前配置中没有叠层资源' }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.resources {
  container-type: inline-size;
  color: var(--el-text-color-regular);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}

h2,
h3 {
  color: var(--el-text-color-primary);
}

h2 {
  font-size: 16px;
}

.overview {
  display: grid;
  gap: 10px;
  padding: 12px;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;

  :deep(.el-button) {
    margin: 0;
  }
}

.filters {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  align-items: center;
  gap: 8px;

  select {
    height: 32px;
    padding: 0 8px;
    background: var(--el-bg-color);
    color: var(--el-text-color-primary);
    border: 1px solid var(--el-border-color);
    border-radius: 4px;
  }
}

.list {
  min-height: 160px;
}

article {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto auto;
  grid-template-areas:
    'name status actions'
    'file status actions'
    'meta meta actions';
  gap: 2px 12px;
  align-items: center;
  height: 80px;
  padding: 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);

  &:hover,
  &:focus-within {
    background: var(--el-fill-color-lighter);
  }

  .actions {
    grid-area: actions;
    justify-content: flex-end;
    min-width: 80px;
  }
}

.file {
  grid-area: file;
}

.meta {
  grid-area: meta;
}

.status {
  grid-area: status;
  text-align: end;
}

.file,
.meta,
.status {
  font-size: 12px;
}

.visible-icon {
  color: var(--el-color-primary);
}

.problem {
  color: light-dark(#a03b38, #ffad9e);
}

.ready {
  color: light-dark(#16705f, #86cbb9);
}

@container (max-width: 440px) {
  header {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;

    :deep(.el-button) {
      grid-area: 1 / 2 / 3 / 3;
      padding-inline: 4px;
    }
  }

  .overview {
    padding: 8px;

    :deep(.el-button) {
      padding: 0 6px;
      font-size: 12px;
    }
  }

  article {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      'name status'
      'file actions'
      'meta actions';
    padding-inline: 2px;
    column-gap: 6px;
  }
}

@container (max-width: 330px) {
  .totals {
    font-size: 12px;
    column-gap: 8px;
  }

  .overview :deep(.el-icon) {
    display: none;

    & + span {
      margin: 0;
    }
  }
}
</style>
