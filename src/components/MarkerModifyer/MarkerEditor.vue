<script lang="ts" setup>
import type { MarkerVo } from '@/api/alova/globals'
import type { GSMapState } from '@/stores/types/genshin-map-state'
import { Check, Close, Right } from '@element-plus/icons-vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { registerForm } from '@/ai/bindings'
import { useUserStore } from '@/stores'
import { MarkerForm } from './components'
import { useMarkerEdit, useRemoteMarker } from './hooks'
import { createMarkerDraft, useMarkerDraftChanges } from './utils/markerDraft'

const props = defineProps<{
  markerInfo: GSMapState.MarkerWithRenderConfig
}>()

const emits = defineEmits<{
  close: [GSMapState.MarkerWithRenderConfig]
}>()

const isOfflineMode = import.meta.env.VITE_DEVELOPMENT_MODE === 'offline'

/** 表单数据 */
const form = ref(createMarkerDraft(props.markerInfo))
const { modifiedFields, applyRemote } = useMarkerDraftChanges(form)

/** 最后一次处理的远程版本号 */
const lastHandledRemoteVersion = ref<number | undefined>(props.markerInfo.version)

/** 是否已经初始化完成（用于避免在初始化时触发更新提示） */
const isInitialized = ref(false)

/** 确认对话框是否正在显示（用于防止重复弹窗） */
const isConfirmDialogShowing = ref(false)

const userStore = useUserStore()

// 实时更新的远程点位数据
const { data: remoteMarker, loading: remoteMarkerLoading } = useRemoteMarker(
  computed(() => props.markerInfo.id),
)

const editorRef = ref<InstanceType<typeof MarkerForm> | null>(null)

const { loading, submit, onSuccess, onError } = useMarkerEdit(form, editorRef)

onSuccess(() => emits('close', form.value))

const unbindForm = registerForm({
  id: 'markerEditor',
  title: '编辑点位',
  description: '点位编辑表单；通过 forms.get/set/validate/submit/close 驱动',
  readonlyFields: ['id', 'version', 'createTime', 'updateTime', 'updaterId'],
  getValues: () => (editorRef.value?.getForm?.() ?? form.value) as Record<string, unknown>,
  setValues: patch => {
    if (!editorRef.value) throw new Error('点位表单尚未挂载')
    editorRef.value.setForm(patch)
  },
  validate: async () => {
    await editorRef.value?.validate()
  },
  submit: () => submit(),
  close: () => emits('close', form.value),
  isBusy: () => loading.value,
  isDirty: () => modifiedFields.value.size > 0,
  events: {
    onSuccess: callback => onSuccess(() => callback()),
    onError: callback => onError(error => callback(error)),
  },
})

onUnmounted(unbindForm)

const mergeRemoteData = (remote: MarkerVo) => {
  applyRemote(remote)
  lastHandledRemoteVersion.value = remote.version
}

/**
 * 处理远程数据更新
 */
const handleRemoteUpdate = async () => {
  if (!remoteMarker.value || remoteMarkerLoading.value) return

  const remoteVersion = remoteMarker.value.version
  if (!Number.isInteger(remoteVersion) || remoteVersion === undefined) return

  // 初始化时，将远程版本设置为已处理版本，避免初始加载时触发提示
  if (!isInitialized.value) {
    lastHandledRemoteVersion.value = remoteVersion
    isInitialized.value = true
    return
  }

  // 如果版本没有更新，跳过
  if (remoteVersion === lastHandledRemoteVersion.value) return

  // 如果远程版本低于或等于当前处理的版本，跳过
  if (
    lastHandledRemoteVersion.value !== undefined
    && remoteVersion <= lastHandledRemoteVersion.value
  ) {
    return
  }

  // 如果确认对话框正在显示，跳过（防止重复弹窗）
  if (isConfirmDialogShowing.value) return

  // 如果更新来自当前用户，自动应用更新（不弹窗）
  const currentUserId = userStore.info?.id
  if (currentUserId !== undefined && remoteMarker.value.updaterId === currentUserId) {
    mergeRemoteData(remoteMarker.value)
    return
  }

  // 显示确认对话框
  isConfirmDialogShowing.value = true
  try {
    await ElMessageBox.confirm('点位数据已更新，是否应用最新数据？', '提示', {
      type: 'info',
      closeOnClickModal: false,
      closeOnPressEscape: false,
      distinguishCancelAndClose: true,
      confirmButtonText: '应用',
      cancelButtonText: '取消',
    })

    // 用户确认，合并远程数据
    mergeRemoteData(remoteMarker.value)

    ElMessage.success({
      message: '已应用最新数据',
    })
  } catch {
    // 用户取消，仅更新版本号避免重复提示
    lastHandledRemoteVersion.value = remoteVersion
  } finally {
    // 重置对话框显示标志
    isConfirmDialogShowing.value = false
  }
}

// 监听远程数据变化（包括加载状态）
watch(
  [() => remoteMarker.value?.version, () => remoteMarkerLoading.value],
  () => {
    if (!remoteMarkerLoading.value) {
      handleRemoteUpdate()
    }
  },
  { immediate: false },
)

const idText = computed(() => {
  const { id } = props.markerInfo
  if (!id) return ''
  return `ID：${id}`
})

const copyId = async () => {
  if (props.markerInfo?.id === undefined) return
  const idStr = `${props.markerInfo?.id}`
  await navigator.clipboard.writeText(idStr)
  ElMessage.success({
    message: `"${idStr}" 已复制到剪贴板`,
  })
}
</script>

<template>
  <MarkerForm
    ref="editorRef"
    v-model="form"
    :title="`${markerInfo.id} ${markerInfo.markerTitle}`"
    :loading="loading"
    @close="() => emits('close', markerInfo)"
  >
    <template #title>
      <div class="flex">
        <div
          class="min-w-[80px] px-1 rounded-[2px] flex-shrink-0 bg-[#3E4556] outline outline-[#3E4556] outline-2 -outline-offset-1 text-sm text-[#CDB78B] decoration-[#CDB78B] decoration-dashed hover:underline active:decoration-solid cursor-pointer"
          @click="copyId"
        >
          {{ idText }}
        </div>

        <div
          class="ml-2 text-sm max-w-[282px] flex-1 whitespace-nowrap overflow-hidden text-ellipsis"
          :title="markerInfo.markerTitle"
        >
          {{ markerInfo.markerTitle }}
        </div>
      </div>
    </template>

    <template #footer>
      <!-- 版本指示器 -->
      <div class="flex-1 flex items-center gap-2">
        <el-tag disable-transitions>
          {{ `本地版本：${form.version}` }}
        </el-tag>
        <el-icon>
          <Right />
        </el-icon>
        <el-tag disable-transitions>
          {{
            `最新版本：${remoteMarkerLoading ? 'Loading...' : Number.isInteger(remoteMarker?.version) ? remoteMarker?.version : '--'}`
          }}
        </el-tag>
      </div>

      <!-- 操作栏 -->
      <div class="shrink-0 flex justify-end">
        <el-button
          :icon="Check"
          type="primary"
          :disabled="isOfflineMode"
          :loading="loading"
          @click="submit"
        >
          保存
        </el-button>
        <el-button :icon="Close" :disabled="loading" @click="() => emits('close', markerInfo)">
          取消
        </el-button>
      </div>
    </template>
  </MarkerForm>
</template>
