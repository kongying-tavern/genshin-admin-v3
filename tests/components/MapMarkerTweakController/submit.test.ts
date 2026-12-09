import type { MarkerVo } from '@/api/alova/globals'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { computed, ref } from 'vue'
import { useMarkerTweaks } from '@/components/MapMarkerTweakController/hooks/useMarkerTweaks'
import { useTweaks } from '@/components/MapMarkerTweakController/hooks/useTweaks'

const mocks = vi.hoisted(() => ({
  tweakMarkers: vi.fn(),
  success: vi.fn(),
}))

vi.mock('element-plus', () => ({ ElMessage: { success: mocks.success, error: vi.fn() } }))
vi.mock('@/stores', () => ({
  useAccessStore: () => ({ get: () => true }),
  useMarkerStore: () => ({ tweakMarkers: mocks.tweakMarkers }),
}))

const setup = (markers: MarkerVo[] = [{ id: 15 }]) => {
  const markerList = ref(markers)
  const draft = useTweaks(computed(() => []))
  const submission = useMarkerTweaks({ ...draft, markerList, getGeneration: () => 1 })
  return { ...draft, ...submission, markerList }
}

beforeEach(() => vi.resetAllMocks())

describe('点位批量编辑提交', () => {
  it('编辑菜单和工厂只提供公共点位字段', () => {
    const draft = setup()
    expect(draft.tweakOptions.map(option => option.value)).not.toContain('marked')
    draft.createTweak(['marked', 'update'])
    expect(draft.tweakList.value).toHaveLength(0)
  })

  it('没有选择点位时禁用应用，直接提交也不会写入', async () => {
    const draft = setup([])
    draft.createTweak(['title', 'trimLeft'])
    expect.soft(draft.isDisabled.value).toBe(true)
    await draft.submit()
    expect(mocks.tweakMarkers).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('没有步骤时直接提交不会报告成功', async () => {
    const draft = setup()
    expect(draft.isDisabled.value).toBe(true)
    await draft.submit()
    expect(mocks.tweakMarkers).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('任一步骤缺少参数时拦截整次提交，包括已配置的其他步骤', async () => {
    const draft = setup()
    draft.createTweak(['title', 'trimLeft'])
    draft.createTweak(['hiddenFlag', 'update'])
    expect.soft(draft.isDisabled.value).toBe(true)
    await draft.submit()
    expect(mocks.tweakMarkers).not.toHaveBeenCalled()
    expect(mocks.success).not.toHaveBeenCalled()
  })

  it('一次应用只提交一次，按点击时的目标和规则顺序保存参数', async () => {
    const draft = setup([{ id: 15 }, { id: 20 }])
    draft.createTweak(['title', 'replace'])
    draft.createTweak(['content', 'trimLeft'])
    const id = draft.tweakList.value[0].id
    draft.tweakData.value.set(id, { test: '旧', replace: '新' })
    const response = Promise.withResolvers<void>()
    mocks.tweakMarkers.mockReturnValue(response.promise)

    expect(draft.isDisabled.value).toBe(false)
    const pending = draft.submit()
    await draft.submit()
    draft.tweakData.value.get(id)!.replace = '后来编辑的值'
    draft.markerList.value = []
    expect(mocks.tweakMarkers).toHaveBeenCalledExactlyOnceWith([
      {
        markerIds: [15, 20],
        tweaks: [
          { prop: 'title', type: 'replace', meta: { test: '旧', replace: '新' } },
          { prop: 'content', type: 'trimLeft', meta: {} },
        ],
      },
    ])
    response.resolve()
    await pending
    expect(mocks.success).toHaveBeenCalledTimes(1)
  })
})
