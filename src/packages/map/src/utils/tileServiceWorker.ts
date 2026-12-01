import { TILE_BYPASS_ACK, TILE_BYPASS_PROBE } from './tileServiceWorkerProtocol'

export const createTileCacheGate = (serviceWorker?: ServiceWorkerContainer, timeoutMs = 5_000) => {
  let controller: ServiceWorker | null = null
  let confirmed = false
  let epoch = 0
  let usedEpoch = false
  let retryWhenReady = false
  const waiters = new Set<() => void>()
  const retryListeners = new Set<() => void>()

  const notifyReady = () => {
    waiters.forEach(finish => finish())
    if (!retryWhenReady) return
    retryWhenReady = false
    retryListeners.forEach(retry => retry())
  }

  const refreshController = () => {
    const next = serviceWorker?.controller ?? null
    if (next === controller) return
    retryWhenReady ||= usedEpoch
    usedEpoch = false
    controller = next
    confirmed = false
    epoch += 1
    if (!controller) {
      notifyReady()
      return
    }
    try {
      controller.postMessage(TILE_BYPASS_PROBE)
    } catch {
      // 控制器可能已终止，等待替换，不向未确认的控制器发起瓦片请求。
    }
  }

  const allowed = () => {
    refreshController()
    return !controller || confirmed
  }

  serviceWorker?.addEventListener('controllerchange', refreshController)
  serviceWorker?.addEventListener('message', ({ data, source }) => {
    if (data !== TILE_BYPASS_ACK) return
    refreshController()
    if (!controller || source !== controller || confirmed) return
    confirmed = true
    notifyReady()
  })

  return {
    allowed,
    epoch: () => {
      refreshController()
      return epoch
    },
    wait: (signal: AbortSignal): Promise<boolean> => {
      if (signal.aborted) return Promise.resolve(false)
      if (allowed()) {
        usedEpoch = true
        return Promise.resolve(true)
      }

      return new Promise(resolve => {
        const finish = (ready: boolean) => {
          clearTimeout(timeout)
          signal.removeEventListener('abort', abort)
          waiters.delete(resume)
          resolve(ready)
        }
        const resume = () => {
          usedEpoch = true
          finish(true)
        }
        const abort = () => finish(false)
        const timeout = setTimeout(() => {
          retryWhenReady = true
          finish(false)
        }, timeoutMs)
        waiters.add(resume)
        signal.addEventListener('abort', abort, { once: true })
      })
    },
    onReady: (retry: () => void) => {
      retryListeners.add(retry)
      return () => {
        retryListeners.delete(retry)
      }
    },
  }
}

let gate: ReturnType<typeof createTileCacheGate> | undefined

const getGate = () => (gate ??= createTileCacheGate(globalThis.navigator?.serviceWorker))

export const tileCacheAllowed = (): boolean => getGate().allowed()

export const tileCacheEpoch = (): number => getGate().epoch()

export const waitForTileWorker = (signal: AbortSignal): Promise<boolean> => getGate().wait(signal)

export const onTileWorkerReady = (retry: () => void): (() => void) => getGate().onReady(retry)
