<script setup lang="ts">
import type { ModifierConstructorOptions } from '..'
import type { TextModifierProps } from '../modifiers'
import type { TweakConfigVo } from '@/api/alova/globals'

const props = defineProps<{
  options: ModifierConstructorOptions<TextModifierProps>
}>()

const modelValue = defineModel<Required<TweakConfigVo>['meta']>('modelValue', {
  required: true,
  default: {},
})

const canClear = computed(
  () => props.options.field === 'content' && props.options.type === 'update',
)
const clearContent = computed({
  get: () => canClear.value && Object.is(modelValue.value.value, ''),
  set: clear => {
    modelValue.value = { ...modelValue.value, value: clear ? ('' as unknown as object) : undefined }
  },
})

const text = computed<string>({
  get: () => {
    return `${modelValue.value.value ?? ''}`
  },
  set: newText => {
    modelValue.value = {
      ...modelValue.value,
      value: newText ? (newText as unknown as object) : undefined,
    }
  },
})
</script>

<template>
  <el-input
    v-model="text"
    :disabled="clearContent"
    placeholder="请输入文本..."
    clearable
    type="textarea"
    :autosize="{ minRows: 2, maxRows: 4 }"
  />
  <label v-if="canClear" class="mt-1 inline-flex items-center gap-1 text-xs">
    <input v-model="clearContent" type="checkbox" />
    清空描述
  </label>
</template>
