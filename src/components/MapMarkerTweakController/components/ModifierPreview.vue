<script setup lang="ts">
import type { Modifier } from '../core'
import type { GSMarkerInfo } from '@/packages/map'

defineProps<{
  modifier: Modifier
  data: GSMarkerInfo
  oldData?: GSMarkerInfo
}>()
</script>

<template>
  <Suspense>
    <component
      :is="modifier.previewer"
      :value="data[modifier.options.field]"
      :old-value="oldData?.[modifier.options.field]"
      :options="modifier.options"
    />

    <template #fallback>
      <div>加载中...</div>
    </template>
  </Suspense>
</template>
