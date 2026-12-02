<script setup lang="ts">
import { appGitInfo } from '@/app/gitInfo'

const version = import.meta.env.APP_VERSION
</script>

<template>
  <div
    class="fixed left-0 bottom-0 w-full h-8 leading-8 px-4 font-genshin text-[var(--el-color-white)] text-sm overflow-hidden text-ellipsis whitespace-nowrap pointer-events-none"
    style="-webkit-text-stroke: 2px #363d4d; paint-order: stroke"
  >
    {{
      `${version.toUpperCase()}_${appGitInfo.branch.toUpperCase()}_${appGitInfo.commitHash.toUpperCase()}`
    }}
  </div>
</template>
