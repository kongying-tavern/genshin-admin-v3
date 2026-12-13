import type { OverlayChunk } from '@/packages/map'
import type { OverlayCache, OverlayCacheMeta } from './cache'
import { computed, ref, shallowReactive, shallowRef } from 'vue'
import { overlayResourceKey } from './cache'
import { decodeOverlay, downloadOverlay, overlayAddress, OverlayLoadError } from './source'

export interface OverlayResource extends OverlayCacheMeta {
  key: string
  name: string
  filename: string
  areas: string[]
  visible: boolean
  cached: boolean
  status:
    | 'idle'
    | 'queued'
    | 'loading'
    | 'decoding'
    | 'ready'
    | 'retrying'
    | 'paused'
    | 'failed'
    | 'invalid'
  attempts: number
  retryAt: number
  error: string
}

interface Task {
  info: OverlayResource
  urls: Set<string>
  address?: URL
  image?: HTMLImageElement
  request?: AbortController
  preload?: 'manual' | 'batch'
  paused: boolean
  refresh: boolean
  skipWrite: boolean
}

const MAX_ACTIVE = 5
const MAX_BACKGROUND = 2
const TIMEOUT = 30_000

const filename = (address?: URL) => {
  const name = address?.pathname.split('/').at(-1) || '未命名图片'
  try {
    return decodeURIComponent(name)
  } catch {
    return name
  }
}

const createTask = (key: string, chunk: OverlayChunk): Task => {
  const address = overlayAddress(chunk.url)
  return {
    address,
    urls: new Set([chunk.url]),
    info: shallowReactive<OverlayResource>({
      key,
      name: [...new Set([chunk.group.name, chunk.item.name, chunk.label].filter(Boolean))].join(
        ' / ',
      ),
      filename: filename(address),
      areas: [...chunk.areaCodes],
      visible: false,
      cached: false,
      size: 0,
      storedAt: 0,
      attempts: 0,
      retryAt: 0,
      error: address ? '' : '图片地址无效',
      status: address ? 'idle' : 'invalid',
    }),
    paused: false,
    refresh: false,
    skipWrite: false,
  }
}

/** 每个主应用实例持有一份队列，主地图与小地图不各自订阅网络请求。 */
export function createOverlayManager() {
  const resources = shallowRef<OverlayResource[]>([])
  const images = shallowRef(new Map<string, HTMLImageElement>())
  const metadata = shallowReactive(new Map<string, OverlayCacheMeta>())
  const cachedCount = computed(() => metadata.size)
  const cachedBytes = computed(() => [...metadata.values()].reduce((sum, row) => sum + row.size, 0))
  const cacheError = ref(false)
  const clearing = ref(false)
  const online = ref(navigator.onLine !== false)
  const backgroundPaused = ref(false)
  const tasks = new Map<string, Task>()
  const chunks = new Map<string, Task>()
  const active = new Set<Task>()
  let visible = new Set<Task>()
  let cache: OverlayCache | undefined
  let initialized = false
  let timer: ReturnType<typeof setTimeout> | undefined
  let pending = Promise.resolve()

  // 写入与清理按登记顺序执行。登录切换、配置更新也要等旧写入完成后再读索引。
  function serialize(action: () => Promise<void>) {
    const result = pending.then(action)
    pending = result.catch(() => {})
    return result
  }

  function setMeta(task: Task, meta?: OverlayCacheMeta) {
    const { info } = task
    info.cached = !!meta
    info.storedAt = meta?.storedAt ?? 0
    info.size = meta?.size ?? 0
    if (meta) metadata.set(info.key, meta)
    else metadata.delete(info.key)
  }

  async function persist(task: Task, blob?: Blob) {
    const disk = cache!
    const { key } = task.info
    const storedAt = Date.now()
    try {
      await serialize(() => (blob ? disk.write(key, blob, storedAt) : disk.remove(key)))
      if (tasks.get(key) === task) setMeta(task, blob && { size: blob.size, storedAt })
      return true
    } catch {
      if (tasks.get(key) === task) cacheError.value = true
      return false
    }
  }

  function publish() {
    const next = new Map<string, HTMLImageElement>()
    for (const { urls, image } of visible) {
      if (image) for (const url of urls) next.set(url, image)
    }
    images.value = next
  }

  function release(task: Task) {
    if (task.image) URL.revokeObjectURL(task.image.src)
    task.image = undefined
  }

  function stop(task: Task) {
    task.request?.abort()
    task.request = undefined
    active.delete(task)
    task.info.retryAt = 0
  }

  function queue(task: Task) {
    const { info } = task
    if (!task.address) return
    if (task.paused || (!info.visible && task.preload === 'batch' && backgroundPaused.value)) {
      stop(task)
      info.status = 'paused'
    } else if (!task.request) {
      info.retryAt = 0
      info.status = 'queued'
    }
  }

  const canReadLocal = (task: Task) =>
    task.info.cached && (!task.refresh || (task.info.visible && !task.image))

  async function run(task: Task, request: AbortController) {
    const { info } = task
    const current = () => task.request === request
    const { signal } = request
    let image: HTMLImageElement | undefined
    let cacheFailure = ''
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      if (canReadLocal(task)) {
        const blob = await cache!.read(info.key).catch(() => {
          if (current()) cacheError.value = true
        })
        if (!current()) return
        if (blob) {
          info.status = 'decoding'
          try {
            image = await decodeOverlay(blob, signal)
          } catch {
            // 已损坏的本地记录不能困住后面的每一轮重试。
            if (current()) await persist(task)
          }
        }
        if (!current()) return
        if (!image) setMeta(task)
        // 刷新中切走又返回时，先恢复可用的本地图片，联网后再替换。
        else if (task.refresh && info.visible) {
          task.image = image
          image = undefined
          publish()
        }
      }

      if (!image) {
        if (!online.value) {
          info.status = 'retrying'
          info.error = '网络离线'
          return
        }
        info.status = 'loading'
        info.attempts++
        timeout = setTimeout(() => request.abort(), TIMEOUT)
        const { blob, cacheable } = await downloadOverlay(task.address!.href, signal)
        if (!current()) return
        info.status = 'decoding'
        image = await decodeOverlay(blob, signal)
        clearTimeout(timeout)
        if (!current()) return
        if (!task.skipWrite && cacheable) {
          if (!(await persist(task, blob))) cacheFailure = '本地缓存写入失败'
        } else if (!cacheable) {
          cacheFailure = '图源不允许持久缓存'
          if (info.cached) await persist(task)
        }
        if (!current()) return
        info.size = blob.size
      }

      if (info.visible) {
        release(task)
        task.image = image
        image = undefined
        publish()
      }
      info.error = !info.visible ? cacheFailure : ''
      info.status = info.error ? 'failed' : 'ready'
      task.refresh = false
      task.preload = undefined
    } catch (error) {
      if (!current()) return
      const failure = error instanceof OverlayLoadError ? error : undefined
      info.error = signal.aborted ? '图片加载超时' : (failure?.message ?? '网络请求失败')
      if (failure && !failure.retryable) {
        info.status = 'failed'
      } else {
        info.status = 'retrying'
        info.retryAt = Date.now() + Math.min(60_000, 2_000 * 2 ** (info.attempts - 1))
      }
    } finally {
      clearTimeout(timeout)
      if (image) URL.revokeObjectURL(image.src)
      if (current()) {
        task.request = undefined
        active.delete(task)
        pump()
      }
    }
  }

  // 一个定时器唤醒最近到期的任务，等待重试不占并发。始终给可见图片保留带宽。
  function pump() {
    clearTimeout(timer)
    if (!initialized || clearing.value) return
    const now = Date.now()
    let wake = Infinity
    const waiting: Task[] = []
    for (const task of tasks.values()) {
      const { info } = task
      if (info.status === 'retrying') {
        if (!online.value) continue
        if (info.retryAt > now) {
          wake = Math.min(wake, info.retryAt)
          continue
        }
        info.status = 'queued'
      }
      if (info.status !== 'queued') continue
      if (!online.value && !canReadLocal(task)) {
        info.status = 'retrying'
        info.error = '网络离线'
        continue
      }
      waiting.push(task)
    }
    if (Number.isFinite(wake)) timer = setTimeout(pump, wake - now)
    const priority = (t: Task) => (t.info.visible ? 0 : t.preload === 'manual' ? 1 : 2)
    waiting.sort((a, b) => priority(a) - priority(b))
    let background = [...active].filter(t => !t.info.visible).length
    for (const task of waiting) {
      if (active.size >= MAX_ACTIVE) break
      if (!task.info.visible && background++ >= MAX_BACKGROUND) break
      task.info.retryAt = 0
      task.info.status = 'loading'
      task.request = new AbortController()
      active.add(task)
      void run(task, task.request)
    }
  }

  function setVisible(ids: string[]) {
    const next = new Set<Task>()
    for (const id of ids) {
      const task = chunks.get(id)
      if (task) next.add(task)
    }
    for (const task of visible) {
      if (next.has(task)) continue
      task.info.visible = false
      release(task)
      task.skipWrite = false
      if (!task.preload && !task.paused && task.address) {
        stop(task)
        task.info.status = task.info.cached ? 'ready' : 'idle'
        task.info.error = ''
        task.refresh = false
      } else if (task.preload === 'batch' && backgroundPaused.value) queue(task)
    }
    for (const task of next) {
      if (visible.has(task)) continue
      task.info.visible = true
      if (!task.request) task.info.attempts = 0
      queue(task)
    }
    visible = next
    publish()
    pump()
  }

  function reset(disk?: OverlayCache, catalog?: ReadonlyMap<string, OverlayChunk>) {
    clearTimeout(timer)
    for (const task of tasks.values()) {
      stop(task)
      release(task)
    }
    tasks.clear()
    chunks.clear()
    visible.clear()
    metadata.clear()
    images.value = new Map()
    resources.value = []
    initialized = false
    clearing.value = false
    cacheError.value = false
    backgroundPaused.value = false
    cache = disk
    if (!disk || !catalog) return
    for (const [id, chunk] of catalog) {
      const key = overlayResourceKey(chunk.url)
      let task = tasks.get(key)
      if (!task) {
        task = createTask(key, chunk)
        tasks.set(key, task)
      } else {
        task.urls.add(chunk.url)
        task.info.areas = [...new Set([...task.info.areas, ...chunk.areaCodes])]
      }
      chunks.set(id, task)
    }
    const rows = [...tasks.values()].map(task => task.info)
    resources.value = rows
    void serialize(async () => {
      if (resources.value !== rows) return
      try {
        const entries = await disk.list()
        if (resources.value !== rows) return
        for (const [key, meta] of entries) {
          const task = tasks.get(key)
          if (!task) metadata.set(key, meta)
          else {
            setMeta(task, meta)
            if (task.info.status === 'idle') task.info.status = 'ready'
          }
        }
      } catch {
        if (resources.value === rows) cacheError.value = true
      }
      if (resources.value !== rows) return
      initialized = true
      pump()
    })
  }

  function load(key: string, refresh = false) {
    const task = tasks.get(key)
    if (!task?.address || clearing.value) return
    if (task.request && !refresh) return
    stop(task)
    task.paused = false
    task.skipWrite = false
    task.refresh = refresh || task.refresh
    task.preload = 'manual'
    task.info.attempts = 0
    queue(task)
    pump()
  }

  function pause(key: string) {
    const task = tasks.get(key)
    if (!task) return
    task.paused = true
    queue(task)
    pump()
  }

  function setBackgroundPaused(value: boolean) {
    backgroundPaused.value = value
    for (const task of tasks.values()) {
      if (!task.info.visible && task.preload === 'batch' && !task.paused) queue(task)
    }
    pump()
  }

  function preloadAll() {
    if (clearing.value) return
    backgroundPaused.value = false
    for (const task of tasks.values()) {
      if (task.info.cached || task.paused || task.preload === 'manual' || task.image) continue
      task.preload = 'batch'
      queue(task)
    }
    pump()
  }

  function retryFailed() {
    for (const task of tasks.values()) {
      if (task.info.status === 'failed' || task.info.status === 'retrying') {
        if (!task.info.visible && !task.preload) task.preload = 'batch'
        queue(task)
      }
    }
    pump()
  }

  function setOnline(value: boolean) {
    online.value = value
    if (value) {
      for (const task of tasks.values()) {
        if (task.info.status === 'retrying') queue(task)
      }
    }
    pump()
  }

  async function clearCache(key?: string) {
    if (!cache || clearing.value || (key !== undefined && !tasks.has(key))) return false
    const disk = cache
    const rows = resources.value
    clearing.value = true
    const targets = key === undefined ? [...tasks.values()] : [tasks.get(key)!]
    for (const task of targets) {
      stop(task)
      task.preload = undefined
      task.refresh = false
      task.skipWrite = task.info.visible
      if (task.address) task.info.error = ''
      task.info.attempts = 0
    }
    try {
      await serialize(() => (key === undefined ? disk.clear() : disk.remove(key)))
      if (resources.value !== rows) return false
      if (key === undefined) metadata.clear()
      for (const task of targets) setMeta(task)
      return true
    } catch {
      if (resources.value === rows) cacheError.value = true
      return false
    } finally {
      if (resources.value === rows) {
        clearing.value = false
        for (const task of targets) {
          if (!task.address) continue
          if (task.paused) task.info.status = 'paused'
          else if (task.info.visible && !task.image) queue(task)
          else task.info.status = task.info.cached || task.image ? 'ready' : 'idle'
        }
        pump()
      }
    }
  }

  return {
    resources,
    images,
    cachedCount,
    cachedBytes,
    cacheError,
    clearing,
    online,
    backgroundPaused,
    load,
    refresh: (key: string) => load(key, true),
    pause,
    preloadAll,
    setBackgroundPaused,
    retryFailed,
    clearCache,
    setOnline,
    reset,
    setVisible,
  }
}
