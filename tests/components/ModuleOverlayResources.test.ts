import type { OverlayResource } from '@/stores/overlayResources'
import { flushPromises, mount } from '@vue/test-utils'
import { ElButton, ElInput, ElMessage, ElMessageBox } from 'element-plus'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive, ref } from 'vue'
import ModuleOverlayResources from '@/components/AppSettings/modules/ModuleOverlayResources.vue'

const clock = ref(10_000)
const resource = (key: string, data: Partial<OverlayResource> = {}): OverlayResource => ({
  key,
  name: '高塔',
  filename: 'UI_Map_Fontaine_39_01.png',
  areas: ['A:FT'],
  visible: false,
  status: 'idle',
  size: 0,
  storedAt: 0,
  cached: false,
  attempts: 0,
  retryAt: 0,
  error: '',
  ...data,
})

const makeStore = () =>
  reactive({
    resources: [
      resource('tower'),
      resource('pictured', {
        name: '下层',
        visible: true,
        status: 'ready',
        cached: true,
        size: 1024,
      }),
      resource('retry', {
        name: '洞穴',
        areas: ['A:LY'],
        filename: 'UI_Cave.png',
        status: 'retrying',
        attempts: 3,
        error: '正文中断',
        retryAt: 12_500,
      }),
    ],
    online: true,
    cacheError: false,
    cachedCount: 2,
    cachedBytes: 4096,
    backgroundPaused: false,
    clearing: false,
    load: vi.fn(),
    pause: vi.fn(),
    refresh: vi.fn(),
    preloadAll: vi.fn(),
    retryFailed: vi.fn(),
    setBackgroundPaused: vi.fn(),
    clearCache: vi.fn<(key?: string) => Promise<boolean>>().mockResolvedValue(true),
  })
let store: ReturnType<typeof makeStore>

vi.mock('@/shared/now', () => ({
  get now() {
    return clock
  },
}))
vi.mock('@/stores/area', () => ({
  useAreaStore: () => ({ areaCodeMap: new Map([['A:FT', { name: '枫丹' }]]) }),
}))
vi.mock('@/stores/overlayResources', () => ({ useOverlayResourcesStore: () => store }))

const mountPanel = () =>
  mount(ModuleOverlayResources, {
    global: {
      components: { ElButton, ElInput },
      stubs: { ElScrollbar: { template: '<div><slot /></div>' } },
    },
  })

describe('叠层资源设置', () => {
  let panel: ReturnType<typeof mountPanel>
  const click = async (label: string, owner?: string) => {
    const section = owner ? panel.get(`article[aria-label="${owner}"]`) : panel
    const button = section.findAll('button').find(entry => entry.text() === label)
    expect(button).toBeDefined()
    await button!.trigger('click')
  }
  beforeEach(() => {
    store = makeStore()
    clock.value = 10_000
    panel = mountPanel()
  })
  afterEach(() => panel.unmount())

  it('优先显示可见项，按文件、地区与状态组合筛选，大列表仅挂载视口附近的资源', async () => {
    expect(store.preloadAll).not.toHaveBeenCalled()
    expect(panel.text()).toContain('本地缓存 2 项 · 4.0 KiB')
    expect(panel.get('article').text()).toContain('下层')
    expect(panel.get('article').text()).toContain('1.0 KiB')
    store.resources.push(...Array.from({ length: 500 }, (_, i) => resource(String(i))))
    await panel.vm.$nextTick()
    expect(panel.text()).toContain('503 项')
    expect(panel.findAll('article').length).toBeLessThan(10)
    const search = panel.get('input')
    await search.setValue('cAve')
    expect(panel.get('article').text()).toContain('洞穴')
    await panel.get('select').setValue('cached')
    expect(panel.text()).toContain('没有匹配的叠层资源')
    await search.setValue('枫丹')
    expect(panel.findAll('article')).toHaveLength(1)
    expect(panel.get('article').text()).toContain('已缓存')
  })

  it('显示实时重试倒计时、离线和存储错误，单项控制使用资源标识', async () => {
    expect(panel.text()).toContain('3 秒后重试')
    expect(panel.text()).toContain('已尝试 3 次 · 正文中断')
    clock.value = 12_000
    await panel.vm.$nextTick()
    expect(panel.text()).toContain('1 秒后重试')
    await click('重试', '洞穴')
    await click('暂停', '洞穴')
    await click('预加载', '高塔')
    await click('刷新', '下层')
    expect(store.pause).toHaveBeenCalledWith('retry')
    expect(store.load.mock.calls).toEqual([['retry'], ['tower']])
    expect(store.refresh).toHaveBeenCalledWith('pictured')
    store.online = false
    store.cacheError = true
    await panel.vm.$nextTick()
    expect(panel.text()).toContain('等待联网')
    expect(panel.get('[role=alert]').text()).toContain('本地缓存读写异常')
  })

  it('批量任务和单项恢复独立控制', async () => {
    await click('预加载全部')
    await click('暂停后台')
    await click('重试异常')
    store.backgroundPaused = true
    store.resources[0].status = 'paused'
    await panel.vm.$nextTick()
    await click('恢复', '高塔')
    await click('恢复后台')
    expect(store.preloadAll).toHaveBeenCalledOnce()
    expect(store.retryFailed).toHaveBeenCalledOnce()
    expect(store.setBackgroundPaused.mock.calls).toEqual([[true], [false]])
    expect(store.load).toHaveBeenCalledWith('tower')
  })

  it('错误地址可筛选，但不会显示无效的重试或预加载操作', async () => {
    store.resources = [resource('broken', { status: 'invalid', error: '图片地址无效' })]
    await panel.get('select').setValue('problem')
    expect(panel.get('article').text()).toContain('图片地址无效')
    expect(panel.get('article').find('button').exists()).toBe(false)
    for (const label of ['预加载全部', '重试异常']) {
      const button = panel.findAll('button').find(entry => entry.text() === label)
      expect(button?.element.disabled).toBe(true)
    }
  })

  it('取消清空或确认过程中切换账号后不删除缓存，单项失败保留提示', async () => {
    const confirmed = 'confirm' as Awaited<ReturnType<typeof ElMessageBox.confirm>>
    const confirm = vi.spyOn(ElMessageBox, 'confirm').mockResolvedValue(confirmed)
    const error = vi.spyOn(ElMessage, 'error').mockImplementation(vi.fn())
    const warning = vi.spyOn(ElMessage, 'warning').mockImplementation(vi.fn())
    confirm.mockRejectedValueOnce('cancel')
    await click('清空缓存')
    await flushPromises()
    expect(store.clearCache).not.toHaveBeenCalled()
    confirm.mockImplementationOnce(async () => {
      store.resources = [...store.resources]
      return confirmed
    })
    await click('清空缓存')
    await flushPromises()
    expect(store.clearCache).not.toHaveBeenCalled()
    expect(warning).toHaveBeenCalledOnce()
    store.clearCache.mockResolvedValueOnce(false)
    await panel.get('button[aria-label="清除缓存"]').trigger('click')
    await flushPromises()
    expect(store.clearCache).toHaveBeenCalledExactlyOnceWith('pictured')
    expect(error).toHaveBeenCalledOnce()
    const success = vi.spyOn(ElMessage, 'success').mockImplementation(vi.fn())
    await click('清空缓存')
    await flushPromises()
    expect(store.clearCache).toHaveBeenLastCalledWith(undefined)
    expect(success).toHaveBeenCalledOnce()
  })
})
