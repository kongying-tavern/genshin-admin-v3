import { mount } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getForm } from '@/ai/bindings'
import { createFormCommands } from '@/ai/commands/forms'
import { createEventLog } from '@/ai/events'
import { createBridge } from '@/ai/registry'
import MarkerCreator from '@/components/MarkerModifyer/MarkerCreator.vue'
import { MarkerCreateUnconfirmed } from '@/stores/mapEntitySync/markerCommands'

const createMarker = vi.fn()
vi.mock('@/database', () => ({ default: {} }))
vi.mock('@/api/alova', () => ({ default: {} }))
vi.mock('@/stores/user', () => ({ useUserStore: () => ({ info: { id: 5 } }) }))
vi.mock('@/stores', () => ({
  useMarkerStore: () => ({ createMarker }),
  useUserStore: () => ({ info: { id: 5 } }),
}))
vi.mock('@/components/MarkerModifyer/components', () => ({
  MarkerForm: {
    props: ['modelValue'],
    template: '<section><slot name="footer" /></section>',
    methods: { validate: async () => {} },
  },
}))
vi.mock(
  '@/components/MarkerModifyer/hooks',
  async () => import('@/components/MarkerModifyer/hooks/useMarkerCreate'),
)
vi.mock('@/components/MarkerModifyer/hooks/usePictureUpload', () => ({
  usePictureUpload: () => ({ tryUploadPicture: vi.fn() }),
}))

function buildBridge(mode: 'read' | 'write') {
  const eventLog = createEventLog()
  const { bridge } = createBridge({
    mode,
    modeSource: 'dev',
    eventLog,
    commands: createFormCommands(),
    snapshot: vi.fn(),
    manifest: vi.fn(),
    help: vi.fn(),
  })
  return { submit: () => bridge.call('forms.submit', { id: 'markerCreator' }), eventLog }
}

describe('新增点位表单关闭与提交结果', () => {
  let wrapper: ReturnType<typeof mount<typeof MarkerCreator>>
  beforeEach(() => {
    createMarker.mockReset()
    wrapper = mount(MarkerCreator, {
      props: { coordinate: [12, -2] },
      global: { stubs: { ElButton: { template: '<button><slot /></button>' } } },
    })
  })
  afterEach(() => wrapper.unmount())

  it('只读模式拦截提交，未确认时发出提示并关窗，不报告成功或失败', async () => {
    await expect(buildBridge('read').submit()).resolves.toMatchObject({
      ok: false,
      error: { code: 'E_FORBIDDEN' },
    })
    expect(createMarker).not.toHaveBeenCalled()
    const warn = vi.spyOn(ElMessage, 'warning').mockImplementation(vi.fn())
    const { submit, eventLog } = buildBridge('write')
    createMarker.mockRejectedValueOnce(new MarkerCreateUnconfirmed('draft-1'))
    await expect(submit()).resolves.toMatchObject({
      ok: true,
      data: { success: null, pending: true, mutationId: 'draft-1' },
    })
    expect(eventLog.list({ type: 'form:failed' })).toHaveLength(0)
    expect(eventLog.list({ type: 'form:succeeded' })).toHaveLength(0)
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('【请勿刷新或关闭页面】'),
      }),
    )
    expect(wrapper.emitted('close')).toHaveLength(1)
    await getForm('markerCreator')!.submit!()
    expect(createMarker).toHaveBeenCalledOnce()
  })

  it('明确失败可继续编辑和提交，收到新 ID 才报告成功', async () => {
    vi.spyOn(ElMessage, 'error').mockImplementation(vi.fn())
    vi.spyOn(ElMessage, 'success').mockImplementation(vi.fn())
    const { submit } = buildBridge('write')
    createMarker.mockRejectedValueOnce(new Error('物品无效')).mockResolvedValueOnce({ id: 8 })
    await expect(submit()).resolves.toMatchObject({ data: { success: false, error: '物品无效' } })
    expect(wrapper.emitted('close')).toBeUndefined()
    expect(getForm('markerCreator')!.isBusy!()).toBe(false)
    await expect(submit()).resolves.toMatchObject({ data: { success: true } })
    expect(wrapper.emitted('close')).toHaveLength(1)
    expect(createMarker).toHaveBeenCalledTimes(2)
  })
})
