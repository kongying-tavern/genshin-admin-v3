<script setup lang="ts">
import type { OverlayResource } from '@/stores/overlayResources'
import {
  Coin,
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
import OverlayResourceDetails from '../components/OverlayResourceDetails.vue'
import SettingBar from '../components/SettingBar.vue'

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
const query = computed(() => search.value.trim().toLowerCase())
const resetFilters = () => {
  search.value = ''
  filter.value = 'all'
}
const canRetry = computed(() => store.resources.some(retryable))
const canPreload = computed(() =>
  store.resources.some(
    item => !item.cached && item.status !== 'invalid' && item.status !== 'ready',
  ),
)
const matchesSearch = (item: OverlayResource) =>
  [item.name, item.filename, areaText(item), ...item.areas].some(text =>
    text.toLowerCase().includes(query.value),
  )

const matching = computed(() =>
  query.value ? store.resources.filter(matchesSearch) : store.resources,
)
const options = computed(() =>
  Object.entries(filters).map(([value, { label, matches }]) => ({
    value,
    label,
    count: matching.value.reduce((count, item) => count + Number(matches(item)), 0),
  })),
)
const results = computed(() => {
  const visible: OverlayResource[] = []
  const rest: OverlayResource[] = []
  for (const item of matching.value) {
    if (!filters[filter.value].matches(item)) continue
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

const matchesFilename = (item: OverlayResource) =>
  query.value && item.filename.toLowerCase().includes(query.value)
const subtitle = (item: OverlayResource) => {
  const size = item.size ? formatByteSize(item.size) : ''
  return [areaText(item), size].filter(Boolean).join(' · ') || item.filename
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
    <div class="flex flex-col h-full gap-3 px-3 pb-3">
      <header>
        <h2 class="text-base font-bold">叠层资源</h2>
        <div class="actions">
          <el-button
            v-if="canRetry"
            :icon="Refresh"
            :disabled="store.clearing"
            @click="store.retryFailed()"
          >
            重试异常
          </el-button>
          <el-button
            :icon="store.backgroundPaused ? VideoPlay : VideoPause"
            :disabled="store.clearing || !store.resources.length"
            @click="store.setBackgroundPaused(!store.backgroundPaused)"
          >
            {{ store.backgroundPaused ? '恢复后台' : '暂停后台' }}
          </el-button>
          <el-button
            type="primary"
            :icon="Download"
            :disabled="store.clearing || !canPreload"
            @click="store.preloadAll()"
          >
            预加载全部
          </el-button>
        </div>
      </header>

      <div v-if="store.backgroundPaused || !store.online || store.cacheError" class="notices">
        <p v-if="store.backgroundPaused" role="status">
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
          clearable
          :prefix-icon="Search"
          placeholder="图层、文件名或地区"
          aria-label="搜索叠层资源"
        />
        <el-select v-model="filter" aria-label="资源筛选">
          <el-option
            v-for="option in options"
            :key="option.value"
            :label="option.label"
            :value="option.value"
          >
            <span>{{ option.label }}</span>
            <span class="option-count">{{ option.count }}</span>
          </el-option>
        </el-select>
      </div>

      <div class="catalog flex flex-col flex-1">
        <div class="columns legend">
          <div>
            图层 <span class="count">{{ results.length }} 项</span>
          </div>
          <span>状态</span>
          <span>操作</span>
        </div>
        <AppVirtualTable
          v-if="results.length"
          :key="filter + ':' + search"
          class="flex-1 min-h-0"
          :data="results"
          :item-height="64"
          :cached-rows="3"
        >
          <template #default="{ item }">
            <article :key="item.key" class="columns" :aria-label="item.name || item.filename">
              <h3 class="flex items-center gap-1.5 min-w-0">
                <span class="truncate">{{ item.name || item.filename }}</span>
                <el-icon
                  v-if="item.visible"
                  class="shrink-0"
                  color="var(--el-color-primary)"
                  role="img"
                  aria-label="当前可见"
                >
                  <View />
                </el-icon>
              </h3>
              <div class="subtitle truncate">
                <template v-if="matchesFilename(item)">{{ item.filename }}</template>
                <span v-else-if="problem(item) && item.error" class="problem">{{
                  item.error
                }}</span>
                <template v-else>{{ subtitle(item) }}</template>
              </div>
              <span
                class="status"
                :class="{
                  problem: problem(item),
                  ready: item.status === 'ready',
                  active: active(item),
                }"
              >
                {{ statusLabel(item) }}
              </span>
              <div class="actions">
                <el-button
                  v-if="item.status === 'ready'"
                  text
                  type="primary"
                  :disabled="store.clearing"
                  @click="store.refresh(item.key)"
                >
                  刷新
                </el-button>
                <el-button
                  v-else-if="active(item) || item.status === 'queued'"
                  text
                  :disabled="store.clearing"
                  @click="store.pause(item.key)"
                >
                  暂停
                </el-button>
                <el-button
                  v-else-if="item.status !== 'invalid'"
                  text
                  type="primary"
                  :disabled="store.clearing"
                  @click="store.load(item.key)"
                >
                  {{ item.status === 'paused' ? '恢复' : problem(item) ? '重试' : '预加载' }}
                </el-button>
                <OverlayResourceDetails
                  :item="item"
                  :area="areaText(item)"
                  :disabled="store.clearing"
                  @pause="store.pause(item.key)"
                  @clear="clear(item)"
                />
              </div>
            </article>
          </template>
        </AppVirtualTable>
        <el-empty
          v-else
          role="status"
          class="flex-1"
          :image-size="64"
          :description="store.resources.length ? '没有匹配的叠层资源' : '当前配置中没有叠层资源'"
        >
          <el-button v-if="store.resources.length" text type="primary" @click="resetFilters">
            重置筛选
          </el-button>
        </el-empty>
      </div>

      <SettingBar class="shrink-0">
        <footer>
          <el-icon :size="16" aria-hidden="true"><Coin /></el-icon>
          <span class="flex-1">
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
        </footer>
      </SettingBar>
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

header,
footer,
.actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

header {
  justify-content: space-between;
  flex-wrap: wrap;
}

.actions {
  justify-content: flex-end;

  :deep(.el-button) {
    margin: 0;
    padding-inline: 12px;
  }
}

.notices {
  font-size: 12px;
}

.filters {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 144px;
  gap: 10px;
}

.option-count {
  float: right;
  margin-left: 12px;
  color: var(--el-text-color-regular);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.catalog {
  min-height: 180px;

  :deep(.el-empty) {
    --el-empty-padding: 8px 0;
    --el-empty-description-margin-top: 8px;
    --el-empty-bottom-margin-top: 8px;
  }
}

.columns {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 112px 100px;
  align-items: center;
  column-gap: 12px;
  padding-inline: 12px;
}

.legend {
  height: 32px;
  border-radius: 4px;
  background: var(--el-fill-color-light);
  font-size: 12px;

  .count {
    margin-left: 6px;
    color: var(--el-text-color-secondary);
  }

  > :last-child {
    text-align: center;
  }
}

article {
  height: 100%;
  grid-template-areas:
    'name status actions'
    'subtitle status actions';
  grid-template-rows: 1fr 1fr;
  row-gap: 3px;
  border-bottom: 1px solid var(--el-border-color-lighter);

  &:hover,
  &:focus-within {
    background: var(--el-fill-color-lighter);
  }

  h3 {
    grid-area: name;
    align-self: end;
    font-size: 14px;
    font-weight: 500;
  }

  .subtitle {
    grid-area: subtitle;
    align-self: start;
    font-size: 12px;
  }

  .actions {
    grid-area: actions;
    gap: 2px;

    :deep(.el-button) {
      padding-inline: 8px;
    }
  }
}

.status {
  grid-area: status;
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  white-space: nowrap;

  &::before {
    content: '';
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--el-text-color-placeholder);
  }

  &.ready::before {
    background: var(--el-color-success);
  }

  &.active::before {
    background: var(--el-color-primary);
  }

  &.problem::before {
    background: var(--el-color-danger);
  }
}

.problem {
  color: light-dark(#a03b38, #ffad9e);
}

footer {
  padding: 6px 8px 6px 12px;
}

@container (max-width: 460px) {
  header .actions {
    gap: 4px;

    :deep(.el-button) {
      padding-inline: 7px;
      font-size: 12px;
    }
  }

  .filters {
    grid-template-columns: minmax(0, 1fr) 112px;
    gap: 6px;
  }

  .columns {
    grid-template-columns: minmax(0, 1fr) 96px;
    padding-inline: 4px;
    column-gap: 6px;
  }

  .legend > :last-child {
    display: none;
  }

  .legend > :nth-child(2),
  .status {
    justify-self: end;
    padding-right: 8px;
  }

  article {
    grid-template-areas:
      'name status'
      'subtitle actions';
    row-gap: 0;
  }

  footer {
    font-size: 12px;
    padding-inline: 8px 0;
    gap: 4px;
  }
}

@container (max-width: 345px) {
  .filters :deep(.el-input__wrapper) {
    padding-inline: 6px;
  }

  .filters :deep(.el-input__inner::placeholder) {
    font-size: 12px;
  }

  header .actions,
  footer {
    :deep(.el-button .el-icon) {
      display: none;

      & + span {
        margin: 0;
      }
    }
  }
}
</style>
