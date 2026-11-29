import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  isTileAuthLost,
  onTileAuthLost,
  reportTileAuthLost,
  resetTileAuthLost,
} from '@/packages/map/src/utils/tileAuth'

beforeEach(() => resetTileAuthLost())

describe('瓦片鉴权失效信号', () => {
  it('首次上报置位并通知订阅者，重复上报不再通知', () => {
    const listener = vi.fn()
    const off = onTileAuthLost(listener)

    expect(isTileAuthLost()).toBe(false)
    reportTileAuthLost()
    reportTileAuthLost()

    expect(isTileAuthLost()).toBe(true)
    expect(listener).toHaveBeenCalledOnce()
    off()
  })

  it('退订后不再通知，复位后可重新上报', () => {
    const listener = vi.fn()
    onTileAuthLost(listener)()
    reportTileAuthLost()
    expect(listener).not.toHaveBeenCalled()

    resetTileAuthLost()
    expect(isTileAuthLost()).toBe(false)

    onTileAuthLost(listener)
    reportTileAuthLost()
    expect(listener).toHaveBeenCalledOnce()
  })
})
