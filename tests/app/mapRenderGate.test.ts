import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { defineComponent, reactive } from 'vue'
import {
  isTileAuthLost,
  reportTileAuthLost,
  resetTileAuthLost,
} from '@/packages/map/src/utils/tileAuth'

const user = reactive({ isLogin: false, info: { id: 1, roleId: 1 } })

vi.mock('@/stores', () => ({ useUserStore: () => user }))

const { useMapRenderGate } = await import('@/hooks/useMapRenderGate')

let unmount: (() => void) | undefined

const mountGate = () => {
  let gate!: ReturnType<typeof useMapRenderGate>
  const wrapper = mount(
    defineComponent({
      setup() {
        gate = useMapRenderGate()
        return () => null
      },
    }),
  )
  unmount = () => wrapper.unmount()
  return gate
}

beforeEach(() => {
  user.isLogin = false
  user.info = { id: 1, roleId: 1 }
  resetTileAuthLost()
})

afterEach(() => {
  unmount?.()
  unmount = undefined
})

describe('地图渲染门禁', () => {
  it('未登录不渲染，登录后渲染', async () => {
    const gate = mountGate()
    expect(gate.renderable.value).toBe(false)

    user.isLogin = true
    await flushPromises()
    expect(gate.renderable.value).toBe(true)
  })

  it('瓦片 401 后停止渲染，重新登录复位', async () => {
    user.isLogin = true
    const gate = mountGate()
    expect(gate.renderable.value).toBe(true)

    reportTileAuthLost()
    expect(gate.renderable.value).toBe(false)
    expect(gate.tileAuthLost.value).toBe(true)

    // 重新登录：先退出再登录，门禁与模块内状态都复位
    user.isLogin = false
    await flushPromises()
    user.isLogin = true
    await flushPromises()

    expect(gate.tileAuthLost.value).toBe(false)
    expect(gate.renderable.value).toBe(true)
    expect(isTileAuthLost()).toBe(false)
  })

  it('卸载后不再响应鉴权失效信号', async () => {
    user.isLogin = true
    const gate = mountGate()
    unmount?.()

    reportTileAuthLost()
    expect(gate.tileAuthLost.value).toBe(false)
  })

  it('切换账号或角色后可重新按当前身份取图', () => {
    user.isLogin = true
    const gate = mountGate()
    reportTileAuthLost()
    user.info = { id: 2, roleId: 1 }
    expect(gate.renderable.value).toBe(true)
    reportTileAuthLost()
    user.info.roleId = 2
    expect(gate.renderable.value).toBe(true)
  })
})
