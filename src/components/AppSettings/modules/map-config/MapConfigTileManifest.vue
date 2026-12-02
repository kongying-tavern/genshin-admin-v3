<script setup lang="ts">
import type { TileResourceManifest } from '@/stores/systemConfigTiles'
import type { MapConfigArea } from './model'

const props = defineProps<{
  effective: TileResourceManifest
  formal?: TileResourceManifest
  areas: MapConfigArea[]
}>()

const scope = ref<'effective' | 'formal'>('effective')
const manifest = computed(() =>
  scope.value === 'formal' && props.formal ? props.formal : props.effective,
)
const areaNames = computed(
  () =>
    new Map(
      props.areas.filter(area => area.name !== area.code).map(area => [area.code, area.name]),
    ),
)
</script>

<template>
  <section class="tile-manifest" aria-label="地图资源清单">
    <header class="manifest-header">
      <label v-if="formal">
        资源清单范围
        <select v-model="scope">
          <option value="effective">Beta 生效清单</option>
          <option value="formal">正式清单</option>
        </select>
      </label>
      <span>{{ manifest.entries.length }} 项资源</span>
    </header>

    <dl v-if="manifest.digest" class="manifest-digest">
      <dt>资源摘要</dt>
      <dd>
        <code>{{ manifest.digest }}</code>
      </dd>
    </dl>

    <table v-if="manifest.entries.length" :key="scope">
      <caption class="sr-only">
        底图资源与引用地区
      </caption>
      <thead>
        <tr>
          <th scope="col">底图编码</th>
          <th scope="col">格式</th>
          <th scope="col">引用地区</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="entry in manifest.entries" :key="JSON.stringify([entry.code, entry.extension])">
          <th scope="row">
            <code>{{ entry.code }}</code>
          </th>
          <td>
            <code>{{ entry.extension }}</code>
          </td>
          <td>
            <details>
              <summary>{{ entry.areaCodes.length }} 个地区</summary>
              <ul>
                <li v-for="code in entry.areaCodes" :key="code">
                  <span v-if="areaNames.has(code)">{{ areaNames.get(code) }}</span>
                  <code>{{ code }}</code>
                </li>
              </ul>
            </details>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-else role="status" class="manifest-empty">暂无可缓存的地图资源。</p>
  </section>
</template>

<style scoped>
.tile-manifest {
  display: grid;
  min-width: 0;
  gap: 10px;
  font-size: 13px;
}

.manifest-header,
.manifest-header label,
.manifest-digest {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 10px;
}

.manifest-header select {
  min-height: 30px;
  padding: 2px 6px;
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
  background: var(--el-bg-color);
  color: var(--el-text-color-primary);
}

.manifest-digest {
  color: var(--el-text-color-regular);
  font-size: 12px;

  dd {
    min-width: 0;
    overflow-wrap: anywhere;
  }
}

table {
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  text-align: start;
}

th,
td {
  padding: 7px 8px;
  border-bottom: 1px solid var(--el-border-color-lighter);
  text-align: start;
  vertical-align: top;
  overflow-wrap: anywhere;
}

thead {
  background: var(--el-fill-color-light);

  th:nth-child(2) {
    width: 20%;
  }
}

tbody th {
  font-weight: 400;
}

summary {
  width: fit-content;
  color: var(--el-text-color-regular);
  cursor: pointer;
}

li {
  display: grid;
  margin-top: 5px;

  code {
    font-size: 12px;
  }
}

.manifest-empty {
  padding: 10px;
  border-radius: 6px;
  background: var(--el-fill-color-light);
  color: var(--el-text-color-regular);
}
</style>
