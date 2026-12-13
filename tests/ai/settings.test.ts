import { expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import { context } from '@/components/AppDialog/context'
import {
  closeSettingsDialog,
  getSettingsDialogState,
  openSettingsDialog,
} from '@/components/AppSettings/open'

const preferences = reactive({ settingActivedKey: '' })
vi.mock('@/stores', () => ({ usePreferenceStore: () => preferences }))

it.each(['appearance', 'overlayResources'])('设置句柄可打开或切换到 %s 页签', section => {
  try {
    const opened = openSettingsDialog({ section })
    expect(opened.opened).toBe(true)
    expect(getSettingsDialogState()).toMatchObject({ open: true, section })

    openSettingsDialog({ section: 'database' })
    expect(getSettingsDialogState().section).toBe('database')
    expect(openSettingsDialog({ section }).id).toBe(opened.id)
    expect(getSettingsDialogState().section).toBe(section)
  } finally {
    closeSettingsDialog()
    context.afterClosed()
  }
})
