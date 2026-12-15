<script setup lang="ts">
import AddonImageEditor from '@/components/MarkerModifyer/components/AddonImageEditor.vue'
import { addonPanelRefKey } from '@/components/MarkerModifyer/shared'

const picture = ref(new URL('/favicon.png', location.href).href)
const panel = ref<HTMLDivElement>()
provide(addonPanelRefKey, panel)
</script>

<template>
  <AddonImageEditor v-model="picture" addon-id="picture" />
  <div ref="panel" />
  <output>{{ picture }}</output>
</template>
