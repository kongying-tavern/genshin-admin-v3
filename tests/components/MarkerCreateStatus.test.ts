import type { MarkerCommand } from '@/stores/mapEntitySync/model'
import { flushPromises, mount } from '@vue/test-utils'
import { ElMessage } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, reactive } from 'vue'
import MarkerCreateStatus from '@/components/MarkerCreateStatus.vue'
import { now } from '@/shared/now'
import { MARKER_CREATE_WAIT_MS } from '@/stores/mapEntitySync/model'

const { openSettingsDialog, restoreMarkerCreate } = vi.hoisted(() => ({
  openSettingsDialog: vi.fn(),
  restoreMarkerCreate: vi.fn(),
}))
const marker = reactive({
  pendingCreates: [] as MarkerCommand[],
  createCandidates: new Map<string, number[]>(),
  update: vi.fn(),
  managerError: '',
})
vi.mock('@/stores/marker', () => ({ useMarkerStore: () => marker }))
vi.mock('@/components/MarkerModifyer/actions', () => ({ restoreMarkerCreate }))
vi.mock('@/components/AppSettings/open', () => ({ openSettingsDialog }))

const command = (
  status: MarkerCommand['status'],
  options: Partial<MarkerCommand> = {},
): MarkerCommand => ({
  scope: '账号',
  mutationId: status,
  key: status,
  status,
  createdAt: now.value,
  draft: { markerTitle: '甜甜花', position: '12.5,9' },
  ...options,
})

describe('地图待确认点位', () => {
  let panel: ReturnType<typeof mount<typeof MarkerCreateStatus>>
  beforeEach(() => {
    vi.clearAllMocks()
    marker.pendingCreates = []
    marker.createCandidates.clear()
    marker.managerError = ''
    now.value = new Date('2026-01-02T03:04:05').getTime()
    panel = mount(MarkerCreateStatus, { attachTo: document.body })
  })
  afterEach(() => panel.unmount())

  it('正常提交和已获 ID 的点位不展示，超过前台等待期才显示仍在发送的记录', async () => {
    marker.pendingCreates = [command('sending'), command('accepted', { markerId: 2 })]
    now.value += MARKER_CREATE_WAIT_MS - 1
    await nextTick()
    expect(panel.find('aside').exists()).toBe(false)
    now.value++
    await nextTick()
    const trigger = panel.get('button')
    expect(trigger.text()).toContain('点位待确认')
    expect(trigger.attributes('aria-expanded')).toBe('false')
    await trigger.trigger('click')
    expect(panel.findAll('li')).toHaveLength(1)
    expect(panel.text()).toContain('等待服务器响应')
    marker.pendingCreates = []
    await nextTick()
    expect(panel.find('aside').exists()).toBe(false)
    marker.pendingCreates = [command('unknown')]
    await nextTick()
    expect(panel.get('button').attributes('aria-expanded')).toBe('false')
  })

  it('展开后展示待确认信息、候选 ID 和提醒，可核对及管理记录', async () => {
    marker.pendingCreates = [
      command('unknown'),
      command('failed', { error: '标题不合法', createdAt: now.value - 10 }),
    ]
    await nextTick()
    const trigger = panel.get('button')
    expect(trigger.text()).toContain('2')
    await trigger.trigger('click')
    expect(panel.text()).toContain('【请勿刷新或关闭页面】')
    const first = panel.get('li')
    expect(first.text()).toContain('甜甜花')
    expect(first.text()).toContain('坐标 12.5,9')
    expect(first.text()).toContain('01-02 03:04:05')
    expect(first.text()).toContain('创建结果待确认')
    expect(first.find('button').exists()).toBe(false)
    marker.createCandidates.set('unknown', [123, 456])
    await nextTick()
    expect(first.text()).toContain('候选点位 #123、#456')
    const [manage, check] = panel.findAll('footer button')
    await manage.trigger('click')
    expect(openSettingsDialog).toHaveBeenCalledWith({ section: 'database' })

    const request = Promise.withResolvers<void>()
    marker.update.mockReturnValueOnce(request.promise)
    await check.trigger('click')
    expect(check.attributes('disabled')).toBeDefined()
    expect(marker.update).toHaveBeenCalledOnce()
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(vi.fn())
    marker.managerError = '无法连接服务器'
    request.resolve()
    await flushPromises()
    expect(error).toHaveBeenCalledWith('无法连接服务器')
    expect(check.attributes('disabled')).toBeUndefined()
    await check.trigger('keydown', { key: 'Escape' })
    expect(trigger.attributes('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger.element)
  })

  it('迟到的业务失败提供恢复操作，失败时保留面板并显示原因', async () => {
    const failed = command('failed', { error: '物品不存在' })
    marker.pendingCreates = [failed]
    await nextTick()
    await panel.get('button').trigger('click')
    expect(panel.text()).toContain('物品不存在')
    expect(panel.text()).not.toContain('请勿刷新或关闭页面')
    expect(panel.get('footer').text()).toBe('管理记录')
    const restore = panel.get('li button')
    expect(restore.text()).toBe('恢复草稿')
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(vi.fn())
    restoreMarkerCreate.mockImplementationOnce(() => {
      throw new Error('当前账号已切换')
    })
    await restore.trigger('click')
    expect(error).toHaveBeenCalledWith('当前账号已切换')
    expect(panel.find('li').exists()).toBe(true)
    await restore.trigger('click')
    await flushPromises()
    expect(restoreMarkerCreate).toHaveBeenCalledWith(failed)
    expect(panel.get('button').attributes('aria-expanded')).toBe('false')
    expect(marker.update).not.toHaveBeenCalled()
  })
})
