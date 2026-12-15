<script lang="ts" setup>
import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import type { ItemVo, MarkerVo } from '@/api/alova/globals'
import { Check, Close } from '@element-plus/icons-vue'
import { registerForm } from '@/ai/bindings'
import { useUserStore } from '@/stores'
import { MarkerForm } from './components'
import { useMarkerCreate } from './hooks'
import { createMarkerDraft } from './utils/markerDraft'

const props = defineProps<{
  coordinate: DTO.Coordinate2D
  defaultItem?: ItemVo
  restored?: MarkerCommand
}>()

const emits = defineEmits<{
  close: []
}>()

const userStore = useUserStore()

/** 初始化新增点位信息 */
const initFormData = (): MarkerVo => {
  if (props.restored) return props.restored.draft
  const [x, y] = props.coordinate
  return {
    markerTitle: props.defaultItem?.name ?? '',
    content: props.defaultItem?.defaultContent ?? '',
    hiddenFlag: 0,
    position: `${x},${y}`,
    itemList: props.defaultItem
      ? [
          {
            count: props.defaultItem.defaultCount ?? 1,
            iconId: props.defaultItem.iconId,
            itemId: props.defaultItem.id,
          },
        ]
      : [],
    videoPath: '',
    refreshTime: props.defaultItem?.defaultRefreshTime ?? 0,
    markerCreatorId: userStore.info?.id,
  }
}

/** 表单数据 */
const form = ref(createMarkerDraft(initFormData()))
const editorRef = useTemplateRef('editorRef')

const { loading, finished, submit, onSuccess, onPending, onError } = useMarkerCreate(
  form,
  editorRef,
  props.restored,
)

onSuccess(() => emits('close'))
onPending(() => emits('close'))

const unbindForm = registerForm({
  id: 'markerCreator',
  title: '新增点位',
  description: '点位新增表单；通过 forms.get/set/validate/submit/close 驱动',
  readonlyFields: ['id', 'createTime', 'updateTime', 'updaterId'],
  getValues: () => (editorRef.value?.getForm?.() ?? form.value) as Record<string, unknown>,
  setValues: patch => {
    if (!editorRef.value) throw new Error('点位表单尚未挂载')
    editorRef.value.setForm(patch)
  },
  validate: async () => {
    await editorRef.value?.validate()
  },
  submit: () => submit(),
  close: () => emits('close'),
  isBusy: () => loading.value || finished.value,
  isDirty: () => false,
  events: {
    onSuccess: callback => onSuccess(() => callback()),
    onError,
    onPending,
  },
})

onUnmounted(unbindForm)
</script>

<template>
  <MarkerForm
    ref="editorRef"
    v-model="form"
    title="新增点位"
    :loading="loading"
    @close="() => emits('close')"
  >
    <template #footer>
      <div class="flex justify-end ml-auto">
        <el-button
          :icon="Check"
          :loading="loading"
          :disabled="finished"
          type="primary"
          @click="submit"
        >
          添加
        </el-button>
        <el-button :icon="Close" :disabled="loading" @click="() => emits('close')">
          取消
        </el-button>
      </div>
    </template>
  </MarkerForm>
</template>
